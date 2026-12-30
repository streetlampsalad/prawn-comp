'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { PendingButton } from '@/components/pending-button'
import { generateResultsPosterAction } from '@/app/host/actions/poster'
import {
  MAX_POSTER_IMAGES,
  MAX_POSTER_PROMPT_CHARS,
  buildPosterFacts,
  canCreatePoster,
  computePosterFingerprint,
  parsePosterPath,
  posterTextBlocks,
} from '@/lib/competition/poster'
import { useHostCompetition } from './host-competition-context'

/** The Results Poster (SPEC-v17): AI draws it, the Host checks it and sends it to the Judges. */
export function ResultsPosterPanel() {
  const { competition, results, peelers, resultsPosters, isPending, geminiApiKeyConfigured } =
    useHostCompetition()
  const router = useRouter()
  const [description, setDescription] = useState('')
  const [change, setChange] = useState('')
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [busy, setBusy] = useState<'drawing' | 'changing' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const allowed = canCreatePoster({ stage: competition.stage, results })
  const facts = buildPosterFacts({ competition, results })
  const fingerprint = computePosterFingerprint(facts)
  const isCurrent = (path: string) =>
    parsePosterPath(competition.id, path)?.fingerprint === fingerprint
  const selected =
    resultsPosters.find((poster) => poster.path === selectedPath) ?? resultsPosters[0] ?? null
  const current = selected !== null && isCurrent(selected.path)

  const drawnPeelerIds = new Set(peelers.filter((p) => p.cartoon_portrait_url).map((p) => p.id))
  const undrawn = facts.rows.filter((row) => !drawnPeelerIds.has(row.peelerId)).map((r) => r.name)
  const tooMany = facts.rows.length - undrawn.length > MAX_POSTER_IMAGES

  const canDraw = allowed.allowed && geminiApiKeyConfigured && busy === null && !isPending

  async function draw(edit?: { path: string; change: string }) {
    if (busy) return
    setBusy(edit ? 'changing' : 'drawing')
    setError(null)
    try {
      const res = await generateResultsPosterAction({
        competitionId: competition.id,
        description,
        edit,
      })
      if (!res.ok || !res.path) throw new Error(res.error ?? 'Could not draw the poster.')
      setSelectedPath(res.path)
      if (edit) setChange('')
      router.refresh()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
      <h2 className="text-lg font-bold tracking-tight text-slate-900">Results Poster</h2>
      <p className="mt-1 text-xs text-slate-600">
        A movie poster of the final Ranking to send to your Judges. It gives away the winner, so
        share it after the Reveal.
      </p>

      {!allowed.allowed ? (
        <p className="mt-3 text-xs font-medium text-amber-800">{allowed.reason}</p>
      ) : (
        <>
          <label
            htmlFor="poster-description"
            className="mt-3 block text-xs font-semibold text-slate-700"
          >
            Describe the look (optional)
          </label>
          <textarea
            id="poster-description"
            rows={2}
            maxLength={MAX_POSTER_PROMPT_CHARS}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g. a 1980s action film"
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 focus:border-amber-600 focus:outline-none"
          />
          {undrawn.length > 0 ? (
            <p className="mt-2 text-xs text-slate-600">
              No Cartoon Portrait for {undrawn.join(', ')}, so they&apos;ll be drawn as a prawn.
            </p>
          ) : null}
          {tooMany ? (
            <p className="mt-2 text-xs text-slate-600">
              Only {MAX_POSTER_IMAGES} cartoons fit, so the lowest placed will be drawn as prawns.
            </p>
          ) : null}
          <PendingButton
            type="button"
            pending={busy === 'drawing'}
            disabled={!canDraw}
            pendingLabel="Drawing…"
            onClick={() => void draw()}
            className="mt-3 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
          >
            {selected ? 'Draw again' : 'Draw poster'}
          </PendingButton>
          {!geminiApiKeyConfigured ? (
            <p className="mt-1 text-xs text-slate-500">
              Add GEMINI_API_KEY on the server to draw posters.
            </p>
          ) : null}
        </>
      )}

      <div aria-live="polite">
        {busy ? (
          <p className="mt-2 text-xs text-slate-600">
            Drawing your poster. This can take a few minutes, so keep this page open.
          </p>
        ) : null}
        {error ? <p className="mt-2 text-xs font-medium text-rose-700">{error}</p> : null}
      </div>

      {selected ? (
        <div className="mt-4 grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2">
          <div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={selected.url}
              alt={`Results Poster for ${facts.title}`}
              className="mx-auto block aspect-[9/16] w-full max-w-xs rounded-xl bg-slate-950 object-contain"
            />
            {resultsPosters.length > 1 ? (
              <ul className="mt-2 flex justify-center gap-2" aria-label="Saved posters">
                {resultsPosters.map((poster, index) => (
                  <li key={poster.path}>
                    <button
                      type="button"
                      aria-pressed={poster.path === selected.path}
                      onClick={() => setSelectedPath(poster.path)}
                      className="block rounded-md border-2 border-transparent aria-pressed:border-amber-600"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={poster.url}
                        alt={`Poster ${index + 1}${isCurrent(poster.path) ? '' : ', out of date'}`}
                        className={`h-24 w-auto rounded ${isCurrent(poster.path) ? '' : 'opacity-40 grayscale'}`}
                      />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          <div>
            {current ? (
              <>
                <PosterShare
                  url={selected.url}
                  fileName={`${facts.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-results.jpg`}
                />

                <h3 className="mt-4 text-xs font-bold text-slate-900">
                  Check every word before you share it
                </h3>
                <ol className="mt-1 space-y-1.5">
                  {posterTextBlocks(facts).map((block, index) => (
                    <li
                      key={index}
                      className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800"
                    >
                      {block.map((line, lineIndex) => (
                        <span key={lineIndex} className="block">
                          {line}
                        </span>
                      ))}
                    </li>
                  ))}
                </ol>
                <p className="mt-1 text-xs text-slate-600">
                  Check each name is beside the right face, too.
                </p>

                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (change.trim() && canDraw) void draw({ path: selected.path, change })
                  }}
                  className="mt-4 border-t border-slate-100 pt-3"
                >
                  <label className="block text-xs font-semibold text-slate-700">
                    Change something
                    <input
                      type="text"
                      value={change}
                      maxLength={MAX_POSTER_PROMPT_CHARS}
                      onChange={(e) => setChange(e.target.value)}
                      placeholder="e.g. make the names bigger"
                      className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-normal text-slate-900 focus:border-amber-600 focus:outline-none"
                    />
                  </label>
                  <PendingButton
                    type="submit"
                    pending={busy === 'changing'}
                    disabled={!canDraw || !change.trim()}
                    pendingLabel="Changing…"
                    className="mt-2 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    Apply change
                  </PendingButton>
                </form>
              </>
            ) : (
              <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-900">
                Out of date: the results have changed since this poster was drawn, so it can&apos;t
                be shared. Draw it again.
              </p>
            )}
          </div>
        </div>
      ) : null}
    </section>
  )
}

/**
 * Share and Download. The file is read ahead of time, because a phone only opens its share
 * sheet straight after a tap.
 */
function PosterShare({ url, fileName }: { url: string; fileName: string }) {
  const [loaded, setLoaded] = useState<{ url: string; file: File } | null>(null)
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const [shareError, setShareError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error('Could not load the poster.')
        return response.blob()
      })
      .then((blob) => {
        if (!cancelled) setLoaded({ url, file: new File([blob], fileName, { type: 'image/jpeg' }) })
      })
      .catch(() => {
        if (!cancelled) setFailedUrl(url)
      })
    return () => {
      cancelled = true
    }
  }, [url, fileName])

  const file = loaded?.url === url ? loaded.file : null
  const canShare =
    file !== null && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })

  async function share(poster: File) {
    setShareError(null)
    try {
      await navigator.share({ files: [poster] })
    } catch (err) {
      // Closing the share sheet is not a failure.
      if ((err as Error).name !== 'AbortError') {
        setShareError('Could not open sharing. Use Download instead.')
      }
    }
  }

  function download(poster: File) {
    const objectUrl = URL.createObjectURL(poster)
    const link = document.createElement('a')
    link.href = objectUrl
    link.download = poster.name
    link.click()
    URL.revokeObjectURL(objectUrl)
  }

  if (failedUrl === url) {
    return (
      <p className="text-xs font-medium text-rose-700">
        Could not load the poster to share it. Reload the page.
      </p>
    )
  }

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {canShare ? (
          <button
            type="button"
            onClick={() => void share(file)}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            Share
          </button>
        ) : null}
        <button
          type="button"
          disabled={!file}
          onClick={() => file && download(file)}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
        >
          {file ? 'Download' : 'Loading…'}
        </button>
      </div>
      {shareError ? <p className="mt-1 text-xs font-medium text-rose-700">{shareError}</p> : null}
    </div>
  )
}
