import { Suspense } from 'react'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import {
  JudgeWorkflowClient,
  type JudgeSessionPrawn,
} from './judge-workflow-client'
import {
  formatCompetitionDisplayName,
  sortPrawnsByLabel,
  type Criterion,
  type PrawnMedia,
  type ScoreRecord,
} from '@/lib/competition/domain'
import { JUDGE_SIGNED_URL_SECONDS } from '@/lib/supabase/signed-urls'

function createAnonJudgeSupabase(token: string) {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
      global: {
        headers: {
          'x-judge-token': token.trim(),
        },
      },
    }
  )
}

async function JudgeSessionContent({
  paramsPromise,
}: {
  paramsPromise: Promise<{ token: string }>
}) {
  const { token } = await paramsPromise
  const supabase = createAnonJudgeSupabase(token)

  const { data: sessionPayload, error } = await supabase.rpc(
    'judge_get_session',
    { p_token: token }
  )

  if (error || !sessionPayload || sessionPayload.status === 'invalid_token') {
    return (
      <div className="mx-auto max-w-sm rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-xs">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-100 text-2xl">
          🤔
        </div>
        <h1 className="mt-4 text-xl font-bold text-slate-900">
          Hmm, That Link Didn&apos;t Work 🤔
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
          This judging link is old or doesn&apos;t exist anymore. Ask the Host to send your fresh link on WhatsApp! 💬
        </p>
      </div>
    )
  }

  if (sessionPayload.status === 'setup') {
    return (
      <div className="mx-auto max-w-sm rounded-2xl border border-amber-200 bg-white p-6 text-center shadow-xs">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-2xl">
          🦐
        </div>
        <h1 className="mt-4 text-xl font-bold text-slate-900">
          Hold Your Prawns! ⏳
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
          Hey <strong>{sessionPayload.judge?.name}</strong>! 👋{' '}
          <strong>
            {formatCompetitionDisplayName({
              name: sessionPayload.competition?.name ?? '',
              year: sessionPayload.competition?.year ?? 0,
            })}
          </strong>{' '}
          isn&apos;t open for judging just yet. The peelers are still hard at work — tap this link again once the Host says &ldquo;Go!&rdquo; 🎉
        </p>
      </div>
    )
  }

  if (sessionPayload.status === 'closed') {
    return (
      <div className="mx-auto max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-2xl">
          🏆
        </div>
        <h1 className="mt-4 text-xl font-bold text-slate-900">
          That&apos;s a Wrap! 🎉
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
          Thanks for judging, <strong>{sessionPayload.judge?.name}</strong>! 🙌 Voting for{' '}
          <strong>
            {formatCompetitionDisplayName({
              name: sessionPayload.competition?.name ?? '',
              year: sessionPayload.competition?.year ?? 0,
            })}
          </strong>{' '}
          is now closed. Time to find out who peeled the champion prawn! 🦐👑
        </p>
      </div>
    )
  }

  // Stage is 'judging': generate expiring signed URLs for each prawn's media
  const rawPrawns = (sessionPayload.prawns ?? []) as {
    id: string
    label: string
    media: PrawnMedia[]
  }[]

  const bannerStoragePath =
    typeof sessionPayload.competition?.welcome_banner_path === 'string' &&
    sessionPayload.competition.welcome_banner_path.trim().length > 0
      ? sessionPayload.competition.welcome_banner_path.trim()
      : null

  const allPaths: string[] = []
  if (bannerStoragePath) {
    allPaths.push(bannerStoragePath)
  }
  for (const p of rawPrawns) {
    for (const m of p.media ?? []) {
      if (m.storage_path) allPaths.push(m.storage_path)
    }
  }

  const signedUrlByPath = new Map<string, string>()
  if (allPaths.length > 0) {
    const { data: signedList } = await supabase.storage
      .from('prawn-media')
      .createSignedUrls(allPaths, JUDGE_SIGNED_URL_SECONDS)
    for (const item of signedList ?? []) {
      if (item.path && item.signedUrl) {
        signedUrlByPath.set(item.path, item.signedUrl)
      }
    }
  }

  const prawnsWithSignedUrls: JudgeSessionPrawn[] = sortPrawnsByLabel(
    rawPrawns.map((p) => ({
      id: p.id,
      label: p.label,
      media: (p.media ?? []).map((m) => ({
        ...m,
        signed_url: signedUrlByPath.get(m.storage_path),
      })),
    }))
  )

  return (
    <JudgeWorkflowClient
      token={token}
      competition={{
        ...sessionPayload.competition,
        welcome_banner_url: bannerStoragePath
          ? signedUrlByPath.get(bannerStoragePath) ?? null
          : null,
      }}
      judge={sessionPayload.judge}
      criteria={(sessionPayload.criteria ?? []) as Criterion[]}
      prawns={prawnsWithSignedUrls}
      initialScores={(sessionPayload.scores ?? []) as ScoreRecord[]}
      initialComments={
        (sessionPayload.comments ?? []) as { prawn_id: string; comment: string }[]
      }
    />
  )
}

export default function JudgePage({
  params,
}: {
  params: Promise<{ token: string }>
}) {
  return (
    <main className="min-h-dvh bg-amber-50/40 px-4 py-6 text-slate-900">
      <Suspense
        fallback={
          <div className="mx-auto max-w-sm rounded-2xl border border-amber-200/80 bg-white p-6 text-center text-sm text-slate-500">
            Loading Judge Scorecard…
          </div>
        }
      >
        <JudgeSessionContent paramsPromise={params} />
      </Suspense>
    </main>
  )
}
