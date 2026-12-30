'use client'

import { Fragment } from 'react'
import Link from 'next/link'
import { PendingButton } from '@/components/pending-button'
import {
  revertToSetupAction,
  setHostTiebreakOrderAction,
  clearHostTiebreakOrderAction,
  closeCompetitionAction,
  reopenCompetitionAction,
} from '@/app/host/actions/judging'
import { toggleHideCommentInRevealAction } from '@/app/host/actions/reveal'
import { addPeelerPastWinAction } from '@/app/host/actions/peelers'
import { calculateJudgeTotal } from '@/lib/competition/domain'
import { useHostCompetition } from './host-competition-context'
import { handleBackdropClose } from './host-competition-state'
import { AiJudgePanel } from './ai-judge-panel'
import { AiModelPickerDialog } from './ai-model-picker-dialog'
import { PeelerSwapControl } from './peeler-swap-control'
import { ResultsPosterPanel } from './results-poster-panel'

export function ResultsTab() {
  const {
    competition,
    criteria,
    judges,
    scores,
    comments,
    isSetup,
    isJudging,
    isClosed,
    isPending,
    showResults,
    setShowResults,
    selectedPrawnDetailId,
    setSelectedPrawnDetailId,
    closeDialogRef,
    reopenDialogRef,
    activeAiVerdict,
    activeAiScores,
    activeAiComments,
    results,
    championPastWinStatus,
    isActionPending,
    runAction,
    rankingRowRefs,
  } = useHostCompetition()
  return (
    <>
      {!isSetup ? (
        <>
          <AiJudgePanel />
          <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
            <div>
              {isJudging ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-emerald-900">
                      Judging is Live
                    </p>
                    <p className="text-xs text-slate-600">
                      Prawns, Media, Criteria, Weights, and Rules are locked.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {scores.length === 0 ? (
                      <PendingButton
                        type="button"
                        pending={isActionPending('revert-setup')}
                        disabled={isPending}
                        pendingLabel="Moving…"
                        onClick={() => {
                          const fd = new FormData()
                          fd.set('competition_id', competition.id)
                          runAction(
                            'revert-setup',
                            () => revertToSetupAction(fd),
                            'Competition moved back to Setup.',
                          )
                        }}
                        className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                      >
                        Move Back to Setup
                      </PendingButton>
                    ) : null}

                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => closeDialogRef.current?.showModal()}
                      className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                    >
                      Close Competition…
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      Competition is Closed
                    </p>
                    <p className="text-xs text-slate-600">
                      Scoring has ended and the Ranking below is final.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => reopenDialogRef.current?.showModal()}
                    className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
                  >
                    Reopen to Judging…
                  </button>
                </div>
              )}
            </div>
          </section>
        </>
      ) : null}

      {isSetup ? (
        <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
          <h2 className="text-lg font-bold tracking-tight text-slate-900">
            Ranking &amp; Results
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            Results appear here once Judging starts. Finish the{' '}
            <Link
              href={`/host/competitions/${competition.id}/setup`}
              className="font-semibold text-amber-800 underline"
            >
              Setup
            </Link>{' '}
            checklist, then start Judging.
          </p>
        </section>
      ) : null}

      {!isSetup ? (
        <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold tracking-tight text-slate-900">
                Ranking &amp; Results
              </h2>
              <p className="text-xs text-slate-600">
                Computed from {results.countedJudges.length} submitted,
                non-excluded Scorecard
                {results.countedJudges.length === 1 ? '' : 's'}. Drafts are
                ignored.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowResults((prev) => !prev)}
              className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
            >
              {showResults ? 'Hide Results' : 'Show Results'}
            </button>
          </div>

          {!showResults ? (
            <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-center text-xs text-slate-600">
              Live Ranking is hidden so you don&apos;t accidentally spoil the
              results. Tap <strong>Show Results</strong> above to reveal the
              table.
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              {/* Notes on overrides & AI Judge (Issues #16, #17, #18, #36) */}
              <div className="space-y-1.5 text-xs text-slate-600">
                {competition.ai_judge_count_in_results && activeAiVerdict ? (
                  <p className="rounded-lg bg-emerald-50 px-3 py-1.5 text-emerald-900">
                    <strong>🤖 AI Judge Counted:</strong> Judge Robo-Prawn (
                    <code>{activeAiVerdict.model_id}</code>) is counted as 1
                    Scorecard in Final Scores and Top Pick tie-breaks.
                  </p>
                ) : null}
                {results.countedJudges.some((j) => j.enteredByHost) ? (
                  <p className="rounded-lg bg-amber-50 px-3 py-1.5 text-amber-900">
                    <strong>Note (Entered by Host):</strong>{' '}
                    {results.countedJudges
                      .filter((j) => j.enteredByHost)
                      .map((j) => j.name)
                      .join(', ')}
                  </p>
                ) : null}
                {results.excludedJudges.length > 0 ? (
                  <p className="rounded-lg bg-rose-50 px-3 py-1.5 text-rose-900">
                    <strong>Note (Excluded Scorecards):</strong>{' '}
                    {results.excludedJudges.map((j) => j.name).join(', ')} (left
                    out of Final Scores and Top Pick counts)
                  </p>
                ) : null}
                {results.disqualifiedPrawns.length > 0 ? (
                  <p className="rounded-lg bg-slate-100 px-3 py-1.5 text-slate-800">
                    <strong>Note (Disqualified Prawns):</strong>{' '}
                    {results.disqualifiedPrawns
                      .map((p) => `Prawn ${p.label} (${p.peelerName})`)
                      .join(', ')}
                  </p>
                ) : null}
              </div>

              {/* Issue #56: Host Tie-break controls for Shared Places */}
              {results.tieGroups.length > 0 ? (
                <div className="space-y-2.5 rounded-xl border border-amber-300/80 bg-amber-50/60 p-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-bold text-amber-950">
                        ⚖️ Host Tie-break (
                        {results.hasUnsettledSharedPlace
                          ? 'Action needed before Reveal'
                          : 'All ties settled'}
                        )
                      </h3>
                      <p className="text-[11px] text-amber-900/80">
                        {isClosed
                          ? 'Prawns tied on both Final Score and Top Picks share a place until you set their Host Tie-break order (e.g. coin toss or peel-off).'
                          : 'Close the Competition to set a Host Tie-break order for any Shared Place.'}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {results.tieGroups.map((group) => {
                      const groupPrawnIds = group.rows.map((r) => r.prawnId)
                      const groupKey = `tiebreak-${group.startPlace}`
                      return (
                        <div
                          key={groupKey}
                          className="rounded-lg border border-amber-200 bg-white p-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-slate-900">
                                Places {group.startPlace}–{group.endPlace}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                  group.settled
                                    ? 'bg-emerald-100 text-emerald-900'
                                    : 'bg-amber-100 text-amber-900'
                                }`}
                              >
                                {group.settled
                                  ? 'Settled by Host Tie-break'
                                  : 'Unsettled Shared Place'}
                              </span>
                            </div>

                            {isClosed ? (
                              <div className="flex flex-wrap items-center gap-1.5">
                                {!group.settled ? (
                                  <button
                                    type="button"
                                    disabled={isPending}
                                    onClick={() =>
                                      runAction(
                                        `${groupKey}-confirm`,
                                        () =>
                                          setHostTiebreakOrderAction({
                                            competitionId: competition.id,
                                            orderedPrawnIds: groupPrawnIds,
                                          }),
                                        'Host Tie-break order saved.',
                                      )
                                    }
                                    className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
                                  >
                                    {isActionPending(`${groupKey}-confirm`)
                                      ? 'Saving…'
                                      : 'Confirm This Order'}
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={isPending}
                                    onClick={() =>
                                      runAction(
                                        `${groupKey}-clear`,
                                        () =>
                                          clearHostTiebreakOrderAction({
                                            competitionId: competition.id,
                                            prawnIds: groupPrawnIds,
                                          }),
                                        'Host Tie-break cleared.',
                                      )
                                    }
                                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                                  >
                                    {isActionPending(`${groupKey}-clear`)
                                      ? 'Clearing…'
                                      : 'Clear Tie-break'}
                                  </button>
                                )}
                              </div>
                            ) : null}
                          </div>

                          <div className="mt-2 space-y-1.5">
                            {group.rows.map((r, idxInGroup) => {
                              const targetPlace = group.startPlace + idxInGroup
                              return (
                                <div
                                  key={r.prawnId}
                                  className="flex items-center justify-between gap-2 rounded-md bg-slate-50 px-2.5 py-1.5"
                                >
                                  <div className="flex items-center gap-2">
                                    <span className="inline-flex h-5 w-6 items-center justify-center rounded-md bg-amber-100 text-[11px] font-bold text-amber-950">
                                      {group.settled
                                        ? `#${targetPlace}`
                                        : `=${group.startPlace}`}
                                    </span>
                                    <span className="font-semibold text-slate-900">
                                      Prawn {r.label}
                                    </span>
                                    <span className="text-emerald-900">
                                      ({r.peelerName})
                                    </span>
                                  </div>

                                  {isClosed ? (
                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={isPending || idxInGroup === 0}
                                        onClick={() => {
                                          const nextOrder = [...groupPrawnIds]
                                          const swap = nextOrder[idxInGroup - 1]
                                          nextOrder[idxInGroup - 1] =
                                            nextOrder[idxInGroup]
                                          nextOrder[idxInGroup] = swap
                                          runAction(
                                            `${groupKey}-up-${r.prawnId}`,
                                            () =>
                                              setHostTiebreakOrderAction({
                                                competitionId: competition.id,
                                                orderedPrawnIds: nextOrder,
                                              }),
                                            'Host Tie-break order updated.',
                                          )
                                        }}
                                        aria-label={`Move Prawn ${r.label} up in tie-break`}
                                        className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                                      >
                                        ↑ Higher
                                      </button>
                                      <button
                                        type="button"
                                        disabled={
                                          isPending ||
                                          idxInGroup === group.rows.length - 1
                                        }
                                        onClick={() => {
                                          const nextOrder = [...groupPrawnIds]
                                          const swap = nextOrder[idxInGroup + 1]
                                          nextOrder[idxInGroup + 1] =
                                            nextOrder[idxInGroup]
                                          nextOrder[idxInGroup] = swap
                                          runAction(
                                            `${groupKey}-down-${r.prawnId}`,
                                            () =>
                                              setHostTiebreakOrderAction({
                                                competitionId: competition.id,
                                                orderedPrawnIds: nextOrder,
                                              }),
                                            'Host Tie-break order updated.',
                                          )
                                        }}
                                        aria-label={`Move Prawn ${r.label} down in tie-break`}
                                        className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                                      >
                                        ↓ Lower
                                      </button>
                                    </div>
                                  ) : null}
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              ) : null}

              <p className="text-[11px] text-slate-500">
                Tap any Prawn row to expand each Judge&apos;s Judge Total, 1–10
                Criterion Scores, comment, and the 🤖 AI Judge section.
              </p>

              <div className="overflow-hidden rounded-xl border border-slate-200">
                <table className="w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 font-semibold text-slate-700">
                    <tr>
                      <th className="px-2.5 py-2.5 sm:px-3">Place</th>
                      <th className="px-2.5 py-2.5 sm:px-3">Prawn</th>
                      <th className="px-2.5 py-2.5 sm:px-3">Peeler</th>
                      <th className="px-2.5 py-2.5 text-right sm:px-3">
                        Final Score
                      </th>
                      <th className="px-2.5 py-2.5 text-right sm:px-3">
                        Top Picks
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {[
                      ...results.rankedPrawns.map((row) => ({
                        row,
                        isDq: false,
                      })),
                      ...results.disqualifiedPrawns.map((row) => ({
                        row,
                        isDq: true,
                      })),
                    ].map(({ row, isDq }) => {
                      const isExpanded = selectedPrawnDetailId === row.prawnId
                      const detailRowId = `prawn-detail-${row.prawnId}`
                      const submittedJudges = judges.filter((j) =>
                        Boolean(j.submitted_at),
                      )

                      const prawnAiScores = activeAiScores.filter(
                        (s) => s.prawn_id === row.prawnId,
                      )
                      const prawnAiComment =
                        activeAiComments.find((c) => c.prawn_id === row.prawnId)
                          ?.comment ?? ''
                      const prawnAiTotal = activeAiVerdict
                        ? calculateJudgeTotal(
                            prawnAiScores.map((s) => ({
                              criterion_id: s.criterion_id,
                              value: s.value,
                            })),
                            criteria.map((c) => ({
                              id: c.id,
                              weight: Number(c.weight),
                            })),
                          )
                        : null
                      const isAiTopPick =
                        activeAiVerdict?.top_pick_prawn_id === row.prawnId

                      return (
                        <Fragment key={row.prawnId}>
                          <tr
                            ref={(el) => {
                              if (el) {
                                rankingRowRefs.current.set(row.prawnId, el)
                              } else {
                                rankingRowRefs.current.delete(row.prawnId)
                              }
                            }}
                            style={{
                              viewTransitionName: `prawn-rank-${row.prawnId}`,
                            }}
                            onClick={() =>
                              setSelectedPrawnDetailId((prev) =>
                                prev === row.prawnId ? null : row.prawnId,
                              )
                            }
                            className={`cursor-pointer transition-colors ${
                              isDq
                                ? 'bg-rose-50/40 text-slate-500 hover:bg-rose-50/70'
                                : isExpanded
                                  ? 'bg-amber-50/60 hover:bg-amber-50/80'
                                  : 'hover:bg-amber-50/40'
                            }`}
                          >
                            <td
                              className={`px-2.5 py-2.5 font-bold sm:px-3 ${
                                isDq ? 'text-rose-700' : 'text-slate-900'
                              }`}
                            >
                              <div className="flex flex-wrap items-center gap-1">
                                <span>
                                  {isDq
                                    ? 'DQ'
                                    : row.sharedPlace
                                      ? `=${row.place}`
                                      : row.place}
                                </span>
                                {!isDq && row.settledByTiebreak ? (
                                  <span
                                    title="Settled by Host Tie-break"
                                    className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900"
                                  >
                                    ⚖️ Tie-break
                                  </span>
                                ) : null}
                              </div>
                            </td>
                            <td className="px-2.5 py-2.5 font-semibold text-slate-900 sm:px-3">
                              <button
                                type="button"
                                aria-expanded={isExpanded}
                                aria-controls={detailRowId}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setSelectedPrawnDetailId((prev) =>
                                    prev === row.prawnId ? null : row.prawnId,
                                  )
                                }}
                                className="inline-flex items-center gap-1.5 text-left font-semibold text-slate-900 focus:outline-none focus-visible:underline"
                              >
                                <span
                                  aria-hidden="true"
                                  className="inline-block w-3 text-[10px] text-amber-800"
                                >
                                  {isExpanded ? '▾' : '▸'}
                                </span>
                                <span>Prawn {row.label}</span>
                              </button>
                            </td>
                            <td
                              className={`px-2.5 py-2.5 font-medium sm:px-3 ${
                                isDq ? 'text-slate-500' : 'text-emerald-900'
                              }`}
                            >
                              {row.peelerName}
                            </td>
                            <td
                              className={`px-2.5 py-2.5 text-right font-bold sm:px-3 ${
                                isDq ? 'text-slate-500' : 'text-amber-900'
                              }`}
                            >
                              {row.finalScore !== null
                                ? isDq
                                  ? `${row.finalScore.toFixed(0)} (DQ)`
                                  : row.finalScore.toFixed(0)
                                : '—'}
                            </td>
                            <td className="px-2.5 py-2.5 text-right font-semibold text-slate-800 sm:px-3">
                              {row.topPickCount}
                            </td>
                          </tr>

                          {isExpanded ? (
                            <tr
                              id={detailRowId}
                              className="bg-amber-50/30 text-xs"
                            >
                              <td colSpan={5} className="p-3 sm:p-4">
                                <div className="space-y-3">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <h3 className="text-xs font-bold text-slate-900">
                                      Prawn {row.label} ({row.peelerName}
                                      {isDq ? ' — Disqualified' : ''}) — Judge
                                      Breakdown
                                    </h3>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setSelectedPrawnDetailId(null)
                                      }
                                      className="text-[11px] font-semibold text-slate-500 hover:text-slate-800"
                                    >
                                      Collapse ▴
                                    </button>
                                  </div>

                                  {submittedJudges.length === 0 ? (
                                    <p className="text-xs text-slate-500">
                                      No submitted Judge Scorecards yet.
                                    </p>
                                  ) : (
                                    <div className="space-y-2">
                                      {submittedJudges.map((judge) => {
                                        const judgeCommentRecord =
                                          comments.find(
                                            (c) =>
                                              c.judge_id === judge.id &&
                                              c.prawn_id === row.prawnId,
                                          ) ?? null
                                        const judgeComment =
                                          judgeCommentRecord?.comment ?? ''
                                        const isCommentHiddenInReveal = Boolean(
                                          judgeCommentRecord?.hidden_in_reveal,
                                        )
                                        const judgeTotal =
                                          row.judgeTotals[judge.id] ?? null
                                        const isTopPick =
                                          judge.top_pick_prawn_id ===
                                          row.prawnId

                                        return (
                                          <div
                                            key={judge.id}
                                            className="rounded-lg border border-slate-200 bg-white p-3 text-xs"
                                          >
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                              <div className="flex flex-wrap items-center gap-1.5">
                                                <span className="font-bold text-slate-900">
                                                  {judge.name}
                                                </span>
                                                {!judge.nominator_peeler_id ? (
                                                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                                                    Bonus Judge
                                                  </span>
                                                ) : null}
                                                {judge.entered_by_host ? (
                                                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                                                    Entered by Host
                                                  </span>
                                                ) : null}
                                                {judge.excluded ? (
                                                  <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800">
                                                    Excluded Scorecard
                                                  </span>
                                                ) : null}
                                                {isTopPick ? (
                                                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-900">
                                                    ★ Top Pick
                                                  </span>
                                                ) : null}
                                              </div>
                                              <span className="rounded-lg bg-amber-50 px-2.5 py-1 font-bold text-amber-900">
                                                Judge Total:{' '}
                                                {judgeTotal !== null
                                                  ? judgeTotal.toFixed(0)
                                                  : '—'}
                                              </span>
                                            </div>

                                            <div className="mt-2 flex flex-wrap gap-2">
                                              {criteria.map((crit) => {
                                                const sc = scores.find(
                                                  (s) =>
                                                    s.judge_id === judge.id &&
                                                    s.prawn_id ===
                                                      row.prawnId &&
                                                    s.criterion_id === crit.id,
                                                )
                                                return (
                                                  <span
                                                    key={crit.id}
                                                    className="rounded-md bg-slate-100 px-2 py-1 font-medium text-slate-800"
                                                  >
                                                    {crit.name}:{' '}
                                                    <strong>
                                                      {sc ? sc.value : '—'}
                                                    </strong>
                                                    /10
                                                    {Number(crit.weight) !== 1
                                                      ? ` (×${crit.weight})`
                                                      : ''}
                                                  </span>
                                                )
                                              })}
                                            </div>

                                            {judgeComment ? (
                                              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                                                <p
                                                  className={`italic ${
                                                    isCommentHiddenInReveal
                                                      ? 'line-through text-slate-400'
                                                      : 'text-slate-600'
                                                  }`}
                                                >
                                                  &ldquo;{judgeComment}&rdquo;
                                                </p>
                                                <div className="flex items-center gap-1.5">
                                                  {isCommentHiddenInReveal ? (
                                                    <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                                                      Hidden in Reveal
                                                    </span>
                                                  ) : null}
                                                  <button
                                                    type="button"
                                                    disabled={isPending}
                                                    onClick={() =>
                                                      runAction(
                                                        `hide-comment-${judge.id}-${row.prawnId}`,
                                                        () =>
                                                          toggleHideCommentInRevealAction(
                                                            {
                                                              competitionId:
                                                                competition.id,
                                                              judgeId: judge.id,
                                                              prawnId:
                                                                row.prawnId,
                                                              hiddenInReveal:
                                                                !isCommentHiddenInReveal,
                                                            },
                                                          ),
                                                        isCommentHiddenInReveal
                                                          ? `Restored ${judge.name}'s comment in the Reveal.`
                                                          : `Hid ${judge.name}'s comment from the Reveal.`,
                                                        undefined,
                                                        {
                                                          type: 'comment-hidden',
                                                          judgeId: judge.id,
                                                          prawnId: row.prawnId,
                                                          hidden:
                                                            !isCommentHiddenInReveal,
                                                        },
                                                      )
                                                    }
                                                    className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                                                  >
                                                    {isCommentHiddenInReveal
                                                      ? 'Show in Reveal'
                                                      : 'Hide in Reveal'}
                                                  </button>
                                                </div>
                                              </div>
                                            ) : null}
                                          </div>
                                        )
                                      })}
                                    </div>
                                  )}

                                  {/* Issue #36: Separate, clearly marked 🤖 AI Judge section in per-Prawn result detail (shown whether or not counted) */}
                                  {activeAiVerdict ? (
                                    <div className="space-y-2 rounded-xl border border-amber-300/80 bg-amber-50/70 p-3 text-xs">
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <span className="font-bold text-slate-900">
                                            🤖 AI Judge (&ldquo;Judge
                                            Robo-Prawn&rdquo;)
                                          </span>
                                          <span className="rounded-md bg-white px-2 py-0.5 font-mono text-[11px] text-slate-700">
                                            {activeAiVerdict.model_id}
                                          </span>
                                          <span
                                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                              competition.ai_judge_count_in_results
                                                ? 'bg-emerald-100 text-emerald-900'
                                                : 'bg-slate-200 text-slate-700'
                                            }`}
                                          >
                                            {competition.ai_judge_count_in_results
                                              ? 'Counted in Results'
                                              : 'Not Counted in Results'}
                                          </span>
                                          {isAiTopPick ? (
                                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-900">
                                              ★ AI Top Pick
                                            </span>
                                          ) : null}
                                        </div>
                                        <span className="rounded-lg bg-white px-2.5 py-1 font-bold text-amber-900">
                                          AI Judge Total:{' '}
                                          {prawnAiTotal !== null
                                            ? prawnAiTotal.toFixed(0)
                                            : '—'}
                                        </span>
                                      </div>

                                      <div className="flex flex-wrap gap-2">
                                        {criteria.map((crit) => {
                                          const sc = prawnAiScores.find(
                                            (s) => s.criterion_id === crit.id,
                                          )
                                          return (
                                            <span
                                              key={crit.id}
                                              className="rounded-md bg-white px-2 py-1 font-medium text-slate-800"
                                            >
                                              {crit.name}:{' '}
                                              <strong>
                                                {sc ? sc.value : '—'}
                                              </strong>
                                              /10
                                              {Number(crit.weight) !== 1
                                                ? ` (×${crit.weight})`
                                                : ''}
                                            </span>
                                          )
                                        })}
                                      </div>

                                      {prawnAiComment ? (
                                        <p className="italic text-slate-700">
                                          &ldquo;{prawnAiComment}&rdquo;
                                        </p>
                                      ) : null}
                                    </div>
                                  ) : null}

                                  {isClosed ? (
                                    <PeelerSwapControl prawnId={row.prawnId} />
                                  ) : null}
                                </div>
                              </td>
                            </tr>
                          ) : null}
                        </Fragment>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              {/* Issue #57: One-tap Record competition winner as a Past Win */}
              {championPastWinStatus.kind !== 'hidden' ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/80 bg-amber-50/70 px-3.5 py-2.5 text-xs">
                  {championPastWinStatus.kind ===
                  'already_recorded_for_winner' ? (
                    <span className="font-bold text-emerald-900">
                      🏆 Recorded {championPastWinStatus.winnerPeelerName} as{' '}
                      {championPastWinStatus.year} champion
                    </span>
                  ) : (
                    <>
                      <span className="text-slate-700">
                        Record 1st place (
                        <strong>
                          {championPastWinStatus.winnerPeelerName}
                        </strong>
                        ) in the family Past Wins history:
                      </span>
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => {
                          const fd = new FormData()
                          fd.set(
                            'peeler_id',
                            championPastWinStatus.winnerPeelerId,
                          )
                          fd.set('year', String(championPastWinStatus.year))
                          fd.set('competition_id', competition.id)
                          runAction(
                            'record-champion-past-win',
                            () => addPeelerPastWinAction(fd),
                            `Recorded ${championPastWinStatus.winnerPeelerName} as ${championPastWinStatus.year} champion.`,
                          )
                        }}
                        className="rounded-xl bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
                      >
                        {isActionPending('record-champion-past-win')
                          ? 'Recording…'
                          : `🏆 Record ${championPastWinStatus.winnerPeelerName} as ${championPastWinStatus.year} champion`}
                      </button>
                    </>
                  )}
                </div>
              ) : null}
            </div>
          )}
        </section>
      ) : null}

      {isClosed && showResults ? <ResultsPosterPanel /> : null}

      {/* Confirm Close Competition Dialog (Issue #15) */}
      <dialog
        ref={closeDialogRef}
        closedby="any"
        onClick={(e) => handleBackdropClose(e, closeDialogRef.current)}
        className="m-auto w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-xl backdrop:bg-slate-900/50"
      >
        <h3 className="text-base font-bold text-slate-900">
          Close Competition?
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-slate-600">
          Closing stops all Judge scoring. Only submitted Scorecards count
          towards the final Ranking; unfinished drafts are ignored. You can
          reopen the Competition later if needed.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            disabled={isActionPending('close-competition')}
            onClick={() => closeDialogRef.current?.close()}
            className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 disabled:opacity-60"
          >
            Cancel
          </button>
          <PendingButton
            type="button"
            pending={isActionPending('close-competition')}
            disabled={isPending}
            pendingLabel="Closing…"
            onClick={() => {
              const fd = new FormData()
              fd.set('competition_id', competition.id)
              runAction(
                'close-competition',
                () => closeCompetitionAction(fd),
                'Competition closed. Results are now final.',
                () => closeDialogRef.current?.close(),
              )
            }}
            className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
          >
            Confirm Close
          </PendingButton>
        </div>
      </dialog>

      {/* Confirm Reopen Competition Dialog (Issue #15) */}
      <dialog
        ref={reopenDialogRef}
        closedby="any"
        onClick={(e) => handleBackdropClose(e, reopenDialogRef.current)}
        className="m-auto w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-xl backdrop:bg-slate-900/50"
      >
        <h3 className="text-base font-bold text-slate-900">
          Reopen Competition to Judging?
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-slate-600">
          Judge Invite Links will become active again so unsubmitted or reopened
          Judges can submit their Scorecards.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            disabled={isActionPending('reopen-competition')}
            onClick={() => reopenDialogRef.current?.close()}
            className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 disabled:opacity-60"
          >
            Cancel
          </button>
          <PendingButton
            type="button"
            pending={isActionPending('reopen-competition')}
            disabled={isPending}
            pendingLabel="Reopening…"
            onClick={() => {
              const fd = new FormData()
              fd.set('competition_id', competition.id)
              runAction(
                'reopen-competition',
                () => reopenCompetitionAction(fd),
                'Competition reopened to Judging.',
                () => reopenDialogRef.current?.close(),
              )
            }}
            className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
          >
            Confirm Reopen
          </PendingButton>
        </div>
      </dialog>

      <AiModelPickerDialog />
    </>
  )
}
