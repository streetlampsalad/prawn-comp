'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  createCompetitionAction,
  createPeelerAction,
  deletePeelerAction,
  renamePeelerAction,
} from './actions'
import type { Competition, Peeler } from '@/lib/competition/domain'

export function PeelersManager({ peelers }: { peelers: Peeler[] }) {
  const [newName, setNewName] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingName, setEditingName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  function handleAdd(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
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
    setError(null)
    const fd = new FormData()
    fd.set('id', id)
    fd.set('name', editingName)
    startTransition(async () => {
      const res = await renamePeelerAction(fd)
      if (!res.ok) {
        setError(res.error ?? 'Failed to rename Peeler.')
      } else {
        setEditingId(null)
      }
    })
  }

  function handleDelete(id: string) {
    setError(null)
    const fd = new FormData()
    fd.set('id', id)
    startTransition(async () => {
      const res = await deletePeelerAction(fd)
      if (!res.ok) {
        setError(res.error ?? 'Failed to remove Peeler.')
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
            Lasting family list kept across every year&apos;s Competition.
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
        <button
          type="submit"
          disabled={isPending}
          className="shrink-0 rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-amber-700 disabled:opacity-60"
        >
          Add Peeler
        </button>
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
          {peelers.map((peeler) => (
            <li
              key={peeler.id}
              className="flex items-center justify-between gap-2 px-3.5 py-2.5"
            >
              {editingId === peeler.id ? (
                <div className="flex flex-1 items-center gap-2">
                  <input
                    type="text"
                    value={editingName}
                    onChange={(e) => setEditingName(e.target.value)}
                    aria-label="Edit Peeler name"
                    className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2.5 py-1 text-sm text-slate-900 focus:border-amber-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleSaveRename(peeler.id)}
                    className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <>
                  <span className="truncate text-sm font-medium text-slate-900">
                    {peeler.name}
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(peeler.id)
                        setEditingName(peeler.name)
                        setError(null)
                      }}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => handleDelete(peeler.id)}
                      className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
                    >
                      Remove
                    </button>
                  </div>
                </>
              )}
            </li>
          ))}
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
  const [name, setName] = useState(`Family Prawn Peeling ${currentYear}`)
  const [year, setYear] = useState(String(currentYear))
  const [deadline, setDeadline] = useState('')
  const [copyFromId, setCopyFromId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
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
                <option value="">Start blank</option>
                {existingCompetitions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.year})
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

        <button
          type="submit"
          disabled={isPending}
          className="w-full rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-amber-700 disabled:opacity-60 sm:w-auto"
        >
          {isPending ? 'Creating…' : 'Create Competition'}
        </button>
      </form>
    </section>
  )
}
