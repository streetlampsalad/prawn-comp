'use server'

import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { evaluateStartJudgingChecklist } from '@/lib/competition/domain'
import { GEMINI_MODELS } from '@/lib/gemini/models'
import { generateInviteToken, requireHostClient } from './_shared'

// ============================================================================
// Issues #6, #19: Judges, Nominations, Invite Links, Replace Judge
// ============================================================================

export async function addJudgeAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()
  const name = String(formData.get('name') ?? '').trim()
  const phone = String(formData.get('phone') ?? '').trim()
  const nominatorRaw = String(formData.get('nominator_peeler_id') ?? '').trim()
  const nominatorPeelerId = nominatorRaw ? nominatorRaw : null

  if (!competitionId || !name) {
    return { ok: false, error: 'Judge name is required.' }
  }

  const { data: comp } = await supabase
    .from('competitions')
    .select('stage')
    .eq('id', competitionId)
    .single()

  if (!comp) {
    return { ok: false, error: 'Competition not found.' }
  }
  if (comp.stage === 'closed') {
    return {
      ok: false,
      error: 'Cannot add a Judge while the Competition is Closed.',
    }
  }

  const { error } = await supabase.from('judges').insert({
    competition_id: competitionId,
    name,
    phone,
    nominator_peeler_id: nominatorPeelerId,
    invite_token: generateInviteToken(),
  })

  if (error) {
    if (error.code === '23505') {
      return {
        ok: false,
        error:
          'That Peeler has already nominated a Judge in this Competition. Each Peeler can nominate at most one Judge.',
      }
    }
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  return { ok: true }
}

export async function regenerateJudgeLinkAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()
  const judgeId = String(formData.get('judge_id') ?? '').trim()

  const { error } = await supabase
    .from('judges')
    .update({ invite_token: generateInviteToken() })
    .eq('id', judgeId)
    .eq('competition_id', competitionId)

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  return { ok: true }
}

export async function replaceJudgeAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()
  const judgeId = String(formData.get('judge_id') ?? '').trim()
  const name = String(formData.get('name') ?? '').trim()
  const phone = String(formData.get('phone') ?? '').trim()
  const nominatorRaw = String(formData.get('nominator_peeler_id') ?? '').trim()
  const nominatorPeelerId = nominatorRaw ? nominatorRaw : null

  if (!competitionId || !judgeId || !name) {
    return { ok: false, error: 'Replacement Judge name is required.' }
  }

  const { data: existing } = await supabase
    .from('judges')
    .select('submitted_at')
    .eq('id', judgeId)
    .eq('competition_id', competitionId)
    .single()

  if (!existing) {
    return { ok: false, error: 'Judge not found.' }
  }
  if (existing.submitted_at) {
    return {
      ok: false,
      error:
        'A Judge who has already submitted their Scorecard cannot be replaced.',
    }
  }

  // Clear any draft scores/comments from the previous person and issue a fresh Invite Link token
  await Promise.all([
    supabase.from('scores').delete().eq('judge_id', judgeId),
    supabase.from('prawn_comments').delete().eq('judge_id', judgeId),
  ])

  const { error } = await supabase
    .from('judges')
    .update({
      name,
      phone,
      nominator_peeler_id: nominatorPeelerId,
      invite_token: generateInviteToken(),
      opened_at: null,
      rules_confirmed_at: null,
      submitted_at: null,
      entered_by_host: false,
      top_pick_prawn_id: null,
      prawn_order: [],
    })
    .eq('id', judgeId)
    .eq('competition_id', competitionId)

  if (error) {
    if (error.code === '23505') {
      return {
        ok: false,
        error: 'That Peeler has already nominated another Judge.',
      }
    }
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  return { ok: true }
}

export async function deleteJudgeAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()
  const judgeId = String(formData.get('judge_id') ?? '').trim()

  const { data: existing } = await supabase
    .from('judges')
    .select('submitted_at')
    .eq('id', judgeId)
    .eq('competition_id', competitionId)
    .single()

  if (existing?.submitted_at) {
    return {
      ok: false,
      error:
        'Cannot delete a Judge who has submitted a Scorecard. Use Exclude Scorecard instead.',
    }
  }

  const { error } = await supabase
    .from('judges')
    .delete()
    .eq('id', judgeId)
    .eq('competition_id', competitionId)

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  return { ok: true }
}

// ============================================================================
// Issues #8, #15: Competition stage transitions (Setup <-> Judging <-> Closed)
// ============================================================================

export async function startJudgingAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()

  const [
    { data: comp },
    { data: prawnsData },
    { count: criteriaCount },
    { data: judgesData },
  ] = await Promise.all([
    supabase
      .from('competitions')
      .select('id, stage, rules, ai_judge_enabled, ai_last_model_id')
      .eq('id', competitionId)
      .single(),
    supabase
      .from('prawns')
      .select('id, peeler_id, label, peelers(name)')
      .eq('competition_id', competitionId),
    supabase
      .from('criteria')
      .select('id', { count: 'exact', head: true })
      .eq('competition_id', competitionId),
    supabase
      .from('judges')
      .select('id, name, nominator_peeler_id')
      .eq('competition_id', competitionId),
  ])

  if (!comp) {
    return { ok: false, error: 'Competition not found.' }
  }
  if (comp.stage !== 'setup') {
    return { ok: false, error: 'Competition is already past Setup.' }
  }

  const prawnsList = (prawnsData ?? []).map((p) => {
    const peelerRel = Array.isArray(p.peelers) ? p.peelers[0] : p.peelers
    return {
      id: p.id,
      peeler_id: p.peeler_id,
      peeler_name: (peelerRel as { name?: string } | null)?.name ?? 'Peeler',
      label: p.label,
    }
  })

  const checklist = evaluateStartJudgingChecklist({
    prawns: prawnsList,
    criteriaCount: criteriaCount ?? 0,
    rulesText: comp.rules ?? '',
    judges: judgesData ?? [],
  })

  if (!checklist.ready) {
    return {
      ok: false,
      error: `Cannot start Judging yet: ${checklist.unmetReasons.join(' ')}`,
    }
  }

  const chosenModelId = String(
    formData.get('model_id') ?? comp.ai_last_model_id ?? ''
  )
    .replace(/^models\//i, '')
    .trim()

  // Issues #26 & #29: Keep Host-chosen Prawn Labels unchanged and let every Judge score in alphabetical order (A, B, C...).
  const { error } = await supabase
    .from('competitions')
    .update({
      stage: 'judging',
      ...(chosenModelId ? { ai_last_model_id: chosenModelId } : {}),
    })
    .eq('id', competitionId)

  if (error) {
    return { ok: false, error: error.message }
  }

  // SPEC-v13: the Host chooses whether Robo-Prawn judges blind now or waits for the Judges.
  if (comp.ai_judge_enabled && formData.get('ai_timing') === 'now') {
    const { hasAiJudgeKey, startVerdict, runVerdictGenerationJob } =
      await import('@/lib/gemini/adapter')
    if (hasAiJudgeKey()) {
      const modelToRun = chosenModelId || GEMINI_MODELS.judgeDefault
      const verdictStart = await startVerdict({
        supabase,
        competitionId,
        modelId: modelToRun,
        includeJudges: false,
      })
      if (verdictStart.ok) {
        const { verdictId, tone, judgeContextText } = verdictStart
        after(async () => {
          const bgSupabase = await createClient()
          await runVerdictGenerationJob({
            supabase: bgSupabase,
            verdictId,
            competitionId,
            modelId: modelToRun,
            tone,
            judgeContextText,
          })
        })
      }
    }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  revalidatePath('/host')
  return { ok: true }
}

export async function revertToSetupAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()

  const { count: scoreCount } = await supabase
    .from('scores')
    .select('id', { count: 'exact', head: true })
    .eq('competition_id', competitionId)

  if ((scoreCount ?? 0) > 0) {
    return {
      ok: false,
      error:
        'Cannot move back to Setup because one or more Scores have already been saved.',
    }
  }

  // Issue #26: Moving back from Judging to Setup keeps Host-chosen Prawn Labels intact.
  await supabase
    .from('judges')
    .update({
      opened_at: null,
      rules_confirmed_at: null,
      prawn_order: [],
    })
    .eq('competition_id', competitionId)

  const { error } = await supabase
    .from('competitions')
    .update({ stage: 'setup' })
    .eq('id', competitionId)

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  revalidatePath('/host')
  return { ok: true }
}

export async function closeCompetitionAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()

  const { error } = await supabase
    .from('competitions')
    .update({ stage: 'closed' })
    .eq('id', competitionId)

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  revalidatePath('/host')
  return { ok: true }
}

export async function reopenCompetitionAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()

  const { error } = await supabase
    .from('competitions')
    .update({ stage: 'judging' })
    .eq('id', competitionId)

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  revalidatePath('/host')
  return { ok: true }
}

// ============================================================================
// Issue #17: Host overrides (Disqualify Prawn, Exclude Scorecard, Reopen Scorecard)
// ============================================================================

export async function toggleDisqualifyPrawnAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()
  const prawnId = String(formData.get('prawn_id') ?? '').trim()
  const disqualified = formData.get('disqualified') === 'true'

  const { error } = await supabase
    .from('prawns')
    .update({ disqualified })
    .eq('id', prawnId)
    .eq('competition_id', competitionId)

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  return { ok: true }
}

export async function toggleExcludeScorecardAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()
  const judgeId = String(formData.get('judge_id') ?? '').trim()
  const excluded = formData.get('excluded') === 'true'

  const { error } = await supabase
    .from('judges')
    .update({ excluded })
    .eq('id', judgeId)
    .eq('competition_id', competitionId)

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  return { ok: true }
}

export async function reopenJudgeScorecardAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()
  const judgeId = String(formData.get('judge_id') ?? '').trim()

  const { data: comp } = await supabase
    .from('competitions')
    .select('stage')
    .eq('id', competitionId)
    .single()

  if (!comp || comp.stage !== 'judging') {
    return {
      ok: false,
      error: 'A Judge Scorecard can only be reopened while the Competition is in Judging.',
    }
  }

  const { error } = await supabase
    .from('judges')
    .update({ submitted_at: null })
    .eq('id', judgeId)
    .eq('competition_id', competitionId)

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  return { ok: true }
}

// ============================================================================
// Issue #18: Enter a Scorecard on a Judge's behalf (marked "entered by host")
// ============================================================================

export async function submitHostBehalfScorecardAction(params: {
  competitionId: string
  judgeId: string
  scores: { prawnId: string; criterionId: string; value: number }[]
  comments: { prawnId: string; comment: string }[]
  chosenTopPickPrawnId: string | null
}) {
  const supabase = await requireHostClient()

  const { data: judge } = await supabase
    .from('judges')
    .select('id, invite_token, submitted_at')
    .eq('id', params.judgeId)
    .eq('competition_id', params.competitionId)
    .single()

  if (!judge) {
    return { ok: false, error: 'Judge not found.' }
  }

  // If already submitted, reopen temporarily so the Host can update/submit
  if (judge.submitted_at) {
    await supabase
      .from('judges')
      .update({ submitted_at: null })
      .eq('id', judge.id)
  }

  // Upsert all scores
  if (params.scores.length > 0) {
    const scoreRows = params.scores.map((s) => ({
      competition_id: params.competitionId,
      judge_id: judge.id,
      prawn_id: s.prawnId,
      criterion_id: s.criterionId,
      value: s.value,
      updated_at: new Date().toISOString(),
    }))
    const { error: scoreErr } = await supabase
      .from('scores')
      .upsert(scoreRows, { onConflict: 'judge_id,prawn_id,criterion_id' })
    if (scoreErr) {
      return { ok: false, error: scoreErr.message }
    }
  }

  // Upsert all comments
  if (params.comments.length > 0) {
    const commentRows = params.comments.map((c) => ({
      competition_id: params.competitionId,
      judge_id: judge.id,
      prawn_id: c.prawnId,
      comment: c.comment.trim(),
      updated_at: new Date().toISOString(),
    }))
    const { error: commentErr } = await supabase
      .from('prawn_comments')
      .upsert(commentRows, { onConflict: 'judge_id,prawn_id' })
    if (commentErr) {
      return { ok: false, error: commentErr.message }
    }
  }

  // Validate and submit via the same RPC used by judges
  const { error: rpcErr } = await supabase.rpc('judge_submit_scorecard', {
    p_token: judge.invite_token,
    p_chosen_top_pick_prawn_id: params.chosenTopPickPrawnId ?? undefined,
  })

  if (rpcErr) {
    return { ok: false, error: rpcErr.message }
  }

  // Mark entered_by_host = true
  await supabase
    .from('judges')
    .update({ entered_by_host: true })
    .eq('id', judge.id)

  revalidatePath(`/host/competitions/${params.competitionId}`, 'layout')
  revalidatePath(`/host/competitions/${params.competitionId}/judges/${judge.id}/scorecard`)
  return { ok: true }
}

// ============================================================================
// SPEC-v15: Peeler Swap — fix two Prawns recorded against the wrong Peelers
// ============================================================================

/**
 * Exchanges the Peelers of two Prawns in a Closed Competition. Only the Peelers move: Scores,
 * comments, AI Verdicts and Media belong to the Prawn, so nothing is judged again.
 *
 * Each `peelerId` is the Peeler the Host saw, so the database can refuse a stale or repeated swap.
 */
export async function swapPrawnPeelersAction(params: {
  competitionId: string
  prawnA: { prawnId: string; peelerId: string }
  prawnB: { prawnId: string; peelerId: string }
}) {
  const supabase = await requireHostClient()
  const competitionId = params.competitionId.trim()
  const prawnA = params.prawnA.prawnId.trim()
  const prawnB = params.prawnB.prawnId.trim()
  const peelerA = params.prawnA.peelerId.trim()
  const peelerB = params.prawnB.peelerId.trim()

  if (!competitionId || !prawnA || !prawnB || !peelerA || !peelerB || prawnA === prawnB) {
    return { ok: false, error: 'Choose the two Prawns to swap.' }
  }

  const { error } = await supabase.rpc('host_swap_prawn_peelers', {
    p_competition_id: competitionId,
    p_prawn_a: prawnA,
    p_peeler_a: peelerA,
    p_prawn_b: prawnB,
    p_peeler_b: peelerB,
  })

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  revalidatePath(`/reveal/${competitionId}`)
  return { ok: true }
}

// ============================================================================
// Issue #56: Host Tie-break — settle Shared Places in the Ranking
// ============================================================================

export async function setHostTiebreakOrderAction(params: {
  competitionId: string
  orderedPrawnIds: string[]
}) {
  const supabase = await requireHostClient()
  const competitionId = params.competitionId.trim()
  const orderedPrawnIds = params.orderedPrawnIds.map((id) => id.trim()).filter(Boolean)

  if (!competitionId || orderedPrawnIds.length < 2) {
    return {
      ok: false,
      error: 'At least two tied prawns are required to set a Host Tie-break.',
    }
  }
  if (new Set(orderedPrawnIds).size !== orderedPrawnIds.length) {
    return {
      ok: false,
      error: 'Duplicate prawn IDs in tie-break order.',
    }
  }

  const { data: comp } = await supabase
    .from('competitions')
    .select('stage')
    .eq('id', competitionId)
    .single()

  if (!comp) {
    return { ok: false, error: 'Competition not found.' }
  }
  if (comp.stage !== 'closed') {
    return {
      ok: false,
      error: 'Host Tie-breaks can only be set when the Competition is Closed.',
    }
  }

  for (let i = 0; i < orderedPrawnIds.length; i++) {
    const { error } = await supabase
      .from('prawns')
      .update({ tiebreak_position: i + 1 })
      .eq('id', orderedPrawnIds[i])
      .eq('competition_id', competitionId)

    if (error) {
      return { ok: false, error: error.message }
    }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  return { ok: true }
}

export async function clearHostTiebreakOrderAction(params: {
  competitionId: string
  prawnIds: string[]
}) {
  const supabase = await requireHostClient()
  const competitionId = params.competitionId.trim()
  const prawnIds = params.prawnIds.map((id) => id.trim()).filter(Boolean)

  if (!competitionId || prawnIds.length === 0) {
    return { ok: false, error: 'Missing Competition or prawn IDs.' }
  }

  const { data: comp } = await supabase
    .from('competitions')
    .select('stage')
    .eq('id', competitionId)
    .single()

  if (!comp) {
    return { ok: false, error: 'Competition not found.' }
  }
  if (comp.stage !== 'closed') {
    return {
      ok: false,
      error: 'Host Tie-breaks can only be changed when the Competition is Closed.',
    }
  }

  const { error } = await supabase
    .from('prawns')
    .update({ tiebreak_position: null })
    .in('id', prawnIds)
    .eq('competition_id', competitionId)

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  return { ok: true }
}
