import type { ModelInfo } from '@anthropic-ai/sdk/resources/models'
import type { ContentBlockParam } from '@anthropic-ai/sdk/resources/messages'
import {
  formatContextSizeLabel,
  type AiJudgeTone,
  type JudgeCapableModel,
} from '@/lib/competition/domain'
import {
  VERDICT_TEXT_DESCRIPTIONS,
  type VerdictPromptInputPart,
} from '@/lib/gemini/calibration'
import { TESTED_CLAUDE_JUDGE_MODEL } from './models'

/** One still from a Prawn's video, as base64 JPEG. Claude cannot take video. */
export interface VideoFrame {
  seconds: number
  data: string
}

const MAX_FRAMES_PER_VIDEO = 10

/** Claude takes 600 images a request. This leaves plenty for photos and Reference Prawns. */
const MAX_FRAMES_PER_VERDICT = 400

export function framesPerVideo(videoCount: number): number {
  if (videoCount <= 0) return MAX_FRAMES_PER_VIDEO
  return Math.max(1, Math.min(MAX_FRAMES_PER_VIDEO, Math.floor(MAX_FRAMES_PER_VERDICT / videoCount)))
}

/** Best first. Lines not listed here are left out of the picker. */
const JUDGE_LINES = ['opus', 'fable', 'sonnet', 'haiku']

/** The newest model of each Claude line that can do an AI Verdict. */
export function selectClaudeJudgeModels(models: readonly ModelInfo[]): JudgeCapableModel[] {
  const capable = models.filter(
    (m) =>
      m.lifecycle === 'active' &&
      m.capabilities?.image_input.supported &&
      m.capabilities.structured_outputs.supported &&
      m.capabilities.effort.high.supported
  )
  return JUDGE_LINES.flatMap((line) => {
    const newest = capable
      .filter((m) => m.line === line)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0]
    if (!newest) return []
    return [
      {
        id: newest.id,
        displayName: newest.display_name,
        description:
          newest.id === TESTED_CLAUDE_JUDGE_MODEL
            ? 'Picked as many past winners as the recommended model in testing. Looks at stills from each video.'
            : 'Not tested on past competitions. Looks at stills from each video.',
        inputTokenLimit: newest.max_input_tokens,
        contextSizeLabel: formatContextSizeLabel(newest.max_input_tokens),
      },
    ]
  })
}

/**
 * Turns the shared prompt into Claude message content. Each video part is a stand-in whose
 * `uri` is a key of `framesByVideo`, and is replaced by its labelled frames.
 */
export function toClaudeContent(
  inputParts: readonly VerdictPromptInputPart[],
  framesByVideo: ReadonlyMap<string, readonly VideoFrame[]>
): ContentBlockParam[] {
  const image = (data: string): ContentBlockParam => ({
    type: 'image',
    source: { type: 'base64', media_type: 'image/jpeg', data },
  })
  return inputParts.flatMap((part): ContentBlockParam[] => {
    if (part.type === 'text') return [{ type: 'text', text: part.text }]
    if (part.type === 'image') {
      if (!('data' in part)) throw new Error('Claude needs every photo sent with the request.')
      return [
        {
          type: 'image',
          source: {
            type: 'base64',
            media_type: part.mime_type as 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp',
            data: part.data,
          },
        },
      ]
    }
    const frames = framesByVideo.get(part.uri)
    if (!frames?.length) throw new Error('A video has no frames to show Claude.')
    return [
      {
        type: 'text',
        text: `The next ${frames.length} images are frames from one video of this Prawn, in order.`,
      },
      ...frames.flatMap((frame, i): ContentBlockParam[] => [
        {
          type: 'text',
          text: `Frame ${i + 1} of ${frames.length} (${frame.seconds.toFixed(1)} s)`,
        },
        image(frame.data),
      ]),
    ]
  })
}

/**
 * The same answer as `buildVerdictResponseSchema`, keyed by Prawn Label and Criterion rather than
 * listed. Claude's structured outputs reject `minimum`/`maximum`, and its docs warn that an array
 * whose items end in long text can stop after the first item.
 */
export function buildClaudeVerdictSchema(
  prawnLabels: readonly string[],
  criteriaIds: readonly string[],
  tone: AiJudgeTone
): Record<string, unknown> {
  const text = VERDICT_TEXT_DESCRIPTIONS[tone]
  const object = (properties: Record<string, unknown>) => ({
    type: 'object',
    additionalProperties: false,
    required: Object.keys(properties),
    properties,
  })
  const score = { type: 'integer', enum: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }
  const prawn = object({
    scores: object(Object.fromEntries(criteriaIds.map((id) => [id, score]))),
    comment: { type: 'string', description: text.comment },
  })
  return object({
    prawns: object(Object.fromEntries(prawnLabels.map((label) => [label, prawn]))),
    top_pick_label: {
      type: 'string',
      enum: prawnLabels,
      description: VERDICT_TEXT_DESCRIPTIONS.topPick,
    },
    overall_commentary: { type: 'string', description: text.overall },
  })
}

/** Rewrites Claude's keyed answer as the list both providers' verdicts are checked and saved from. */
export function toSharedVerdictJson(claudeText: string): string {
  const raw = JSON.parse(claudeText) as {
    prawns: Record<string, { scores: Record<string, number>; comment: string }>
    top_pick_label: string
    overall_commentary: string
  }
  return JSON.stringify({
    ...raw,
    prawns: Object.entries(raw.prawns).map(([label, prawn]) => ({
      label,
      scores: Object.entries(prawn.scores).map(([criterion_id, value]) => ({
        criterion_id,
        value,
      })),
      comment: prawn.comment,
    })),
  })
}
