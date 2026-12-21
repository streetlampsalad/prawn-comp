import { Suspense } from 'react'
import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { hostTabHref, resolveDefaultHostTab } from '@/lib/competition/host-tabs'

async function RedirectToDefaultTab({
  paramsPromise,
}: {
  paramsPromise: Promise<{ id: string }>
}): Promise<never> {
  const { id } = await paramsPromise
  const supabase = await createClient()
  const [{ data: competition }, { data: reveal }] = await Promise.all([
    supabase.from('competitions').select('id, stage').eq('id', id).maybeSingle(),
    supabase.from('reveals').select('id').eq('competition_id', id).maybeSingle(),
  ])
  if (!competition) {
    notFound()
  }
  redirect(
    hostTabHref(
      id,
      resolveDefaultHostTab({
        stage: competition.stage,
        hasReveal: Boolean(reveal),
      })
    )
  )
}

/** `/host/competitions/[id]` has no content of its own: it opens the tab for the current stage. */
export default function CompetitionIndexPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  return (
    <Suspense
      fallback={
        <div className="rounded-2xl border border-amber-200/80 bg-white p-6 text-sm text-slate-500">
          Opening competition…
        </div>
      }
    >
      <RedirectToDefaultTab paramsPromise={params} />
    </Suspense>
  )
}
