import 'server-only'
import Anthropic from '@anthropic-ai/sdk'
import type { StopReason } from '@anthropic-ai/sdk/resources/messages'
import type { AiJudgeTone, JudgeCapableModel } from '@/lib/competition/domain'
import type { VerdictPromptInputPart } from '@/lib/gemini/calibration'
import { CLAUDE_JUDGE_EFFORT } from './models'
import {
  buildClaudeVerdictSchema,
  selectClaudeJudgeModels,
  toClaudeContent,
  toSharedVerdictJson,
  type VideoFrame,
} from './verdict'

/** `subscription` is a `claude setup-token` token, which only Claude Code accepts. */
export function getClaudeKeyState(): 'ready' | 'missing' | 'subscription' {
  const key = process.env.ANTHROPIC_API_KEY?.trim()
  if (!key || key === 'your_anthropic_api_key_here') return 'missing'
  return key.startsWith('sk-ant-oat') ? 'subscription' : 'ready'
}

function getClaudeClient(): Anthropic {
  return new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY?.trim() })
}

export async function listClaudeJudgeModels(): Promise<JudgeCapableModel[]> {
  const models: Anthropic.ModelInfo[] = []
  // One try and a deadline, so a Claude that never answers doesn't hide Gemini's models for long.
  const options = { timeout: 15_000, maxRetries: 0 }
  for await (const model of getClaudeClient().models.list({ limit: 100 }, options)) {
    models.push(model)
  }
  return selectClaudeJudgeModels(models)
}

/** Claude answered, but stopped before giving a usable verdict. */
export class ClaudeStoppedError extends Error {
  constructor(readonly stopReason: StopReason | null) {
    super(`Claude stopped with "${stopReason}".`)
  }
}

/** Failures the SDK's own retries don't cover: a broken stream or an answer off the schema. */
function isWorthResending(err: unknown): boolean {
  if (err instanceof ClaudeStoppedError) return err.stopReason === 'schema_enforcement_failed'
  return (
    err instanceof Anthropic.APIError &&
    (err.status === undefined || err.status < 400) &&
    (err.type === 'overloaded_error' || err.type === 'api_error')
  )
}

/** Asks Claude for one AI Verdict, in the same JSON shape Gemini returns. */
export async function requestClaudeVerdict(params: {
  modelId: string
  systemInstruction: string
  inputParts: readonly VerdictPromptInputPart[]
  framesByVideo: ReadonlyMap<string, readonly VideoFrame[]>
  prawnLabels: readonly string[]
  criteriaIds: readonly string[]
  tone: AiJudgeTone
  signal: AbortSignal
}): Promise<{ outputText: string; tokensUsed: number }> {
  const client = getClaudeClient()
  const content = toClaudeContent(params.inputParts, params.framesByVideo)
  const schema = buildClaudeVerdictSchema(params.prawnLabels, params.criteriaIds, params.tone)

  for (let attempt = 1; ; attempt++) {
    try {
      const message = await client.messages
        .stream(
          {
            model: params.modelId,
            // A hard cap on thinking plus the answer; the answer itself is about 1,000 tokens.
            max_tokens: 32_000,
            system: params.systemInstruction,
            messages: [{ role: 'user', content }],
            output_config: {
              effort: CLAUDE_JUDGE_EFFORT,
              format: { type: 'json_schema', schema },
            },
          },
          { signal: params.signal }
        )
        .finalMessage()
      if (message.stop_reason !== 'end_turn') throw new ClaudeStoppedError(message.stop_reason)
      const text = message.content.map((block) => (block.type === 'text' ? block.text : '')).join('')
      return {
        outputText: toSharedVerdictJson(text),
        tokensUsed: message.usage.input_tokens + message.usage.output_tokens,
      }
    } catch (err) {
      if (attempt === 1 && !params.signal.aborted && isWorthResending(err)) continue
      throw err
    }
  }
}

/** What went wrong in plain words for the Host, plus the raw details saved on the verdict. */
export function describeClaudeError(err: unknown): {
  message: string
  rawCode: number | null
  rawStatus: string | null
  rawMessage: string
} {
  const rawMessage = err instanceof Error ? err.message : String(err)
  const result = (message: string) => ({
    message,
    rawCode: err instanceof Anthropic.APIError ? (err.status ?? null) : null,
    rawStatus:
      err instanceof Anthropic.APIError
        ? (err.errorCode ?? err.type)
        : err instanceof ClaudeStoppedError
          ? err.stopReason
          : null,
    rawMessage,
  })

  if (err instanceof ClaudeStoppedError) {
    return result(
      err.stopReason === 'refusal'
        ? 'Claude declined to judge this one. Pick another model.'
        : 'Claude did not finish its verdict. Try again or pick another model.'
    )
  }
  if (
    err instanceof Anthropic.APIUserAbortError ||
    (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError'))
  ) {
    return result('Claude took too long. Try again or pick another model.')
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return result('Could not reach Claude. Try again in a minute or pick another model.')
  }
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    return result('Claude rejected the API key. Check ANTHROPIC_API_KEY, or pick a Gemini model.')
  }
  if (err instanceof Anthropic.EnforcedSpendLimitReachedError) {
    return result('The Claude account has reached its monthly spend limit. Pick a Gemini model.')
  }
  if (err instanceof Anthropic.RateLimitError) {
    return result('Too many requests to Claude. Wait a minute and try again.')
  }
  if (err instanceof Anthropic.APIError) {
    // An empty balance arrives as a plain 400, so its wording is the only way to tell.
    if (err.status === 402 || err.type === 'billing_error' || /credit balance/i.test(rawMessage)) {
      return result(
        'The Claude account is out of credit. Add some in the Claude Console, or pick a Gemini model.'
      )
    }
    if (err.type === 'overloaded_error' || err.type === 'api_error' || (err.status ?? 0) >= 500) {
      return result('Claude is busy right now. Try again in a minute or pick another model.')
    }
    return result(`Claude did not accept the request (${err.apiMessage ?? rawMessage}). Pick another model.`)
  }
  return result(rawMessage)
}
