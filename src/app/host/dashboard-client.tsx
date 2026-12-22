'use client'

import { useOptimistic, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { PendingButton } from '@/components/pending-button'
import {
  addPeelerPastWinAction,
  createPeelerAction,
  deletePeelerAction,
  regeneratePeelerCartoonPortraitAction,
  removePeelerPastWinAction,
  recordPeelerPortraitAction,
  removePeelerPortraitAction,
  renamePeelerAction,
} from '@/app/host/actions/peelers'
import { createCompetitionAction } from '@/app/host/actions/competition'
import {
  formatCompetitionDisplayName,
  sortPastWinsAscending,
  type Competition,
  type Peeler,
} from '@/lib/competition/domain'
import { generatePeelerPortraitStoragePath } from '@/lib/competition/reveal'
import { sanitizeAndShrinkPhoto } from '@/lib/media/sanitize-photo'
import { createClient } from '@/lib/supabase/client'

const PORTRAIT_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

export function PeelersManager({ peelers: serverPeelers }: { peelers: Peeler[] }) {
  // A rename shows at once and falls back to the server's name if the action fails.
  const [peelers, addOptimisticRename] = useOptimistic(
    serverPeelers,
    (list, patch: { id: string; name: string }) =>
      list.map((p) => (p.id === patch.id ? { ...p, name: patch.name } : p)),
  )
  const [newName, setNewName] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingName, setEditingName] = useState('')
  const [winYearsByPeeler, setWinYearsByPeeler] = useState<
    Record<string, string>
  >({})
  const [error, setError] = useState<string | null>(null)
  const [pendingKey, setPendingKey] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  function handleAdd(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (isPending) return
    setError(null)
    setPendingKey('add')
    const fd = new FormData()
    fd.set('name', newName)
    startTransition(async () => {
      const res = await createPeelerAction(fd)
      if (!res.ok) {
        setError(res.error ?? 'Failed to add Peeler.')
      } else {
        setNewName('')
      }
    })
  }

  function handleSaveRename(id: string) {
    if (isPending) return
    setError(null)
    setPendingKey(`rename:${id}`)
    const fd = new FormData()
    fd.set('id', id)
    fd.set('name', editingName)
    const nextName = editingName.trim()
    startTransition(async () => {
      if (nextName) addOptimisticRename({ id, name: nextName })
      const res = await renamePeelerAction(fd)
      if (!res.ok) {
        setError(res.error ?? 'Failed to rename Peeler.')
      } else {
        setEditingId(null)
      }
    })
  }

  function handleDelete(id: string) {
    if (isPending) return
    setError(null)
    setPendingKey(`delete:${id}`)
    const fd = new FormData()
    fd.set('id', id)
    startTransition(async () => {
      const res = await deletePeelerAction(fd)
      if (!res.ok) {
        setError(res.error ?? 'Failed to remove Peeler.')
      }
    })
  }

  function handleAddPastWin(e: React.FormEvent<HTMLFormElement>, peelerId: string) {
    e.preventDefault()
    if (isPending) return
    const yearValue = (winYearsByPeeler[peelerId] ?? '').trim()
    setError(null)
    setPendingKey(`add-win:${peelerId}`)
    const fd = new FormData()
    fd.set('peeler_id', peelerId)
    fd.set('year', yearValue)
    startTransition(async () => {
      const res = await addPeelerPastWinAction(fd)
      if (!res.ok) {
        setError(res.error ?? 'Failed to add Past Win.')
      } else {
        setWinYearsByPeeler((prev) => ({ ...prev, [peelerId]: '' }))
      }
    })
  }

  function handleRemovePastWin(winId: string) {
    if (isPending) return
    setError(null)
    setPendingKey(`remove-win:${winId}`)
    const fd = new FormData()
    fd.set('id', winId)
    startTransition(async () => {
      const res = await removePeelerPastWinAction(fd)
      if (!res.ok) {
        setError(res.error ?? 'Failed to remove Past Win.')
      }
    })
  }

  function handleUploadPortrait(peelerId: string, file: File | null) {
    if (!file || isPending) return
    setError(null)
    if (!PORTRAIT_MIME_TYPES.has(file.type)) {
      setError('Portrait must be a JPG, PNG, or WebP photo.')
      return
    }
    setPendingKey(`upload-portrait:${peelerId}`)
    startTransition(async () => {
      try {
        // Shrink in the browser and send straight to Storage, so any size of photo works.
        const { blob, mimeType } = await sanitizeAndShrinkPhoto(file)
        const { error: storageErr } = await createClient()
          .storage.from('peeler-portraits')
          .upload(generatePeelerPortraitStoragePath({ peelerId, mimeType }), blob, {
            contentType: mimeType,
            upsert: true,
          })
        if (storageErr) throw new Error(storageErr.message)

        const res = await recordPeelerPortraitAction({ peelerId })
        if (!res.ok) {
          setError(res.error ?? 'Failed to upload Portrait.')
        }
      } catch (err) {
        setError(`Failed to upload Portrait. ${(err as Error).message}`)
      }
    })
  }

  function handleRegenerateCartoon(peelerId: string) {
    if (isPending) return
    setError(null)
    setPendingKey(`regen-cartoon:${peelerId}`)
    startTransition(async () => {
      try {
        const res = await regeneratePeelerCartoonPortraitAction({ peelerId })
        if (!res.ok) {
          setError(res.error ?? 'Failed to regenerate Cartoon Portrait.')
        }
      } catch (err) {
        setError(`Failed to regenerate Cartoon Portrait. ${(err as Error).message}`)
      }
    })
  }

  function handleRemovePortrait(peelerId: string) {
    if (isPending) return
    setError(null)
    setPendingKey(`remove-portrait:${peelerId}`)
    startTransition(async () => {
      try {
        const res = await removePeelerPortraitAction({ peelerId })
        if (!res.ok) {
          setError(res.error ?? 'Failed to remove Portrait.')
        }
      } catch (err) {
        setError(`Failed to remove Portrait. ${(err as Error).message}`)
      }
    })
  }

  return (
    <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold tracking-tight text-slate-900">
            Family Peelers ({peelers.length})
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Lasting family list kept across every year&apos;s Competition, including recorded Past Wins.
          </p>
        </div>
      </div>

      <form onSubmit={handleAdd} className="mt-4 flex gap-2">
        <label htmlFor="new-peeler-name" className="sr-only">
          New Peeler Name
        </label>
        <input
          id="new-peeler-name"
          name="name"
          type="text"
          required
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="Add family member (e.g. Mum, Nan)…"
          className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-600/20"
        />
        <PendingButton
          type="submit"
          pending={isPending && pendingKey === 'add'}
          disabled={isPending}
          pendingLabel="Adding…"
          className="shrink-0 rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-amber-700 disabled:opacity-60"
        >
          Add Peeler
        </PendingButton>
      </form>

      {error ? (
        <div
          role="alert"
          className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-800"
        >
          ❌ {error}
        </div>
      ) : null}

      {peelers.length === 0 ? (
        <p className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-center text-xs text-slate-500">
          No Peelers added yet. Add your family members above so you can pick them when adding Prawns and Nominated Judges.
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200/80">
          {peelers.map((peeler) => {
            const pastWins = sortPastWinsAscending(peeler.past_wins ?? [])
            return (
              <li
                key={peeler.id}
                className="space-y-2 px-3.5 py-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {editingId === peeler.id ? (
                    <div className="flex flex-1 items-center gap-2">
                      <input
                        type="text"
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        aria-label="Edit Peeler name"
                        className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2.5 py-1 text-sm text-slate-900 focus:border-amber-600 focus:outline-none"
                      />
                      <PendingButton
                        type="button"
                        pending={isPending && pendingKey === `rename:${peeler.id}`}
                        disabled={isPending}
                        pendingLabel="Saving…"
                        onClick={() => handleSaveRename(peeler.id)}
                        className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                      >
                        Save
                      </PendingButton>
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => setEditingId(null)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-60"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-medium text-slate-900">
                          {peeler.name}
                        </span>
                        {pastWins.length > 0 ? (
                          <span
                            data-testid={`peeler-past-wins-${peeler.id}`}
                            className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900"
                          >
                            🏆 {pastWins.map((w) => w.year).join(', ')}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => {
                            setEditingId(peeler.id)
                            setEditingName(peeler.name)
                            setError(null)
                          }}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                        >
                          Rename
                        </button>
                        <PendingButton
                          type="button"
                          pending={
                            isPending && pendingKey === `delete:${peeler.id}`
                          }
                          disabled={isPending}
                          pendingLabel="Removing…"
                          onClick={() => handleDelete(peeler.id)}
                          className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                        >
                          Remove
                        </PendingButton>
                      </div>
                    </>
                  )}
                </div>

                {/* Portrait & Cartoon Portrait controls (Issue #69) */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 p-2.5">
                  <div className="flex items-center gap-2.5">
                    {peeler.portrait_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={peeler.portrait_url}
                        alt={`${peeler.name} Portrait`}
                        title="Original Portrait"
                        className="h-11 w-11 rounded-lg border border-slate-300 object-cover"
                      />
                    ) : (
                      <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white text-[10px] font-medium text-slate-400">
                        Photo
                      </div>
                    )}

                    {peeler.cartoon_portrait_url &&
                    peeler.cartoon_status === 'ready' ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={peeler.cartoon_portrait_url}
                        alt={`${peeler.name} Cartoon Portrait`}
                        title="Generated Cartoon Portrait"
                        className="h-11 w-11 rounded-lg border-2 border-amber-400 object-cover shadow-2xs"
                      />
                    ) : peeler.portrait_path ? (
                      <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-dashed border-amber-300 bg-amber-50/70 px-1 text-center text-[9px] font-semibold text-amber-800">
                        {peeler.cartoon_status === 'pending'
                          ? '⏳'
                          : peeler.cartoon_status === 'failed'
                            ? '⚠️'
                            : '🎨'}
                      </div>
                    ) : null}

                    <div className="min-w-0 text-xs">
                      <p className="font-semibold text-slate-800">
                        Portrait &amp; Cartoon Avatar
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {peeler.cartoon_status === 'ready'
                          ? 'Cartoon Portrait ready for the Reveal'
                          : peeler.cartoon_status === 'pending'
                            ? 'Generating Cartoon Portrait…'
                            : peeler.cartoon_status === 'failed'
                              ? (peeler.cartoon_error ??
                                'Cartoon generation failed')
                              : peeler.portrait_path
                                ? 'Portrait uploaded'
                                : 'Optional photo for Reveal videos & cards'}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <label
                      htmlFor={`portrait-upload-${peeler.id}`}
                      className={`cursor-pointer rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-50 ${
                        isPending ? 'pointer-events-none opacity-60' : ''
                      }`}
                    >
                      {isPending &&
                      pendingKey === `upload-portrait:${peeler.id}`
                        ? 'Uploading & Cartooning…'
                        : peeler.portrait_path
                          ? 'Replace Photo'
                          : 'Upload Photo'}
                      <input
                        id={`portrait-upload-${peeler.id}`}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        disabled={isPending}
                        onChange={(e) => {
                          const file = e.target.files?.[0] ?? null
                          e.currentTarget.value = ''
                          handleUploadPortrait(peeler.id, file)
                        }}
                        className="sr-only"
                      />
                    </label>

                    {peeler.portrait_path ? (
                      <>
                        <PendingButton
                          type="button"
                          pending={
                            isPending &&
                            pendingKey === `regen-cartoon:${peeler.id}`
                          }
                          disabled={isPending}
                          pendingLabel="Generating…"
                          onClick={() => handleRegenerateCartoon(peeler.id)}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                        >
                          🎨 Regenerate Cartoon
                        </PendingButton>
                        <PendingButton
                          type="button"
                          pending={
                            isPending &&
                            pendingKey === `remove-portrait:${peeler.id}`
                          }
                          disabled={isPending}
                          pendingLabel="Removing…"
                          onClick={() => handleRemovePortrait(peeler.id)}
                          className="rounded-lg border border-rose-200 bg-white px-2 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                        >
                          Remove Photo
                        </PendingButton>
                      </>
                    ) : null}
                  </div>
                </div>

                {/* Past Wins controls (Issue #42) */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-medium text-slate-500">
                      Past Wins:
                    </span>
                    {pastWins.length === 0 ? (
                      <span className="text-[11px] text-slate-400">
                        None recorded
                      </span>
                    ) : (
                      pastWins.map((win) => (
                        <span
                          key={win.id}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50/70 px-2 py-0.5 text-xs font-medium text-amber-900"
                        >
                          <span>{win.year}</span>
                          <PendingButton
                            type="button"
                            pending={
                              isPending &&
                              pendingKey === `remove-win:${win.id}`
                            }
                            disabled={isPending}
                            pendingLabel="…"
                            aria-label={`Remove ${win.year} Past Win from ${peeler.name}`}
                            onClick={() => handleRemovePastWin(win.id)}
                            className="ml-0.5 rounded px-1 text-xs font-bold text-amber-800 hover:bg-amber-200/70 hover:text-rose-700 disabled:opacity-60"
                          >
                            ×
                          </PendingButton>
                        </span>
                      ))
                    )}
                  </div>

                  <form
                    onSubmit={(e) => handleAddPastWin(e, peeler.id)}
                    className="flex items-center gap-1.5"
                  >
                    <label
                      htmlFor={`past-win-year-${peeler.id}`}
                      className="sr-only"
                    >
                      Add Past Win year for {peeler.name}
                    </label>
                    <input
                      id={`past-win-year-${peeler.id}`}
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      value={winYearsByPeeler[peeler.id] ?? ''}
                      onChange={(e) =>
                        setWinYearsByPeeler((prev) => ({
                          ...prev,
                          [peeler.id]: e.target.value,
                        }))
                      }
                      placeholder="Year (e.g. 2023)"
                      className="w-32 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 placeholder:text-slate-400 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-600/20"
                    />
                    <PendingButton
                      type="submit"
                      pending={
                        isPending && pendingKey === `add-win:${peeler.id}`
                      }
                      disabled={isPending}
                      pendingLabel="Adding…"
                      className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
                    >
                      + Win
                    </PendingButton>
                  </form>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

export function CreateCompetitionCard({
  existingCompetitions,
}: {
  existingCompetitions: Competition[]
}) {
  const router = useRouter()
  const currentYear = new Date().getFullYear()
  const [name, setName] = useState(
    `${currentYear} Bares Family Prawn Peeling Competition`
  )
  const [year, setYear] = useState(String(currentYear))
  const [deadline, setDeadline] = useState('')
  const [copyFromId, setCopyFromId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (isPending) return
    setError(null)
    const fd = new FormData()
    fd.set('name', name)
    fd.set('year', year)
    fd.set('deadline', deadline)
    fd.set('copy_from_competition_id', copyFromId)

    startTransition(async () => {
      const res = await createCompetitionAction(fd)
      if (!res.ok || !res.competitionId) {
        setError(res.error ?? 'Failed to create Competition.')
      } else {
        router.push(`/host/competitions/${res.competitionId}`)
      }
    })
  }

  return (
    <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
      <h2 className="text-lg font-bold tracking-tight text-slate-900">
        Create a New Competition
      </h2>
      <p className="mt-0.5 text-xs text-slate-600">
        Starts in <strong>Setup</strong> stage. Optionally copy Criteria, Weights, and Rules from a previous year.
      </p>

      <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label
              htmlFor="comp-name"
              className="block text-xs font-semibold text-slate-700"
            >
              Competition Name *
            </label>
            <input
              id="comp-name"
              name="name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-600/20"
            />
          </div>

          <div>
            <label
              htmlFor="comp-year"
              className="block text-xs font-semibold text-slate-700"
            >
              Year *
            </label>
            <input
              id="comp-year"
              name="year"
              type="number"
              min={2000}
              max={2100}
              required
              value={year}
              onChange={(e) => setYear(e.target.value)}
              className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-600/20"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="comp-deadline"
              className="block text-xs font-semibold text-slate-700"
            >
              Advisory Deadline (optional)
            </label>
            <input
              id="comp-deadline"
              name="deadline"
              type="datetime-local"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-600/20"
            />
          </div>

          {existingCompetitions.length > 0 ? (
            <div>
              <label
                htmlFor="comp-copy"
                className="block text-xs font-semibold text-slate-700"
              >
                Copy Criteria &amp; Rules from (optional)
              </label>
              <select
                id="comp-copy"
                name="copy_from_competition_id"
                value={copyFromId}
                onChange={(e) => setCopyFromId(e.target.value)}
                className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-600/20"
              >
                <option value="">Use Starter Set (4 fun criteria &amp; rules)</option>
                {existingCompetitions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {formatCompetitionDisplayName(c)}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>

        {error ? (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-800"
          >
            ❌ {error}
          </div>
        ) : null}

        <PendingButton
          type="submit"
          pending={isPending}
          pendingLabel="Creating…"
          className="w-full rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-amber-700 disabled:opacity-60 sm:w-auto"
        >
          Create Competition
        </PendingButton>
      </form>
    </section>
  )
}
