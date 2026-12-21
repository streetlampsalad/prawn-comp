'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { PendingButton } from '@/components/pending-button'
import { submitHostBehalfScorecardAction } from '@/app/host/actions/judging'
import {
  evaluateJudgeScorecardReview,
  type Criterion,
  type ScoreRecord,
} from '@/lib/competition/domain'

export function HostJudgeScorecardClient({
  competitionId,
  competitionName,
  judgeId,
  judgeName,
  prawns,
  criteria,
  initialScores,
  initialComments,
  initialTopPickPrawnId,
}: {
  competitionId: string
  competitionName: string
  judgeId: string
  judgeName: string
  prawns: { id: string; label: string }[]
  criteria: Criterion[]
  initialScores: ScoreRecord[]
  initialComments: { prawn_id: string; comment: string }[]
  initialTopPickPrawnId: string | null
}) {
  const router = useRouter()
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
    initialTopPickPrawnId
  )
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  const review = evaluateJudgeScorecardReview({
    prawns,
    criteria: criteria.map((c) => ({ id: c.id, weight: Number(c.weight) })),
    scores,
    chosenTopPickPrawnId: chosenTopPickId,
  })

  function setScore(prawnId: string, criterionId: string, value: number) {
    setScores((prev) => {
      const filtered = prev.filter(
        (s) => !(s.prawn_id === prawnId && s.criterion_id === criterionId)
      )
      return [...filtered, { prawn_id: prawnId, criterion_id: criterionId, value }]
    })
    setChosenTopPickId(null)
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (isPending) return
    setError(null)
    startTransition(async () => {
      const res = await submitHostBehalfScorecardAction({
        competitionId,
        judgeId,
        scores: scores.map((s) => ({
          prawnId: s.prawn_id,
          criterionId: s.criterion_id,
          value: s.value,
        })),
        comments: prawns.map((p) => ({
          prawnId: p.id,
          comment: commentsByPrawn[p.id] ?? '',
        })),
        chosenTopPickPrawnId: review.resolvedTopPickPrawnId,
      })

      if (!res.ok) {
        setError(res.error ?? 'Failed to submit Scorecard on behalf of Judge.')
      } else {
        router.push(`/host/competitions/${competitionId}/judges`)
      }
    })
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <Link
          href={`/host/competitions/${competitionId}/judges`}
          className="text-xs font-semibold text-amber-800 hover:underline"
        >
          ← Back to {competitionName}
        </Link>
        <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">
          Entered by Host
        </span>
      </div>

      <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
        <h1 className="text-xl font-bold text-slate-900">
          Enter Scorecard for {judgeName}
        </h1>
        <p className="mt-1 text-xs text-slate-600">
          Use this form when a Judge sends their scores over WhatsApp. Submitting marks this Scorecard as{' '}
          <strong>entered by host</strong>.
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          {prawns.map((prawn) => {
            const summary = review.prawnSummaries.find(
              (s) => s.prawnId === prawn.id
            )
            return (
              <div
                key={prawn.id}
                className="space-y-3 rounded-xl border border-slate-200 p-4"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-slate-900">
                    Prawn {prawn.label}
                  </h2>
                  <span className="text-xs font-bold text-amber-900">
                    Judge Total: {summary?.judgeTotal ?? 0} pts
                  </span>
                </div>

                {criteria.map((crit) => {
                  const val = scores.find(
                    (s) =>
                      s.prawn_id === prawn.id && s.criterion_id === crit.id
                  )?.value

                  return (
                    <div key={crit.id} className="space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="font-semibold text-slate-800">
                          {crit.name}{' '}
                          {Number(crit.weight) !== 1
                            ? `(×${crit.weight})`
                            : ''}
                        </span>
                        <span className="font-bold text-amber-800">
                          {val ? `${val}/10` : 'Not scored'}
                        </span>
                      </div>

                      <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-10">
                        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((num) => (
                          <button
                            key={num}
                            type="button"
                            onClick={() => setScore(prawn.id, crit.id, num)}
                            className={`flex h-9 items-center justify-center rounded-lg text-xs font-bold ${
                              val === num
                                ? 'bg-amber-600 text-white'
                                : 'border border-slate-300 bg-white text-slate-800 hover:bg-amber-50'
                            }`}
                          >
                            {num}
                          </button>
                        ))}
                      </div>
                    </div>
                  )
                })}

                <div>
                  <label
                    htmlFor={`host-comment-${prawn.id}`}
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Optional Comment for Prawn {prawn.label}
                  </label>
                  <input
                    id={`host-comment-${prawn.id}`}
                    type="text"
                    value={commentsByPrawn[prawn.id] ?? ''}
                    onChange={(e) =>
                      setCommentsByPrawn((prev) => ({
                        ...prev,
                        [prawn.id]: e.target.value,
                      }))
                    }
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
              </div>
            )
          })}

          {review.requiresTopPickChoice ? (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-4">
              <p className="text-xs font-bold text-amber-950">
                Choose {judgeName}&apos;s Top Pick (Tie-Breaker)
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {review.highestPrawnIds.map((pid) => {
                  const p = prawns.find((item) => item.id === pid)
                  const selected = review.resolvedTopPickPrawnId === pid
                  return (
                    <button
                      key={pid}
                      type="button"
                      onClick={() => setChosenTopPickId(pid)}
                      className={`rounded-xl px-3.5 py-1.5 text-xs font-bold ${
                        selected
                          ? 'bg-amber-600 text-white'
                          : 'border border-amber-300 bg-white text-amber-950'
                      }`}
                    >
                      {selected ? '⭐ ' : ''}Prawn {p?.label ?? '?'}
                    </button>
                  )
                })}
              </div>
            </div>
          ) : null}

          {review.blockingReasons.length > 0 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-xs text-amber-950">
              {review.blockingReasons.join(' ')}
            </div>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800"
            >
              ❌ {error}
            </div>
          ) : null}

          <PendingButton
            type="submit"
            pending={isPending}
            pendingLabel="Submitting Scorecard…"
            disabled={!review.canSubmit}
            className="w-full rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
          >
            Submit Scorecard for {judgeName} (Marked Entered by Host)
          </PendingButton>
        </form>
      </section>
    </div>
  )
}
