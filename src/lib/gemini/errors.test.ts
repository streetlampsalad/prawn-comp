import { describe, expect, it } from 'vitest'
import {
  classifyGeminiError,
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
