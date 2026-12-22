/**
 * Claude support for `backtest-ai-judge.mjs` only (ADR 0011). The app itself never calls Claude,
 * so this uses plain HTTPS rather than adding the Anthropic SDK as a dependency.
 *
 * Claude cannot take video, so each video is cut into evenly spaced frames with ffmpeg.
 */

import fs from 'node:fs'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { resolveFfmpegBinary } from './seed-reference-prawns.mjs'

export const FRAMES_PER_VIDEO = 10

// Claude shrinks anything larger to 2,576 px itself, and rejects images over 3,000 px a side
// when a request has more than 20 of them.
const MAX_LONG_EDGE = 2576

const FIT_LONG_EDGE = `scale='if(gt(iw,ih),min(iw,${MAX_LONG_EDGE}),-2)':'if(gt(iw,ih),-2,min(ih,${MAX_LONG_EDGE}))'`

function videoDurationSeconds(ffmpegBin, inputPath) {
  // ffmpeg prints the duration and then exits non-zero because no output file was given.
  const { stderr } = spawnSync(ffmpegBin, ['-i', inputPath], { encoding: 'utf8' })
  const match = String(stderr).match(/Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/)
  if (!match) throw new Error(`Could not read the duration of ${inputPath}`)
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3])
}

function jpegPart(filePath) {
  return {
    type: 'image',
    data: fs.readFileSync(filePath).toString('base64'),
    mime_type: 'image/jpeg',
  }
}

/** One Prawn's photo, resized, in the shape `buildVerdictPrompt` expects. */
export function preparePhotoForClaude(inputPath, workDir) {
  fs.mkdirSync(workDir, { recursive: true })
  const outPath = path.join(workDir, 'photo.jpg')
  if (!fs.existsSync(outPath)) {
    execFileSync(
      resolveFfmpegBinary(),
      ['-y', '-i', inputPath, '-vf', FIT_LONG_EDGE, '-q:v', '2', outPath],
      { stdio: 'ignore' }
    )
  }
  return { part: jpegPart(outPath) }
}

/**
 * One Prawn's video as frames. The prompt builder gets a stand-in video part, which
 * `toClaudeContent` swaps for the labelled frames, so both providers share one prompt.
 */
export function prepareVideoForClaude(inputPath, workDir) {
  const ffmpegBin = resolveFfmpegBinary()
  const duration = videoDurationSeconds(ffmpegBin, inputPath)
  fs.mkdirSync(workDir, { recursive: true })
  const frameName = (i) => `frame-${String(i + 1).padStart(2, '0')}.jpg`
  if (!fs.existsSync(path.join(workDir, frameName(FRAMES_PER_VIDEO - 1)))) {
    execFileSync(
      ffmpegBin,
      [
        '-y',
        '-i',
        inputPath,
        '-vf',
        `fps=${FRAMES_PER_VIDEO}/${duration},${FIT_LONG_EDGE}`,
        '-frames:v',
        String(FRAMES_PER_VIDEO),
        '-q:v',
        '2',
        path.join(workDir, 'frame-%02d.jpg'),
      ],
      { stdio: 'ignore' }
    )
  }
  const frames = Array.from({ length: FRAMES_PER_VIDEO }, (_, i) => ({
    seconds: (i * duration) / FRAMES_PER_VIDEO,
    path: path.join(workDir, frameName(i)),
  }))
    .filter((f) => fs.existsSync(f.path))
    .map((f) => ({ seconds: f.seconds, part: jpegPart(f.path) }))
  if (frames.length < FRAMES_PER_VIDEO - 1) {
    throw new Error(`Only got ${frames.length} frames from ${inputPath}`)
  }
  return { part: { type: 'video', uri: inputPath, mime_type: 'video/mp4', frames } }
}

/** Converts the shared prompt parts into Claude message content. */
function toClaudeContent(inputParts) {
  const image = (part) => ({
    type: 'image',
    source: { type: 'base64', media_type: part.mime_type, data: part.data },
  })
  return inputParts.flatMap((part) => {
    if (part.type === 'text') return [{ type: 'text', text: part.text }]
    if (part.type === 'image') return [image(part)]
    return [
      {
        type: 'text',
        text: `The next ${part.frames.length} images are frames from one video of this Prawn, in order.`,
      },
      ...part.frames.flatMap((frame, i) => [
        {
          type: 'text',
          text: `Frame ${i + 1} of ${part.frames.length} (${frame.seconds.toFixed(1)} s)`,
        },
        image(frame.part),
      ]),
    ]
  })
}

/**
 * The same answer as `buildVerdictResponseSchema`, keyed by Prawn Label and Criterion rather than
 * listed. Claude's structured outputs reject `minimum`/`maximum`, and its docs warn that an array
 * whose items end in long text can stop after the first item.
 */
function buildClaudeSchema(prawnLabels, criteriaIds) {
  const object = (properties) => ({
    type: 'object',
    additionalProperties: false,
    required: Object.keys(properties),
    properties,
  })
  const score = { type: 'integer', enum: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }
  const prawn = object({
    scores: object(Object.fromEntries(criteriaIds.map((id) => [id, score]))),
    comment: {
      type: 'string',
      description: 'Short, cheeky, kind 1-to-2 sentence comment for this Prawn.',
    },
  })
  return object({
    prawns: object(Object.fromEntries(prawnLabels.map((label) => [label, prawn]))),
    top_pick_label: {
      type: 'string',
      enum: prawnLabels,
      description:
        'The Prawn Label with the highest weighted AI Judge Total (or your favourite among the tied-highest Prawns).',
    },
    overall_commentary: {
      type: 'string',
      description:
        'A short, cheeky, family-friendly overall verdict of about 3 sentences to read out to the family.',
    },
  })
}

function toSharedVerdictJson(claudeText) {
  const raw = JSON.parse(claudeText)
  return JSON.stringify({
    ...raw,
    prawns: Object.entries(raw.prawns).map(([label, p]) => ({
      label,
      scores: Object.entries(p.scores).map(([criterion_id, value]) => ({
        criterion_id,
        value,
      })),
      comment: p.comment,
    })),
  })
}

/** Reads the server-sent events of one streamed message. */
async function readClaudeStream(body) {
  const decoder = new TextDecoder()
  let buffer = ''
  let text = ''
  let stopReason = null
  const usage = {}
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) {
      if (!line.startsWith('data:')) continue
      const event = JSON.parse(line.slice(5))
      if (event.type === 'error') {
        throw new Error(`Claude stream error: ${event.error?.type}: ${event.error?.message}`)
      }
      if (event.type === 'message_start') Object.assign(usage, event.message.usage)
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        text += event.delta.text
      }
      if (event.type === 'message_delta') {
        stopReason = event.delta.stop_reason ?? stopReason
        Object.assign(usage, event.usage)
      }
    }
  }
  return { text, stopReason, usage }
}

const RETRYABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504, 529])

export async function runSingleClaudeVerdict({
  apiKey,
  modelId,
  systemInstruction,
  inputParts,
  prawnLabels,
  criteriaIds,
  effort,
}) {
  const body = JSON.stringify({
    model: modelId,
    // A hard cap on thinking plus the answer; the answer itself is about 1,000 tokens.
    max_tokens: 32000,
    stream: true,
    system: systemInstruction,
    messages: [{ role: 'user', content: toClaudeContent(inputParts) }],
    output_config: {
      ...(effort === 'default' ? {} : { effort }),
      format: {
        type: 'json_schema',
        schema: buildClaudeSchema(prawnLabels, criteriaIds),
      },
    },
  })

  for (let attempt = 1; ; attempt++) {
    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2026-10-21',
      },
      body,
    })
    if (!resp.ok) {
      const detail = (await resp.text()).slice(0, 500)
      if (attempt < 4 && RETRYABLE_STATUSES.has(resp.status)) {
        const waitMs = Math.max(
          Number(resp.headers.get('retry-after') ?? 0) * 1000,
          attempt * 15000
        )
        console.log(`      [retry] Claude HTTP ${resp.status}, waiting ${waitMs}ms...`)
        await new Promise((r) => setTimeout(r, waitMs))
        continue
      }
      throw new Error(`Claude HTTP ${resp.status}: ${detail}`)
    }
    const { text, stopReason, usage } = await readClaudeStream(resp.body)
    const tokens = {
      inputTokens: usage.input_tokens ?? 0,
      outputTokens: usage.output_tokens ?? 0,
    }
    if (stopReason !== 'end_turn') {
      // Still billed, so hand the usage back with the failure.
      throw Object.assign(new Error(`Claude stopped with "${stopReason}".`), { tokens })
    }
    return { outputText: toSharedVerdictJson(text), ...tokens }
  }
}
