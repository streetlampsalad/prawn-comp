#!/usr/bin/env node
/**
 * One-off / yearly local seed script for Reference Prawns (Issue #50).
 *
 * Usage:
 *   node scripts/seed-reference-prawns.mjs [options] <year-folder...>
 *
 * Options:
 *   --preview-only          Extract & downscale images into the preview folder without uploading to Supabase
 *   --preview-dir <path>    Directory for local preview images (default: .scratch/reference-prawns-preview)
 *   --frame <YYYY-L=sec>    Override the timestamp (in seconds) for a video prawn (e.g. --frame 2024-A=1.5)
 *   --ffmpeg <path>         Path to ffmpeg binary
 *   --help                  Show usage information
 *
 * Environment variables (required only when uploading):
 *   NEXT_PUBLIC_SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY
 */

import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createClient } from '@supabase/supabase-js'

export const BUCKET_NAME = 'reference-prawns'

export const DEFAULT_VIDEO_TIMESTAMPS = {
  '2024-A': 1.5,
  '2024-B': 4.0,
  '2024-C': 1.5,
  '2024-D': 1.5,
  '2024-E': 1.5,
  '2025-A': 6.5,
  '2025-B': 6.5,
  '2025-C': 6.5,
  '2025-D': 4.0,
  '2025-E': 4.0,
  '2025-F': 6.5,
}

const CANDIDATE_OFFSETS_SECONDS = [1.5, 4.0, 6.5]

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

export function resolveFfmpegBinary(customPath) {
  if (customPath) return customPath
  const winCandidate =
    'C:\\Program Files\\ImageMagick-7.1.0-Q16-HDRI\\ffmpeg.exe'
  if (fs.existsSync(winCandidate)) {
    return winCandidate
  }
  return 'ffmpeg'
}

export function parseScoresFile(scoresText) {
  const scores = []
  for (const rawLine of scoresText.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const match = line.match(/^([A-Za-z])\s*[.:\-]?\s*(\d+)$/)
    if (!match) {
      throw new Error(`Could not parse score line: "${line}"`)
    }
    scores.push({
      label: match[1].toUpperCase(),
      points: Number(match[2]),
    })
  }
  return scores.sort((a, b) => a.label.localeCompare(b.label))
}

function downscalePhoto(ffmpegBin, inputPath, outputPath) {
  execFileSync(
    ffmpegBin,
    [
      '-y',
      '-i',
      inputPath,
      '-vf',
      "scale='if(gt(iw,ih),768,-2)':'if(gt(iw,ih),-2,768)'",
      '-q:v',
      '3',
      outputPath,
    ],
    { stdio: 'ignore' }
  )
}

function extractVideoFrame(ffmpegBin, inputPath, seconds, outputPath) {
  execFileSync(
    ffmpegBin,
    [
      '-y',
      '-ss',
      String(seconds),
      '-i',
      inputPath,
      '-frames:v',
      '1',
      '-vf',
      "scale='if(gt(iw,ih),768,-2)':'if(gt(iw,ih),-2,768)'",
      '-q:v',
      '3',
      outputPath,
    ],
    { stdio: 'ignore' }
  )
}

function printHelp() {
  console.log(`Usage:
  node scripts/seed-reference-prawns.mjs [options] <year-folder...>

Options:
  --preview-only          Extract & downscale images into the preview folder without uploading
  --preview-dir <path>    Directory for preview images (default: .scratch/reference-prawns-preview)
  --frame <YYYY-L=sec>    Override the timestamp (in seconds) for a video prawn (e.g. --frame 2024-A=1.5)
  --ffmpeg <path>         Path to ffmpeg binary
  --help                  Show this help message
`)
}

async function main() {
  loadEnvFileIfPresent(path.resolve(process.cwd(), '.env.local'))
  loadEnvFileIfPresent(path.resolve(process.cwd(), '.env'))

  const args = process.argv.slice(2)
  let previewOnly = false
  let previewDir = path.resolve(
    process.cwd(),
    '.scratch',
    'reference-prawns-preview'
  )
  let customFfmpeg = null
  const frameOverrides = { ...DEFAULT_VIDEO_TIMESTAMPS }
  const folders = []

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--help' || arg === '-h') {
      printHelp()
      return
    }
    if (arg === '--preview-only') {
      previewOnly = true
      continue
    }
    if (arg === '--preview-dir') {
      previewDir = path.resolve(process.cwd(), args[++i])
      continue
    }
    if (arg === '--ffmpeg') {
      customFfmpeg = args[++i]
      continue
    }
    if (arg === '--frame') {
      const spec = args[++i] ?? ''
      const [key, val] = spec.split('=')
      const sec = Number(val)
      if (!key || !Number.isFinite(sec) || sec < 0) {
        throw new Error(
          `Invalid --frame override "${spec}". Expected YYYY-L=seconds (e.g. 2024-A=1.5).`
        )
      }
      frameOverrides[key.toUpperCase()] = sec
      continue
    }
    folders.push(path.resolve(process.cwd(), arg))
  }

  if (folders.length === 0) {
    const defaultYears = [2020, 2021, 2022, 2023, 2024, 2025]
    for (const yr of defaultYears) {
      const candidate = path.join('C:\\Users\\Jack\\Downloads', String(yr))
      if (fs.existsSync(candidate)) {
        folders.push(candidate)
      }
    }
  }

  if (folders.length === 0) {
    printHelp()
    throw new Error('Please provide at least one year folder.')
  }

  const ffmpegBin = resolveFfmpegBinary(customFfmpeg)
  const candidatesDir = path.join(previewDir, 'candidates')
  const selectedDir = path.join(previewDir, 'selected')
  fs.mkdirSync(candidatesDir, { recursive: true })
  fs.mkdirSync(selectedDir, { recursive: true })

  const preparedItems = []

  console.log('=== Parsed Historical Scores & Media ===')
  for (const folder of folders) {
    const yearStr = path.basename(folder)
    const year = Number(yearStr)
    if (!Number.isInteger(year)) {
      throw new Error(
        `Folder name "${yearStr}" is not a 4-digit year (${folder}).`
      )
    }

    const scoresPath = path.join(folder, 'scores.txt')
    if (!fs.existsSync(scoresPath)) {
      throw new Error(`Missing scores.txt in ${folder}`)
    }
    const scores = parseScoresFile(fs.readFileSync(scoresPath, 'utf8'))
    const entries = fs.readdirSync(folder)

    const scoreSummary = scores.map((s) => `${s.label}=${s.points}`).join(', ')
    const totalPoints = scores.reduce((acc, s) => acc + s.points, 0)
    console.log(
      `Year ${year} (${scores.length} prawns, total=${totalPoints} pts): ${scoreSummary}`
    )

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
        throw new Error(
          `Missing media file for Prawn ${score.label} in ${folder}`
        )
      }

      const inputPath = path.join(folder, mediaFile)
      const ext = path.extname(mediaFile).toLowerCase()
      const key = `${year}-${score.label}`
      const outFilename = `${key}.jpg`
      const selectedOutPath = path.join(selectedDir, outFilename)

      if (ext === '.mp4' || ext === '.mov') {
        const chosenSeconds = frameOverrides[key] ?? 4.0
        for (const sec of CANDIDATE_OFFSETS_SECONDS) {
          const tag = String(sec).replace('.', '_')
          const candidateOut = path.join(candidatesDir, `${key}-${tag}s.jpg`)
          extractVideoFrame(ffmpegBin, inputPath, sec, candidateOut)
        }
        extractVideoFrame(ffmpegBin, inputPath, chosenSeconds, selectedOutPath)
        const sizeKb = Math.round(fs.statSync(selectedOutPath).size / 1024)
        console.log(
          `  [video] ${key}: extracted frame at ${chosenSeconds}s -> ${outFilename} (${sizeKb} KB)`
        )
      } else {
        downscalePhoto(ffmpegBin, inputPath, selectedOutPath)
        const sizeKb = Math.round(fs.statSync(selectedOutPath).size / 1024)
        console.log(
          `  [photo] ${key}: downscaled -> ${outFilename} (${sizeKb} KB)`
        )
      }

      preparedItems.push({
        year,
        label: score.label,
        points: score.points,
        filename: outFilename,
        filePath: selectedOutPath,
      })
    }
  }

  console.log(`\nLocal preview images written to: ${selectedDir}`)
  console.log(`Video candidate frames written to: ${candidatesDir}`)

  if (previewOnly) {
    console.log(
      '\n(--preview-only specified: skipping Supabase upload until frames are confirmed.)'
    )
    return
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  const supabaseKey =
    serviceRoleKey ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()

  if (!supabaseUrl || !supabaseKey) {
    throw new Error(
      'Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in environment.'
    )
  }

  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  if (serviceRoleKey) {
    const { data: buckets, error: listErr } =
      await supabase.storage.listBuckets()
    if (!listErr) {
      const exists = (buckets ?? []).some((b) => b.name === BUCKET_NAME)
      if (!exists) {
        const { error: createErr } = await supabase.storage.createBucket(
          BUCKET_NAME,
          {
            public: true,
          }
        )
        if (createErr) {
          throw new Error(
            `Failed to create bucket "${BUCKET_NAME}": ${createErr.message}`
          )
        }
        console.log(`Created public Supabase bucket "${BUCKET_NAME}".`)
      } else {
        await supabase.storage.updateBucket(BUCKET_NAME, { public: true })
      }
    }
  }

  console.log(
    `\nUploading ${preparedItems.length} Reference Prawn images to "${BUCKET_NAME}"...`
  )
  for (const item of preparedItems) {
    const bytes = fs.readFileSync(item.filePath)
    const { error: upErr } = await supabase.storage
      .from(BUCKET_NAME)
      .upload(item.filename, bytes, {
        contentType: 'image/jpeg',
        upsert: true,
      })
    if (upErr) {
      throw new Error(`Failed to upload ${item.filename}: ${upErr.message}`)
    }
    const { data: pubUrl } = supabase.storage
      .from(BUCKET_NAME)
      .getPublicUrl(item.filename)
    console.log(`  Uploaded ${item.filename} -> ${pubUrl.publicUrl}`)
  }

  console.log('\nAll Reference Prawns uploaded successfully!')
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err)
    process.exit(1)
  })
}
