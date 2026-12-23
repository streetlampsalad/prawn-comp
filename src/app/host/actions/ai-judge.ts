'use server'

import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { canActivateAiVerdict, normalizeAiJudgeTone, type CompetitionStage, type AiVerdictStatus } from '@/lib/competition/domain'
import { requireHostClient } from './_shared'

// ============================================================================
// Issue #32: AI Judge foundation — toggle AI Judge on/off
// ============================================================================

export async function toggleAiJudgeEnabledAction(formData: FormData) {
  const { hasAiJudgeKey } = await import('@/lib/gemini/adapter')
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()
  const enabled = formData.get('enabled') === 'true'

  if (enabled && !hasAiJudgeKey()) {
    return {
      ok: false,
      error:
        'No Gemini API key is configured. Add GEMINI_API_KEY (or ANTHROPIC_API_KEY for the Claude backup) to .env.local or Vercel Environment Variables before enabling the AI Judge.',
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
  if (comp.stage === 'closed') {
    return {
      ok: false,
      error: 'AI Judge settings are locked while the Competition is Closed.',
    }
  }

  const { error } = await supabase
    .from('competitions')
    .update({ ai_judge_enabled: enabled })
    .eq('id', competitionId)

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  return { ok: true }
}

// ============================================================================
// SPEC-v13: Tone — Family friendly or Adult
// ============================================================================

export async function setAiJudgeToneAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()
  const tone = normalizeAiJudgeTone(formData.get('tone'))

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
      error: 'AI Judge settings are locked while the Competition is Closed.',
    }
  }

  const { error } = await supabase
    .from('competitions')
    .update({ ai_judge_tone: tone })
    .eq('id', competitionId)

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  return { ok: true }
}

// ============================================================================
// Issue #33: AI Judge model picker — live model list & save model selection
// ============================================================================

export async function listAiJudgeModelsAction() {
  await requireHostClient()
  const { listJudgeCapableModels } = await import('@/lib/gemini/adapter')
  return listJudgeCapableModels()
}

export async function saveAiJudgeModelSelectionAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()
  const modelId = String(formData.get('model_id') ?? '')
    .replace(/^models\//i, '')
    .trim()

  if (!modelId) {
    return { ok: false, error: 'Please select a model.' }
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
      error: 'AI Judge settings are locked while the Competition is Closed.',
    }
  }

  const { error } = await supabase
    .from('competitions')
    .update({ ai_last_model_id: modelId, ai_judge_enabled: true })
    .eq('id', competitionId)

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  return { ok: true }
}

// ============================================================================
// Issue #34: AI Judge background verdict — start & refresh actions
// ============================================================================

export async function startAiVerdictAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()
  const modelId = String(formData.get('model_id') ?? '')
    .replace(/^models\//i, '')
    .trim()

  if (!modelId) {
    return { ok: false, error: 'Please select a model.' }
  }

  const { data: comp } = await supabase
    .from('competitions')
    .select('stage')
    .eq('id', competitionId)
    .single()

  if (!comp) {
    return { ok: false, error: 'Competition not found.' }
  }
  if (comp.stage !== 'judging') {
    return {
      ok: false,
      error: 'AI Verdicts can only be started while Judging is open.',
    }
  }

  const { startVerdict, runVerdictGenerationJob } = await import(
    '@/lib/gemini/adapter'
  )
  const res = await startVerdict({
    supabase,
    competitionId,
    modelId,
    includeJudges: formData.get('include_judges') === 'true',
  })

  if (!res.ok) {
    return { ok: false, error: res.error }
  }

  const { verdictId, tone, judgeContextText } = res
  after(async () => {
    const bgSupabase = await createClient()
    await runVerdictGenerationJob({
      supabase: bgSupabase,
      verdictId,
      competitionId,
      modelId,
      tone,
      judgeContextText,
    })
  })

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  return { ok: true, verdictId }
}

export async function refreshAiVerdictAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()
  const verdictId = String(formData.get('verdict_id') ?? '').trim()

  if (!verdictId) {
    return { ok: false, error: 'Missing verdict ID.' }
  }

  const { refreshVerdict } = await import('@/lib/gemini/adapter')
  const res = await refreshVerdict({ supabase, verdictId })

  if (res.status !== 'running' && competitionId) {
    revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  }

  return res
}

// ============================================================================
// Issue #35: AI Verdict history & Re-judge — switch Active AI Verdict
// ============================================================================

export async function setActiveAiVerdictAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()
  const verdictId = String(formData.get('verdict_id') ?? '').trim()

  if (!competitionId || !verdictId) {
    return { ok: false, error: 'Missing Competition or AI Verdict ID.' }
  }

  const [{ data: comp }, { data: verdict }] = await Promise.all([
    supabase
      .from('competitions')
      .select('stage, active_ai_verdict_id')
      .eq('id', competitionId)
      .single(),
    supabase
      .from('ai_verdicts')
      .select('id, competition_id, status, model_id')
      .eq('id', verdictId)
      .eq('competition_id', competitionId)
      .single(),
  ])

  if (!comp) {
    return { ok: false, error: 'Competition not found.' }
  }
  if (!verdict) {
    return { ok: false, error: 'AI Verdict not found.' }
  }

  const check = canActivateAiVerdict({
    stage: comp.stage as CompetitionStage,
    verdictStatus: verdict.status as AiVerdictStatus,
    isAlreadyActive: comp.active_ai_verdict_id === verdict.id,
  })
  if (!check.allowed) {
    return {
      ok: false,
      error: check.reason ?? 'Cannot activate this AI Verdict.',
    }
  }

  const { error } = await supabase
    .from('competitions')
    .update({ active_ai_verdict_id: verdict.id })
    .eq('id', competitionId)

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  return { ok: true }
}

// ============================================================================
// Issue #36: Count AI Judge in results — toggle ai_judge_count_in_results
// ============================================================================

export async function toggleAiJudgeCountInResultsAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()
  const countInResults = formData.get('count_in_results') === 'true'

  if (!competitionId) {
    return { ok: false, error: 'Missing Competition ID.' }
  }

  const { data: comp } = await supabase
    .from('competitions')
    .select('stage')
    .eq('id', competitionId)
    .single()

  if (!comp) {
    return { ok: false, error: 'Competition not found.' }
  }
  if (comp.stage !== 'judging') {
    return {
      ok: false,
      error:
        '"Count in results" can only be changed while Judging is open. Reopen the Competition if you need to change it.',
    }
  }

  const { error } = await supabase
    .from('competitions')
    .update({ ai_judge_count_in_results: countInResults })
    .eq('id', competitionId)

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  return { ok: true }
}
