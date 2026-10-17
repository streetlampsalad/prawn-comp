import { Suspense } from 'react'
import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { HostJudgeScorecardClient } from './host-scorecard-client'
import type { Criterion, ScoreRecord } from '@/lib/competition/domain'

async function HostScorecardData({
  paramsPromise,
}: {
  paramsPromise: Promise<{ id: string; judgeId: string }>
}) {
  const { id, judgeId } = await paramsPromise
  const supabase = await createClient()

  const [
    { data: comp },
    { data: judge },
    { data: prawnsData },
    { data: criteriaData },
    { data: scoresData },
    { data: commentsData },
  ] = await Promise.all([
    supabase.from('competitions').select('id, name, stage').eq('id', id).single(),
    supabase
      .from('judges')
      .select('id, name, top_pick_prawn_id')
      .eq('id', judgeId)
      .eq('competition_id', id)
      .single(),
    supabase
      .from('prawns')
      .select('id, label')
      .eq('competition_id', id)
      .order('label', { ascending: true }),
    supabase
      .from('criteria')
      .select('id, name, description, weight, sort_order')
      .eq('competition_id', id)
      .order('sort_order', { ascending: true }),
    supabase
      .from('scores')
      .select('prawn_id, criterion_id, value')
      .eq('judge_id', judgeId),
    supabase
      .from('prawn_comments')
      .select('prawn_id, comment')
      .eq('judge_id', judgeId),
  ])

  if (!comp || !judge) {
    notFound()
  }

  return (
    <HostJudgeScorecardClient
      competitionId={comp.id}
      competitionName={comp.name}
      judgeId={judge.id}
      judgeName={judge.name}
      prawns={(prawnsData ?? []).map((p) => ({
        id: p.id,
        label: p.label ?? '?',
      }))}
      criteria={(criteriaData ?? []) as Criterion[]}
      initialScores={(scoresData ?? []) as ScoreRecord[]}
      initialComments={
        (commentsData ?? []) as { prawn_id: string; comment: string }[]
      }
      initialTopPickPrawnId={judge.top_pick_prawn_id}
    />
  )
}

export default function HostJudgeScorecardPage({
  params,
}: {
  params: Promise<{ id: string; judgeId: string }>
}) {
  return (
    <Suspense
      fallback={
        <div className="rounded-2xl border border-amber-200/80 bg-white p-6 text-sm text-slate-500">
          Loading Judge Scorecard form…
        </div>
      }
    >
      <HostScorecardData paramsPromise={params} />
    </Suspense>
  )
}
