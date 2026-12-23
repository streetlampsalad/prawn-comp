import Anthropic from '@anthropic-ai/sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ClaudeStoppedError,
  describeClaudeError,
  getClaudeKeyState,
  listClaudeJudgeModels,
  requestClaudeVerdict,
} from './client'

vi.mock('server-only', () => ({}))

// The real SDK runs here. Only the network is replaced.
const mockFetch = vi.fn<typeof fetch>()

const answer = JSON.stringify({
  prawns: { A: { scores: { c1: 7 }, comment: 'Nice.' } },
  top_pick_label: 'A',
  overall_commentary: 'Good fun.',
})

function sse(events: { type: string; [key: string]: unknown }[]): Response {
  return new Response(
    events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''),
    { headers: { 'content-type': 'text/event-stream' } }
  )
}

function message(stopReason: string, text = answer): Response {
  return sse([
    {
      type: 'message_start',
      message: {
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-6',
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 100, output_tokens: 1 },
      },
    },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
    { type: 'content_block_stop', index: 0 },
    {
      type: 'message_delta',
      delta: { stop_reason: stopReason, stop_sequence: null },
      usage: { output_tokens: 20 },
    },
    { type: 'message_stop' },
  ])
}

function apiError(status: number, type: string, text: string, errorCode?: string): Response {
  return Response.json(
    {
      type: 'error',
      error: { type, message: text, ...(errorCode ? { details: { error_code: errorCode } } : {}) },
    },
    { status, headers: { 'x-should-retry': 'false' } }
  )
}

const ask = (signal = new AbortController().signal) =>
  requestClaudeVerdict({
    modelId: 'claude-opus-5-6',
    systemInstruction: 'Be a robot.',
    inputParts: [{ type: 'text', text: 'Judge.' }],
    framesByVideo: new Map(),
    prawnLabels: ['A'],
    criteriaIds: ['c1'],
    tone: 'family',
    signal,
  })

const failure = async () => describeClaudeError(await ask().catch((err: unknown) => err))

beforeEach(() => {
  vi.stubGlobal('fetch', mockFetch.mockReset())
  vi.stubEnv('ANTHROPIC_API_KEY', 'test-key')
  vi.stubEnv('ANTHROPIC_BASE_URL', 'https://claude.test')
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('getClaudeKeyState', () => {
  it('spots a missing key and a subscription token the API would reject', () => {
    expect(getClaudeKeyState()).toBe('ready')
    vi.stubEnv('ANTHROPIC_API_KEY', ' ')
    expect(getClaudeKeyState()).toBe('missing')
    vi.stubEnv('ANTHROPIC_API_KEY', 'your_anthropic_api_key_here')
    expect(getClaudeKeyState()).toBe('missing')
    vi.stubEnv('ANTHROPIC_API_KEY', ['sk', 'ant', 'oat01-fake'].join('-'))
    expect(getClaudeKeyState()).toBe('subscription')
  })
})

describe('listClaudeJudgeModels', () => {
  it('reads the live list', async () => {
    const yes = { supported: true }
    mockFetch.mockResolvedValue(
      Response.json({
        data: [
          {
            id: 'claude-opus-5-6',
            type: 'model',
            line: 'opus',
            lifecycle: 'active',
            created_at: '2026-11-01T00:00:00Z',
            display_name: 'Claude Opus 5.6',
            max_input_tokens: 1_000_000,
            capabilities: { image_input: yes, structured_outputs: yes, effort: { high: yes } },
          },
        ],
        has_more: false,
        first_id: 'claude-opus-5-6',
        last_id: 'claude-opus-5-6',
      })
    )
    expect(await listClaudeJudgeModels()).toMatchObject([{ displayName: 'Claude Opus 5.6' }])
  })
})

describe('requestClaudeVerdict', () => {
  it('asks once and returns the shared verdict shape', async () => {
    mockFetch.mockResolvedValue(message('end_turn'))
    const result = await ask()
    expect(result.tokensUsed).toBe(120)
    expect(JSON.parse(result.outputText).prawns).toEqual([
      { label: 'A', scores: [{ criterion_id: 'c1', value: 7 }], comment: 'Nice.' },
    ])
    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(JSON.parse(String(mockFetch.mock.calls[0][1]?.body))).toMatchObject({
      model: 'claude-opus-5-6',
      stream: true,
      system: 'Be a robot.',
      output_config: { effort: 'high', format: { type: 'json_schema' } },
    })
  })

  it('asks again once when the answer misses the schema or the stream breaks', async () => {
    mockFetch
      .mockResolvedValueOnce(message('schema_enforcement_failed'))
      .mockResolvedValueOnce(message('end_turn'))
    expect((await ask()).tokensUsed).toBe(120)

    const broken = () =>
      sse([{ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }])
    mockFetch.mockReset().mockResolvedValueOnce(broken()).mockResolvedValueOnce(message('end_turn'))
    expect((await ask()).tokensUsed).toBe(120)

    mockFetch.mockReset().mockImplementation(async () => broken())
    expect((await failure()).message).toContain('busy')
    expect(mockFetch).toHaveBeenCalledTimes(2)
  })
})

describe('describeClaudeError', () => {
  it.each([
    ['refusal', 'declined'],
    ['max_tokens', 'did not finish'],
  ])('explains a verdict that stopped with %s', async (stopReason, expected) => {
    mockFetch.mockImplementation(async () => message(stopReason))
    expect(await failure()).toMatchObject({
      message: expect.stringContaining(expected),
      rawStatus: stopReason,
    })
    expect(mockFetch).toHaveBeenCalledTimes(1)
  })

  it.each([
    [401, 'authentication_error', 'invalid x-api-key', undefined, 'rejected the API key'],
    [403, 'permission_error', 'No access', undefined, 'rejected the API key'],
    [402, 'billing_error', 'Payment needed', undefined, 'out of credit'],
    [400, 'invalid_request_error', 'Your credit balance is too low', undefined, 'out of credit'],
    [400, 'invalid_request_error', 'image too large', undefined, 'image too large'],
    [429, 'rate_limit_error', 'Slow down', undefined, 'Too many requests'],
    [429, 'rate_limit_error', 'Cap', 'enforced_spend_limit_reached', 'spend limit'],
    [529, 'overloaded_error', 'Overloaded', undefined, 'busy'],
  ])('explains HTTP %i %s', async (status, type, text, code, expected) => {
    mockFetch.mockResolvedValue(apiError(status, type, text, code))
    expect(await failure()).toMatchObject({
      message: expect.stringContaining(expected),
      rawCode: status,
      rawStatus: code ?? type,
    })
  })

  it('explains running out of time, a lost connection and anything else', () => {
    expect(describeClaudeError(new Anthropic.APIUserAbortError()).message).toContain('too long')
    expect(describeClaudeError(AbortSignal.abort().reason).message).toContain('too long')
    expect(
      describeClaudeError(new Anthropic.APIConnectionError({ message: 'x' })).message
    ).toContain('Could not reach')
    expect(describeClaudeError(new Error('Competition not found.')).message).toBe(
      'Competition not found.'
    )
    expect(describeClaudeError('odd')).toMatchObject({ message: 'odd', rawCode: null })
    expect(new ClaudeStoppedError(null).message).toContain('null')
  })
})
