'use client'

import { PendingButton } from '@/components/pending-button'
import { deleteCompetitionAction } from '@/app/host/actions/competition'
import { useHostCompetition } from './host-competition-context'
import { handleBackdropClose } from './host-competition-state'

export function SettingsTab() {
  const { competition, setBannerError, isPending, deleteDialogRef } =
    useHostCompetition()
  return (
    <>
      {/* 7. Danger Zone: Delete Competition (Issue #21) */}
      <section className="rounded-2xl border border-rose-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-rose-900">
              Delete Competition
            </h2>
            <p className="text-xs text-slate-600">
              Permanently deletes this Competition, its Scorecards, and all
              uploaded Media files.
            </p>
          </div>
          <button
            type="button"
            disabled={isPending}
            onClick={() => deleteDialogRef.current?.showModal()}
            className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-60"
          >
            Delete Competition…
          </button>
        </div>
      </section>

      {/* Confirm Delete Competition Dialog (Issue #21) */}
      <dialog
        ref={deleteDialogRef}
        closedby="any"
        onClick={(e) => handleBackdropClose(e, deleteDialogRef.current)}
        className="m-auto w-full max-w-sm rounded-2xl border border-rose-200 bg-white p-5 shadow-xl backdrop:bg-slate-900/50"
      >
        <h3 className="text-base font-bold text-rose-900">
          Delete {competition.name}?
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-slate-600">
          This permanently deletes the Competition, all Prawns, all uploaded
          photos and videos, and all Judge Scorecards. This cannot be undone.
        </p>
        <form
          action={async (fd) => {
            fd.set('competition_id', competition.id)
            const res = await deleteCompetitionAction(fd)
            if (res && !res.ok) {
              deleteDialogRef.current?.close()
              setBannerError(res.error ?? 'Failed to delete Competition.')
            }
          }}
          className="mt-4 flex justify-end gap-2"
        >
          <button
            type="button"
            onClick={() => deleteDialogRef.current?.close()}
            className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700"
          >
            Cancel
          </button>
          <PendingButton
            type="submit"
            pendingLabel="Deleting…"
            className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
          >
            Permanently Delete
          </PendingButton>
        </form>
      </dialog>
    </>
  )
}
