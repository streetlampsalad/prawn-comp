'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { PendingButton } from '@/components/pending-button'
import {
  confirmJudgeRulesAction,
  saveJudgeCommentAction,
  saveJudgeScoreAction,
  setJudgeTopPickAction,
  submitJudgeScorecardAction,
} from './actions'
import {
  computeJudgeProgress,
  evaluateJudgeScorecardReview,
  formatCompetitionDisplayName,
  sortPrawnsByLabel,
  type Criterion,
  type PrawnMedia,
  type ScoreRecord,
} from '@/lib/competition/domain'

export interface JudgeSessionPrawn {
  id: string
  label: string
  media: (PrawnMedia & { signed_url?: string })[]
}

function handleBackdropClose(
  event: React.MouseEvent<HTMLDialogElement>,
  dialog: HTMLDialogElement | null
) {
  if (!dialog || event.target !== dialog) return
  const rect = dialog.getBoundingClientRect()
  const isDialogContent =
    rect.top <= event.clientY &&
    event.clientY <= rect.top + rect.height &&
    rect.left <= event.clientX &&
    event.clientX <= rect.left + rect.width
  if (!isDialogContent) {
    dialog.close()
  }
}

export function JudgeWorkflowClient({
  token,
  competition,
  judge,
  criteria,
  prawns: rawPrawns,
  initialScores,
  initialComments,
}: {
  token: string
  competition: {
    id: string
    name: string
    year: number
    deadline: string | null
    rules: string
    stage: string
    welcome_banner_url?: string | null
  }
  judge: {
    id: string
    name: string
    rules_confirmed_at: string | null
    submitted_at: string | null
    top_pick_prawn_id: string | null
  }
  criteria: Criterion[]
  prawns: JudgeSessionPrawn[]
  initialScores: ScoreRecord[]
  initialComments: { prawn_id: string; comment: string }[]
}) {
  const prawns = sortPrawnsByLabel(rawPrawns)
  const [rulesConfirmed, setRulesConfirmed] = useState(
    Boolean(judge.rules_confirmed_at)
  )
  const [rulesCheckbox, setRulesCheckbox] = useState(false)
  const [submittedAt, setSubmittedAt] = useState<string | null>(
    judge.submitted_at
  )
  const [scores, setScores] = useState<ScoreRecord[]>(initialScores)
  const [commentsByPrawn, setCommentsByPrawn] = useState<
    Record<string, string>
  >(() => {
    const map: Record<string, string> = {}
    for (const c of initialComments) {
      map[c.prawn_id] = c.comment
    }
    return map
  })
  const [chosenTopPickId, setChosenTopPickId] = useState<string | null>(
    judge.top_pick_prawn_id
  )

  // Current view: either a prawn index (0 .. prawns.length - 1) or 'review'
  const [viewMode, setViewMode] = useState<'prawn' | 'review'>('prawn')
  const [activePrawnIndex, setActivePrawnIndex] = useState(0)

  // Save state indicator (Issue #24)
  const [saveState, setSaveState] = useState<
    'idle' | 'saving' | 'saved' | 'retrying' | 'error'
  >('idle')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [pendingTopPickId, setPendingTopPickId] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const commentTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>(
    {}
  )

  useEffect(() => {
    const timers = commentTimersRef.current
    return () => {
      for (const timer of Object.values(timers)) {
        clearTimeout(timer)
      }
    }
  }, [])

  // Scroll to top of prawn section whenever active prawn or view mode changes (Issue #41)
  const prawnTopRef = useRef<HTMLDivElement | null>(null)
  const prevPrawnViewRef = useRef({ activePrawnIndex, viewMode })

  useEffect(() => {
    const prev = prevPrawnViewRef.current
    if (
      prev.activePrawnIndex === activePrawnIndex &&
      prev.viewMode === viewMode
    ) {
      return
    }
    prevPrawnViewRef.current = { activePrawnIndex, viewMode }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const behavior: ScrollBehavior = prefersReducedMotion ? 'instant' : 'smooth'
    if (
      prawnTopRef.current &&
      typeof prawnTopRef.current.scrollIntoView === 'function'
    ) {
      prawnTopRef.current.scrollIntoView({ behavior, block: 'start' })
    } else if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior })
    }
  }, [activePrawnIndex, viewMode])

  // Full-screen lightbox & zoom state (Issue #10)
  const lightboxDialogRef = useRef<HTMLDialogElement | null>(null)
  const [lightboxMedia, setLightboxMedia] = useState<
    (PrawnMedia & { signed_url?: string }) | null
  >(null)
  const [zoomed, setZoomed] = useState(false)

  const progress = computeJudgeProgress({
    openedAt: new Date().toISOString(),
    submittedAt,
    prawnIds: prawns.map((p) => p.id),
    criterionIds: criteria.map((c) => c.id),
    judgeScores: scores,
  })

  const review = evaluateJudgeScorecardReview({
    prawns: prawns.map((p) => ({ id: p.id, label: p.label })),
    criteria: criteria.map((c) => ({ id: c.id, weight: Number(c.weight) })),
    scores,
    chosenTopPickPrawnId: chosenTopPickId,
  })

  // 1. Submitted confirmation screen (Issues #12, #30)
  if (submittedAt) {
    return (
      <div className="mx-auto max-w-md space-y-5">
        <section className="rounded-2xl border border-emerald-200 bg-white p-6 text-center shadow-xs">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-2xl">
            🎉
          </div>
          <h1 className="mt-4 text-xl font-bold text-slate-900">
            You&apos;re Done! Nice Judging! 🎉
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
            High five, <strong>{judge.name}</strong>! 🙌 Your scores for{' '}
            <strong>
              {formatCompetitionDisplayName(competition)}
            </strong>{' '}
            are locked in. Sit back, grab a prawn, and wait for the big reveal! 🦐
          </p>

          <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-left text-xs">
            <p className="font-bold text-slate-800">🏅 Your Prawn Leaderboard:</p>
            <ul className="mt-2 space-y-1.5">
              {review.prawnSummaries.map((row) => (
                <li
                  key={row.prawnId}
                  className="flex items-center justify-between text-slate-700"
                >
                  <span>
                    #{row.impliedPlace} · <strong>Prawn {row.label}</strong>
                    {review.resolvedTopPickPrawnId === row.prawnId
                      ? ' 👑 Top Pick'
                      : ''}
                  </span>
                  <span className="font-bold text-slate-900">
                    {row.judgeTotal} pts
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>
    )
  }

  // 2. Welcome & Rules Confirmation Screen (Issues #9, #27, #30)
  if (!rulesConfirmed) {
    return (
      <div className="mx-auto max-w-md space-y-5">
        <section className="overflow-hidden rounded-2xl border border-amber-200/80 bg-white shadow-xs">
          {competition.welcome_banner_url ? (
            <div className="border-b border-amber-100 bg-slate-950">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={competition.welcome_banner_url}
                alt={`${competition.name} Welcome Banner`}
                data-testid="judge-welcome-banner"
                className="mx-auto block h-auto max-h-[70dvh] w-full object-contain"
              />
            </div>
          ) : null}
          <div className="p-6">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">
            🦐 {formatCompetitionDisplayName(competition)}
          </span>
          <h1 className="mt-3 text-2xl font-bold tracking-tight text-slate-900">
            G&apos;day, Judge {judge.name}! 👋
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Ready to judge {prawns.length} mystery prawn
            {prawns.length === 1 ? '' : 's'}? Nobody knows who peeled which one — play fair and have fun! 🕵️‍♂️🦐
          </p>

          {competition.deadline ? (
            <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs font-medium text-amber-950">
              ⏰ Try to get your scores in by{' '}
              <strong>
                {new Date(competition.deadline).toLocaleString('en-AU', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </strong>
              !
            </div>
          ) : null}

          <div className="mt-5">
            <h2 className="text-sm font-bold text-slate-900">
              📜 The Ground Rules
            </h2>
            <div className="mt-2 whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm leading-relaxed text-slate-800">
              {competition.rules || 'Score each prawn 1–10 on every category and have fun! 🦐'}
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!rulesCheckbox || isPending) return
              setErrorMessage(null)
              startTransition(async () => {
                const res = await confirmJudgeRulesAction(token)
                if (!res.ok) {
                  setErrorMessage(res.error ?? 'Could not confirm rules.')
                } else {
                  setRulesConfirmed(true)
                }
              })
            }}
            className="mt-5 space-y-4"
          >
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 p-3 text-sm text-slate-800 hover:bg-slate-50">
              <input
                type="checkbox"
                required
                checked={rulesCheckbox}
                onChange={(e) => setRulesCheckbox(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-amber-600 focus:ring-amber-600"
              />
              <span>I&apos;ve read the rules and I promise to judge fairly! 🤞🦐</span>
            </label>

            {errorMessage ? (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-800"
              >
                ❌ {errorMessage}
              </div>
            ) : null}

            <PendingButton
              type="submit"
              pending={isPending}
              pendingLabel="Starting…"
              disabled={!rulesCheckbox}
              className="w-full rounded-xl bg-amber-600 px-4 py-3 text-base font-semibold text-white shadow-xs transition hover:bg-amber-700 disabled:opacity-50"
            >
              Let&apos;s Judge Some Prawns! 🦐 →
            </PendingButton>
          </form>
          </div>
        </section>
      </div>
    )
  }

  const currentPrawn = prawns[activePrawnIndex] ?? prawns[0]

  async function saveWithRetry(
    action: () => Promise<{ ok: boolean; error?: string }>,
    fallbackError: string
  ) {
    setErrorMessage(null)
    setSaveState('saving')
    const first = await action()
    if (first.ok) {
      setSaveState('saved')
      return
    }

    setSaveState('retrying')
    await new Promise((resolve) => setTimeout(resolve, 700))
    const second = await action()
    if (second.ok) {
      setSaveState('saved')
      return
    }

    setSaveState('error')
    setErrorMessage(second.error ?? first.error ?? fallbackError)
  }

  async function handleSelectScore(
    prawnId: string,
    criterionId: string,
    value: number
  ) {
    // Optimistic local state update & clear stale Top Pick tie choice when scores change
    setScores((prev) => {
      const filtered = prev.filter(
        (s) => !(s.prawn_id === prawnId && s.criterion_id === criterionId)
      )
      return [...filtered, { prawn_id: prawnId, criterion_id: criterionId, value }]
    })
    setChosenTopPickId(null)

    await saveWithRetry(
      () =>
        saveJudgeScoreAction({
          token,
          prawnId,
          criterionId,
          value,
        }),
      'Failed to save Score.'
    )
  }

  async function handleSaveComment(prawnId: string, comment: string) {
    if (commentTimersRef.current[prawnId]) {
      clearTimeout(commentTimersRef.current[prawnId])
      delete commentTimersRef.current[prawnId]
    }
    await saveWithRetry(
      () =>
        saveJudgeCommentAction({
          token,
          prawnId,
          comment,
        }),
      'Failed to save comment.'
    )
  }

  function handleChangeComment(prawnId: string, comment: string) {
    setCommentsByPrawn((prev) => ({
      ...prev,
      [prawnId]: comment,
    }))
    setSaveState('saving')
    if (commentTimersRef.current[prawnId]) {
      clearTimeout(commentTimersRef.current[prawnId])
    }
    commentTimersRef.current[prawnId] = setTimeout(() => {
      void handleSaveComment(prawnId, comment)
    }, 600)
  }

  async function handleSelectTopPick(prawnId: string) {
    if (pendingTopPickId) return
    setErrorMessage(null)
    setChosenTopPickId(prawnId)
    setPendingTopPickId(prawnId)
    setSaveState('saving')
    try {
      const res = await setJudgeTopPickAction({ token, prawnId })
      if (!res.ok) {
        setSaveState('error')
        setErrorMessage(res.error ?? 'Failed to save Top Pick.')
      } else {
        setSaveState('saved')
      }
    } finally {
      setPendingTopPickId(null)
    }
  }

  function handleSubmitScorecard() {
    if (isPending) return
    setErrorMessage(null)
    startTransition(async () => {
      const res = await submitJudgeScorecardAction({
        token,
        chosenTopPickPrawnId: review.resolvedTopPickPrawnId,
      })
      if (!res.ok) {
        setErrorMessage(res.error ?? 'Could not submit Scorecard.')
      } else {
        setSubmittedAt(new Date().toISOString())
      }
    })
  }

  return (
    <div className="mx-auto max-w-lg space-y-4">
      {/* Sticky Top Progress & Save State Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200/80 bg-white px-4 py-3 shadow-xs">
        <div>
          <p className="text-xs font-bold text-slate-900">
            🧑‍⚖️ Judge {judge.name}
          </p>
          <p className="text-xs text-slate-500">
            🦐 {progress.scoredPrawnsCount} of {progress.totalPrawnsCount} prawns scored
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            aria-live="polite"
            data-testid="judge-save-indicator"
            className={`text-xs font-medium ${
              saveState === 'error'
                ? 'text-rose-700'
                : saveState === 'retrying'
                  ? 'text-amber-700'
                  : saveState === 'saved'
                    ? 'text-emerald-700'
                    : 'text-slate-500'
            }`}
          >
            {saveState === 'saving'
              ? 'Saving…'
              : saveState === 'saved'
                ? 'Saved ✓'
                : saveState === 'retrying'
                  ? "Couldn't save, retrying"
                  : saveState === 'error'
                    ? "Couldn't save"
                    : 'Saved ✓'}
          </span>

          <button
            type="button"
            onClick={() =>
              setViewMode((prev) => (prev === 'review' ? 'prawn' : 'review'))
            }
            className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            {viewMode === 'review' ? '← Back to Prawns' : '🏁 Finish & Pick Winner'}
          </button>
        </div>
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800"
        >
          ❌ {errorMessage}
        </div>
      ) : null}

      {/* Prawn Stepper Pills */}
      <div
        ref={prawnTopRef}
        className="flex scroll-mt-4 items-center gap-1.5 overflow-x-auto pb-1"
      >
        {prawns.map((p, idx) => {
          const summary = review.prawnSummaries.find((s) => s.prawnId === p.id)
          const isCurrent = viewMode === 'prawn' && activePrawnIndex === idx
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                setActivePrawnIndex(idx)
                setViewMode('prawn')
              }}
              className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                isCurrent
                  ? 'bg-amber-600 text-white shadow-xs'
                  : summary?.isComplete
                    ? 'border border-emerald-300 bg-emerald-50 text-emerald-900'
                    : 'border border-slate-200 bg-white text-slate-700'
              }`}
            >
              Prawn {p.label} {summary?.isComplete ? '✓' : ''}
            </button>
          )
        })}
        <button
          type="button"
          onClick={() => setViewMode('review')}
          className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
            viewMode === 'review'
              ? 'bg-slate-900 text-white'
              : 'border border-slate-300 bg-white text-slate-800'
          }`}
        >
          Review ({progress.scoredPrawnsCount}/{progress.totalPrawnsCount})
        </button>
      </div>

      {viewMode === 'prawn' && currentPrawn ? (
        <section className="space-y-5 rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-amber-600 text-xl font-extrabold text-white shadow-xs">
                {currentPrawn.label}
              </span>
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-amber-800">
                  Prawn {activePrawnIndex + 1} of {prawns.length} · Plate {currentPrawn.label}
                </span>
                <h1 className="text-2xl font-bold text-slate-900">
                  Prawn {currentPrawn.label}
                </h1>
              </div>
            </div>
            <div className="text-right">
              <span className="text-xs text-slate-500">Your Total</span>
              <p className="text-lg font-bold text-amber-900">
                {review.prawnSummaries.find(
                  (s) => s.prawnId === currentPrawn.id
                )?.judgeTotal ?? 0}{' '}
                pts
              </p>
            </div>
          </div>

          {/* Media Viewer (Issue #10) */}
          {currentPrawn.media.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
              No photos or videos attached for Prawn {currentPrawn.label}.
            </div>
          ) : (
            <div className="space-y-3">
              {currentPrawn.media.map((m) => (
                <div
                  key={m.id}
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-950"
                >
                  {m.signed_url ? (
                    m.kind === 'video' ? (
                      <video
                        src={m.signed_url}
                        controls
                        playsInline
                        className="max-h-80 w-full object-contain"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setLightboxMedia(m)
                          setZoomed(false)
                          lightboxDialogRef.current?.showModal()
                        }}
                        className="group relative block w-full focus:outline-none"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={m.signed_url}
                          alt={
                            m.caption || `Prawn ${currentPrawn.label} photo`
                          }
                          className="max-h-80 w-full object-contain"
                        />
                        <span className="absolute right-2.5 bottom-2.5 rounded-lg bg-black/70 px-2.5 py-1 text-[11px] font-semibold text-white">
                          🔍 Tap to zoom full-screen
                        </span>
                      </button>
                    )
                  ) : null}
                  {m.caption ? (
                    <p className="bg-white px-3.5 py-2 text-xs text-slate-700">
                      {m.caption}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          )}

          {/* Criteria 1-10 Tap Rows (Issue #11) */}
          <div className="space-y-4 pt-1">
            {criteria.map((crit) => {
              const currentScore = scores.find(
                (s) =>
                  s.prawn_id === currentPrawn.id && s.criterion_id === crit.id
              )?.value

              return (
                <div
                  key={crit.id}
                  className="rounded-xl border border-slate-200/90 bg-slate-50/60 p-3.5"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-slate-900">
                        {crit.name}
                        {Number(crit.weight) !== 1 ? (
                          <span className="ml-1.5 text-xs font-medium text-amber-800">
                            (×{crit.weight})
                          </span>
                        ) : null}
                      </p>
                      {crit.description ? (
                        <p className="text-xs text-slate-500">
                          {crit.description}
                        </p>
                      ) : null}
                    </div>
                    <span className="text-xs font-bold text-amber-900">
                      {currentScore ? `${currentScore} / 10` : 'Not scored'}
                    </span>
                  </div>

                  <div
                    role="group"
                    aria-label={`Score ${crit.name} from 1 to 10`}
                    className="mt-2.5 grid grid-cols-5 gap-1.5 sm:grid-cols-10"
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((num) => {
                      const active = currentScore === num
                      return (
                        <button
                          key={num}
                          type="button"
                          onClick={() =>
                            handleSelectScore(currentPrawn.id, crit.id, num)
                          }
                          className={`flex h-10 items-center justify-center rounded-xl text-sm font-bold transition ${
                            active
                              ? 'bg-amber-600 text-white shadow-xs ring-2 ring-amber-600/30'
                              : 'border border-slate-300 bg-white text-slate-800 hover:bg-amber-50'
                          }`}
                        >
                          {num}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>

          {/* Optional Prawn Comment (Issues #11, #30) */}
          <div>
            <label
              htmlFor={`comment-${currentPrawn.id}`}
              className="block text-xs font-semibold text-slate-700"
            >
              💬 Leave a cheeky comment for Prawn {currentPrawn.label} (optional)
            </label>
            <textarea
              id={`comment-${currentPrawn.id}`}
              rows={2}
              value={commentsByPrawn[currentPrawn.id] ?? ''}
              onChange={(e) => handleChangeComment(currentPrawn.id, e.target.value)}
              onBlur={(e) => handleSaveComment(currentPrawn.id, e.target.value)}
              placeholder='e.g. "Spotless peel!" or "Looks like it lost a fight with the shell 😂"'
              className="mt-1 block w-full rounded-xl border border-slate-300 bg-white p-2.5 text-sm text-slate-900 focus:border-amber-600 focus:outline-none"
            />
          </div>

          {/* Previous / Next Prawn Navigation */}
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              disabled={activePrawnIndex === 0}
              onClick={() => setActivePrawnIndex((i) => Math.max(0, i - 1))}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 disabled:opacity-40"
            >
              ← Previous Prawn
            </button>

            {activePrawnIndex < prawns.length - 1 ? (
              <button
                type="button"
                onClick={() =>
                  setActivePrawnIndex((i) => Math.min(prawns.length - 1, i + 1))
                }
                className="rounded-xl bg-amber-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-amber-700"
              >
                Next Prawn 🦐 →
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setViewMode('review')}
                className="rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                Check Scores &amp; Pick Winner 🏆 →
              </button>
            )}
          </div>
        </section>
      ) : (
        /* 3. Review & Submit Screen (Issues #12, #30) */
        <section className="space-y-5 rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              🏆 Your Prawn Leaderboard
            </h1>
            <p className="mt-0.5 text-xs text-slate-600">
              Here&apos;s how your scores stack up! Tap any prawn if you want to change its scores.
            </p>
          </div>

          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {review.prawnSummaries.map((row) => {
              const prawnIdx = prawns.findIndex((p) => p.id === row.prawnId)
              const isTopPick = review.resolvedTopPickPrawnId === row.prawnId
              return (
                <li key={row.prawnId}>
                  <button
                    type="button"
                    onClick={() => {
                      if (prawnIdx !== -1) {
                        setActivePrawnIndex(prawnIdx)
                        setViewMode('prawn')
                      }
                    }}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-amber-50/50"
                  >
                    <div className="flex items-center gap-3">
                      <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-xs font-bold text-slate-800">
                        #{row.impliedPlace}
                      </span>
                      <div>
                        <p className="text-sm font-bold text-slate-900">
                          Prawn {row.label}{' '}
                          {isTopPick ? (
                            <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                              👑 Top Pick
                            </span>
                          ) : null}
                        </p>
                        <p className="text-xs text-slate-500">
                          {row.isComplete
                            ? '✅ All scored · Tap to change'
                            : `⚠️ ${row.missingCriteriaCount} score${row.missingCriteriaCount === 1 ? '' : 's'} left · Tap to finish`}
                        </p>
                      </div>
                    </div>

                    <span className="text-sm font-bold text-amber-900">
                      {row.judgeTotal} pts
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>

          {/* Conditional Top Pick tie-breaker prompt (Issues #12, #30) */}
          {review.requiresTopPickChoice ? (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-4">
              <p className="text-sm font-bold text-amber-950">
                🤝 Tie-Breaker! Pick Your #1 Favourite
              </p>
              <p className="mt-1 text-xs text-amber-900">
                You gave {review.highestPrawnIds.length} prawns the same top score ({review.highestTotal} pts)! Which one takes your crown? 👑
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {review.highestPrawnIds.map((pid) => {
                  const p = prawns.find((item) => item.id === pid)
                  const selected = review.resolvedTopPickPrawnId === pid
                  return (
                    <PendingButton
                      key={pid}
                      type="button"
                      pending={pendingTopPickId === pid}
                      disabled={pendingTopPickId !== null}
                      pendingLabel="Saving…"
                      onClick={() => handleSelectTopPick(pid)}
                      className={`rounded-xl px-4 py-2 text-xs font-bold transition disabled:opacity-60 ${
                        selected
                          ? 'bg-amber-600 text-white shadow-xs'
                          : 'border border-amber-300 bg-white text-amber-950 hover:bg-amber-100'
                      }`}
                    >
                      {selected ? '👑 ' : ''}Prawn {p?.label ?? '?'}
                    </PendingButton>
                  )
                })}
              </div>
            </div>
          ) : review.allPrawnsComplete && review.resolvedTopPickPrawnId ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-950">
              👑 Your <strong>Top Pick</strong> is{' '}
              <strong>
                Prawn{' '}
                {prawns.find((p) => p.id === review.resolvedTopPickPrawnId)
                  ?.label ?? '?'}
              </strong>{' '}
              ({review.highestTotal} pts) — your highest-scoring prawn!
            </div>
          ) : null}

          {review.blockingReasons.length > 0 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-amber-950">
              <p className="font-semibold">Almost ready! Just finish this first:</p>
              <ul className="mt-1 list-disc space-y-1 pl-4">
                {review.blockingReasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <PendingButton
            type="button"
            pending={isPending}
            pendingLabel="Locking in scores…"
            disabled={!review.canSubmit}
            onClick={handleSubmitScorecard}
            className="w-full rounded-xl bg-emerald-600 px-4 py-3.5 text-base font-bold text-white shadow-xs transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            🔒 Lock In My Scores! 🎉
          </PendingButton>
        </section>
      )}

      {/* Full-Screen Photo Lightbox Dialog with Zoom (Issue #10) */}
      <dialog
        ref={lightboxDialogRef}
        closedby="any"
        onClick={(e) => handleBackdropClose(e, lightboxDialogRef.current)}
        className="m-auto max-h-[92dvh] w-full max-w-3xl overflow-hidden rounded-2xl bg-slate-950 p-3 text-white shadow-2xl backdrop:bg-black/80"
      >
        <div className="flex items-center justify-between pb-2">
          <span className="text-xs font-semibold text-slate-300">
            {lightboxMedia?.caption || `Prawn ${currentPrawn?.label ?? ''}`}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setZoomed((z) => !z)}
              className="rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-700"
            >
              {zoomed ? 'Fit to Screen' : 'Zoom 2×'}
            </button>
            <button
              type="button"
              onClick={() => lightboxDialogRef.current?.close()}
              className="rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-700"
            >
              Close ✕
            </button>
          </div>
        </div>

        <div className="max-h-[80dvh] overflow-auto rounded-xl bg-black">
          {lightboxMedia?.signed_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={lightboxMedia.signed_url}
              alt={lightboxMedia.caption || 'Prawn full screen'}
              onClick={() => setZoomed((z) => !z)}
              className={`mx-auto transition-transform ${
                zoomed
                  ? 'w-[180%] max-w-none cursor-zoom-out'
                  : 'max-h-[78dvh] w-full cursor-zoom-in object-contain'
              }`}
            />
          ) : null}
        </div>
      </dialog>
    </div>
  )
}
