'use client'

import { useRef, useState } from 'react'
import { PendingButton } from '@/components/pending-button'
import { swapPrawnPeelersAction } from '@/app/host/actions/judging'
import { useHostCompetition } from './host-competition-context'
import { handleBackdropClose } from './host-competition-state'

/** SPEC-v15: fix a Prawn recorded against the wrong Peeler, without touching the judging. */
export function PeelerSwapControl({ prawnId }: { prawnId: string }) {
  const { competition, results, isPending, isActionPending, runAction } =
    useHostCompetition()
  const [otherId, setOtherId] = useState('')
  const dialogRef = useRef<HTMLDialogElement | null>(null)

  const rows = [...results.rankedPrawns, ...results.disqualifiedPrawns].sort(
    (a, b) => a.label.localeCompare(b.label),
  )
  const row = rows.find((r) => r.prawnId === prawnId)
  const other = rows.find((r) => r.prawnId === otherId)
  if (!row || rows.length < 2) return null

  const selectId = `peeler-swap-${prawnId}`
  const actionKey = `swap-peelers-${prawnId}`
  const outcome = other
    ? `Prawn ${row.label} will belong to ${other.peelerName} and Prawn ${other.label} to ${row.peelerName}.`
    : ''

  function swap() {
    if (!row || !other) return
    dialogRef.current?.close()
    runAction(
      actionKey,
      () =>
        swapPrawnPeelersAction({
          competitionId: competition.id,
          prawnA: { prawnId: row.prawnId, peelerId: row.peelerId },
          prawnB: { prawnId: other.prawnId, peelerId: other.peelerId },
        }),
      `Peelers swapped: Prawn ${row.label} is now ${other.peelerName}'s and Prawn ${other.label} is ${row.peelerName}'s. If you have created the Reveal, open the Reveal tab and press Regenerate Out-of-Date Parts.`,
      () => setOtherId(''),
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3">
      <label htmlFor={selectId} className="font-bold text-slate-900">
        Wrong Peeler?
      </label>
      <select
        id={selectId}
        value={otherId}
        onChange={(e) => setOtherId(e.target.value)}
        className="min-w-0 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-amber-600 focus:outline-none"
      >
        <option value="">Swap with…</option>
        {rows
          .filter((r) => r.prawnId !== prawnId)
          .map((r) => (
            <option key={r.prawnId} value={r.prawnId}>
              Prawn {r.label} ({r.peelerName})
            </option>
          ))}
      </select>
      <PendingButton
        type="button"
        pending={isActionPending(actionKey)}
        disabled={isPending || !other}
        pendingLabel="Swapping…"
        onClick={() => dialogRef.current?.showModal()}
        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
      >
        Swap Peelers…
      </PendingButton>

      <dialog
        ref={dialogRef}
        closedby="any"
        onClick={(e) => handleBackdropClose(e, dialogRef.current)}
        className="m-auto w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-xl backdrop:bg-slate-900/50"
      >
        <h3 className="text-base font-bold text-slate-900">Swap Peelers?</h3>
        <p className="mt-1 text-xs leading-relaxed text-slate-600">
          {outcome} Photos, scores, comments and places stay the same.
        </p>
        <p className="mt-2 text-xs leading-relaxed text-slate-600">
          If you have created the Reveal, open the Reveal tab afterwards and
          press Regenerate Out-of-Date Parts.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isPending || !other}
            onClick={swap}
            className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
          >
            Confirm Swap
          </button>
        </div>
      </dialog>
    </div>
  )
}
