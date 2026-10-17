'use server'

import { revalidatePath } from 'next/cache'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'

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

export async function confirmJudgeRulesAction(token: string) {
  const supabase = createAnonJudgeSupabase(token)
  const { error } = await supabase.rpc('judge_confirm_rules', {
    p_token: token,
  })
  if (error) {
    return { ok: false, error: error.message }
  }
  revalidatePath(`/judge/${token}`)
  return { ok: true }
}

export async function saveJudgeScoreAction(params: {
  token: string
  prawnId: string
  criterionId: string
  value: number
}) {
  const supabase = createAnonJudgeSupabase(params.token)
  const { error } = await supabase.rpc('judge_save_score', {
    p_token: params.token,
    p_prawn_id: params.prawnId,
    p_criterion_id: params.criterionId,
    p_value: params.value,
  })
  if (error) {
    return { ok: false, error: error.message }
  }
  return { ok: true }
}

export async function saveJudgeCommentAction(params: {
  token: string
  prawnId: string
  comment: string
}) {
  const supabase = createAnonJudgeSupabase(params.token)
  const { error } = await supabase.rpc('judge_save_comment', {
    p_token: params.token,
    p_prawn_id: params.prawnId,
    p_comment: params.comment,
  })
  if (error) {
    return { ok: false, error: error.message }
  }
  return { ok: true }
}

export async function setJudgeTopPickAction(params: {
  token: string
  prawnId: string | null
}) {
  const supabase = createAnonJudgeSupabase(params.token)
  const { error } = await supabase.rpc('judge_set_top_pick', {
    p_token: params.token,
    p_prawn_id: params.prawnId,
  })
  if (error) {
    return { ok: false, error: error.message }
  }
  return { ok: true }
}

export async function submitJudgeScorecardAction(params: {
  token: string
  chosenTopPickPrawnId: string | null
}) {
  const supabase = createAnonJudgeSupabase(params.token)
  const { error } = await supabase.rpc('judge_submit_scorecard', {
    p_token: params.token,
    p_chosen_top_pick_prawn_id: params.chosenTopPickPrawnId,
  })
  if (error) {
    return { ok: false, error: error.message }
  }
  revalidatePath(`/judge/${params.token}`)
  return { ok: true }
}
