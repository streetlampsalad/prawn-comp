import { Suspense } from 'react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { evaluateStartJudgingChecklist } from '@/lib/competition/domain'
import {
  hostTabHref,
  resolveHostNextAction,
  resolveHostTabHints,
  type HostProgressSummary,
} from '@/lib/competition/host-tabs'
import { CompetitionTabNav } from './competition-tab-nav'

async function CompetitionHeader({
  paramsPromise,
}: {
  paramsPromise: Promise<{ id: string }>
}) {
  const { id } = await paramsPromise
  const supabase = await createClient()

  // Small, cheap queries only: this header renders on every tab.
  const [
    { data: competition },
    { data: prawns },
    { count: criteriaCount },
    { data: judges },
    { data: reveal },
  ] = await Promise.all([
    supabase
      .from('competitions')
      .select('id, name, year, stage, rules')
      .eq('id', id)
      .maybeSingle(),
    supabase.from('prawns').select('id, peeler_id, label').eq('competition_id', id),
    supabase
      .from('criteria')
      .select('id', { count: 'exact', head: true })
      .eq('competition_id', id),
    supabase
      .from('judges')
      .select('id, name, nominator_peeler_id, submitted_at, excluded')
      .eq('competition_id', id),
    supabase.from('reveals').select('id').eq('competition_id', id).maybeSingle(),
  ])

  if (!competition) {
    notFound()
  }

  const checklist = evaluateStartJudgingChecklist({
    prawns: (prawns ?? []).map((p) => ({
      id: p.id,
      peeler_id: p.peeler_id,
      peeler_name: 'Peeler',
      label: p.label,
    })),
    criteriaCount: criteriaCount ?? 0,
    rulesText: competition.rules ?? '',
    judges: (judges ?? []).map((j) => ({
      id: j.id,
      name: j.name,
      nominator_peeler_id: j.nominator_peeler_id,
    })),
  })

  const countedJudges = (judges ?? []).filter((j) => !j.excluded)
  const summary: HostProgressSummary = {
    stage: competition.stage,
    prawnCount: prawns?.length ?? 0,
    criteriaCount: criteriaCount ?? 0,
    startJudgingReady: checklist.ready,
    judgeCount: countedJudges.length,
    submittedJudgeCount: countedJudges.filter((j) => Boolean(j.submitted_at)).length,
    hasReveal: Boolean(reveal),
  }
  const nextAction = resolveHostNextAction(summary)
  const hints = resolveHostTabHints(summary)

  const stageBadge =
    competition.stage === 'setup'
      ? 'bg-amber-100 text-amber-900'
      : competition.stage === 'judging'
        ? 'bg-emerald-100 text-emerald-900'
        : 'bg-slate-200 text-slate-800'

  return (
    <header className="sticky top-[61px] z-[5] -mx-4 space-y-2 border-b border-amber-200/60 bg-amber-50/95 px-4 pt-2 backdrop-blur-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <Link
            href="/host"
            className="text-xs font-semibold text-amber-800 hover:underline"
          >
            ← Host Dashboard
          </Link>
          <h1 className="truncate text-base font-bold tracking-tight text-slate-900">
            {competition.name}{' '}
            <span className="font-medium text-slate-500">({competition.year})</span>
          </h1>
        </div>
        <span
          className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${stageBadge}`}
        >
          Stage: {competition.stage.toUpperCase()}
        </span>
      </div>

      <Link
        href={hostTabHref(id, nextAction.tab)}
        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 ${
          nextAction.tone === 'ready'
            ? 'border-amber-300 bg-amber-100/70 text-amber-950 hover:bg-amber-100'
            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
        }`}
      >
        <span>
          <span className="mr-1.5 font-bold uppercase tracking-wide text-[10px] text-slate-500">
            Next
          </span>
          {nextAction.label}
          {nextAction.detail ? (
            <span className="ml-1.5 font-normal text-slate-600">
              · {nextAction.detail}
            </span>
          ) : null}
        </span>
        <span aria-hidden="true">→</span>
      </Link>

      <CompetitionTabNav competitionId={id} hints={hints} />
    </header>
  )
}

export default function CompetitionLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ id: string }>
}) {
  return (
    <div className="space-y-5">
      <Suspense
        fallback={
          <div className="h-24 animate-pulse rounded-2xl bg-amber-100/40 motion-reduce:animate-none" />
        }
      >
        <CompetitionHeader paramsPromise={params} />
      </Suspense>
      {children}
    </div>
  )
}
