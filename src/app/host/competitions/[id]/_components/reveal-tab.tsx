'use client'

import Link from 'next/link'
import { PendingButton } from '@/components/pending-button'
import { moveCompetitionMomentAction, deleteCompetitionMomentAction } from '@/app/host/actions/moments'
import { createOrUpdateRevealAction, regenerateStaleRevealPartsAction, regenerateEntireRevealAction } from '@/app/host/actions/reveal'
import { useHostCompetition } from './host-competition-context'

export function RevealTab() {
  const {
    competition,
    reveal,
    revealLines,
    revealClips,
    moments,
    isClosed,
    isPending,
    addingMoment,
    newMomentText,
    setNewMomentText,
    editingMomentId,
    setEditingMomentId,
    editMomentText,
    setEditMomentText,
    editMomentRemoveMedia,
    setEditMomentRemoveMedia,
    savingMomentEdit,
    handleAddMoment,
    startEditingMoment,
    handleSaveMomentEdit,
    revealEligibility,
    revealStaleness,
    isActionPending,
    runAction,
    activeAiVerdict,
  } = useHostCompetition()

  /** An Adult verdict is read out as written, so make sure nobody is caught out. */
  function confirmAdultReveal(): boolean {
    if (activeAiVerdict?.tone !== 'adult' || typeof window === 'undefined') return true
    return window.confirm(
      '18+ warning: the Active AI Verdict is Adult, so Judge Robo-Prawn will swear on screen and out loud. The other announcer lines stay family friendly. If children are watching, cancel, reopen the Competition and use a Family verdict instead. Continue?',
    )
  }

  return (
    <>
      <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
        <div>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                📸 Moments of the Day (optional)
              </h2>
              <p className="text-xs text-slate-600">
                Add competition-day stories, inside jokes, photos, or videos
                (e.g. a funny outfit or something that happened handing out
                presents). Shown in the Reveal right after the Intro and
                referenced by the announcer without spoiling any Prawn before
                its Unmask.
              </p>
            </div>
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900">
              {moments.length} {moments.length === 1 ? 'Moment' : 'Moments'}
            </span>
          </div>

          <form
            onSubmit={handleAddMoment}
            className="mt-3 space-y-2.5 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-3"
          >
            <div>
              <label
                htmlFor="new-moment-text"
                className="block text-xs font-semibold text-slate-700"
              >
                Moment Description (optional if uploading a photo/video)
              </label>
              <textarea
                id="new-moment-text"
                rows={2}
                value={newMomentText}
                onChange={(e) => setNewMomentText(e.target.value)}
                placeholder="e.g. Uncle Bob turned up in a full prawn costume during present handover…"
                className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-amber-600 focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                <label htmlFor="new-moment-file" className="sr-only">
                  Optional Moment photo or video
                </label>
                <input
                  id="new-moment-file"
                  type="file"
                  name="moment_file"
                  accept="image/*,video/mp4,video/quicktime,video/webm"
                  aria-label="Upload Moment photo or video"
                  className="block w-full text-xs text-slate-700 file:mr-2 file:rounded-lg file:border-0 file:bg-amber-100 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-amber-900"
                />
              </div>

              <PendingButton
                type="submit"
                pending={addingMoment}
                disabled={addingMoment || isPending}
                pendingLabel="Adding Moment…"
                className="shrink-0 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                + Add Moment
              </PendingButton>
            </div>
          </form>

          {moments.length > 0 ? (
            <ul className="mt-3 space-y-2.5">
              {moments.map((moment, idx) => {
                const isEditingThis = editingMomentId === moment.id
                const isFirst = idx === 0
                const isLast = idx === moments.length - 1

                return (
                  <li
                    key={moment.id}
                    className="rounded-xl border border-slate-200 bg-white p-3 text-xs"
                  >
                    {isEditingThis ? (
                      <form
                        onSubmit={(e) => void handleSaveMomentEdit(e, moment)}
                        className="space-y-2.5"
                      >
                        <div>
                          <label
                            htmlFor={`edit-moment-text-${moment.id}`}
                            className="block text-xs font-semibold text-slate-700"
                          >
                            Edit Moment Description
                          </label>
                          <textarea
                            id={`edit-moment-text-${moment.id}`}
                            rows={2}
                            value={editMomentText}
                            onChange={(e) => setEditMomentText(e.target.value)}
                            placeholder="Describe what happened…"
                            className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-amber-600 focus:outline-none"
                          />
                        </div>

                        {moment.media_path && !editMomentRemoveMedia ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5">
                            <span className="text-[11px] font-medium text-slate-700">
                              Current media attached (
                              {moment.media_kind ?? 'file'})
                            </span>
                            <button
                              type="button"
                              onClick={() => setEditMomentRemoveMedia(true)}
                              className="text-[11px] font-semibold text-rose-700 hover:underline"
                            >
                              Remove current media
                            </button>
                          </div>
                        ) : moment.media_path && editMomentRemoveMedia ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5">
                            <span className="text-[11px] font-medium text-rose-800">
                              Current media will be removed on save.
                            </span>
                            <button
                              type="button"
                              onClick={() => setEditMomentRemoveMedia(false)}
                              className="text-[11px] font-semibold text-slate-700 hover:underline"
                            >
                              Undo
                            </button>
                          </div>
                        ) : null}

                        <div>
                          <label
                            htmlFor={`edit-moment-file-${moment.id}`}
                            className="block text-[11px] font-semibold text-slate-600"
                          >
                            {moment.media_path && !editMomentRemoveMedia
                              ? 'Replace photo/video (optional)'
                              : 'Attach photo/video (optional)'}
                          </label>
                          <input
                            id={`edit-moment-file-${moment.id}`}
                            type="file"
                            name="edit_moment_file"
                            accept="image/*,video/mp4,video/quicktime,video/webm"
                            className="mt-1 block w-full text-xs text-slate-700 file:mr-2 file:rounded-lg file:border-0 file:bg-amber-100 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-amber-900"
                          />
                        </div>

                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={savingMomentEdit}
                            onClick={() => {
                              setEditingMomentId(null)
                              setEditMomentText('')
                              setEditMomentRemoveMedia(false)
                            }}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Cancel
                          </button>
                          <PendingButton
                            type="submit"
                            pending={savingMomentEdit}
                            disabled={savingMomentEdit || isPending}
                            pendingLabel="Saving…"
                            className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
                          >
                            Save Moment
                          </PendingButton>
                        </div>
                      </form>
                    ) : (
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="flex min-w-0 flex-1 flex-col gap-2.5 sm:flex-row sm:items-start">
                          {moment.signed_url &&
                          moment.media_kind === 'photo' ? (
                            <div className="h-20 w-28 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-950">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={moment.signed_url}
                                alt={moment.text || `Moment ${idx + 1}`}
                                className="h-full w-full object-cover"
                              />
                            </div>
                          ) : moment.signed_url &&
                            moment.media_kind === 'video' ? (
                            <div className="w-40 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-950">
                              <video
                                src={moment.signed_url}
                                controls
                                preload="metadata"
                                className="max-h-24 w-full object-contain"
                              />
                            </div>
                          ) : null}

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                                #{idx + 1}
                              </span>
                              {moment.media_kind ? (
                                <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                                  {moment.media_kind === 'photo'
                                    ? '📷 Photo'
                                    : '🎬 Video'}
                                </span>
                              ) : null}
                            </div>
                            {moment.text ? (
                              <p className="mt-1 whitespace-pre-wrap text-xs text-slate-800">
                                {moment.text}
                              </p>
                            ) : (
                              <p className="mt-1 italic text-slate-400">
                                Media-only Moment (no text caption)
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          <PendingButton
                            type="button"
                            disabled={isFirst || isPending}
                            aria-label={`Move Moment ${idx + 1} up`}
                            onClick={() =>
                              runAction(
                                `move-moment-up:${moment.id}`,
                                () =>
                                  moveCompetitionMomentAction({
                                    id: moment.id,
                                    competitionId: competition.id,
                                    direction: 'up',
                                  }),
                                'Moment order updated.',
                                undefined,
                                {
                                  type: 'moment-moved',
                                  momentId: moment.id,
                                  direction: 'up',
                                },
                              )
                            }
                            className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                          >
                            ↑
                          </PendingButton>
                          <PendingButton
                            type="button"
                            disabled={isLast || isPending}
                            aria-label={`Move Moment ${idx + 1} down`}
                            onClick={() =>
                              runAction(
                                `move-moment-down:${moment.id}`,
                                () =>
                                  moveCompetitionMomentAction({
                                    id: moment.id,
                                    competitionId: competition.id,
                                    direction: 'down',
                                  }),
                                'Moment order updated.',
                                undefined,
                                {
                                  type: 'moment-moved',
                                  momentId: moment.id,
                                  direction: 'down',
                                },
                              )
                            }
                            className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                          >
                            ↓
                          </PendingButton>
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => startEditingMoment(moment)}
                            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                          >
                            Edit
                          </button>
                          <PendingButton
                            type="button"
                            pending={isActionPending(
                              `delete-moment:${moment.id}`,
                            )}
                            disabled={isPending}
                            pendingLabel="Deleting…"
                            onClick={() =>
                              runAction(
                                `delete-moment:${moment.id}`,
                                () =>
                                  deleteCompetitionMomentAction({
                                    id: moment.id,
                                    competitionId: competition.id,
                                  }),
                                'Moment deleted.',
                              )
                            }
                            className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                          >
                            Delete
                          </PendingButton>
                        </div>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          ) : null}
        </div>
      </section>

      {isClosed ? (
        <section className="space-y-4 rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
          {isClosed ? (
            <div className="space-y-3 rounded-xl border border-amber-400/80 bg-gradient-to-br from-slate-900 via-slate-900 to-amber-950 p-4 text-xs text-white shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-amber-300">
                      🎬 The Reveal (TV Presentation)
                    </h3>
                    {reveal ? (
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          revealStaleness.isOutOfDate
                            ? 'bg-amber-500/25 text-amber-200 border border-amber-400/60'
                            : reveal.status === 'ready'
                              ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/40'
                              : reveal.status === 'generating'
                                ? 'bg-amber-500/20 text-amber-200 border border-amber-400/40'
                                : 'bg-rose-500/20 text-rose-200 border border-rose-400/40'
                        }`}
                      >
                        {revealStaleness.isOutOfDate
                          ? '⚠️ Out of date'
                          : reveal.status === 'ready'
                            ? 'Ready ✓'
                            : reveal.status === 'generating'
                              ? 'Generating…'
                              : 'Attention needed'}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-slate-300">
                    Gather everyone around the TV for a suspenseful
                    last-to-first countdown of Prawns, Judge comments,
                    Olympic-style scores, Hall of Fame champions, and the big
                    Peeler unmasking.
                  </p>
                  {reveal ? (
                    <p className="mt-1 text-[11px] text-slate-400">
                      {revealLines.length} script beat
                      {revealLines.length === 1 ? '' : 's'}
                      {revealClips.length > 0
                        ? ` · ${revealClips.filter((c) => c.status === 'ready').length}/${revealClips.length} Podium Clips ready`
                        : ''}
                    </p>
                  ) : null}
                  {reveal &&
                  revealStaleness.isOutOfDate &&
                  revealStaleness.summaryText ? (
                    <div className="mt-2 rounded-lg border border-amber-400/50 bg-amber-500/15 p-2.5 text-[11px] text-amber-100">
                      <p className="font-semibold text-amber-200">
                        ⚠️ {revealStaleness.summaryText}
                      </p>
                      {revealStaleness.staleBeatLabels.length > 0 ? (
                        <p className="mt-1 text-[10px] text-amber-200/80">
                          Affected script beats:{' '}
                          {revealStaleness.staleBeatLabels
                            .slice(0, 6)
                            .join(', ')}
                          {revealStaleness.staleBeatLabels.length > 6
                            ? ` +${revealStaleness.staleBeatLabels.length - 6} more`
                            : ''}
                        </p>
                      ) : null}
                      {revealStaleness.staleClipPlaces.length > 0 ? (
                        <p className="mt-0.5 text-[10px] text-amber-200/80">
                          Affected Podium Clips:{' '}
                          {revealStaleness.staleClipPlaces
                            .map((pl) => `#${pl}`)
                            .join(', ')}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!revealEligibility.allowed ? (
                    <span className="rounded-lg border border-amber-400/50 bg-amber-500/15 px-3 py-1.5 font-semibold text-amber-200">
                      ⚠️ {revealEligibility.reason}
                    </span>
                  ) : (
                    <>
                      {!reveal ? (
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => {
                            if (!confirmAdultReveal()) return
                            const fd = new FormData()
                            fd.set('competition_id', competition.id)
                            runAction(
                              'create-reveal',
                              () => createOrUpdateRevealAction(fd),
                              '🎬 Reveal created! Ready to launch on the TV.',
                            )
                          }}
                          className="rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                        >
                          {isActionPending('create-reveal')
                            ? 'Preparing…'
                            : '🎬 Create Reveal'}
                        </button>
                      ) : (
                        <>
                          {revealStaleness.isOutOfDate ? (
                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => {
                                if (!confirmAdultReveal()) return
                                runAction(
                                  'regen-stale-reveal',
                                  () =>
                                    regenerateStaleRevealPartsAction({
                                      competitionId: competition.id,
                                      overwriteHostEdited: false,
                                    }),
                                  '🔄 Regenerating out-of-date Reveal parts in the background!',
                                )
                              }}
                              className="rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                            >
                              {isActionPending('regen-stale-reveal')
                                ? 'Updating…'
                                : '🔄 Regenerate Out-of-Date Parts'}
                            </button>
                          ) : null}

                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => {
                              if (!confirmAdultReveal()) return
                              if (
                                typeof window !== 'undefined' &&
                                !window.confirm(
                                  'Regenerate the entire Reveal? This rewrites the script and voices and overwrites any host-edited script lines. Video clips that have not changed are kept.',
                                )
                              ) {
                                return
                              }
                              const forceClips =
                                typeof window !== 'undefined' &&
                                window.confirm(
                                  'Also redo video clips that have not changed? This costs extra. OK = redo all videos, Cancel = keep the existing videos.',
                                )
                              runAction(
                                'regen-entire-reveal',
                                () =>
                                  regenerateEntireRevealAction({
                                    competitionId: competition.id,
                                    forceClips,
                                  }),
                                '🎬 Regenerating entire Reveal!',
                              )
                            }}
                            className="rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/15 disabled:opacity-50"
                          >
                            {isActionPending('regen-entire-reveal')
                              ? 'Regenerating…'
                              : 'Regenerate Entire Reveal…'}
                          </button>

                          <Link
                            href={`/reveal/${competition.id}?preview=1`}
                            className="rounded-xl border border-amber-400/50 bg-white/10 px-3.5 py-2 text-xs font-semibold text-amber-100 hover:bg-white/20"
                          >
                            Preview &amp; Edit
                          </Link>
                          <Link
                            href={`/reveal/${competition.id}`}
                            className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                          >
                            📺 Play Reveal on TV ↗
                          </Link>
                        </>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          ) : null}
        </section>
      ) : (
        <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
          <h2 className="text-lg font-bold tracking-tight text-slate-900">
            🎬 The Reveal
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            The Reveal can be created once the competition is closed and every
            Shared Place has a Host Tie-break. Moments above can be added at any
            time.
          </p>
        </section>
      )}
    </>
  )
}
