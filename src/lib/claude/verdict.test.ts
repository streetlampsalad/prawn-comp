import { describe, expect, it } from 'vitest'
import type { ModelInfo } from '@anthropic-ai/sdk/resources/models'
import { parseAndValidateAiVerdict } from '@/lib/competition/domain'
import { buildVerdictPrompt, buildVerdictResponseSchema } from '@/lib/gemini/calibration'
import { isClaudeModel, usageUrlFor } from './models'
import {
  buildClaudeVerdictSchema,
  framesPerVideo,
  selectClaudeJudgeModels,
  toClaudeContent,
  toSharedVerdictJson,
} from './verdict'

const yes = { supported: true }
const model = (id: string, line: string, created_at: string, changes: object = {}) =>
  ({
    id,
    line,
    created_at,
    display_name: id,
    lifecycle: 'active',
    max_input_tokens: 1_000_000,
    capabilities: { image_input: yes, structured_outputs: yes, effort: { high: yes } },
    ...changes,
  }) as unknown as ModelInfo

describe('isClaudeModel', () => {
  it('tells the two providers apart', () => {
    expect(isClaudeModel(' claude-opus-5-6 ')).toBe(true)
    expect(isClaudeModel('gemini-4-neon')).toBe(false)
    expect(isClaudeModel(null)).toBe(false)
  })

  it('sends the Host to the right billing page', () => {
    expect(usageUrlFor('claude-opus-5-6')).toContain('claude.com')
    expect(usageUrlFor(undefined)).toContain('google.com')
  })
})

describe('selectClaudeJudgeModels', () => {
  it('offers the newest usable model of each line, Opus first', () => {
    const picked = selectClaudeJudgeModels([
      model('claude-sonnet-5-6', 'sonnet', '2026-11-01'),
      model('claude-opus-5-5', 'opus', '2026-08-01'),
      model('claude-opus-5-6', 'opus', '2026-11-01'),
      model('claude-opus-6', 'opus', '2026-12-01', { lifecycle: 'deprecated' }),
      model('claude-haiku-4-5', 'haiku', '2025-10-01', {
        capabilities: {
          image_input: yes,
          structured_outputs: yes,
          effort: { high: { supported: false } },
        },
      }),
      model('claude-mystery-1', 'mystery', '2026-12-01'),
      model('claude-fable-5-2', 'fable', '2026-11-01', { capabilities: null }),
    ])
    expect(picked.map((m) => m.id)).toEqual(['claude-opus-5-6', 'claude-sonnet-5-6'])
    expect(picked[0].description).toContain('past winners')
    expect(picked[1].description).toContain('Not tested')
  })
})

describe('framesPerVideo', () => {
  it('uses ten frames until there are too many videos for one request', () => {
    expect(framesPerVideo(0)).toBe(10)
    expect(framesPerVideo(40)).toBe(10)
    expect(framesPerVideo(80)).toBe(5)
    expect(framesPerVideo(5000)).toBe(1)
  })
})

describe('toClaudeContent', () => {
  const { inputParts } = buildVerdictPrompt({
    rules: 'No forks.',
    criteria: [{ id: 'c1', name: 'Clean', weight: 1 }],
    prawns: [
      { label: 'A', media: [{ part: { type: 'image', data: 'PHOTO', mime_type: 'image/png' } }] },
      {
        label: 'B',
        media: [{ caption: 'wow', part: { type: 'video', uri: 'm1', mime_type: 'video/mp4' } }],
      },
    ],
  })

  it('keeps the shared prompt and swaps the video for labelled frames in order', () => {
    const content = toClaudeContent(
      inputParts,
      new Map([
        [
          'm1',
          [
            { seconds: 0.5, data: 'F1' },
            { seconds: 1.5, data: 'F2' },
          ],
        ],
      ])
    )
    const flat = content.map((block) => {
      if (block.type === 'text') return block.text
      if (block.type === 'image' && block.source.type === 'base64') {
        return `<${block.source.media_type} ${block.source.data}>`
      }
      return '?'
    })
    const start = flat.findIndex((text) => text.includes('PRAWN A ---'))
    expect(flat.slice(start, start + 9)).toEqual([
      '\n--- PRAWN A ---',
      '<image/png PHOTO>',
      '\n--- PRAWN B ---',
      'Prawn B media #1 caption: "wow"',
      'The next 2 images are frames from one video of this Prawn, in order.',
      'Frame 1 of 2 (0.5 s)',
      '<image/jpeg F1>',
      'Frame 2 of 2 (1.5 s)',
      '<image/jpeg F2>',
    ])
    expect(flat[0]).toContain('No forks.')
  })

  it('refuses to judge a video or photo it cannot show', () => {
    expect(() => toClaudeContent(inputParts, new Map())).toThrow('no frames')
    expect(() =>
      toClaudeContent([{ type: 'image', uri: 'gemini://x', mime_type: 'image/jpeg' }], new Map())
    ).toThrow('photo')
  })
})

describe('the Claude answer', () => {
  it('asks for every Prawn and Criterion without number ranges, which Claude rejects', () => {
    const schema = JSON.stringify(buildClaudeVerdictSchema(['A', 'B'], ['c1', 'c2'], 'family'))
    expect(schema).toContain('"required":["A","B"]')
    expect(schema).toContain('"required":["c1","c2"]')
    expect(schema).not.toMatch(/minimum|maximum/)
  })

  it('describes the comments the same way as the Gemini schema in both tones', () => {
    for (const tone of ['family', 'adult'] as const) {
      const claude = JSON.stringify(buildClaudeVerdictSchema(['A'], ['c1'], tone))
      const gemini = JSON.stringify(buildVerdictResponseSchema(['A'], ['c1'], tone))
      const descriptions = [...claude.matchAll(/"description":"([^"]+)"/g)].map((m) => m[1])
      expect(descriptions).toHaveLength(3)
      for (const description of descriptions) expect(gemini).toContain(description)
    }
  })

  it('passes the same checks as a Gemini verdict', () => {
    const verdict = parseAndValidateAiVerdict({
      rawJson: toSharedVerdictJson(
        JSON.stringify({
          prawns: {
            A: { scores: { c1: 9 }, comment: 'Lovely.' },
            B: { scores: { c1: 3 }, comment: 'Oh dear.' },
          },
          top_pick_label: 'A',
          overall_commentary: 'What a night.',
        })
      ),
      prawns: [
        { id: 'p1', label: 'A' },
        { id: 'p2', label: 'B' },
      ],
      criteria: [{ id: 'c1', name: 'Clean', weight: 1 }],
    })
    expect(verdict).toMatchObject({
      ok: true,
      topPickPrawnId: 'p1',
      scores: [
        { prawn_id: 'p1', criterion_id: 'c1', value: 9 },
        { prawn_id: 'p2', criterion_id: 'c1', value: 3 },
      ],
    })
  })
})
