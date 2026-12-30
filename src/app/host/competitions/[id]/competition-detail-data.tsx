import { Suspense } from 'react'

import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { resolveSiteOrigin } from '@/lib/site-url'
import { hasAiJudgeKey, hasGeminiApiKey } from '@/lib/gemini/adapter'
import { HostCompetitionProvider } from './_components/host-competition-context'
import { SetupTab } from './_components/setup-tab'
import { JudgesTab } from './_components/judges-tab'
import { ResultsTab } from './_components/results-tab'
import { RevealTab } from './_components/reveal-tab'
import { SettingsTab } from './_components/settings-tab'
import {
  sortPastWinsAscending,
  type Competition,
  type CompetitionMoment,
  type Judge,
  type Peeler,
  type Prawn,
} from '@/lib/competition/domain'
import { HOST_TAB_LABELS, type HostTab } from '@/lib/competition/host-tabs'
import { resolveHostTabDataNeeds } from '@/lib/competition/host-tab-data'
import {
  listPosterPaths,
  resultsPosterFolder,
  type ResultsPosterFile,
} from '@/lib/competition/poster'
import { HOST_SIGNED_URL_SECONDS } from '@/lib/supabase/signed-urls'

/** Runs `run` only when the tab needs that data; otherwise resolves to `{ data: null }`. */
function when<T>(
  needed: boolean,
  run: () => PromiseLike<{ data: T | null }>,
): PromiseLike<{ data: T | null }> {
  return needed ? run() : Promise.resolve({ data: null as T | null })
}

async function CompetitionDetailData({
  paramsPromise,
  tab,
}: {
  paramsPromise: Promise<{ id: string }>
  tab: HostTab
}) {
  const { id } = await paramsPromise
  const supabase = await createClient()
  const headerStore = await headers()
  const needs = resolveHostTabDataNeeds(tab)

  const siteOrigin = resolveSiteOrigin({
    headerOrigin: headerStore.get('origin'),
    headerHost: headerStore.get('x-forwarded-host') ?? headerStore.get('host'),
    headerProto: headerStore.get('x-forwarded-proto'),
  })

  const [
    { data: compData },
    { data: peelersData },
    { data: pastWinsData },
    { data: criteriaData },
    { data: prawnsData },
    { data: mediaData },
    { data: judgesData },
    { data: scoresData },
    { data: commentsData },
    { data: aiVerdictsData },
    { data: aiVerdictScoresData },
    { data: aiVerdictCommentsData },
    { data: revealData },
    { data: revealLinesData },
    { data: revealClipsData },
    { data: momentsData },
    { data: cartoonData },
  ] = await Promise.all([
    supabase
      .from('competitions')
      .select(
        'id, name, year, deadline, rules, stage, welcome_banner_path, ai_judge_enabled, ai_judge_count_in_results, ai_judge_tone, active_ai_verdict_id, ai_last_model_id, location_nickname, location_address, location_place_id, location_lat, location_lng, created_at',
      )
      .eq('id', id)
      .single(),
    when(needs.has('peelers'), () =>
      supabase
        .from('peelers')
        .select('id, name')
        .order('name', { ascending: true }),
    ),
    when(needs.has('pastWins'), () =>
      supabase
        .from('peeler_past_wins')
        .select('id, peeler_id, year, created_at')
        .order('year', { ascending: true }),
    ),
    when(needs.has('criteria'), () =>
      supabase
        .from('criteria')
        .select('id, competition_id, name, description, weight, sort_order')
        .eq('competition_id', id)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true }),
    ),
    when(needs.has('prawns'), () =>
      supabase
        .from('prawns')
        .select(
          'id, competition_id, peeler_id, label, disqualified, tiebreak_position, created_at',
        )
        .eq('competition_id', id)
        .order('label', { ascending: true })
        .order('created_at', { ascending: true }),
    ),
    when(needs.has('prawnMedia'), () =>
      supabase
        .from('prawn_media')
        .select(
          'id, competition_id, prawn_id, storage_path, kind, mime_type, byte_size, caption, sort_order, created_at',
        )
        .eq('competition_id', id)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true }),
    ),
    when(needs.has('judges'), () =>
      supabase
        .from('judges')
        .select(
          'id, competition_id, name, phone, nominator_peeler_id, invite_token, opened_at, rules_confirmed_at, submitted_at, entered_by_host, excluded, top_pick_prawn_id, created_at',
        )
        .eq('competition_id', id)
        .order('created_at', { ascending: true }),
    ),
    when(needs.has('scores'), () =>
      supabase
        .from('scores')
        .select('judge_id, prawn_id, criterion_id, value')
        .eq('competition_id', id),
    ),
    when(needs.has('comments'), () =>
      supabase
        .from('prawn_comments')
        .select('judge_id, prawn_id, comment, hidden_in_reveal')
        .eq('competition_id', id),
    ),
    when(needs.has('aiVerdicts'), () =>
      supabase
        .from('ai_verdicts')
        .select(
          'id, competition_id, model_id, status, gemini_interaction_id, started_at, finished_at, tokens_used, error_message, raw_error_code, raw_error_status, raw_error_message, attempt_count, overall_commentary, top_pick_prawn_id, tone, judges_seen_count, created_at',
        )
        .eq('competition_id', id)
        .order('started_at', { ascending: false }),
    ),
    when(needs.has('aiVerdictScores'), () =>
      supabase
        .from('ai_verdict_scores')
        .select('id, verdict_id, competition_id, prawn_id, criterion_id, value')
        .eq('competition_id', id),
    ),
    when(needs.has('aiVerdictComments'), () =>
      supabase
        .from('ai_verdict_comments')
        .select('id, verdict_id, competition_id, prawn_id, comment')
        .eq('competition_id', id),
    ),
    when(needs.has('reveal'), () =>
      supabase
        .from('reveals')
        .select(
          'id, competition_id, status, plan_fingerprint, error_message, location_briefing, briefing_status, briefing_error, song_status, song_source, song_path, song_lyrics, song_error, song_fingerprint, created_at, updated_at',
        )
        .eq('competition_id', id)
        .maybeSingle(),
    ),
    when(needs.has('revealLines'), () =>
      supabase
        .from('reveal_lines')
        .select(
          'id, reveal_id, beat_key, text, edited_by_host, source_fingerprint, model_id, audio_path, audio_status, audio_error',
        )
        .eq('competition_id', id),
    ),
    when(needs.has('revealClips'), () =>
      supabase
        .from('reveal_clips')
        .select(
          'id, reveal_id, kind, place, prawn_id, target_seconds, status, model_id, completed_turns, last_completed_interaction_id, gemini_interaction_id, storage_path, error_message, raw_error_code, raw_error_status, raw_error_message, attempt_count, source_fingerprint, updated_at',
        )
        .eq('competition_id', id)
        .order('place', { ascending: false }),
    ),
    when(needs.has('moments'), () =>
      supabase
        .from('competition_moments')
        .select(
          'id, competition_id, sort_order, text, media_path, media_kind, mime_type, created_at, updated_at',
        )
        .eq('competition_id', id)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true }),
    ),
    when(needs.has('cartoonPortraits'), () =>
      supabase
        .from('peelers')
        .select('id, cartoon_portrait_path, cartoon_status')
        .eq('cartoon_status', 'ready'),
    ),
  ])

  if (!compData) {
    notFound()
  }

  const allPastWins = sortPastWinsAscending(
    (pastWinsData ?? []),
  )
  const cartoonUrlByPeelerId = new Map<string, string>()
  const cartoonPaths = (cartoonData ?? [])
    .map((c) => c.cartoon_portrait_path)
    .filter((p): p is string => Boolean(p))
  if (cartoonPaths.length > 0) {
    const { data: signedCartoons } = await supabase.storage
      .from('peeler-portraits')
      .createSignedUrls(cartoonPaths, HOST_SIGNED_URL_SECONDS)
    for (const cartoon of cartoonData ?? []) {
      const url = signedCartoons?.find(
        (item) => item.path === cartoon.cartoon_portrait_path,
      )?.signedUrl
      if (url) cartoonUrlByPeelerId.set(cartoon.id, url)
    }
  }
  const peelers: Peeler[] = ((peelersData ?? [])).map((peeler) => ({
    ...peeler,
    cartoon_portrait_url: cartoonUrlByPeelerId.get(peeler.id) ?? null,
    past_wins: allPastWins.filter((w) => w.peeler_id === peeler.id),
  }))
  const peelerNameById = new Map(peelers.map((p) => [p.id, p.name]))

  // Generate expiring signed URLs (1 hour) for the media + welcome banner, only on tabs that show them
  const allMediaRows = (mediaData ?? [])
  const signedUrlByPath = new Map<string, string>()
  const pathsToSign = [
    ...allMediaRows.map((m) => m.storage_path),
    needs.has('welcomeBanner') ? (compData.welcome_banner_path ?? '') : '',
  ].filter(Boolean)

  if (pathsToSign.length > 0) {
    const { data: signedList } = await supabase.storage
      .from('prawn-media')
      .createSignedUrls(pathsToSign, HOST_SIGNED_URL_SECONDS)
    for (const item of signedList ?? []) {
      if (item.path && item.signedUrl) {
        signedUrlByPath.set(item.path, item.signedUrl)
      }
    }
  }

  const competitionWithBanner: Competition = {
    ...compData,
    welcome_banner_url:
      needs.has('welcomeBanner') && compData.welcome_banner_path
        ? (signedUrlByPath.get(compData.welcome_banner_path) ?? null)
        : null,
  }

  const prawns: Prawn[] = (prawnsData ?? []).map((p) => ({
    id: p.id,
    competition_id: p.competition_id,
    peeler_id: p.peeler_id,
    peeler_name: peelerNameById.get(p.peeler_id) ?? 'Peeler',
    label: p.label,
    disqualified: Boolean(p.disqualified),
    tiebreak_position: p.tiebreak_position ?? null,
    media: allMediaRows
      .filter((m) => m.prawn_id === p.id)
      .map((m) => ({
        ...m,
        signed_url: signedUrlByPath.get(m.storage_path),
      })),
  }))

  const judges: Judge[] = (judgesData ?? []).map((j) => ({
    ...j,
    nominator_name: j.nominator_peeler_id
      ? (peelerNameById.get(j.nominator_peeler_id) ?? null)
      : null,
  }))

  const rawMoments = (momentsData ?? [])
  const momentPathsToSign = rawMoments
    .map((m) => m.media_path)
    .filter((p): p is string => Boolean(p))
  const momentSignedUrlByPath = new Map<string, string>()
  if (momentPathsToSign.length > 0) {
    const { data: signedMomentList } = await supabase.storage
      .from('competition-moments')
      .createSignedUrls(momentPathsToSign, HOST_SIGNED_URL_SECONDS)
    for (const item of signedMomentList ?? []) {
      if (item.path && item.signedUrl) {
        momentSignedUrlByPath.set(item.path, item.signedUrl)
      }
    }
  }
  const moments: CompetitionMoment[] = rawMoments.map((m) => ({
    ...m,
    signed_url: m.media_path
      ? (momentSignedUrlByPath.get(m.media_path) ?? null)
      : null,
  }))

  let resultsPosters: ResultsPosterFile[] = []
  if (needs.has('resultsPosters')) {
    const { data: files } = await supabase.storage
      .from('reveal-media')
      .list(resultsPosterFolder(id))
    const posterPaths = listPosterPaths(id, (files ?? []).map((file) => file.name))
    if (posterPaths.length > 0) {
      const { data: signedPosters } = await supabase.storage
        .from('reveal-media')
        .createSignedUrls(posterPaths, HOST_SIGNED_URL_SECONDS)
      resultsPosters = posterPaths.flatMap((path) => {
        const url = signedPosters?.find((item) => item.path === path)?.signedUrl
        return url ? [{ path, url }] : []
      })
    }
  }

  return (
    <HostCompetitionProvider
      tab={tab}
      competition={competitionWithBanner}
      peelers={peelers}
      criteria={(criteriaData ?? [])}
      prawns={prawns}
      judges={judges}
      scores={(scoresData ?? [])}
      comments={(commentsData ?? [])}
      aiVerdicts={(aiVerdictsData ?? [])}
      aiVerdictScores={(aiVerdictScoresData ?? [])}
      aiVerdictComments={(aiVerdictCommentsData ?? [])}
      pastWins={allPastWins}
      reveal={revealData ?? null}
      revealLines={(revealLinesData ?? [])}
      revealClips={(revealClipsData ?? [])}
      moments={moments}
      resultsPosters={resultsPosters}
      siteOrigin={siteOrigin}
      geminiApiKeyConfigured={hasGeminiApiKey()}
      aiJudgeKeyConfigured={hasAiJudgeKey()}
    >
      <TabContent tab={tab} />
    </HostCompetitionProvider>
  )
}

function TabContent({ tab }: { tab: HostTab }) {
  switch (tab) {
    case 'setup':
      return <SetupTab />
    case 'judges':
      return <JudgesTab />
    case 'results':
      return <ResultsTab />
    case 'reveal':
      return <RevealTab />
    case 'settings':
      return <SettingsTab />
  }
}

/** The page body of one Host dashboard tab: loads the competition and renders the tab. */
export function CompetitionTabPage({
  params,
  tab,
}: {
  params: Promise<{ id: string }>
  tab: HostTab
}) {
  return (
    <Suspense
      fallback={
        <div className="rounded-2xl border border-amber-200/80 bg-white p-6 text-sm text-slate-500">
          Loading {HOST_TAB_LABELS[tab]}…
        </div>
      }
    >
      <CompetitionDetailData paramsPromise={params} tab={tab} />
    </Suspense>
  )
}
