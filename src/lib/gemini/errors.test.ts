import { describe, expect, it } from 'vitest'
import {
  classifyGeminiError,
  evaluateGeminiRetryPolicy,
  formatChampionSongError,
  formatGeminiErrorPlainly,
} from './errors'

describe('Gemini error classifier and friendly formatter (Issue #44)', () => {
  it('classifies HTTP 500/503, UNAVAILABLE, and real stored high-demand messages as busy', () => {
    const sdk503 = classifyGeminiError({
      status: 503,
      error: { status: 'UNAVAILABLE', message: 'Service unavailable' },
    })
    expect(sdk503).toEqual({
      category: 'busy',
      rawCode: 503,
      rawStatus: 'UNAVAILABLE',
      rawMessage: 'Service unavailable',
    })

    const storedHighDemand = classifyGeminiError(
      new Error(
        '500 The model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.'
      )
    )
    expect(storedHighDemand.category).toBe('busy')
    expect(storedHighDemand.rawCode).toBe(500)
    expect(formatGeminiErrorPlainly(storedHighDemand)).toBe(
      'Gemini is busy right now (not a credit issue). Try again in a minute or pick another model.'
    )
  })

  it('tells the Host when prepaid credit has run out, instead of asking them to wait', () => {
    const message =
      '{"error":{"code":402,"message":"Your prepayment credits are depleted. Please go to AI Studio.","status":"RESOURCE_EXHAUSTED"}}'
    for (const err of [Object.assign(new Error(message), { status: 402 }), message]) {
      expect(classifyGeminiError(err).category).toBe('no_credit')
      expect(formatGeminiErrorPlainly(err)).toBe(
        'The Gemini account is out of prepaid credit. Top it up in Google AI Studio, then try again.'
      )
    }
    expect(evaluateGeminiRetryPolicy({ category: 'no_credit', attemptNumber: 1 }).shouldRetry).toBe(
      false
    )
  })

  it('classifies HTTP 429 and RESOURCE_EXHAUSTED as rate_limited and never mentions credits or quota', () => {
    const sdk429 = classifyGeminiError({
      status: 429,
      error: {
        code: 429,
        status: 'RESOURCE_EXHAUSTED',
        message: 'Too many requests per minute',
      },
    })
    expect(sdk429).toEqual({
      category: 'rate_limited',
      rawCode: 429,
      rawStatus: 'RESOURCE_EXHAUSTED',
      rawMessage: 'Too many requests per minute',
    })

    const friendly = formatGeminiErrorPlainly({
      status: 429,
      message: '429 There was a problem processing your request. You will not be charged.',
    })
    expect(friendly).toBe('Too many requests. Wait a minute and try again.')
    expect(friendly.toLowerCase()).not.toContain('credit')
    expect(friendly.toLowerCase()).not.toContain('quota')
  })

  it('classifies HTTP 400/404, interaction failures, and generic Argon rejection messages as model_rejected', () => {
    const argonFailure = classifyGeminiError(
      'There was a problem processing your request. You will not be charged.'
    )
    expect(argonFailure.category).toBe('model_rejected')
    expect(formatGeminiErrorPlainly(argonFailure)).toBe(
      "This model didn't accept the request. Try a Flash model."
    )

    const interactionFailed = classifyGeminiError({
      status: 'failed',
      errors: [
        {
          code: 400,
          status: 'INVALID_ARGUMENT',
          message: 'Model does not support structured output with video.',
        },
      ],
    })
    expect(interactionFailed.category).toBe('model_rejected')
    expect(interactionFailed.rawCode).toBe(400)
    expect(interactionFailed.rawStatus).toBe('INVALID_ARGUMENT')
  })

  it('classifies HTTP 401/403 and PERMISSION_DENIED as auth and leaves unknown strings intact', () => {
    const sdk403 = classifyGeminiError({
      status: 403,
      error: {
        status: 'PERMISSION_DENIED',
        message: 'Caller does not have permission',
      },
    })
    expect(sdk403.category).toBe('auth')
    expect(sdk403.rawCode).toBe(403)
    expect(sdk403.rawStatus).toBe('PERMISSION_DENIED')
    expect(formatGeminiErrorPlainly(sdk403)).toContain('GEMINI_API_KEY')

    // Ensure loose numbers like "4032 tokens" do not falsely match 403 auth
    const unknownErr = classifyGeminiError(
      new Error('Unexpected response length 4032 bytes')
    )
    expect(unknownErr.category).toBe('unknown')
    expect(formatGeminiErrorPlainly(unknownErr)).toBe(
      'Unexpected response length 4032 bytes'
    )
  })
})

describe("formatChampionSongError (SPEC-v16)", () => {
  it('asks for different words when Lyria blocks the lyrics', () => {
    const blocked = Object.assign(new Error('400 Request blocked'), { status: 400, code: 'recitation' })
    expect(formatChampionSongError(blocked)).toContain('Change the words')
    expect(formatChampionSongError({ status: 'failed', errors: [{ message: 'safety filter' }] })).toContain(
      'Change the words'
    )
  })

  it('reads a block code from a failed interaction', () => {
    const failed = { status: 'failed', errors: [{ code: 'prohibited_content', message: 'No.' }] }
    expect(formatChampionSongError(failed)).toContain('Change the words')
  })

  it('never suggests a Flash model, and leaves other errors as they are', () => {
    expect(formatChampionSongError(new Error('404 model not found'))).toContain('upload your own')
    expect(formatChampionSongError(new Error('429 slow down'))).toBe(
      formatGeminiErrorPlainly(new Error('429 slow down'))
    )
  })
})

describe('Gemini automatic retry policy with backoff and jitter (Issue #45)', () => {
  it('retries busy errors on attempts 1 (~5s) and 2 (~15s), and stops on attempt 3', () => {
    const attempt1Min = evaluateGeminiRetryPolicy({
      category: 'busy',
      attemptNumber: 1,
      randomValue: 0,
    })
    const attempt1Max = evaluateGeminiRetryPolicy({
      category: 'busy',
      attemptNumber: 1,
      randomValue: 1,
    })
    expect(attempt1Min.shouldRetry).toBe(true)
    expect(attempt1Min.delayMs).toBeGreaterThanOrEqual(4000)
    expect(attempt1Max.delayMs).toBeLessThanOrEqual(6000)

    const attempt2Mid = evaluateGeminiRetryPolicy({
      category: 'busy',
      attemptNumber: 2,
      randomValue: 0.5,
    })
    expect(attempt2Mid.shouldRetry).toBe(true)
    expect(attempt2Mid.delayMs).toBeGreaterThanOrEqual(13000)
    expect(attempt2Mid.delayMs).toBeLessThanOrEqual(17000)

    const attempt3 = evaluateGeminiRetryPolicy({
      category: 'busy',
      attemptNumber: 3,
      randomValue: 0.5,
    })
    expect(attempt3).toEqual({ shouldRetry: false, delayMs: 0 })
  })

  it('retries rate_limited errors once (~20s) and stops on attempt 2', () => {
    const attempt1 = evaluateGeminiRetryPolicy({
      category: 'rate_limited',
      attemptNumber: 1,
      randomValue: 0.5,
    })
    expect(attempt1.shouldRetry).toBe(true)
    expect(attempt1.delayMs).toBeGreaterThanOrEqual(18000)
    expect(attempt1.delayMs).toBeLessThanOrEqual(22000)

    const attempt2 = evaluateGeminiRetryPolicy({
      category: 'rate_limited',
      attemptNumber: 2,
      randomValue: 0.5,
    })
    expect(attempt2).toEqual({ shouldRetry: false, delayMs: 0 })
  })

  it('never retries model_rejected, auth, or unknown errors', () => {
    for (const category of ['model_rejected', 'auth', 'unknown'] as const) {
      expect(
        evaluateGeminiRetryPolicy({
          category,
          attemptNumber: 1,
          randomValue: 0.5,
        })
      ).toEqual({ shouldRetry: false, delayMs: 0 })
    }
  })
})
