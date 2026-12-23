import 'server-only'
import { execFile } from 'node:child_process'
import { constants } from 'node:fs'
import { access, chmod, copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import type { VideoFrame } from '@/lib/claude/verdict'

const run = promisify(execFile)

// Claude shrinks anything larger to 2,576 px itself, and rejects images over 3,000 px a side
// when a request has more than 20 of them.
const MAX_LONG_EDGE = 2576
const FIT_LONG_EDGE = `scale='if(gt(iw,ih),min(iw,${MAX_LONG_EDGE}),-2)':'if(gt(iw,ih),-2,min(ih,${MAX_LONG_EDGE}))'`

/**
 * The ffmpeg program from `@ffmpeg-installer/ffmpeg`. Found by path because its own lookup
 * breaks when bundled; `next.config.ts` makes sure it is deployed with the Host pages.
 */
async function resolveFfmpeg(): Promise<string> {
  const isWindows = process.platform === 'win32'
  const installed = path.join(
    /* turbopackIgnore: true */ process.cwd(),
    'node_modules/@ffmpeg-installer',
    `${process.platform}-${process.arch}`,
    isWindows ? 'ffmpeg.exe' : 'ffmpeg'
  )
  try {
    await access(installed, constants.X_OK)
    return installed
  } catch {
    // Its install script marks it as runnable. If that was skipped, use a copy we can mark.
    runnableCopy ??= copyAsRunnable(installed).catch((err) => {
      runnableCopy = undefined
      throw err
    })
    return runnableCopy
  }
}

// Kept for the life of the server, because the copy is 68 MB and temporary space is limited.
let runnableCopy: Promise<string> | undefined

async function copyAsRunnable(installed: string): Promise<string> {
  const copy = path.join(await mkdtemp(path.join(os.tmpdir(), 'prawn-ffmpeg-')), 'ffmpeg')
  await copyFile(installed, copy)
  await chmod(copy, 0o755)
  return copy
}

async function readDurationSeconds(ffmpeg: string, input: string): Promise<number | null> {
  // ffmpeg prints the duration and then fails, because no output file was given.
  const stderr = await run(ffmpeg, ['-hide_banner', '-i', input]).then(
    (r) => r.stderr,
    (err: { stderr?: string }) => err.stderr ?? ''
  )
  const match = stderr.match(/Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/)
  if (!match) return null
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3])
}

/** Cuts a video into `count` evenly spaced JPEG frames, each from the middle of its share. */
export async function extractVideoFrames(
  video: Uint8Array,
  count: number,
  signal?: AbortSignal
): Promise<VideoFrame[]> {
  const ffmpeg = await resolveFfmpeg()
  const dir = await mkdtemp(path.join(os.tmpdir(), 'prawn-frames-'))
  try {
    const input = path.join(dir, 'video')
    await writeFile(input, video)
    const duration = await readDurationSeconds(ffmpeg, input)
    // Some browser recordings don't say how long they are: take one frame a second instead.
    const times = Array.from({ length: count }, (_, i) =>
      duration ? ((i + 0.5) * duration) / count : i
    )
    const frames: VideoFrame[] = []
    for (const [i, seconds] of times.entries()) {
      const output = path.join(dir, `${i}.jpg`)
      await run(
        ffmpeg,
        // Seeking first means only a moment around each frame is decoded, not the whole video.
        ['-y', '-ss', seconds.toFixed(3), '-i', input, '-frames:v', '1', '-an', '-vf', FIT_LONG_EDGE, '-q:v', '2', output],
        { signal }
      )
      const data = await readFile(output, 'base64').catch(() => null)
      if (data) frames.push({ seconds, data })
    }
    if (frames.length === 0) throw new Error('No frames could be read.')
    return frames
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
