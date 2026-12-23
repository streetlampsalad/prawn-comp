#!/usr/bin/env node
/**
 * Local AI Judge Backtest Script (Issue #54).
 *
 * Replays historical competitions (2020–2025) through the AI Judge using the Starter Set Rules
 * and Criteria, comparing the uncalibrated ("old") prompt against the calibrated ("new") prompt
 * with leave-one-year-out Reference Prawns and the Judging Guide.
 *
 * Writes NOTHING to Supabase. Keep the default model, thinking level and video resolution in step
 * with `GEMINI_MODELS.judgeDefault` and `JUDGE_REQUEST_SETTINGS` in src/lib/gemini/models.ts
 * (this script is plain Node and cannot import them).
 *
 * Usage:
 *   node scripts/backtest-ai-judge.mjs [options] [year-folder...]
 *
 * Options:
 *   --mode <old|new|both>       Prompt mode to run (default: both)
 *   --model <id[,id...]>        Models to run, Gemini or Claude (default: gemini-4-neon)
 *   --thinking <level>          Thinking level, or "default" to leave it out (default: high)
 *   --video-resolution <level>  Gemini video resolution, or "default" (default: high)
 *   --repeats <n>               Runs per model, mode and year (default: 1)
 *   --concurrency <n>           Verdicts to run at the same time (default: 4)
 *   --max-cost <usd>            Start no new verdicts once this much is spent (default: 5)
 *   --out <path>                Markdown report path; a .json copy is saved beside it
 *                               (default: .scratch/backtest-report.md)
 *   --help                      Show usage information
 *
 * Claude models (ADR 0011) need ffmpeg, because Claude cannot take video and gets frames, plus
 * ANTHROPIC_API_KEY or CLAUDE_CODE_OAUTH_TOKEN. The second runs through the Claude Code CLI on a
 * Claude subscription, so its cost is what the API would have charged, not a bill.
 * A verdict that fails is recorded and the rest carry on.
 */

import fs from 'node:fs'
import path from 'node:path'
import { GoogleGenAI } from '@google/genai'
import { createServer } from 'vite'
import { parseScoresFile, BUCKET_NAME } from './seed-reference-prawns.mjs'
import {
  FRAMES_PER_VIDEO,
  preparePhotoForClaude,
  prepareVideoForClaude,
  runSingleClaudeVerdict,
} from './backtest-claude.mjs'

/** USD per million tokens [input, output]; thinking is billed as output. */
const PRICES = {
  'gemini-helium': [1.5, 7.5],
  'gemini-4-neon': [3, 15],
  'gemini-4-carbon': [4, 20],
  'claude-opus-5-6': [4, 20],
}

const isClaude = (modelId) => modelId.startsWith('claude-')

/** Ignores cached-input discounts, so it can only overstate the cost. */
function costUsd(modelId, tokens) {
  const [input, output] = PRICES[modelId] ?? [4, 20]
  return (
    ((tokens.inputTokens ?? 0) * input + (tokens.outputTokens ?? 0) * output) / 1e6
  )
}

/** Guide text that gives a year's result away even without its labels, so it goes for every year. */
const GUIDE_GIVEAWAYS = [
  / Five of the six historical winners [^.]*\./,
  / \(see unanimous winners [^)]*\)/,
  / rather than shredded \(unlike 2020-F\)/,
  / If the back was butterflied [^.]*\./,
]

/**
 * The Judging Guide describes good and bad Prawns from every year ("2022-B won with the tail
 * removed"). A model that notices which year has no Reference Prawns could read the answers
 * there, so the tested year's labels go, along with any fault that only that year showed.
 */
function hideYearInGuide(guide, year) {
  const label = `${year}-[A-Z]`
  let hidden = guide
  for (const giveaway of GUIDE_GIVEAWAYS) {
    if (!giveaway.test(hidden)) throw new Error(`The Judging Guide no longer has ${giveaway}.`)
    hidden = hidden.replace(giveaway, '')
  }
  hidden = hidden
    // "deep jagged gouges along the back or belly (2023-A, 2023-B),"
    .replace(new RegExp(`,(?: or)? [^,.()]*\\(${label}(?:, ${label})*\\)`, 'g'), '')
    // "unlike 2022-D with shell casing still attached, 2025-D with..."
    .replace(new RegExp(`${label}(?: with [^,)]*)?, (?:or )?`, 'g'), '')
    .replace(new RegExp(`,? (?:and |or )?${label}(?: with [^,)]*)?(?=[,)])`, 'g'), '')
    // "like 2024-C or 2025-B"
    .replace(new RegExp(`${label} or `, 'g'), '')
  if (hidden.replace('2020–2025', '').includes(String(year))) {
    throw new Error(`The Judging Guide still mentions ${year}.`)
  }
  return hidden
}

const mean = (values) => values.reduce((acc, v) => acc + v, 0) / values.length

function loadEnvFileIfPresent(envPath) {
  if (!fs.existsSync(envPath)) return
  const content = fs.readFileSync(envPath, 'utf8')
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const eqIdx = line.indexOf('=')
    if (eqIdx <= 0) continue
    const key = line.slice(0, eqIdx).trim()
    let val = line.slice(eqIdx + 1).trim()
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1)
    }
    if (!process.env[key]) {
      process.env[key] = val
    }
  }
}

function printHelp() {
  console.log(`Usage:
  node scripts/backtest-ai-judge.mjs [options] [year-folder...]

Options:
  --mode <old|new|both>       Prompt mode to run (default: both)
  --model <id[,id...]>        Models to run, Gemini or Claude (default: gemini-4-neon)
  --thinking <level>          Thinking level, or "default" to leave it out (default: high)
  --video-resolution <level>  Gemini video resolution, or "default" (default: high)
  --repeats <n>               Runs per model, mode and year (default: 1)
  --concurrency <n>           Verdicts to run at the same time (default: 4)
  --max-cost <usd>            Start no new verdicts once this much is spent (default: 5)
  --out <path>                Markdown report path; a .json copy is saved beside it
  --help                      Show this help message
`)
}

function findPrawnMedia(folder, scores) {
  const entries = fs.readdirSync(folder)
  return scores.map((score) => {
    const mediaFile = entries.find((name) => {
      const ext = path.extname(name).toLowerCase()
      const base = path.basename(name, path.extname(name)).toUpperCase()
      return (
        base === score.label &&
        ['.jpg', '.jpeg', '.png', '.webp', '.mp4', '.mov'].includes(ext)
      )
    })
    if (!mediaFile) {
      throw new Error(`Missing media file for Prawn ${score.label} in ${folder}`)
    }
    const isVideo = ['.mp4', '.mov'].includes(path.extname(mediaFile).toLowerCase())
    return { label: score.label, fullPath: path.join(folder, mediaFile), isVideo }
  })
}

async function uploadYearMediaToGemini(ai, year, prawnMedia, videoResolution, uploadedFileNames) {
  return Promise.all(
    prawnMedia.map(async ({ label, fullPath, isVideo }) => {
      const mimeType = isVideo ? 'video/mp4' : 'image/jpeg'
      const uploaded = await ai.files.upload({
        file: new Blob([fs.readFileSync(fullPath)], { type: mimeType }),
        config: { mimeType, displayName: `backtest-${year}-prawn-${label}` },
      })
      if (uploaded.name) uploadedFileNames.push(uploaded.name)

      let fileUri = uploaded.uri ?? ''
      let fileState = String(uploaded.state ?? 'ACTIVE')
      for (let i = 0; uploaded.name && fileState === 'PROCESSING' && i < 30; i++) {
        await new Promise((r) => setTimeout(r, 2000))
        const info = await ai.files.get({ name: uploaded.name })
        fileState = String(info.state ?? 'ACTIVE')
        if (info.uri) fileUri = info.uri
      }
      if (fileState !== 'ACTIVE') {
        throw new Error(`Gemini could not process the media for ${year} Prawn ${label}`)
      }

      const part = isVideo
        ? {
            type: 'video',
            uri: fileUri,
            mime_type: mimeType,
            ...(videoResolution === 'default' ? {} : { resolution: videoResolution }),
          }
        : { type: 'image', uri: fileUri, mime_type: mimeType }
      return { label, media: [{ caption: null, part }] }
    })
  )
}

function prepareYearMediaForClaude(year, prawnMedia) {
  return prawnMedia.map(({ label, fullPath, isVideo }) => {
    const workDir = path.resolve(process.cwd(), '.scratch', 'backtest-frames', `${year}-${label}`)
    const prepare = isVideo ? prepareVideoForClaude : preparePhotoForClaude
    return { label, media: [{ caption: null, ...prepare(fullPath, workDir) }] }
  })
}

async function runSingleGeminiVerdict({
  ai,
  modelId,
  systemInstruction,
  inputParts,
  schema,
  thinking,
  classifyGeminiError,
  evaluateGeminiRetryPolicy,
}) {
  const baseRequest = {
    model: modelId,
    system_instruction: systemInstruction,
    input: inputParts,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema,
    },
    ...(thinking === 'default'
      ? {}
      : { generation_config: { thinking_level: thinking } }),
    background: true,
  }

  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      let interaction = await ai.interactions.create(baseRequest)
      while (
        interaction.id &&
        (interaction.status === 'in_progress' || interaction.status === 'queued')
      ) {
        await new Promise((r) => setTimeout(r, 2000))
        interaction = await ai.interactions.get(interaction.id)
      }

      if (interaction.status === 'completed') {
        return {
          outputText: interaction.output_text ?? '',
          inputTokens: interaction.usage?.total_input_tokens ?? 0,
          outputTokens:
            (interaction.usage?.total_output_tokens ?? 0) +
            (interaction.usage?.total_thought_tokens ?? 0),
        }
      }

      const classified = classifyGeminiError(interaction)
      const retry = evaluateGeminiRetryPolicy({
        category: classified.category,
        attemptNumber: attempt,
      })
      if (retry.shouldRetry) {
        console.log(
          `      [retry] Gemini status=${interaction.status} (${classified.category}), waiting ${retry.delayMs}ms...`
        )
        await new Promise((r) => setTimeout(r, retry.delayMs))
        continue
      }
      throw new Error(
        interaction.errors?.[0]?.message ??
          `Interaction ended with status ${interaction.status}`
      )
    } catch (err) {
      const classified = classifyGeminiError(err)
      const retry = evaluateGeminiRetryPolicy({
        category: classified.category,
        attemptNumber: attempt,
      })
      if (retry.shouldRetry) {
        console.log(
          `      [retry] Gemini error (${classified.category}: ${classified.rawMessage}), waiting ${retry.delayMs}ms...`
        )
        await new Promise((r) => setTimeout(r, retry.delayMs))
        continue
      }
      throw err
    }
  }
  throw new Error('Exhausted retry attempts.')
}

async function loadReferenceImageCache(supabaseUrl, allDerivedReferences) {
  const cache = new Map()
  await Promise.all(
    allDerivedReferences.map(async (ref) => {
      if (supabaseUrl) {
        const publicUrl = `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/public/${BUCKET_NAME}/${ref.imageFilename}`
        try {
          const resp = await fetch(publicUrl)
          if (resp.ok) {
            const buf = Buffer.from(await resp.arrayBuffer())
            if (buf.byteLength > 0) {
              cache.set(ref.imageFilename, {
                type: 'image',
                data: buf.toString('base64'),
                mime_type: 'image/jpeg',
              })
              return
            }
          }
        } catch {
          // Fall back to local preview if bucket fetch fails
        }
      }

      const localFallback = path.resolve(
        process.cwd(),
        '.scratch',
        'reference-prawns-preview',
        'selected',
        ref.imageFilename
      )
      if (fs.existsSync(localFallback)) {
        const buf = fs.readFileSync(localFallback)
        cache.set(ref.imageFilename, {
          type: 'image',
          data: buf.toString('base64'),
          mime_type: 'image/jpeg',
        })
      }
    })
  )
  return cache
}

async function main() {
  loadEnvFileIfPresent(path.resolve(process.cwd(), '.env.local'))
  loadEnvFileIfPresent(path.resolve(process.cwd(), '.env'))

  const args = process.argv.slice(2)
  let mode = 'both'
  let modelIds = ['gemini-4-neon']
  let thinking = 'high'
  let videoResolution = 'high'
  let repeats = 1
  let concurrency = 4
  let maxCost = 5
  let outPath = path.resolve(process.cwd(), '.scratch', 'backtest-report.md')
  const folders = []

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--help' || arg === '-h') {
      printHelp()
      return
    }
    if (arg === '--mode') {
      mode = (args[++i] ?? 'both').toLowerCase()
      if (!['old', 'new', 'both'].includes(mode)) {
        throw new Error(`Invalid --mode "${mode}". Expected old, new, or both.`)
      }
      continue
    }
    if (arg === '--model') {
      modelIds = (args[++i] ?? '')
        .split(',')
        .map((id) => id.replace(/^models\//i, '').trim())
        .filter(Boolean)
      if (modelIds.length === 0) throw new Error('--model needs at least one model ID.')
      continue
    }
    if (arg === '--thinking') {
      thinking = args[++i] ?? 'high'
      continue
    }
    if (arg === '--video-resolution') {
      videoResolution = args[++i] ?? 'high'
      continue
    }
    if (arg === '--repeats' || arg === '--concurrency' || arg === '--max-cost') {
      const value = Number(args[++i])
      if (!(value > 0)) throw new Error(`${arg} needs a number above 0.`)
      if (arg === '--repeats') repeats = value
      else if (arg === '--concurrency') concurrency = value
      else maxCost = value
      continue
    }
    if (arg === '--out') {
      outPath = path.resolve(process.cwd(), args[++i])
      continue
    }
    folders.push(path.resolve(process.cwd(), arg))
  }

  if (folders.length === 0) {
    for (const yr of [2020, 2021, 2022, 2023, 2024, 2025]) {
      const candidate = path.join('C:\\Users\\Jack\\Downloads', String(yr))
      if (fs.existsSync(candidate)) {
        folders.push(candidate)
      }
    }
  }

  if (folders.length === 0) {
    printHelp()
    throw new Error('No year folders found to backtest.')
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim()
  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    throw new Error('Missing GEMINI_API_KEY in .env.local or environment.')
  }
  const anthropicKey = (
    process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_CODE_OAUTH_TOKEN
  )?.trim()
  if (modelIds.some(isClaude) && !anthropicKey) {
    throw new Error('Missing ANTHROPIC_API_KEY or CLAUDE_CODE_OAUTH_TOKEN in .env.local or environment.')
  }

  const ai = new GoogleGenAI({ vertexai: false, apiKey })

  // Load pure domain and calibration modules via Vite SSR loader so @/ aliases work seamlessly
  const vite = await createServer({
    configFile: path.resolve(process.cwd(), 'vitest.config.ts'),
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  })

  try {
    const domainMod = await vite.ssrLoadModule('/src/lib/competition/domain.ts')
    const calibrationMod = await vite.ssrLoadModule(
      '/src/lib/gemini/calibration.ts'
    )
    const errorsMod = await vite.ssrLoadModule('/src/lib/gemini/errors.ts')

    const { STARTER_SET, parseAndValidateAiVerdict } = domainMod
    const {
      JUDGING_GUIDE,
      buildVerdictPrompt,
      buildVerdictResponseSchema,
      calculateScoreSpread,
      calculateSpearmanRankCorrelation,
      deriveReferencePrawns,
    } = calibrationMod
    const { classifyGeminiError, evaluateGeminiRetryPolicy } = errorsMod

    const criteria = STARTER_SET.criteria.map((c, idx) => ({
      id: `crit-${idx + 1}`,
      name: c.name,
      description: c.description,
      weight: c.weight,
    }))
    const criteriaIds = criteria.map((c) => c.id)

    const allDerivedRefs = deriveReferencePrawns()
    const imageCache = await loadReferenceImageCache(
      process.env.NEXT_PUBLIC_SUPABASE_URL?.trim(),
      allDerivedRefs
    )
    console.log(
      `Loaded ${imageCache.size}/${allDerivedRefs.length} Reference Prawn images from bucket.`
    )

    const modesToRun = mode === 'both' ? ['old', 'new'] : [mode]
    const uploadedFileNames = []
    const results = []
    let spent = 0

    async function runJob({ yearData, runMode, modelId, repeat }) {
      const { year, scores, humanOrderByPoints } = yearData
      const humanWinnerLabel = humanOrderByPoints[0].label
      const prawnEntities = scores.map((s) => ({
        id: `prawn-${year}-${s.label}`,
        label: s.label,
      }))
      const prawnLabels = scores.map((s) => s.label)
      const base = { year, mode: runMode, modelId, repeat, humanWinnerLabel }
      const tag = `${year} ${runMode} ${modelId} #${repeat}`
      const startedAt = Date.now()

      if (spent >= maxCost) {
        console.log(`  ${tag}: SKIPPED, the --max-cost of $${maxCost} is spent`)
        results.push({ ...base, error: 'Skipped: --max-cost reached', skipped: true })
        return
      }

      try {
        const leaveOneOutRefs =
          runMode === 'new'
            ? deriveReferencePrawns({ excludeYear: year }).map((ref) => ({
                ...ref,
                imagePart: imageCache.get(ref.imageFilename) ?? null,
              }))
            : undefined
        if (leaveOneOutRefs?.some((r) => r.year === year)) {
          throw new Error(
            `Leave-one-year-out violation: Reference Prawns for year ${year} were present!`
          )
        }

        const { systemInstruction, inputParts } = buildVerdictPrompt({
          rules: STARTER_SET.rules,
          criteria,
          prawns: isClaude(modelId)
            ? yearData.claudePrawns
            : yearData.geminiPrawns,
          judgingGuide: runMode === 'new' ? hideYearInGuide(JUDGING_GUIDE, year) : undefined,
          referencePrawns: leaveOneOutRefs,
        })

        const output = isClaude(modelId)
          ? await runSingleClaudeVerdict({
              apiKey: anthropicKey,
              modelId,
              systemInstruction,
              inputParts,
              prawnLabels,
              criteriaIds,
              effort: thinking,
            })
          : await runSingleGeminiVerdict({
              ai,
              modelId,
              systemInstruction,
              inputParts,
              schema: buildVerdictResponseSchema(prawnLabels, criteriaIds),
              thinking,
              classifyGeminiError,
              evaluateGeminiRetryPolicy,
            })

        const cost = costUsd(modelId, output)
        spent += cost
        const usage = {
          inputTokens: output.inputTokens,
          outputTokens: output.outputTokens,
          cost,
          seconds: Math.round((Date.now() - startedAt) / 1000),
        }

        const parsed = parseAndValidateAiVerdict({
          rawJson: output.outputText,
          prawns: prawnEntities,
          criteria,
        })
        if (!parsed.ok) {
          console.log(`  ${tag}: INVALID: ${parsed.error}`)
          results.push({ ...base, ...usage, error: `Invalid verdict: ${parsed.error}` })
          return
        }

        const labelOf = (id) => prawnEntities.find((p) => p.id === id)?.label ?? '?'
        const aiTotal = (label) =>
          parsed.judgeTotalsByPrawnId[`prawn-${year}-${label}`] ?? 0
        const aiTotalsVec = scores.map((s) => aiTotal(s.label))
        const aiWinnerLabel = labelOf(parsed.topPickPrawnId)
        const result = {
          ...base,
          ...usage,
          aiWinnerLabel,
          winnerMatch: aiWinnerLabel === humanWinnerLabel,
          spearmanRho: calculateSpearmanRankCorrelation(
            scores.map((s) => s.points),
            aiTotalsVec
          ),
          totalSpread: calculateScoreSpread(aiTotalsVec),
          criterionSpread: calculateScoreSpread(parsed.scores.map((s) => s.value)),
          humanOrderStr: humanOrderByPoints
            .map((s) => `${s.label}(${s.points})`)
            .join(' > '),
          aiOrderStr: prawnLabels
            .map((label) => ({ label, total: aiTotal(label) }))
            .sort((a, b) => b.total - a.total)
            .map((s) => `${s.label}(${s.total})`)
            .join(' > '),
          overallCommentary: parsed.overallCommentary,
          commentsByLabel: Object.fromEntries(
            parsed.comments.map((c) => [labelOf(c.prawn_id), c.comment])
          ),
        }
        results.push(result)
        console.log(
          `  ${tag}: ${aiWinnerLabel} vs ${humanWinnerLabel} [${result.winnerMatch ? 'MATCH' : 'MISS'}] rho ${result.spearmanRho.toFixed(3)} | SD ${result.totalSpread.stdDev} | ${usage.seconds}s | $${cost.toFixed(3)}`
        )
      } catch (err) {
        const cost = err.tokens ? costUsd(modelId, err.tokens) : 0
        spent += cost
        const message = err instanceof Error ? err.message : String(err)
        console.log(`  ${tag}: FAILED: ${message}`)
        results.push({ ...base, cost, error: message })
      }
    }

    try {
      console.log(`Preparing media for ${folders.length} years...`)
      const years = await Promise.all(
        folders.map(async (folder) => {
          const year = Number(path.basename(folder))
          const scores = parseScoresFile(
            fs.readFileSync(path.join(folder, 'scores.txt'), 'utf8')
          )
          const prawnMedia = findPrawnMedia(folder, scores)
          return {
            year,
            scores,
            humanOrderByPoints: [...scores].sort((a, b) => b.points - a.points),
            geminiPrawns: modelIds.every(isClaude)
              ? []
              : await uploadYearMediaToGemini(
                  ai,
                  year,
                  prawnMedia,
                  videoResolution,
                  uploadedFileNames
                ),
            claudePrawns: modelIds.some(isClaude)
              ? prepareYearMediaForClaude(year, prawnMedia)
              : [],
          }
        })
      )

      const queue = []
      for (let repeat = 1; repeat <= repeats; repeat++) {
        for (const modelId of modelIds) {
          for (const runMode of modesToRun) {
            for (const yearData of years) {
              queue.push({ yearData, runMode, modelId, repeat })
            }
          }
        }
      }
      console.log(`Running ${queue.length} verdicts, ${concurrency} at a time...`)
      await Promise.all(
        Array.from({ length: concurrency }, async () => {
          for (let job = queue.shift(); job; job = queue.shift()) await runJob(job)
        })
      )
    } finally {
      await Promise.all(
        uploadedFileNames.map((name) => ai.files.delete({ name }).catch(() => undefined))
      )
    }

    results.sort(
      (a, b) =>
        modelIds.indexOf(a.modelId) - modelIds.indexOf(b.modelId) ||
        a.mode.localeCompare(b.mode) ||
        a.year - b.year ||
        a.repeat - b.repeat
    )

    // Build console summary and markdown report
    const mdLines = [
      `# AI Judge Calibration Backtest Report`,
      ``,
      `- **Models:** ${modelIds.map((id) => `\`${id}\``).join(', ')}`,
      `- **Mode:** \`${mode}\` | **Repeats:** ${repeats}`,
      `- **Thinking:** \`${thinking}\` | **Gemini video resolution:** \`${videoResolution}\``,
      `- **Claude media:** ${FRAMES_PER_VIDEO} frames per video, photos resized`,
      `- **Criteria:** Starter Set (4 Criteria × 1–10 = max 40 Judge Total per Prawn)`,
      `- **Leave-One-Year-Out:** In \`new\` mode, the tested year's own Reference Prawns were excluded from the prompt, and its Prawns were taken out of the Judging Guide.`,
      `- **Cost:** $${spent.toFixed(2)}`,
      ``,
      `## Summary`,
      ``,
      `Photo years have only photos and video years only videos. ρ is the mean Spearman rank correlation.`,
      ``,
      `| Model | Mode | Valid | Winner matches | ρ all | ρ photo years | ρ video years | Mean total SD | Mean range | Mean time | Cost |`,
      `|---|---|---|---|---|---|---|---|---|---|---|`,
    ]

    console.log(`\n================ OVERALL BACKTEST SUMMARY ================`)
    const videoYears = new Set(
      folders
        .filter((f) => fs.readdirSync(f).some((n) => /\.(mp4|mov)$/i.test(n)))
        .map((f) => Number(path.basename(f)))
    )
    const meanRho = (list) =>
      list.length > 0 ? mean(list.map((r) => r.spearmanRho)).toFixed(3) : 'n/a'
    for (const modelId of modelIds) {
      for (const m of modesToRun) {
        const attempted = results.filter(
          (r) => r.modelId === modelId && r.mode === m && !r.skipped
        )
        const list = attempted.filter((r) => !r.error)
        if (list.length === 0) {
          mdLines.push(`| \`${modelId}\` | ${m} | 0 / ${attempted.length} | | | | | | | | |`)
          console.log(`[${modelId} ${m}] no valid verdicts`)
          continue
        }
        const matches = `${list.filter((r) => r.winnerMatch).length} / ${list.length}`
        const photo = meanRho(list.filter((r) => !videoYears.has(r.year)))
        const video = meanRho(list.filter((r) => videoYears.has(r.year)))
        const sd = mean(list.map((r) => r.totalSpread.stdDev)).toFixed(2)
        const range = mean(list.map((r) => r.totalSpread.range)).toFixed(1)
        const seconds = Math.round(mean(list.map((r) => r.seconds)))
        const cost = attempted.reduce((acc, r) => acc + (r.cost ?? 0), 0).toFixed(2)
        mdLines.push(
          `| \`${modelId}\` | ${m} | ${list.length} / ${attempted.length} | ${matches} | ${meanRho(list)} | ${photo} | ${video} | ${sd} | ${range} | ${seconds} s | $${cost} |`
        )
        console.log(
          `[${modelId} ${m}] valid ${list.length}/${attempted.length} | winners ${matches} | rho ${meanRho(list)} (photo ${photo}, video ${video}) | SD ${sd} | ${seconds}s | $${cost}`
        )
      }
    }
    console.log(`Total cost: $${spent.toFixed(2)}`)

    mdLines.push(
      ``,
      `## Every Verdict`,
      ``,
      `| Year | Model | Mode | Run | Human Winner | AI Top Pick | Spearman ρ | Total SD | 1–10 Scores Used | Human Order | AI Order |`,
      `|---|---|---|---|---|---|---|---|---|---|---|`
    )
    for (const r of results) {
      const head = `| ${r.year} | \`${r.modelId}\` | ${r.mode} | ${r.repeat} | ${r.humanWinnerLabel} |`
      mdLines.push(
        r.error
          ? `${head} ❌ ${r.error.replace(/[|\r\n]+/g, ' ')} | | | | | |`
          : `${head} ${r.winnerMatch ? '✅' : '❌'} ${r.aiWinnerLabel} | ${r.spearmanRho.toFixed(3)} | ${r.totalSpread.stdDev.toFixed(2)} | ${r.criterionSpread.min}–${r.criterionSpread.max} | ${r.humanOrderStr} | ${r.aiOrderStr} |`
      )
    }

    mdLines.push(``, `## Commentary & Persona Comparison`)
    for (const r of results) {
      if (r.error) continue
      mdLines.push(
        ``,
        `### ${r.year}, \`${r.modelId}\`, ${r.mode} prompt, run ${r.repeat}`,
        `> **Overall Commentary:** ${r.overallCommentary}`,
        ``
      )
      for (const [lbl, comment] of Object.entries(r.commentsByLabel).sort(
        ([a], [b]) => a.localeCompare(b)
      )) {
        mdLines.push(`- **Prawn ${lbl}:** ${comment}`)
      }
    }

    fs.mkdirSync(path.dirname(outPath), { recursive: true })
    fs.writeFileSync(outPath, mdLines.join('\n'), 'utf8')
    fs.writeFileSync(
      outPath.replace(/\.md$/i, '') + '.json',
      JSON.stringify({ thinking, videoResolution, results }, null, 2),
      'utf8'
    )
    console.log(`\nSaved full markdown backtest report to: ${outPath}`)
  } finally {
    await vite.close()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
