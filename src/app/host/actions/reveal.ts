'use server'

import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import {
  calculateCompetitionResults,
  type CompetitionStage,
  formatCompetitionDisplayName,
} from '@/lib/competition/domain'
import {
  generateRevealCartoonSnapshotPath,
  buildRevealPlan,
  canCreateReveal,
  computeDeterministicHash,
  REVEAL_CLIP_SECONDS,
  REVEAL_PODIUM_CLIP_MODEL_ID,
  selectPodiumClipPlaces,
  evaluateRevealStaleness,
  selectClipPlacesToRegenerate,
  computeChampionSongFingerprint,
  isChampionSongPath,
  needsChampionSong,
  type RevealRecord,
} from '@/lib/competition/reveal'
import { removeChampionSongFiles } from '@/lib/supabase/champion-song-files'
import { deriveReferencePrawns } from '@/lib/gemini/calibration'
import { requireHostClient } from './_shared'

// ============================================================================
// Issue #58: Reveal foundation & full-screen web player
// ============================================================================

async function loadCompetitionRevealPlanForHost(
  supabase: Awaited<ReturnType<typeof requireHostClient>>,
  competitionId: string
) {
  const [
    { data: comp },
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
    { data: cartoonSnapshotFiles },
    { data: momentsData },
  ] = await Promise.all([
    supabase
      .from('competitions')
      .select(
        'id, name, year, stage, welcome_banner_path, ai_judge_enabled, ai_judge_count_in_results, active_ai_verdict_id, location_nickname, location_lat, location_lng'
      )
      .eq('id', competitionId)
      .single(),
    supabase.from('peelers').select('id, name'),
    supabase
      .from('peeler_past_wins')
      .select('id, peeler_id, year')
      .order('year', { ascending: true }),
    supabase
      .from('criteria')
      .select('id, weight')
      .eq('competition_id', competitionId),
    supabase
      .from('prawns')
      .select('id, peeler_id, label, disqualified, tiebreak_position')
      .eq('competition_id', competitionId)
      .order('label', { ascending: true }),
    supabase
      .from('prawn_media')
      .select(
        'id, competition_id, prawn_id, storage_path, kind, mime_type, byte_size, caption, sort_order'
      )
      .eq('competition_id', competitionId)
      .order('sort_order', { ascending: true }),
    supabase
      .from('judges')
      .select(
        'id, name, nominator_peeler_id, submitted_at, excluded, entered_by_host, top_pick_prawn_id'
      )
      .eq('competition_id', competitionId)
      .order('created_at', { ascending: true }),
    supabase
      .from('scores')
      .select('judge_id, prawn_id, criterion_id, value')
      .eq('competition_id', competitionId),
    supabase
      .from('prawn_comments')
      .select('judge_id, prawn_id, comment, hidden_in_reveal')
      .eq('competition_id', competitionId),
    supabase
      .from('ai_verdicts')
      .select('id, model_id, status, overall_commentary, top_pick_prawn_id, tone')
      .eq('competition_id', competitionId)
      .order('started_at', { ascending: false }),
    supabase
      .from('ai_verdict_scores')
      .select('verdict_id, prawn_id, criterion_id, value')
      .eq('competition_id', competitionId),
    supabase
      .from('ai_verdict_comments')
      .select('verdict_id, prawn_id, comment')
      .eq('competition_id', competitionId),
    supabase.storage
      .from('reveal-media')
      .list(`${competitionId}/cartoons`),
    supabase
      .from('competition_moments')
      .select(
        'id, competition_id, sort_order, text, media_path, media_kind, mime_type'
      )
      .eq('competition_id', competitionId)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true }),
  ])

  if (!comp) {
    throw new Error('Competition not found.')
  }

  const peelerNameById = new Map(
    (peelersData ?? []).map((p) => [p.id, p.name])
  )
  const snapshotCartoonPathByPeelerId = new Map<string, string>()
  for (const file of cartoonSnapshotFiles ?? []) {
    if (file.name && file.name.endsWith('.png')) {
      const peelerId = file.name.slice(0, -4)
      snapshotCartoonPathByPeelerId.set(
        peelerId,
        generateRevealCartoonSnapshotPath({ competitionId, peelerId })
      )
    }
  }

  const activeAiVerdictRow =
    (aiVerdictsData ?? []).find(
      (v) => v.id === comp.active_ai_verdict_id && v.status === 'succeeded'
    ) ??
    (aiVerdictsData ?? []).find((v) => v.status === 'succeeded') ??
    null

  const activeAiScores = activeAiVerdictRow
    ? (aiVerdictScoresData ?? []).filter(
        (s) => s.verdict_id === activeAiVerdictRow.id
      )
    : []

  const activeAiComments = activeAiVerdictRow
    ? (aiVerdictCommentsData ?? []).filter(
        (c) => c.verdict_id === activeAiVerdictRow.id
      )
    : []

  const allMediaRows = (mediaData ?? [])
  const prawns = (prawnsData ?? []).map((p) => ({
    id: p.id,
    label: p.label,
    peeler_id: p.peeler_id,
    peeler_name: peelerNameById.get(p.peeler_id) ?? 'Peeler',
    peeler_cartoon_path:
      snapshotCartoonPathByPeelerId.get(p.peeler_id) ?? null,
    disqualified: Boolean(p.disqualified),
    tiebreak_position: p.tiebreak_position ?? null,
    media: allMediaRows.filter((m) => m.prawn_id === p.id),
  }))

  const results = calculateCompetitionResults({
    prawns,
    criteria: (criteriaData ?? []).map((c) => ({
      id: c.id,
      weight: Number(c.weight),
    })),
    judges: (judgesData ?? []).map((j) => ({
      id: j.id,
      name: j.name,
      nominator_peeler_id: j.nominator_peeler_id,
      submitted_at: j.submitted_at,
      excluded: Boolean(j.excluded),
      entered_by_host: Boolean(j.entered_by_host),
      top_pick_prawn_id: j.top_pick_prawn_id,
    })),
    scores: (scoresData ?? []).map((s) => ({
      judge_id: s.judge_id,
      prawn_id: s.prawn_id,
      criterion_id: s.criterion_id,
      value: s.value,
    })),
    countedAiVerdict:
      comp.ai_judge_count_in_results && activeAiVerdictRow
        ? {
            id: activeAiVerdictRow.id,
            modelId: activeAiVerdictRow.model_id,
            topPickPrawnId: activeAiVerdictRow.top_pick_prawn_id,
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

  const plan = buildRevealPlan({
    competition: {
      id: comp.id,
      name: comp.name,
      year: comp.year,
      welcomeBannerUrl: null,
      aiJudgeCountInResults: Boolean(comp.ai_judge_count_in_results),
    },
    results,
    prawns,
    judges: (judgesData ?? []).map((j) => ({
      id: j.id,
      name: j.name,
      nominator_peeler_id: j.nominator_peeler_id,
      nominator_name: j.nominator_peeler_id
        ? peelerNameById.get(j.nominator_peeler_id) ?? null
        : null,
      submitted_at: j.submitted_at,
      excluded: Boolean(j.excluded),
      entered_by_host: Boolean(j.entered_by_host),
      top_pick_prawn_id: j.top_pick_prawn_id,
    })),
    comments: (commentsData ?? []).map((c) => ({
      judge_id: c.judge_id,
      prawn_id: c.prawn_id,
      comment: c.comment,
      hidden_in_reveal: Boolean(c.hidden_in_reveal),
    })),
    activeAiVerdict: activeAiVerdictRow
      ? {
          id: activeAiVerdictRow.id,
          model_id: activeAiVerdictRow.model_id,
          overall_commentary: activeAiVerdictRow.overall_commentary,
          top_pick_prawn_id: activeAiVerdictRow.top_pick_prawn_id,
          tone: activeAiVerdictRow.tone,
          comments: activeAiComments.map((c) => ({
            prawn_id: c.prawn_id,
            comment: c.comment,
          })),
        }
      : null,
    pastWins: (pastWinsData ?? []).map((w) => ({
      id: w.id,
      peeler_id: w.peeler_id,
      peeler_name: peelerNameById.get(w.peeler_id) ?? 'Champion',
      year: w.year,
    })),
    referencePrawns: deriveReferencePrawns({ excludeYear: comp.year }),
    referenceBucketPublicUrlBase,
    moments: (momentsData ?? []).map((m) => ({
      id: m.id,
      sortOrder: Number(m.sort_order ?? 0),
      text: m.text ?? null,
      mediaPath: m.media_path ?? null,
      mediaKind:
        m.media_kind === 'photo' || m.media_kind === 'video'
          ? m.media_kind
          : null,
      mimeType: m.mime_type ?? null,
      signedUrl: null,
    })),
  })

  return { comp, results, plan }
}

export async function createOrUpdateRevealAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()

  if (!competitionId) {
    return { ok: false, error: 'Missing Competition ID.' }
  }

  const {
    generateChampionSongJob,
    generateLocationBriefingJob,
    hasGeminiApiKey,
    runRevealClipsBatchJob,
    runRevealScriptGenerationJob,
    runRevealTtsBatchJob,
    snapshotPeelerCartoonsForReveal,
  } = await import('@/lib/gemini/adapter')

  await snapshotPeelerCartoonsForReveal({ supabase, competitionId })

  let loaded: Awaited<ReturnType<typeof loadCompetitionRevealPlanForHost>>
  try {
    loaded = await loadCompetitionRevealPlanForHost(supabase, competitionId)
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }

  const { comp, results, plan } = loaded
  const check = canCreateReveal({
    stage: comp.stage as CompetitionStage,
    hasUnsettledSharedPlace: results.hasUnsettledSharedPlace,
    rankedPrawnCount: results.rankedPrawns.length,
  })

  if (!check.allowed) {
    return {
      ok: false,
      error: check.reason ?? 'Cannot create Reveal yet.',
    }
  }

  const nowIso = new Date().toISOString()
  const shouldGenerateAiScript = hasGeminiApiKey()

  const { data: revealRow, error: revealErr } = await supabase
    .from('reveals')
    .upsert(
      {
        competition_id: competitionId,
        status: shouldGenerateAiScript ? 'generating' : 'ready',
        plan_fingerprint: plan.planFingerprint,
        error_message: null,
        updated_at: nowIso,
      },
      { onConflict: 'competition_id' }
    )
    .select('id, song_status, song_source, song_path, song_fingerprint')
    .single()

  if (revealErr || !revealRow) {
    return {
      ok: false,
      error: revealErr?.message ?? 'Failed to save Reveal.',
    }
  }

  // Seed default script lines for any beat that doesn't already have a line
  const { data: existingLines } = await supabase
    .from('reveal_lines')
    .select('beat_key, edited_by_host')
    .eq('reveal_id', revealRow.id)

  const existingByBeat = new Map(
    (existingLines ?? []).map((l) => [l.beat_key, l])
  )

  const linesToUpsert = plan.flatBeats
    .filter((beat) => !existingByBeat.has(beat.beatKey))
    .map((beat) => ({
      reveal_id: revealRow.id,
      competition_id: competitionId,
      beat_key: beat.beatKey,
      text: beat.defaultText,
      edited_by_host: false,
      source_fingerprint: beat.sourceFingerprint,
      updated_at: nowIso,
    }))

  if (linesToUpsert.length > 0) {
    const { error: lineErr } = await supabase
      .from('reveal_lines')
      .upsert(linesToUpsert, { onConflict: 'reveal_id,beat_key' })
    if (lineErr) {
      return { ok: false, error: lineErr.message }
    }
  }

  // Seed Podium Clip rows for podium places + Opening Clip (place = 0) that don't already have a row
  const podiumSeg = plan.segments.find((s) => s.kind === 'podium')
  if (podiumSeg && podiumSeg.kind === 'podium' && podiumSeg.places.length > 0) {
    const { data: existingClips } = await supabase
      .from('reveal_clips')
      .select('place')
      .eq('reveal_id', revealRow.id)
    const existingPlaces = new Set(
      (existingClips ?? []).map((c) => Number(c.place))
    )
    const openingSourceFp = computeDeterministicHash({
      kind: 'opening',
      competitionId,
      year: plan.competitionYear,
      displayName: plan.competitionDisplayName,
    })
    const clipsToSeed = [
      ...(!existingPlaces.has(0)
        ? [
            {
              reveal_id: revealRow.id,
              competition_id: competitionId,
              kind: 'opening' as const,
              place: 0,
              prawn_id: null,
              target_seconds: REVEAL_CLIP_SECONDS,
              status: shouldGenerateAiScript ? 'generating' : 'pending',
              model_id: REVEAL_PODIUM_CLIP_MODEL_ID,
              source_fingerprint: openingSourceFp,
              updated_at: nowIso,
            },
          ]
        : []),
      ...selectPodiumClipPlaces(podiumSeg.places)
        .filter((p) => !existingPlaces.has(p.place))
        .map((p) => ({
          reveal_id: revealRow.id,
          competition_id: competitionId,
          kind: 'podium' as const,
          place: p.place,
          prawn_id: p.prawnId,
          target_seconds:
            p.targetClipSeconds ??
            REVEAL_CLIP_SECONDS,
          status: shouldGenerateAiScript ? 'generating' : 'pending',
          model_id: REVEAL_PODIUM_CLIP_MODEL_ID,
          source_fingerprint: p.clipSourceFingerprint ?? '',
          updated_at: nowIso,
        })),
    ]
    if (clipsToSeed.length > 0) {
      await supabase
        .from('reveal_clips')
        .upsert(clipsToSeed, { onConflict: 'reveal_id,place' })
    }
  }

  if (shouldGenerateAiScript) {
    const revealId = revealRow.id
    const makeSong = needsChampionSong(
      revealRow as Parameters<typeof needsChampionSong>[0],
      computeChampionSongFingerprint(plan)
    )
    // Marked now, so the dashboard is already watching for it when it refreshes.
    if (makeSong) {
      await supabase.from('reveals').update({ song_status: 'generating' }).eq('id', revealId)
    }
    after(async () => {
      const bgSupabase = await createClient()
      await Promise.all([
        (async () => {
          const { data: existingRevealRow } = await bgSupabase
            .from('reveals')
            .select('location_briefing, briefing_status')
            .eq('id', revealId)
            .maybeSingle()

          if (
            !existingRevealRow?.location_briefing &&
            (comp.location_nickname ||
              (comp.location_lat !== null && comp.location_lng !== null))
          ) {
            await generateLocationBriefingJob({
              supabase: bgSupabase,
              revealId,
              competitionId,
              competitionDisplayName: plan.competitionDisplayName,
              year: plan.competitionYear,
            })
          }

          await runRevealScriptGenerationJob({
            supabase: bgSupabase,
            revealId,
            competitionId,
            plan,
            overwriteHostEdited: false,
          })
          await runRevealTtsBatchJob({
            supabase: bgSupabase,
            revealId,
            competitionId,
          })
        })(),
        runRevealClipsBatchJob({
          supabase: bgSupabase,
          revealId,
          competitionId,
          plan,
        }),
        makeSong
          ? generateChampionSongJob({ supabase: bgSupabase, revealId, competitionId, plan })
          : Promise.resolve({ ok: true }),
      ])
    })
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  revalidatePath(`/reveal/${competitionId}`)
  return { ok: true, revealId: revealRow.id }
}

// ============================================================================
// Issue #59: Hide judge comments & edit/regenerate Reveal Script lines
// ============================================================================

export async function toggleHideCommentInRevealAction(params: {
  competitionId: string
  judgeId: string
  prawnId: string
  hiddenInReveal: boolean
}) {
  const supabase = await requireHostClient()
  const competitionId = params.competitionId.trim()
  const judgeId = params.judgeId.trim()
  const prawnId = params.prawnId.trim()

  if (!competitionId || !judgeId || !prawnId) {
    return {
      ok: false,
      error: 'Missing Competition, Judge, or Prawn ID.',
    }
  }

  const { error } = await supabase
    .from('prawn_comments')
    .update({
      hidden_in_reveal: params.hiddenInReveal,
      updated_at: new Date().toISOString(),
    })
    .eq('competition_id', competitionId)
    .eq('judge_id', judgeId)
    .eq('prawn_id', prawnId)

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  revalidatePath(`/reveal/${competitionId}`)
  return { ok: true }
}

export async function updateRevealLineTextAction(params: {
  competitionId: string
  beatKey: string
  text: string
}) {
  const supabase = await requireHostClient()
  const competitionId = params.competitionId.trim()
  const beatKey = params.beatKey.trim()
  const text = params.text.trim()

  if (!competitionId || !beatKey) {
    return { ok: false, error: 'Missing Competition ID or beat key.' }
  }
  if (!text) {
    return { ok: false, error: 'Script line cannot be empty.' }
  }

  let loaded: Awaited<ReturnType<typeof loadCompetitionRevealPlanForHost>>
  try {
    loaded = await loadCompetitionRevealPlanForHost(supabase, competitionId)
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }

  const { plan } = loaded
  const beatMeta = plan.flatBeats.find((b) => b.beatKey === beatKey)
  const sourceFingerprint = beatMeta?.sourceFingerprint ?? ''
  const nowIso = new Date().toISOString()

  let { data: revealRow } = await supabase
    .from('reveals')
    .select('id')
    .eq('competition_id', competitionId)
    .maybeSingle()

  if (!revealRow) {
    const { data: created, error: createErr } = await supabase
      .from('reveals')
      .insert({
        competition_id: competitionId,
        status: 'ready',
        plan_fingerprint: plan.planFingerprint,
        updated_at: nowIso,
      })
      .select('id')
      .single()
    if (createErr || !created) {
      return {
        ok: false,
        error: createErr?.message ?? 'Could not initialize Reveal.',
      }
    }
    revealRow = created
  }

  const { error } = await supabase.from('reveal_lines').upsert(
    {
      reveal_id: revealRow.id,
      competition_id: competitionId,
      beat_key: beatKey,
      text,
      edited_by_host: true,
      source_fingerprint: sourceFingerprint,
      audio_status: 'pending',
      audio_error: null,
      updated_at: nowIso,
    },
    { onConflict: 'reveal_id,beat_key' }
  )

  if (error) {
    return { ok: false, error: error.message }
  }

  // Automatically regenerate announcer TTS for this edited line
  const { hasGeminiApiKey, generateSingleRevealLineTts } = await import(
    '@/lib/gemini/adapter'
  )
  if (hasGeminiApiKey()) {
    const revealId = revealRow.id
    after(async () => {
      const bgSupabase = await createClient()
      await generateSingleRevealLineTts({
        supabase: bgSupabase,
        revealId,
        competitionId,
        beatKey,
        text,
        sourceFingerprint,
      })
    })
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  revalidatePath(`/reveal/${competitionId}`)
  return { ok: true }
}

export async function regenerateSingleRevealLineAction(params: {
  competitionId: string
  beatKey: string
}) {
  const supabase = await requireHostClient()
  const competitionId = params.competitionId.trim()
  const beatKey = params.beatKey.trim()

  if (!competitionId || !beatKey) {
    return { ok: false, error: 'Missing Competition ID or beat key.' }
  }

  const {
    hasGeminiApiKey,
    runRevealScriptGenerationJob,
    runRevealTtsBatchJob,
  } = await import('@/lib/gemini/adapter')

  if (!hasGeminiApiKey()) {
    return {
      ok: false,
      error:
        'No Gemini API key is configured on the server to regenerate this line.',
    }
  }

  let loaded: Awaited<ReturnType<typeof loadCompetitionRevealPlanForHost>>
  try {
    loaded = await loadCompetitionRevealPlanForHost(supabase, competitionId)
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }

  const { plan } = loaded
  const nowIso = new Date().toISOString()

  let { data: revealRow } = await supabase
    .from('reveals')
    .select('id')
    .eq('competition_id', competitionId)
    .maybeSingle()

  if (!revealRow) {
    const { data: created, error: createErr } = await supabase
      .from('reveals')
      .insert({
        competition_id: competitionId,
        status: 'ready',
        plan_fingerprint: plan.planFingerprint,
        updated_at: nowIso,
      })
      .select('id')
      .single()
    if (createErr || !created) {
      return {
        ok: false,
        error: createErr?.message ?? 'Could not initialize Reveal.',
      }
    }
    revealRow = created
  }

  const res = await runRevealScriptGenerationJob({
    supabase,
    revealId: revealRow.id,
    competitionId,
    plan,
    onlyBeatKeys: [beatKey],
    overwriteHostEdited: true,
  })

  if (res.ok) {
    const revealId = revealRow.id
    after(async () => {
      const bgSupabase = await createClient()
      await runRevealTtsBatchJob({
        supabase: bgSupabase,
        revealId,
        competitionId,
        onlyBeatKeys: [beatKey],
      })
    })
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  revalidatePath(`/reveal/${competitionId}`)
  return res
}

// ============================================================================
// Issue #60: Retry TTS voice generation for a single beat line
// ============================================================================

export async function retrySingleRevealLineTtsAction(params: {
  competitionId: string
  beatKey: string
}) {
  const supabase = await requireHostClient()
  const competitionId = params.competitionId.trim()
  const beatKey = params.beatKey.trim()

  if (!competitionId || !beatKey) {
    return { ok: false, error: 'Missing Competition ID or beat key.' }
  }

  const { hasGeminiApiKey, generateSingleRevealLineTts } = await import(
    '@/lib/gemini/adapter'
  )

  if (!hasGeminiApiKey()) {
    return {
      ok: false,
      error: 'No Gemini API key is configured on the server.',
    }
  }

  const { data: revealRow } = await supabase
    .from('reveals')
    .select('id')
    .eq('competition_id', competitionId)
    .maybeSingle()

  if (!revealRow) {
    return { ok: false, error: 'Create the Reveal first.' }
  }

  const { data: lineRow } = await supabase
    .from('reveal_lines')
    .select('text, source_fingerprint')
    .eq('reveal_id', revealRow.id)
    .eq('beat_key', beatKey)
    .maybeSingle()

  if (!lineRow) {
    return { ok: false, error: 'Reveal script line not found.' }
  }

  const res = await generateSingleRevealLineTts({
    supabase,
    revealId: revealRow.id,
    competitionId,
    beatKey,
    text: lineRow.text,
    sourceFingerprint: lineRow.source_fingerprint,
  })

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  revalidatePath(`/reveal/${competitionId}`)
  return res
}

// ============================================================================
// Issue #61: Regenerate a single Podium Clip
// ============================================================================

export async function regenerateSingleRevealClipAction(params: {
  competitionId: string
  place: number
  resumeExisting?: boolean
}) {
  const supabase = await requireHostClient()
  const competitionId = params.competitionId.trim()
  const place = Number(params.place)
  const resumeExisting = Boolean(params.resumeExisting)

  if (!competitionId || ![0, 1, 2, 3].includes(place)) {
    return {
      ok: false,
      error:
        'Missing Competition ID or valid clip place (0 for Opening Clip, or 1 for the winner\'s Podium Clip).',
    }
  }

  const {
    hasGeminiApiKey,
    generateRevealClipJob,
    snapshotPeelerCartoonsForReveal,
  } = await import('@/lib/gemini/adapter')

  if (!hasGeminiApiKey()) {
    return {
      ok: false,
      error: 'No Gemini API key is configured on the server.',
    }
  }

  if (!resumeExisting) {
    await snapshotPeelerCartoonsForReveal({ supabase, competitionId })
  }

  let loaded: Awaited<ReturnType<typeof loadCompetitionRevealPlanForHost>>
  try {
    loaded = await loadCompetitionRevealPlanForHost(supabase, competitionId)
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }

  const { plan } = loaded
  const { data: revealRow } = await supabase
    .from('reveals')
    .select('id')
    .eq('competition_id', competitionId)
    .maybeSingle()

  if (!revealRow) {
    return { ok: false, error: 'Create the Reveal first.' }
  }

  if (place === 0) {
    const openingSourceFp = computeDeterministicHash({
      kind: 'opening',
      competitionId,
      year: plan.competitionYear,
      displayName: plan.competitionDisplayName,
    })
    await supabase.from('reveal_clips').upsert(
      {
        reveal_id: revealRow.id,
        competition_id: competitionId,
        kind: 'opening',
        place: 0,
        prawn_id: null,
        target_seconds: REVEAL_CLIP_SECONDS,
        status: 'generating',
        model_id: REVEAL_PODIUM_CLIP_MODEL_ID,
        ...(resumeExisting
          ? {}
          : {
              completed_turns: 0,
              last_completed_interaction_id: null,
              gemini_interaction_id: null,
            }),
        error_message: null,
        source_fingerprint: openingSourceFp,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'reveal_id,place' }
    )

    const revealId = revealRow.id
    after(async () => {
      const bgSupabase = await createClient()
      await generateRevealClipJob({
        supabase: bgSupabase,
        revealId,
        competitionId,
        clip: { kind: 'opening', plan },
        resumeExisting,
      })
    })

    revalidatePath(`/host/competitions/${competitionId}`, 'layout')
    revalidatePath(`/reveal/${competitionId}`)
    return { ok: true }
  }

  const podiumSeg = plan.segments.find((s) => s.kind === 'podium')
  const placeEntry =
    podiumSeg && podiumSeg.kind === 'podium'
      ? selectPodiumClipPlaces(podiumSeg.places).find((p) => p.place === place)
      : null

  if (!placeEntry) {
    return {
      ok: false,
      error: `Place #${place} has no Podium Clip. Only 1st place gets one.`,
    }
  }

  await supabase
    .from('reveal_clips')
    .upsert(
      {
        reveal_id: revealRow.id,
        competition_id: competitionId,
        place,
        prawn_id: placeEntry.prawnId,
        target_seconds:
          placeEntry.targetClipSeconds ??
          REVEAL_CLIP_SECONDS,
        status: 'generating',
        model_id: REVEAL_PODIUM_CLIP_MODEL_ID,
        ...(resumeExisting
          ? {}
          : {
              completed_turns: 0,
              last_completed_interaction_id: null,
              gemini_interaction_id: null,
            }),
        error_message: null,
        source_fingerprint: placeEntry.clipSourceFingerprint ?? '',
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'reveal_id,place' }
    )

  const revealId = revealRow.id
  after(async () => {
    const bgSupabase = await createClient()
    await generateRevealClipJob({
      supabase: bgSupabase,
      revealId,
      competitionId,
      clip: {
        kind: 'podium',
        competitionYear: plan.competitionYear,
        placeEntry,
      },
      resumeExisting,
    })
  })

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  revalidatePath(`/reveal/${competitionId}`)
  return { ok: true }
}

// ============================================================================
// Issue #62: Out-of-date detection & partial / full regeneration
// ============================================================================

export async function regenerateStaleRevealPartsAction(params: {
  competitionId: string
  overwriteHostEdited?: boolean
}) {
  const supabase = await requireHostClient()
  const competitionId = params.competitionId.trim()
  const overwriteHostEdited = Boolean(params.overwriteHostEdited)

  if (!competitionId) {
    return { ok: false, error: 'Missing Competition ID.' }
  }

  const {
    generateChampionSongJob,
    hasGeminiApiKey,
    runRevealClipsBatchJob,
    runRevealScriptGenerationJob,
    runRevealTtsBatchJob,
    snapshotPeelerCartoonsForReveal,
  } = await import('@/lib/gemini/adapter')

  await snapshotPeelerCartoonsForReveal({ supabase, competitionId })

  let loaded: Awaited<ReturnType<typeof loadCompetitionRevealPlanForHost>>
  try {
    loaded = await loadCompetitionRevealPlanForHost(supabase, competitionId)
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }

  const { comp, results, plan } = loaded
  const check = canCreateReveal({
    stage: comp.stage as CompetitionStage,
    hasUnsettledSharedPlace: results.hasUnsettledSharedPlace,
    rankedPrawnCount: results.rankedPrawns.length,
  })

  if (!check.allowed) {
    return {
      ok: false,
      error: check.reason ?? 'Cannot update Reveal while ties are unsettled.',
    }
  }

  const [
    { data: revealRow },
    { data: linesData },
    { data: clipsData },
  ] = await Promise.all([
    supabase
      .from('reveals')
      .select(
        'id, competition_id, status, plan_fingerprint, song_status, song_source, song_path, song_fingerprint, created_at, updated_at'
      )
      .eq('competition_id', competitionId)
      .maybeSingle(),
    supabase
      .from('reveal_lines')
      .select(
        'id, reveal_id, beat_key, text, edited_by_host, source_fingerprint, model_id, audio_path, audio_status, audio_error'
      )
      .eq('competition_id', competitionId),
    supabase
      .from('reveal_clips')
      .select(
        'id, reveal_id, place, prawn_id, target_seconds, status, model_id, gemini_interaction_id, storage_path, error_message, source_fingerprint'
      )
      .eq('competition_id', competitionId),
  ])

  if (!revealRow) {
    return { ok: false, error: 'Create the Reveal first.' }
  }

  const staleness = evaluateRevealStaleness({
    plan,
    reveal: revealRow as RevealRecord,
    revealLines: (linesData ?? []),
    revealClips: (clipsData ?? []),
    hasUnsettledSharedPlace: results.hasUnsettledSharedPlace,
  })

  const shouldGenerateAi = hasGeminiApiKey()
  const nowIso = new Date().toISOString()

  // Remove orphaned beat lines no longer in plan.flatBeats
  const validBeatKeys = new Set(plan.flatBeats.map((b) => b.beatKey))
  const orphanedKeys = (linesData ?? [])
    .map((l) => l.beat_key)
    .filter((k) => !validBeatKeys.has(k))
  if (orphanedKeys.length > 0) {
    await supabase
      .from('reveal_lines')
      .delete()
      .eq('reveal_id', revealRow.id)
      .in('beat_key', orphanedKeys)
  }

  const existingLineByKey = new Map(
    (linesData ?? []).map((l) => [l.beat_key, l])
  )
  const beatByKey = new Map(plan.flatBeats.map((b) => [b.beatKey, b]))

  const linesToUpsert = staleness.staleBeatKeys
    .map((beatKey) => {
      const beat = beatByKey.get(beatKey)
      if (!beat) return null
      const existing = existingLineByKey.get(beatKey)
      const keepHostEdit = Boolean(existing?.edited_by_host) && !overwriteHostEdited
      return {
        reveal_id: revealRow.id,
        competition_id: competitionId,
        beat_key: beatKey,
        text: keepHostEdit ? existing!.text : beat.defaultText,
        edited_by_host: keepHostEdit,
        source_fingerprint: beat.sourceFingerprint,
        model_id: keepHostEdit ? existing!.model_id : null,
        audio_status: keepHostEdit ? existing!.audio_status : 'pending',
        audio_error: keepHostEdit ? existing!.audio_error : null,
        updated_at: nowIso,
      }
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)

  if (linesToUpsert.length > 0) {
    await supabase
      .from('reveal_lines')
      .upsert(linesToUpsert, { onConflict: 'reveal_id,beat_key' })
  }

  // Update stale Podium Clip rows
  const podiumSeg = plan.segments.find((s) => s.kind === 'podium')
  if (
    podiumSeg &&
    podiumSeg.kind === 'podium' &&
    staleness.staleClipPlaces.length > 0
  ) {
    const stalePlaceSet = new Set(staleness.staleClipPlaces)
    const clipsToUpsert = podiumSeg.places
      .filter((p) => stalePlaceSet.has(p.place))
      .map((p) => ({
        reveal_id: revealRow.id,
        competition_id: competitionId,
        place: p.place,
        prawn_id: p.prawnId,
        target_seconds:
          p.targetClipSeconds ??
          REVEAL_CLIP_SECONDS,
        status: shouldGenerateAi ? 'generating' : 'pending',
        model_id: REVEAL_PODIUM_CLIP_MODEL_ID,
        completed_turns: 0,
        last_completed_interaction_id: null,
        gemini_interaction_id: null,
        error_message: null,
        source_fingerprint: p.clipSourceFingerprint ?? '',
        updated_at: nowIso,
      }))
    if (clipsToUpsert.length > 0) {
      await supabase
        .from('reveal_clips')
        .upsert(clipsToUpsert, { onConflict: 'reveal_id,place' })
    }
  }

  const beatsToGenerate = staleness.staleBeatKeys.filter((k) => {
    const existing = existingLineByKey.get(k)
    return overwriteHostEdited || !existing?.edited_by_host
  })
  const ttsBeatKeys = Array.from(
    new Set([...beatsToGenerate, ...staleness.failedVoiceBeatKeys])
  )
  const clipPlacesToGenerate = Array.from(
    new Set([...staleness.staleClipPlaces, ...staleness.failedClipPlaces])
  )

  const makeSong =
    shouldGenerateAi &&
    (staleness.isSongStale ||
      (revealRow.song_status === 'failed' &&
        needsChampionSong(
          revealRow as Parameters<typeof needsChampionSong>[0],
          computeChampionSongFingerprint(plan)
        )))

  await supabase
    .from('reveals')
    .update({
      ...(makeSong ? { song_status: 'generating' } : {}),
      status:
        shouldGenerateAi && beatsToGenerate.length > 0
          ? 'generating'
          : 'ready',
      plan_fingerprint: plan.planFingerprint,
      error_message: null,
      updated_at: nowIso,
    })
    .eq('id', revealRow.id)

  if (shouldGenerateAi) {
    const revealId = revealRow.id
    after(async () => {
      const bgSupabase = await createClient()
      await Promise.all([
        (async () => {
          if (beatsToGenerate.length > 0) {
            await runRevealScriptGenerationJob({
              supabase: bgSupabase,
              revealId,
              competitionId,
              plan,
              onlyBeatKeys: beatsToGenerate,
              overwriteHostEdited,
            })
          }
          if (ttsBeatKeys.length > 0) {
            await runRevealTtsBatchJob({
              supabase: bgSupabase,
              revealId,
              competitionId,
              onlyBeatKeys: ttsBeatKeys,
            })
          }
        })(),
        clipPlacesToGenerate.length > 0
          ? runRevealClipsBatchJob({
              supabase: bgSupabase,
              revealId,
              competitionId,
              plan,
              onlyPlaces: clipPlacesToGenerate,
            })
          : Promise.resolve({ ok: true }),
        makeSong
          ? generateChampionSongJob({ supabase: bgSupabase, revealId, competitionId, plan })
          : Promise.resolve({ ok: true }),
      ])
    })
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  revalidatePath(`/reveal/${competitionId}`)
  return { ok: true }
}

/**
 * Rewrites the whole Reveal Script and voices (host edits are overwritten).
 * Video clips are expensive, so ready clips whose source fingerprint still matches
 * the current plan are kept unless `forceClips` is set.
 */
export async function regenerateEntireRevealAction(params: {
  competitionId: string
  forceClips?: boolean
}) {
  const supabase = await requireHostClient()
  const competitionId = params.competitionId.trim()
  const forceClips = Boolean(params.forceClips)

  if (!competitionId) {
    return { ok: false, error: 'Missing Competition ID.' }
  }

  const {
    generateChampionSongJob,
    generateLocationBriefingJob,
    hasGeminiApiKey,
    runRevealClipsBatchJob,
    runRevealScriptGenerationJob,
    runRevealTtsBatchJob,
    snapshotPeelerCartoonsForReveal,
  } = await import('@/lib/gemini/adapter')

  await snapshotPeelerCartoonsForReveal({ supabase, competitionId })

  let loaded: Awaited<ReturnType<typeof loadCompetitionRevealPlanForHost>>
  try {
    loaded = await loadCompetitionRevealPlanForHost(supabase, competitionId)
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }

  const { comp, results, plan } = loaded
  const check = canCreateReveal({
    stage: comp.stage as CompetitionStage,
    hasUnsettledSharedPlace: results.hasUnsettledSharedPlace,
    rankedPrawnCount: results.rankedPrawns.length,
  })

  if (!check.allowed) {
    return {
      ok: false,
      error: check.reason ?? 'Cannot regenerate Reveal while ties are unsettled.',
    }
  }

  const shouldGenerateAi = hasGeminiApiKey()
  const nowIso = new Date().toISOString()

  const { data: revealRow, error: revealErr } = await supabase
    .from('reveals')
    .upsert(
      {
        competition_id: competitionId,
        status: shouldGenerateAi ? 'generating' : 'ready',
        plan_fingerprint: plan.planFingerprint,
        error_message: null,
        updated_at: nowIso,
      },
      { onConflict: 'competition_id' }
    )
    .select('id, song_status, song_source, song_path, song_fingerprint')
    .single()

  if (revealErr || !revealRow) {
    return {
      ok: false,
      error: revealErr?.message ?? 'Failed to reset Reveal.',
    }
  }

  await supabase.from('reveal_lines').delete().eq('reveal_id', revealRow.id)

  const podiumSeg = plan.segments.find((s) => s.kind === 'podium')
  const openingSourceFp = computeDeterministicHash({
    kind: 'opening',
    competitionId,
    year: plan.competitionYear,
    displayName: plan.competitionDisplayName,
  })
  const desiredClips =
    podiumSeg && podiumSeg.kind === 'podium' && podiumSeg.places.length > 0
      ? [
          { place: 0, sourceFingerprint: openingSourceFp },
          ...selectPodiumClipPlaces(podiumSeg.places).map((p) => ({
            place: p.place,
            sourceFingerprint: p.clipSourceFingerprint ?? '',
          })),
        ]
      : []

  const { data: existingClipRows } = await supabase
    .from('reveal_clips')
    .select('place, status, storage_path, source_fingerprint')
    .eq('reveal_id', revealRow.id)

  const clipSelection = selectClipPlacesToRegenerate({
    existingClips: (existingClipRows ?? []).map((c) => ({
      place: Number(c.place),
      status: c.status as string | null,
      storage_path: c.storage_path as string | null,
      source_fingerprint: c.source_fingerprint as string | null,
    })),
    desiredClips,
    force: forceClips,
  })

  // Only delete clips that will be redone (or no longer belong to the plan).
  const clipPlacesToDelete = [
    ...clipSelection.regeneratePlaces,
    ...clipSelection.dropPlaces,
  ]
  if (clipPlacesToDelete.length > 0) {
    await supabase
      .from('reveal_clips')
      .delete()
      .eq('reveal_id', revealRow.id)
      .in('place', clipPlacesToDelete)
  }

  const linesToSeed = plan.flatBeats.map((beat) => ({
    reveal_id: revealRow.id,
    competition_id: competitionId,
    beat_key: beat.beatKey,
    text: beat.defaultText,
    edited_by_host: false,
    source_fingerprint: beat.sourceFingerprint,
    audio_status: 'pending',
    updated_at: nowIso,
  }))
  if (linesToSeed.length > 0) {
    await supabase
      .from('reveal_lines')
      .upsert(linesToSeed, { onConflict: 'reveal_id,beat_key' })
  }

  const regeneratePlaceSet = new Set(clipSelection.regeneratePlaces)
  if (podiumSeg && podiumSeg.kind === 'podium' && regeneratePlaceSet.size > 0) {
    const clipsToSeed = [
      ...(regeneratePlaceSet.has(0)
        ? [
            {
              reveal_id: revealRow.id,
              competition_id: competitionId,
              kind: 'opening' as const,
              place: 0,
              prawn_id: null,
              target_seconds: REVEAL_CLIP_SECONDS,
              status: shouldGenerateAi ? 'generating' : 'pending',
              model_id: REVEAL_PODIUM_CLIP_MODEL_ID,
              completed_turns: 0,
              last_completed_interaction_id: null,
              gemini_interaction_id: null,
              source_fingerprint: openingSourceFp,
              updated_at: nowIso,
            },
          ]
        : []),
      ...selectPodiumClipPlaces(podiumSeg.places)
        .filter((p) => regeneratePlaceSet.has(p.place))
        .map((p) => ({
          reveal_id: revealRow.id,
          competition_id: competitionId,
          kind: 'podium' as const,
          place: p.place,
          prawn_id: p.prawnId,
          target_seconds:
            p.targetClipSeconds ??
            REVEAL_CLIP_SECONDS,
          status: shouldGenerateAi ? 'generating' : 'pending',
          model_id: REVEAL_PODIUM_CLIP_MODEL_ID,
          completed_turns: 0,
          last_completed_interaction_id: null,
          gemini_interaction_id: null,
          source_fingerprint: p.clipSourceFingerprint ?? '',
          updated_at: nowIso,
        })),
    ]
    await supabase
      .from('reveal_clips')
      .upsert(clipsToSeed, { onConflict: 'reveal_id,place' })
  }

  if (shouldGenerateAi) {
    const revealId = revealRow.id
    const clipPlacesToGenerate = clipSelection.regeneratePlaces
    const makeSong = needsChampionSong(
      revealRow as Parameters<typeof needsChampionSong>[0],
      computeChampionSongFingerprint(plan)
    )
    if (makeSong) {
      await supabase.from('reveals').update({ song_status: 'generating' }).eq('id', revealId)
    }
    after(async () => {
      const bgSupabase = await createClient()
      await Promise.all([
        (async () => {
          if (
            comp.location_nickname ||
            (comp.location_lat !== null && comp.location_lng !== null)
          ) {
            await generateLocationBriefingJob({
              supabase: bgSupabase,
              revealId,
              competitionId,
              competitionDisplayName: plan.competitionDisplayName,
              year: plan.competitionYear,
            })
          }
          await runRevealScriptGenerationJob({
            supabase: bgSupabase,
            revealId,
            competitionId,
            plan,
            overwriteHostEdited: true,
          })
          await runRevealTtsBatchJob({
            supabase: bgSupabase,
            revealId,
            competitionId,
          })
        })(),
        clipPlacesToGenerate.length > 0
          ? runRevealClipsBatchJob({
              supabase: bgSupabase,
              revealId,
              competitionId,
              plan,
              onlyPlaces: clipPlacesToGenerate,
            })
          : Promise.resolve({ ok: true }),
        makeSong
          ? generateChampionSongJob({ supabase: bgSupabase, revealId, competitionId, plan })
          : Promise.resolve({ ok: true }),
      ])
    })
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  revalidatePath(`/reveal/${competitionId}`)
  return { ok: true }
}

// ============================================================================
// Issue #72: Edit or regenerate Reveal Location Briefing in Preview
// ============================================================================

export async function updateRevealLocationBriefingAction(params: {
  competitionId: string
  locationBriefing: string | null
}) {
  const supabase = await requireHostClient()
  const competitionId = params.competitionId.trim()
  if (!competitionId) {
    return { ok: false, error: 'Missing Competition ID.' }
  }

  const trimmed = params.locationBriefing?.trim() || null
  const { error } = await supabase
    .from('reveals')
    .update({
      location_briefing: trimmed,
      briefing_status: trimmed ? 'ready' : 'none',
      briefing_error: null,
      updated_at: new Date().toISOString(),
    })
    .eq('competition_id', competitionId)

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  revalidatePath(`/reveal/${competitionId}`)
  return { ok: true, locationBriefing: trimmed }
}

export async function regenerateRevealLocationBriefingAction(params: {
  competitionId: string
}) {
  const supabase = await requireHostClient()
  const competitionId = params.competitionId.trim()
  if (!competitionId) {
    return { ok: false, error: 'Missing Competition ID.' }
  }

  const { hasGeminiApiKey, generateLocationBriefingJob } = await import(
    '@/lib/gemini/adapter'
  )
  if (!hasGeminiApiKey()) {
    return {
      ok: false,
      error: 'No Gemini API key is configured on the server.',
    }
  }

  const [{ data: comp }, { data: revealRow }] = await Promise.all([
    supabase
      .from('competitions')
      .select('id, name, year, location_nickname, location_lat, location_lng')
      .eq('id', competitionId)
      .maybeSingle(),
    supabase
      .from('reveals')
      .select('id')
      .eq('competition_id', competitionId)
      .maybeSingle(),
  ])

  if (!comp) {
    return { ok: false, error: 'Competition not found.' }
  }
  if (!revealRow) {
    return { ok: false, error: 'Create the Reveal first.' }
  }

  const res = await generateLocationBriefingJob({
    supabase,
    revealId: revealRow.id,
    competitionId,
    competitionDisplayName: formatCompetitionDisplayName({
      name: comp.name,
      year: comp.year,
    }),
    year: comp.year,
    // The Host clicked "Regenerate": always make a fresh briefing.
    force: true,
  })

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  revalidatePath(`/reveal/${competitionId}`)
  return res
}

// ============================================================================
// SPEC-v16: the Champion's Song
// ============================================================================

function revalidateReveal(competitionId: string) {
  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  revalidatePath(`/reveal/${competitionId}`)
}

/** Makes a new AI song, with the Host's lyrics if they typed any. Replaces an uploaded one. */
export async function generateChampionSongAction(params: {
  competitionId: string
  lyrics?: string
}) {
  const supabase = await requireHostClient()
  const competitionId = params.competitionId.trim()
  if (!competitionId) {
    return { ok: false, error: 'Missing Competition ID.' }
  }
  if ((params.lyrics?.length ?? 0) > 1000) {
    return { ok: false, error: 'Keep the lyrics to a verse and a chorus.' }
  }

  const { generateChampionSongJob, hasGeminiApiKey } = await import('@/lib/gemini/adapter')
  if (!hasGeminiApiKey()) {
    return { ok: false, error: 'No Gemini API key is configured on the server.' }
  }

  const { data: revealRow } = await supabase
    .from('reveals')
    .select('id')
    .eq('competition_id', competitionId)
    .maybeSingle()
  if (!revealRow) {
    return { ok: false, error: 'Create the Reveal first.' }
  }

  let loaded: Awaited<ReturnType<typeof loadCompetitionRevealPlanForHost>>
  try {
    loaded = await loadCompetitionRevealPlanForHost(supabase, competitionId)
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
  const { comp, results, plan } = loaded
  const check = canCreateReveal({
    stage: comp.stage as CompetitionStage,
    hasUnsettledSharedPlace: results.hasUnsettledSharedPlace,
    rankedPrawnCount: results.rankedPrawns.length,
  })
  if (!check.allowed) {
    return { ok: false, error: check.reason ?? 'Cannot make a song yet.' }
  }

  const res = await generateChampionSongJob({
    supabase,
    revealId: revealRow.id,
    competitionId,
    plan,
    lyrics: params.lyrics,
  })
  revalidateReveal(competitionId)
  return res
}

/** Uses a file the Host has just uploaded to this Competition's song folder. */
export async function saveUploadedChampionSongAction(params: {
  competitionId: string
  path: string
}) {
  const supabase = await requireHostClient()
  const competitionId = params.competitionId.trim()
  if (!competitionId || !isChampionSongPath(competitionId, params.path)) {
    return { ok: false, error: 'That file is not in this Competition\u2019s song folder.' }
  }

  const { data, error } = await supabase
    .from('reveals')
    .update({
      song_status: 'ready',
      song_source: 'upload',
      song_path: params.path,
      song_error: null,
      updated_at: new Date().toISOString(),
    })
    .eq('competition_id', competitionId)
    .select('id')
  if (error || !data?.length) {
    return { ok: false, error: error?.message ?? 'Create the Reveal first.' }
  }

  await removeChampionSongFiles(supabase, competitionId, params.path)
  revalidateReveal(competitionId)
  return { ok: true }
}

export async function removeChampionSongAction(params: { competitionId: string }) {
  const supabase = await requireHostClient()
  const competitionId = params.competitionId.trim()
  if (!competitionId) {
    return { ok: false, error: 'Missing Competition ID.' }
  }

  const { error } = await supabase
    .from('reveals')
    .update({
      song_status: 'none',
      song_source: null,
      song_path: null,
      song_error: null,
      updated_at: new Date().toISOString(),
    })
    .eq('competition_id', competitionId)
  if (error) {
    return { ok: false, error: error.message }
  }

  await removeChampionSongFiles(supabase, competitionId)
  revalidateReveal(competitionId)
  return { ok: true }
}
