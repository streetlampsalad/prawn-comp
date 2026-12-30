'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  generateChampionSongAction,
  removeChampionSongAction,
  saveUploadedChampionSongAction,
} from '@/app/host/actions/reveal'
import {
  CHAMPION_SONG_LONG_SECONDS,
  checkChampionSongUpload,
  generateChampionSongStoragePath,
  isChampionSongStale,
  planChampionSongRun,
  type RevealPlan,
  type RevealRecord,
} from '@/lib/competition/reveal'
import { createClient } from '@/lib/supabase/client'

/** The file's length in seconds, or `null` if this browser can't play it. */
function readDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const audio = new Audio()
    const done = (seconds: number | null) => {
      URL.revokeObjectURL(url)
      resolve(seconds)
    }
    audio.onloadedmetadata = () => done(audio.duration)
    audio.onerror = () => done(null)
    audio.preload = 'metadata'
    audio.src = url
  })
}

const STATUS_BADGES = {
  generating: { label: '⏳ Composing…', className: 'bg-amber-500/20 text-amber-200' },
  ready: { label: '✓ Ready', className: 'bg-emerald-500/20 text-emerald-200' },
  failed: { label: '⚠️ Failed', className: 'bg-rose-500/20 text-rose-200' },
  none: null,
} as const

/** The Host's controls for the Champion's Song, in the Preview drawer (SPEC-v16). */
export function ChampionSongPanel({
  competitionId,
  plan,
  reveal,
}: {
  competitionId: string
  plan: RevealPlan
  reveal: RevealRecord
}) {
  const router = useRouter()
  const [editedLyrics, setEditedLyrics] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  const run = planChampionSongRun({ plan, reveal })
  if (!run) return null

  const lyrics = editedLyrics ?? run.lyrics
  const badge = STATUS_BADGES[reveal.song_status ?? 'none']
  const isUpload = reveal.song_source === 'upload' && Boolean(reveal.song_path)
  const isStale = isChampionSongStale(reveal, plan)

  function act(task: () => Promise<{ ok: boolean; error?: string }>, done: string) {
    setError(null)
    setNotice(null)
    startTransition(async () => {
      const res = await task()
      if (res.ok) setNotice(done)
      else setError(res.error ?? 'Something went wrong. Try again.')
      router.refresh()
    })
  }

  function generate() {
    if (isUpload && !window.confirm('Replace your uploaded song with a new AI song?')) return
    act(
      () => generateChampionSongAction({ competitionId, lyrics }),
      'Your new song is ready.'
    )
  }

  async function upload(file: File) {
    const check = checkChampionSongUpload(file)
    if (!check.ok) {
      setError(check.error)
      return
    }
    const seconds = await readDuration(file)
    if (seconds === null) {
      setError('This browser can’t play that file. Try an MP3.')
      return
    }
    const path = generateChampionSongStoragePath({
      competitionId,
      name: `upload-${Date.now()}`,
      extension: check.extension,
    })
    act(
      async () => {
        const { error: uploadError } = await createClient()
          .storage.from('reveal-media')
          .upload(path, file, { contentType: check.contentType })
        if (uploadError) return { ok: false, error: uploadError.message }
        return saveUploadedChampionSongAction({ competitionId, path })
      },
      seconds > CHAMPION_SONG_LONG_SECONDS
        ? `Uploaded. It runs for ${Math.round(seconds)} seconds, so it may slow the finale down.`
        : 'Uploaded your song.'
    )
  }

  return (
    <div className="mt-4 space-y-2.5 rounded-2xl border border-amber-400/30 bg-slate-900/80 p-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-bold text-amber-300">🎵 Champion’s Song</h3>
          <p className="text-[11px] text-slate-400">
            Plays on the final screen. Make one with AI, or upload your own.
          </p>
        </div>
        {badge ? (
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${badge.className}`}
          >
            {badge.label}
          </span>
        ) : null}
      </div>

      {reveal.song_error ? <p className="text-[11px] text-rose-300">{reveal.song_error}</p> : null}
      {error ? <p className="text-[11px] text-rose-300">❌ {error}</p> : null}
      {notice ? <p className="text-[11px] text-emerald-200">✓ {notice}</p> : null}
      {isStale ? (
        <p className="text-[11px] text-amber-200">
          This song was made for somebody else, so it won’t play. Make a new one.
        </p>
      ) : null}

      {reveal.song_signed_url ? (
        <div className="space-y-1">
          <audio controls preload="none" src={reveal.song_signed_url} className="w-full" />
          <p className="text-[10px] text-slate-400">
            {isUpload ? 'Your uploaded song' : 'AI-generated song'}
          </p>
        </div>
      ) : null}

      <label htmlFor="champion-song-lyrics" className="block text-[11px] text-slate-400">
        Lyrics for the AI song. Spell a name the way it sounds if it’s sung wrong.
      </label>
      <textarea
        id="champion-song-lyrics"
        rows={11}
        value={lyrics}
        onChange={(e) => setEditedLyrics(e.target.value)}
        className="w-full rounded-xl border border-white/15 bg-slate-950 p-2.5 text-xs text-white focus:border-amber-400 focus:outline-none"
      />

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={isPending}
          onClick={generate}
          className="rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-40"
        >
          {isPending
            ? 'Working…'
            : reveal.song_path
              ? '🔄 Make a new AI song'
              : '✨ Make AI song'}
        </button>
        {reveal.song_path ? (
          <button
            type="button"
            disabled={isPending}
            onClick={() => {
              if (!window.confirm('Remove the song from the final screen?')) return
              act(() => removeChampionSongAction({ competitionId }), 'Removed the song.')
            }}
            className="rounded-lg border border-white/20 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-40"
          >
            Remove
          </button>
        ) : null}
      </div>

      <label className="block text-[11px] text-slate-400">
        Or upload your own (MP3, M4A or WAV, up to 20 MB)
        <input
          type="file"
          accept=".mp3,.m4a,.wav"
          disabled={isPending}
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void upload(file)
          }}
          className="mt-1 block w-full text-[11px] text-slate-300 file:mr-2 file:rounded-lg file:border-0 file:bg-amber-100 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-amber-900"
        />
      </label>
    </div>
  )
}
