import {
  buildRevealPlan,
  generateRevealCartoonSnapshotPath,
} from '@/lib/competition/reveal'
import { calculateCompetitionResults } from '@/lib/competition/domain'
import { deriveReferencePrawns } from '@/lib/gemini/calibration'
import type { requireHostClient } from './_shared'

/** A Competition's results and Reveal plan, as the Server Actions read them. */
export async function loadCompetitionRevealPlanForHost(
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
