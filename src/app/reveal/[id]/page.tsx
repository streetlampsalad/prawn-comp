import { Suspense } from 'react'
import { after } from 'next/server'
import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { isHostEmail } from '@/lib/auth/host'
import { deriveReferencePrawns } from '@/lib/gemini/calibration'
import {
  calculateCompetitionResults,
  resolveChampionPastWinStatus,
  sortPastWinsAscending,
  type Competition,
  type Judge,
  type Peeler,
  type Prawn,
} from '@/lib/competition/domain'
import {
  buildRevealPlan,
  canCreateReveal,
  generateRevealCartoonSnapshotPath,
  isRevealClipStuckGenerating,
  mayRevealSwear,
  type RevealClipRecord,
  type RevealLineRecord,
} from '@/lib/competition/reveal'
import { AdultRevealGate } from './adult-reveal-gate'
import { RevealPlayerClient } from './reveal-player-client'
import { REVEAL_SIGNED_URL_SECONDS } from '@/lib/supabase/signed-urls'

export const maxDuration = 300

async function RevealPageData({
  paramsPromise,
  searchParamsPromise,
}: {
  paramsPromise: Promise<{ id: string }>
  searchParamsPromise: Promise<{ preview?: string }>
}) {
  const [{ id }, searchParams] = await Promise.all([
    paramsPromise,
    searchParamsPromise,
  ])
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }
  if (!isHostEmail(user.email)) {
    redirect('/login?error=unauthorized')
  }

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
    { data: cartoonSnapshotFiles },
    { data: momentsData },
  ] = await Promise.all([
    supabase
      .from('competitions')
      .select(
        'id, name, year, deadline, rules, stage, welcome_banner_path, ai_judge_enabled, ai_judge_count_in_results, ai_judge_tone, active_ai_verdict_id, ai_last_model_id, location_nickname, location_address, location_place_id, location_lat, location_lng, created_at'
      )
      .eq('id', id)
      .single(),
    supabase.from('peelers').select('id, name').order('name', { ascending: true }),
    supabase
      .from('peeler_past_wins')
      .select('id, peeler_id, year, created_at')
      .order('year', { ascending: true }),
    supabase
      .from('criteria')
      .select('id, competition_id, name, description, weight, sort_order')
      .eq('competition_id', id)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true }),
    supabase
      .from('prawns')
      .select('id, competition_id, peeler_id, label, disqualified, tiebreak_position, created_at')
      .eq('competition_id', id)
      .order('label', { ascending: true })
      .order('created_at', { ascending: true }),
    supabase
      .from('prawn_media')
      .select(
        'id, competition_id, prawn_id, storage_path, kind, mime_type, byte_size, caption, sort_order, created_at'
      )
      .eq('competition_id', id)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true }),
    supabase
      .from('judges')
      .select(
        'id, competition_id, name, phone, nominator_peeler_id, invite_token, opened_at, rules_confirmed_at, submitted_at, entered_by_host, excluded, top_pick_prawn_id, created_at'
      )
      .eq('competition_id', id)
      .order('created_at', { ascending: true }),
    supabase
      .from('scores')
      .select('judge_id, prawn_id, criterion_id, value')
      .eq('competition_id', id),
    supabase
      .from('prawn_comments')
      .select('judge_id, prawn_id, comment, hidden_in_reveal')
      .eq('competition_id', id),
    supabase
      .from('ai_verdicts')
      .select(
        'id, competition_id, model_id, status, gemini_interaction_id, started_at, finished_at, tokens_used, error_message, raw_error_code, raw_error_status, raw_error_message, attempt_count, overall_commentary, top_pick_prawn_id, tone, judges_seen_count, created_at'
      )
      .eq('competition_id', id)
      .order('started_at', { ascending: false }),
    supabase
      .from('ai_verdict_scores')
      .select('id, verdict_id, competition_id, prawn_id, criterion_id, value')
      .eq('competition_id', id),
    supabase
      .from('ai_verdict_comments')
      .select('id, verdict_id, competition_id, prawn_id, comment')
      .eq('competition_id', id),
    supabase
      .from('reveals')
      .select(
        'id, competition_id, status, plan_fingerprint, error_message, location_briefing, briefing_status, briefing_error, song_status, song_source, song_path, song_lyrics, song_error, song_fingerprint, created_at, updated_at'
      )
      .eq('competition_id', id)
      .maybeSingle(),
    supabase
      .from('reveal_lines')
      .select(
        'id, reveal_id, beat_key, text, edited_by_host, source_fingerprint, model_id, audio_path, audio_status, audio_error'
      )
      .eq('competition_id', id),
    supabase
      .from('reveal_clips')
      .select(
        'id, reveal_id, kind, place, prawn_id, target_seconds, status, model_id, completed_turns, last_completed_interaction_id, gemini_interaction_id, storage_path, error_message, raw_error_code, raw_error_status, raw_error_message, attempt_count, source_fingerprint, updated_at'
      )
      .eq('competition_id', id)
      .order('place', { ascending: false }),
    supabase.storage
      .from('reveal-media')
      .list(`${id}/cartoons`),
    supabase
      .from('competition_moments')
      .select(
        'id, competition_id, sort_order, text, media_path, media_kind, mime_type, created_at, updated_at'
      )
      .eq('competition_id', id)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true }),
  ])

  if (!compData) {
    notFound()
  }

  const allPastWins = sortPastWinsAscending(
    (pastWinsData ?? [])
  )
  const peelers: Peeler[] = ((peelersData ?? [])).map((peeler) => ({
    ...peeler,
    past_wins: allPastWins.filter((w) => w.peeler_id === peeler.id),
  }))
  const peelerNameById = new Map(peelers.map((p) => [p.id, p.name]))
  const snapshotCartoonPathByPeelerId = new Map<string, string>()
  for (const file of cartoonSnapshotFiles ?? []) {
    if (file.name && file.name.endsWith('.png')) {
      const peelerId = file.name.slice(0, -4)
      snapshotCartoonPathByPeelerId.set(
        peelerId,
        generateRevealCartoonSnapshotPath({ competitionId: id, peelerId })
      )
    }
  }

  // Sign URLs for prawn-media + welcome banner
  const allMediaRows = (mediaData ?? [])
  const signedPrawnMediaUrls = new Map<string, string>()
  const prawnPathsToSign = [
    ...allMediaRows.map((m) => m.storage_path),
    compData.welcome_banner_path ?? '',
  ].filter(Boolean)

  if (prawnPathsToSign.length > 0) {
    const { data: signedList } = await supabase.storage
      .from('prawn-media')
      .createSignedUrls(prawnPathsToSign, REVEAL_SIGNED_URL_SECONDS)
    for (const item of signedList ?? []) {
      if (item.path && item.signedUrl) {
        signedPrawnMediaUrls.set(item.path, item.signedUrl)
      }
    }
  }

  // Sign URLs for reveal-media (TTS audio, Podium Clips, & snapshot Cartoon Portraits)
  const rawLines = (revealLinesData ?? [])
  const rawClips = (revealClipsData ?? [])
  const revealMediaPaths = [
    ...rawLines.map((l) => l.audio_path ?? ''),
    ...rawClips.map((c) => c.storage_path ?? ''),
    revealData?.song_path ?? '',
    ...Array.from(snapshotCartoonPathByPeelerId.values()),
  ].filter(Boolean)

  const signedRevealMediaUrls = new Map<string, string>()
  if (revealMediaPaths.length > 0) {
    const { data: signedRevealList } = await supabase.storage
      .from('reveal-media')
      .createSignedUrls(revealMediaPaths, REVEAL_SIGNED_URL_SECONDS)
    for (const item of signedRevealList ?? []) {
      if (item.path && item.signedUrl) {
        signedRevealMediaUrls.set(item.path, item.signedUrl)
      }
    }
  }

  // Sign URLs for competition-moments (photos & videos)
  const rawMoments = (momentsData ?? [])
  const momentPathsToSign = rawMoments
    .map((m) => m.media_path)
    .filter((p): p is string => Boolean(p))
  const signedMomentUrls = new Map<string, string>()
  if (momentPathsToSign.length > 0) {
    const { data: signedMomentList } = await supabase.storage
      .from('competition-moments')
      .createSignedUrls(momentPathsToSign, REVEAL_SIGNED_URL_SECONDS)
    for (const item of signedMomentList ?? []) {
      if (item.path && item.signedUrl) {
        signedMomentUrls.set(item.path, item.signedUrl)
      }
    }
  }

  const welcomeBannerUrl = compData.welcome_banner_path
    ? signedPrawnMediaUrls.get(compData.welcome_banner_path) ?? null
    : null

  const competition: Competition = {
    ...compData,
    welcome_banner_url: welcomeBannerUrl,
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
        signed_url: signedPrawnMediaUrls.get(m.storage_path),
      })),
  }))

  const judges: Judge[] = (judgesData ?? []).map((j) => ({
    ...j,
    nominator_name: j.nominator_peeler_id
      ? peelerNameById.get(j.nominator_peeler_id) ?? null
      : null,
  }))

  const criteria = (criteriaData ?? [])
  const scores = (scoresData ?? [])
  const comments = (commentsData ?? [])
  const aiVerdicts = (aiVerdictsData ?? [])
  const aiVerdictScores = (aiVerdictScoresData ?? [])
  const aiVerdictComments = (aiVerdictCommentsData ?? [])

  const activeAiVerdict =
    aiVerdicts.find(
      (v) =>
        v.id === competition.active_ai_verdict_id && v.status === 'succeeded'
    ) ??
    aiVerdicts.find((v) => v.status === 'succeeded') ??
    null

  const activeAiScores = activeAiVerdict
    ? aiVerdictScores.filter((s) => s.verdict_id === activeAiVerdict.id)
    : []
  const activeAiComments = activeAiVerdict
    ? aiVerdictComments.filter((c) => c.verdict_id === activeAiVerdict.id)
    : []

  const results = calculateCompetitionResults({
    prawns: prawns.map((p) => ({
      id: p.id,
      label: p.label,
      peeler_id: p.peeler_id,
      peeler_name: p.peeler_name ?? 'Peeler',
      disqualified: p.disqualified,
      tiebreak_position: p.tiebreak_position ?? null,
    })),
    criteria: criteria.map((c) => ({ id: c.id, weight: Number(c.weight) })),
    judges: judges.map((j) => ({
      id: j.id,
      name: j.name,
      nominator_peeler_id: j.nominator_peeler_id,
      submitted_at: j.submitted_at,
      excluded: j.excluded,
      entered_by_host: j.entered_by_host,
      top_pick_prawn_id: j.top_pick_prawn_id,
    })),
    scores: scores.map((s) => ({
      judge_id: s.judge_id ?? '',
      prawn_id: s.prawn_id,
      criterion_id: s.criterion_id,
      value: s.value,
    })),
    countedAiVerdict:
      competition.ai_judge_count_in_results && activeAiVerdict
        ? {
            id: activeAiVerdict.id,
            modelId: activeAiVerdict.model_id,
            topPickPrawnId: activeAiVerdict.top_pick_prawn_id,
            scores: activeAiScores.map((s) => ({
              prawn_id: s.prawn_id,
              criterion_id: s.criterion_id,
              value: s.value,
            })),
          }
        : null,
  })

  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').replace(
    /\/+$/,
    ''
  )
  const referenceBucketPublicUrlBase = supabaseUrl
    ? `${supabaseUrl}/storage/v1/object/public/reference-prawns`
    : ''

  const revealClips: RevealClipRecord[] = rawClips.map((c) => ({
    ...c,
    signed_url: c.storage_path
      ? signedRevealMediaUrls.get(c.storage_path) ?? null
      : null,
  }))
  const openingClip =
    revealClips.find((c) => c.kind === 'opening' || c.place === 0) ?? null

  const plan = buildRevealPlan({
    competition: {
      id: competition.id,
      name: competition.name,
      year: competition.year,
      welcomeBannerUrl,
      aiJudgeCountInResults: Boolean(competition.ai_judge_count_in_results),
      locationNickname: competition.location_nickname ?? null,
      openingClipStatus: openingClip?.status ?? null,
      openingClipUrl: openingClip?.signed_url ?? null,
    },
    results,
    prawns: prawns.map((p) => {
      const cartoonPath = snapshotCartoonPathByPeelerId.get(p.peeler_id) ?? null
      return {
        ...p,
        peeler_cartoon_path: cartoonPath,
        peeler_cartoon_url: cartoonPath
          ? (signedRevealMediaUrls.get(cartoonPath) ?? null)
          : null,
      }
    }),
    judges,
    comments,
    activeAiVerdict: activeAiVerdict
      ? {
          id: activeAiVerdict.id,
          model_id: activeAiVerdict.model_id,
          overall_commentary: activeAiVerdict.overall_commentary,
          top_pick_prawn_id: activeAiVerdict.top_pick_prawn_id,
          tone: activeAiVerdict.tone,
          comments: activeAiComments.map((c) => ({
            prawn_id: c.prawn_id,
            comment: c.comment,
          })),
        }
      : null,
    pastWins: allPastWins.map((w) => ({
      id: w.id,
      peeler_id: w.peeler_id,
      peeler_name: peelerNameById.get(w.peeler_id) ?? 'Champion',
      year: w.year,
    })),
    referencePrawns: deriveReferencePrawns({ excludeYear: competition.year }),
    referenceBucketPublicUrlBase,
    moments: rawMoments.map((m) => ({
      id: m.id,
      sortOrder: Number(m.sort_order ?? 0),
      text: m.text ?? null,
      mediaPath: m.media_path ?? null,
      mediaKind:
        m.media_kind === 'photo' || m.media_kind === 'video'
          ? m.media_kind
          : null,
      mimeType: m.mime_type ?? null,
      signedUrl: m.media_path
        ? (signedMomentUrls.get(m.media_path) ?? null)
        : null,
    })),
  })

  const eligibility = canCreateReveal({
    stage: competition.stage,
    hasUnsettledSharedPlace: results.hasUnsettledSharedPlace,
    rankedPrawnCount: results.rankedPrawns.length,
  })

  const championPastWinStatus = resolveChampionPastWinStatus({
    stage: competition.stage,
    competitionYear: competition.year,
    rankedPrawns: results.rankedPrawns,
    pastWins: allPastWins,
  })

  const revealLines: RevealLineRecord[] = rawLines.map((l) => ({
    ...l,
    audio_signed_url: l.audio_path
      ? signedRevealMediaUrls.get(l.audio_path) ?? null
      : null,
  }))

  // Issue #66: Auto-resume any Podium Clip that was interrupted mid-turn and got stuck on 'generating'
  if (revealData) {
    const stuckPlaces = revealClips
      .filter((c) =>
        isRevealClipStuckGenerating({
          status: c.status,
          updatedAt: c.updated_at,
        })
      )
      .map((c) => c.place)

    if (stuckPlaces.length > 0) {
      const revealId = revealData.id
      after(async () => {
        const { hasGeminiApiKey, runRevealClipsBatchJob } = await import(
          '@/lib/gemini/adapter'
        )
        if (!hasGeminiApiKey()) return
        const bgSupabase = await createClient()
        await runRevealClipsBatchJob({
          supabase: bgSupabase,
          revealId,
          competitionId: competition.id,
          plan,
          onlyPlaces: stuckPlaces,
          resumeExisting: true,
        })
      })
    }
  }

  return (
    <AdultRevealGate
      competitionId={competition.id}
      mayRevealSwear={mayRevealSwear({
        plan,
        activeTone: activeAiVerdict?.tone ?? null,
        hasAdultVerdict: aiVerdicts.some(
          (v) => v.tone === 'adult' && v.status === 'succeeded'
        ),
        revealLines,
      })}
    >
      <RevealPlayerClient
        competition={competition}
        plan={plan}
        eligibility={eligibility}
        championPastWinStatus={championPastWinStatus}
        reveal={
          revealData
            ? {
                ...revealData,
                song_signed_url: revealData.song_path
                  ? (signedRevealMediaUrls.get(revealData.song_path) ?? null)
                  : null,
              }
            : null
        }
        revealLines={revealLines}
        revealClips={revealClips}
        comments={comments}
        judges={judges}
        prawns={prawns}
        initialPreviewOpen={searchParams?.preview === '1'}
      />
    </AdultRevealGate>
  )
}

export default function RevealPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ preview?: string }>
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-slate-950 p-6 text-sm text-amber-200">
          Loading The Reveal stage…
        </div>
      }
    >
      <RevealPageData
        paramsPromise={params}
        searchParamsPromise={searchParams}
      />
    </Suspense>
  )
}
