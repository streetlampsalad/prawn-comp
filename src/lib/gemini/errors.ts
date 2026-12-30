export type GeminiErrorCategory =
  | 'busy'
  | 'rate_limited'
  | 'no_credit'
  | 'model_rejected'
  | 'auth'
  | 'unknown'

export interface ClassifiedGeminiError {
  category: GeminiErrorCategory
  rawCode: number | null
  rawStatus: string | null
  rawMessage: string
}

const KNOWN_STATUS_NAMES = new Set([
  'UNAVAILABLE',
  'INTERNAL',
  'DEADLINE_EXCEEDED',
  'RESOURCE_EXHAUSTED',
  'PERMISSION_DENIED',
  'UNAUTHENTICATED',
  'INVALID_ARGUMENT',
  'NOT_FOUND',
  'FAILED_PRECONDITION',
  'UNIMPLEMENTED',
])

function isClassifiedGeminiError(val: unknown): val is ClassifiedGeminiError {
  if (!val || typeof val !== 'object') return false
  const obj = val as Record<string, unknown>
  return (
    typeof obj.category === 'string' &&
    typeof obj.rawMessage === 'string' &&
    ('rawCode' in obj) &&
    ('rawStatus' in obj)
  )
}

function parseNumericCode(val: unknown): number | null {
  if (typeof val === 'number' && Number.isInteger(val) && val >= 100 && val <= 599) {
    return val
  }
  if (typeof val === 'string' && /^\d{3}$/.test(val.trim())) {
    const num = Number(val.trim())
    if (num >= 100 && num <= 599) return num
  }
  return null
}

function parseStatusName(val: unknown): string | null {
  if (typeof val !== 'string') return null
  const upper = val.trim().toUpperCase()
  if (KNOWN_STATUS_NAMES.has(upper)) {
    return upper
  }
  return null
}

/**
 * Classifies an unknown Gemini SDK / Interactions API error into a structured category
 * and extracts numeric status code, status string, and raw message (Issue #44).
 * Prioritises structured fields (`status`, `code`, `error.status`, `errors[0]`) over text matching.
 */
export function classifyGeminiError(err: unknown): ClassifiedGeminiError {
  if (isClassifiedGeminiError(err)) {
    return err
  }

  let rawCode: number | null = null
  let rawStatus: string | null = null
  let rawMessage = 'Unknown error from Gemini.'

  if (typeof err === 'string') {
    rawMessage = err.trim() || rawMessage
  } else if (err instanceof Error) {
    rawMessage = err.message.trim() || rawMessage
    const anyErr = err as unknown as Record<string, unknown>
    rawCode =
      parseNumericCode(anyErr.status) ??
      parseNumericCode(anyErr.code) ??
      parseNumericCode(anyErr.statusCode)
    rawStatus =
      parseStatusName(anyErr.status) ?? parseStatusName(anyErr.code)
  } else if (err && typeof err === 'object') {
    const obj = err as Record<string, unknown>
    const nestedError =
      obj.error && typeof obj.error === 'object'
        ? (obj.error as Record<string, unknown>)
        : null
    const firstInteractionErr =
      Array.isArray(obj.errors) &&
      obj.errors.length > 0 &&
      obj.errors[0] &&
      typeof obj.errors[0] === 'object'
        ? (obj.errors[0] as Record<string, unknown>)
        : null

    rawCode =
      parseNumericCode(obj.status) ??
      parseNumericCode(obj.code) ??
      parseNumericCode(obj.statusCode) ??
      parseNumericCode(nestedError?.code) ??
      parseNumericCode(nestedError?.status) ??
      parseNumericCode(firstInteractionErr?.code) ??
      parseNumericCode(firstInteractionErr?.status)

    rawStatus =
      parseStatusName(obj.status) ??
      parseStatusName(obj.code) ??
      parseStatusName(nestedError?.status) ??
      parseStatusName(nestedError?.code) ??
      parseStatusName(firstInteractionErr?.status) ??
      parseStatusName(firstInteractionErr?.code)

    const msgCandidate =
      (typeof firstInteractionErr?.message === 'string' &&
        firstInteractionErr.message.trim()) ||
      (typeof nestedError?.message === 'string' &&
        nestedError.message.trim()) ||
      (typeof obj.message === 'string' && obj.message.trim()) ||
      (typeof obj.status === 'string' &&
        ['failed', 'cancelled', 'incomplete'].includes(obj.status.toLowerCase()) &&
        `Gemini interaction ended with status "${obj.status}".`) ||
      ''

    if (msgCandidate) {
      rawMessage = msgCandidate
    }
  }

  // Extract leading HTTP code from message if not already set on structured fields (e.g. "500 The model is...")
  if (rawCode === null) {
    const leadingMatch = rawMessage.match(/^(4\d\d|5\d\d)\b/)
    if (leadingMatch) {
      rawCode = Number(leadingMatch[1])
    } else {
      const statusPropMatch = rawMessage.match(
        /(?:"(?:status|code)"\s*:\s*|\bstatus\s*code\s*)(4\d\d|5\d\d)\b/i
      )
      if (statusPropMatch) {
        rawCode = Number(statusPropMatch[1])
      }
    }
  }

  if (rawStatus === null) {
    for (const statusName of KNOWN_STATUS_NAMES) {
      if (new RegExp(`\\b${statusName}\\b`).test(rawMessage)) {
        rawStatus = statusName
        break
      }
    }
  }

  // 1. Structured classification first
  if (
    rawCode === 401 ||
    rawCode === 403 ||
    rawStatus === 'PERMISSION_DENIED' ||
    rawStatus === 'UNAUTHENTICATED'
  ) {
    return { category: 'auth', rawCode, rawStatus, rawMessage }
  }

  if (
    rawCode === 500 ||
    rawCode === 502 ||
    rawCode === 503 ||
    rawCode === 504 ||
    rawStatus === 'UNAVAILABLE' ||
    rawStatus === 'INTERNAL' ||
    rawStatus === 'DEADLINE_EXCEEDED'
  ) {
    return { category: 'busy', rawCode, rawStatus, rawMessage }
  }

  // Google sends an empty prepaid balance as RESOURCE_EXHAUSTED too, so check it first.
  if (rawCode === 402 || /prepayment credits are depleted/i.test(rawMessage)) {
    return { category: 'no_credit', rawCode, rawStatus, rawMessage }
  }

  if (rawCode === 429 || rawStatus === 'RESOURCE_EXHAUSTED') {
    return { category: 'rate_limited', rawCode, rawStatus, rawMessage }
  }

  if (
    rawCode === 400 ||
    rawCode === 404 ||
    rawStatus === 'INVALID_ARGUMENT' ||
    rawStatus === 'NOT_FOUND' ||
    rawStatus === 'FAILED_PRECONDITION' ||
    rawStatus === 'UNIMPLEMENTED'
  ) {
    return { category: 'model_rejected', rawCode, rawStatus, rawMessage }
  }

  // 2. Tightly scoped message fallback
  const lower = rawMessage.toLowerCase()

  if (
    lower.includes('no gemini api key') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key') ||
    lower.includes('billing')
  ) {
    return { category: 'auth', rawCode, rawStatus, rawMessage }
  }

  if (
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('temporarily unavailable') ||
    lower.includes('service unavailable')
  ) {
    return { category: 'busy', rawCode, rawStatus, rawMessage }
  }

  if (
    lower.includes('too many requests') ||
    lower.includes('rate limit')
  ) {
    return { category: 'rate_limited', rawCode, rawStatus, rawMessage }
  }

  if (
    lower.includes('there was a problem processing your request') ||
    lower.includes('model could not be found') ||
    lower.includes('does not support') ||
    lower.includes('is not supported') ||
    /ended with status "(?:failed|cancelled|incomplete)"/i.test(rawMessage)
  ) {
    return { category: 'model_rejected', rawCode, rawStatus, rawMessage }
  }

  return { category: 'unknown', rawCode, rawStatus, rawMessage }
}

/**
 * Formats a Gemini error into accurate, plain-English advice for the Host (Issue #44).
 * Never blames credits or quota on rate limits or capacity spikes.
 */
export function formatGeminiErrorPlainly(err: unknown): string {
  const classified = classifyGeminiError(err)

  switch (classified.category) {
    case 'busy':
      return 'Gemini is busy right now (not a credit issue). Try again in a minute or pick another model.'
    case 'rate_limited':
      return 'Too many requests. Wait a minute and try again.'
    case 'no_credit':
      return 'The Gemini account is out of prepaid credit. Top it up in Google AI Studio, then try again.'
    case 'model_rejected':
      return "This model didn't accept the request. Try a Flash model."
    case 'auth':
      return `This Gemini API key isn't allowed or is missing (${classified.rawMessage}). Check GEMINI_API_KEY in .env.local / Vercel or pick a Flash model.`
    case 'unknown':
    default:
      return classified.rawMessage
  }
}

/**
 * Lyria turns down some lyrics. Other features' advice ("try a Flash model") is no help there.
 */
export function formatChampionSongError(err: unknown): string {
  // A thrown error carries the code itself; a failed interaction lists it under `errors`.
  const failure = err as { code?: unknown; errors?: { code?: unknown }[] } | null
  const code = failure?.code ?? failure?.errors?.[0]?.code
  const { category, rawMessage } = classifyGeminiError(err)
  if (/prohibited_content|recitation|safety|blocklist|content_blocked/i.test(`${code} ${rawMessage}`)) {
    return "Gemini wouldn't sing those lyrics. Change the words and try again."
  }
  return category === 'model_rejected'
    ? "Gemini didn't accept the song request. Try different lyrics, or upload your own song."
    : formatGeminiErrorPlainly(err)
}

/**
 * Pure retry policy for AI Verdict runs (Issue #45).
 * - On `busy`: up to 3 attempts total (retries on attempt 1 (~5s) and attempt 2 (~15s), stops on attempt 3).
 * - On `rate_limited`: 1 retry after ~20s (retries on attempt 1, stops on attempt 2).
 * - Never retries `no_credit`, `model_rejected`, `auth`, or `unknown`.
 */
export function evaluateGeminiRetryPolicy(params: {
  category: GeminiErrorCategory
  attemptNumber: number
  randomValue?: number
}): {
  shouldRetry: boolean
  delayMs: number
} {
  const rand = Math.max(0, Math.min(1, params.randomValue ?? Math.random()))

  if (params.category === 'busy') {
    if (params.attemptNumber === 1) {
      // ~5s (4000ms to 6000ms)
      return {
        shouldRetry: true,
        delayMs: Math.round(4000 + rand * 2000),
      }
    }
    if (params.attemptNumber === 2) {
      // ~15s (13000ms to 17000ms)
      return {
        shouldRetry: true,
        delayMs: Math.round(13000 + rand * 4000),
      }
    }
    return { shouldRetry: false, delayMs: 0 }
  }

  if (params.category === 'rate_limited') {
    if (params.attemptNumber === 1) {
      // ~20s (18000ms to 22000ms)
      return {
        shouldRetry: true,
        delayMs: Math.round(18000 + rand * 4000),
      }
    }
    return { shouldRetry: false, delayMs: 0 }
  }

  return { shouldRetry: false, delayMs: 0 }
}
