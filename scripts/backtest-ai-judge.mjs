#!/usr/bin/env node
/**
 * Local AI Judge Backtest Script (Issue #54).
 *
 * Replays historical competitions (2020–2025) through the AI Judge using the Starter Set Rules
 * and Criteria, comparing the uncalibrated ("old") prompt against the calibrated ("new") prompt
 * with leave-one-year-out Reference Prawns and the Judging Guide.
 *
 * Writes NOTHING to Supabase. Keep the default model in step with `GEMINI_MODELS.judgeDefault`
 * in src/lib/gemini/models.ts (this script is plain Node and cannot import it).
 *
 * Usage:
 *   node scripts/backtest-ai-judge.mjs [options] [year-folder...]
 *
 * Options:
 *   --mode <old|new|both>   Prompt mode to run (default: both)
 *   --model <model-id>      Gemini model ID (default: gemini-helium)
 *   --out <path>            Markdown report output path (default: .scratch/backtest-report.md)
 *   --help                  Show usage information
 */

import fs from 'node:fs'
import path from 'node:path'
import { GoogleGenAI } from '@google/genai'
import { createServer } from 'vite'
import { parseScoresFile, BUCKET_NAME } from './seed-reference-prawns.mjs'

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
  --mode <old|new|both>   Prompt mode to run (default: both)
  --model <model-id>      Gemini model ID (default: gemini-helium)
  --out <path>            Markdown report output path (default: .scratch/backtest-report.md)
  --help                  Show this help message
`)
}

async function uploadYearMediaToGemini(ai, folder, scores) {
  const entries = fs.readdirSync(folder)
  const year = Number(path.basename(folder))
  const uploadedFileNames = []
  const preparedPrawns = []

  for (const score of scores) {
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

    const fullPath = path.join(folder, mediaFile)
    const ext = path.extname(mediaFile).toLowerCase()
    const isVideo = ext === '.mp4' || ext === '.mov'
    const mimeType = isVideo ? 'video/mp4' : 'image/jpeg'

    if (!isVideo) {
      // For photos, we can upload via Files API just like the live job
      const bytes = fs.readFileSync(fullPath)
      const blob = new Blob([bytes], { type: mimeType })
      const uploaded = await ai.files.upload({
        file: blob,
        config: {
          mimeType,
          displayName: `backtest-${year}-prawn-${score.label}`,
        },
      })
      if (uploaded.name) uploadedFileNames.push(uploaded.name)
      preparedPrawns.push({
        label: score.label,
        media: [
          {
            caption: null,
            part: {
              type: 'image',
              uri: uploaded.uri,
              mime_type: mimeType,
            },
          },
        ],
      })
    } else {
      console.log(`    Uploading video ${year}/${mediaFile} to Gemini Files API...`)
      const bytes = fs.readFileSync(fullPath)
      const blob = new Blob([bytes], { type: mimeType })
      const uploaded = await ai.files.upload({
        file: blob,
        config: {
          mimeType,
          displayName: `backtest-${year}-prawn-${score.label}`,
        },
      })
      if (uploaded.name) uploadedFileNames.push(uploaded.name)

      let fileUri = uploaded.uri ?? ''
      let fileState = String(uploaded.state ?? 'ACTIVE')
      if (uploaded.name && fileState === 'PROCESSING') {
        for (let attempt = 0; attempt < 30; attempt++) {
          await new Promise((r) => setTimeout(r, 2000))
          const info = await ai.files.get({ name: uploaded.name })
          fileState = String(info.state ?? 'ACTIVE')
          if (info.uri) fileUri = info.uri
          if (fileState === 'ACTIVE') break
          if (fileState === 'FAILED') {
            throw new Error(
              `Gemini failed to process video for ${year} Prawn ${score.label}`
            )
          }
        }
      }
      preparedPrawns.push({
        label: score.label,
        media: [
          {
            caption: null,
            part: {
              type: 'video',
              uri: fileUri,
              mime_type: mimeType,
            },
          },
        ],
      })
    }
  }

  return { preparedPrawns, uploadedFileNames }
}

async function runSingleGeminiVerdict({
  ai,
  modelId,
  systemInstruction,
  inputParts,
  schema,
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
          tokensUsed: interaction.usage?.total_tokens ?? null,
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
  let modelId = 'gemini-helium'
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
      modelId = (args[++i] ?? 'gemini-helium').replace(/^models\//i, '').trim()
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
    const resultsByMode = { old: [], new: [] }

    for (const folder of folders) {
      const year = Number(path.basename(folder))
      const scores = parseScoresFile(
        fs.readFileSync(path.join(folder, 'scores.txt'), 'utf8')
      )
      const humanOrderByPoints = [...scores].sort((a, b) => b.points - a.points)
      const humanWinnerLabel = humanOrderByPoints[0].label
      const prawnEntities = scores.map((s) => ({
        id: `prawn-${year}-${s.label}`,
        label: s.label,
      }))
      const prawnLabels = scores.map((s) => s.label)
      const schema = buildVerdictResponseSchema(prawnLabels, criteriaIds)

      console.log(
        `\n=== Backtesting Year ${year} (${scores.length} prawns, human winner: ${humanWinnerLabel}) ===`
      )
      const { preparedPrawns, uploadedFileNames } =
        await uploadYearMediaToGemini(ai, folder, scores)

      try {
        for (const runMode of modesToRun) {
          console.log(`  Running [${runMode.toUpperCase()}] prompt on ${modelId}...`)

          const leaveOneOutRefs =
            runMode === 'new'
              ? deriveReferencePrawns({ excludeYear: year }).map((ref) => ({
                  ...ref,
                  imagePart: imageCache.get(ref.imageFilename) ?? null,
                }))
              : undefined

          // Verify leave-one-year-out invariant
          if (
            leaveOneOutRefs &&
            leaveOneOutRefs.some((r) => r.year === year)
          ) {
            throw new Error(
              `Leave-one-year-out violation: Reference Prawns for year ${year} were present!`
            )
          }

          const { systemInstruction, inputParts } = buildVerdictPrompt({
            rules: STARTER_SET.rules,
            criteria,
            prawns: preparedPrawns,
            judgingGuide: runMode === 'new' ? JUDGING_GUIDE : undefined,
            referencePrawns: leaveOneOutRefs,
          })

          const { outputText, tokensUsed } = await runSingleGeminiVerdict({
            ai,
            modelId,
            systemInstruction,
            inputParts,
            schema,
            classifyGeminiError,
            evaluateGeminiRetryPolicy,
          })

          const parsed = parseAndValidateAiVerdict({
            rawJson: outputText,
            prawns: prawnEntities,
            criteria,
          })

          if (!parsed.ok) {
            throw new Error(
              `Verdict validation failed for ${year} (${runMode}): ${parsed.error}`
            )
          }

          const aiTopPickEntity = prawnEntities.find(
            (p) => p.id === parsed.topPickPrawnId
          )
          const aiWinnerLabel = aiTopPickEntity?.label ?? '?'
          const winnerMatch = aiWinnerLabel === humanWinnerLabel

          const humanPointsVec = scores.map((s) => s.points)
          const aiTotalsVec = scores.map(
            (s) => parsed.judgeTotalsByPrawnId[`prawn-${year}-${s.label}`] ?? 0
          )

          const spearmanRho = calculateSpearmanRankCorrelation(
            humanPointsVec,
            aiTotalsVec
          )
          const totalSpread = calculateScoreSpread(aiTotalsVec)
          const rawScoreValues = parsed.scores.map((s) => s.value)
          const criterionSpread = calculateScoreSpread(rawScoreValues)

          const aiOrderDesc = [...scores]
            .map((s) => ({
              label: s.label,
              humanPoints: s.points,
              aiTotal:
                parsed.judgeTotalsByPrawnId[`prawn-${year}-${s.label}`] ?? 0,
            }))
            .sort((a, b) => b.aiTotal - a.aiTotal)

          const commentsByLabel = {}
          for (const c of parsed.comments) {
            const lbl =
              prawnEntities.find((p) => p.id === c.prawn_id)?.label ?? '?'
            commentsByLabel[lbl] = c.comment
          }

          console.log(
            `    -> AI Winner: ${aiWinnerLabel} (Human: ${humanWinnerLabel}) [${winnerMatch ? 'MATCH' : 'MISS'}] | Spearman rho: ${spearmanRho.toFixed(3)} | Total spread SD=${totalSpread.stdDev} (${totalSpread.min}..${totalSpread.max}) | 1-10 scores used: ${criterionSpread.min}..${criterionSpread.max}`
          )

          resultsByMode[runMode].push({
            year,
            humanWinnerLabel,
            aiWinnerLabel,
            winnerMatch,
            spearmanRho,
            totalSpread,
            criterionSpread,
            humanOrderStr: humanOrderByPoints
              .map((s) => `${s.label}(${s.points})`)
              .join(' > '),
            aiOrderStr: aiOrderDesc
              .map((s) => `${s.label}(${s.aiTotal})`)
              .join(' > '),
            overallCommentary: parsed.overallCommentary,
            commentsByLabel,
            tokensUsed,
          })
        }
      } finally {
        for (const name of uploadedFileNames) {
          await ai.files.delete({ name }).catch(() => undefined)
        }
      }
    }

    // Build console summary and markdown report
    const mdLines = [
      `# AI Judge Calibration Backtest Report`,
      ``,
      `- **Model:** \`${modelId}\``,
      `- **Mode:** \`${mode}\``,
      `- **Criteria:** Starter Set (4 Criteria × 1–10 = max 40 Judge Total per Prawn)`,
      `- **Leave-One-Year-Out:** In \`new\` mode, the tested year's own Reference Prawns were excluded from the prompt.`,
      ``,
      `## Per-Year Metrics`,
      ``,
      `| Year | Mode | Human Winner | AI Top Pick | Winner Match | Spearman ρ | Total Spread (SD) | Total Range (Min–Max) | 1–10 Scores Used | Human Order | AI Order |`,
      `|---|---|---|---|---|---|---|---|---|---|---|`,
    ]

    for (const yr of folders.map((f) => Number(path.basename(f)))) {
      for (const m of modesToRun) {
        const r = resultsByMode[m].find((x) => x.year === yr)
        if (!r) continue
        mdLines.push(
          `| ${r.year} | **${m.toUpperCase()}** | ${r.humanWinnerLabel} | ${r.aiWinnerLabel} | ${r.winnerMatch ? '✅ Yes' : '❌ No'} | ${r.spearmanRho.toFixed(3)} | ${r.totalSpread.stdDev.toFixed(2)} | ${r.totalSpread.min}–${r.totalSpread.max} (Δ${r.totalSpread.range}) | ${r.criterionSpread.min}–${r.criterionSpread.max} | ${r.humanOrderStr} | ${r.aiOrderStr} |`
        )
      }
    }

    mdLines.push(``, `## Overall Summary`, ``)
    mdLines.push(
      `| Mode | Winner Matches | Mean Spearman ρ | Mean Total SD | Mean Total Range | Overall 1–10 Min–Max |`
    )
    mdLines.push(`|---|---|---|---|---|---|`)

    console.log(`\n================ OVERALL BACKTEST SUMMARY ================`)
    for (const m of modesToRun) {
      const list = resultsByMode[m]
      if (list.length === 0) continue
      const matches = list.filter((r) => r.winnerMatch).length
      const meanRho =
        list.reduce((acc, r) => acc + r.spearmanRho, 0) / list.length
      const meanSd =
        list.reduce((acc, r) => acc + r.totalSpread.stdDev, 0) / list.length
      const meanRange =
        list.reduce((acc, r) => acc + r.totalSpread.range, 0) / list.length
      const minScore = Math.min(...list.map((r) => r.criterionSpread.min))
      const maxScore = Math.max(...list.map((r) => r.criterionSpread.max))

      console.log(
        `[${m.toUpperCase()}] Winner Matches: ${matches}/${list.length} | Mean Spearman rho: ${meanRho.toFixed(3)} | Mean Total SD: ${meanSd.toFixed(2)} | Mean Range: ${meanRange.toFixed(1)} | 1-10 Range Used: ${minScore}..${maxScore}`
      )

      mdLines.push(
        `| **${m.toUpperCase()}** | **${matches} / ${list.length}** | **${meanRho.toFixed(3)}** | **${meanSd.toFixed(2)}** | **${meanRange.toFixed(1)}** | **${minScore}–${maxScore}** |`
      )
    }

    mdLines.push(``, `## Commentary & Persona Comparison`, ``)
    for (const yr of folders.map((f) => Number(path.basename(f)))) {
      mdLines.push(`### ${yr}`)
      for (const m of modesToRun) {
        const r = resultsByMode[m].find((x) => x.year === yr)
        if (!r) continue
        mdLines.push(``, `#### ${yr} — ${m.toUpperCase()} Prompt`)
        mdLines.push(`> **Overall Commentary:** ${r.overallCommentary}`)
        mdLines.push(``)
        for (const [lbl, comment] of Object.entries(r.commentsByLabel).sort(
          ([a], [b]) => a.localeCompare(b)
        )) {
          mdLines.push(`- **Prawn ${lbl}:** ${comment}`)
        }
      }
      mdLines.push(``)
    }

    fs.mkdirSync(path.dirname(outPath), { recursive: true })
    fs.writeFileSync(outPath, mdLines.join('\n'), 'utf8')
    console.log(`\nSaved full markdown backtest report to: ${outPath}`)
  } finally {
    await vite.close()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
