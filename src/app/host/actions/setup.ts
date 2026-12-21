'use server'

import { revalidatePath } from 'next/cache'
import { suggestNextFreeLabel, validatePrawnLabel } from '@/lib/competition/domain'
import { assertCompetitionInSetup, requireHostClient } from './_shared'

export async function addCriterionAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()
  const name = String(formData.get('name') ?? '').trim()
  const description = String(formData.get('description') ?? '').trim()
  const weightRaw = Number(formData.get('weight') ?? 1)

  if (!competitionId || !name) {
    return { ok: false, error: 'Criterion name is required.' }
  }
  if (!Number.isFinite(weightRaw) || weightRaw <= 0) {
    return { ok: false, error: 'Weight must be greater than 0.' }
  }

  try {
    await assertCompetitionInSetup(supabase, competitionId)
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }

  const { count } = await supabase
    .from('criteria')
    .select('id', { count: 'exact', head: true })
    .eq('competition_id', competitionId)

  const { error } = await supabase.from('criteria').insert({
    competition_id: competitionId,
    name,
    description,
    weight: weightRaw,
    sort_order: count ?? 0,
  })

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  return { ok: true }
}

export async function updateCriterionAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()
  const criterionId = String(formData.get('criterion_id') ?? '').trim()
  const name = String(formData.get('name') ?? '').trim()
  const description = String(formData.get('description') ?? '').trim()
  const weightRaw = Number(formData.get('weight') ?? 1)

  if (!competitionId || !criterionId || !name) {
    return { ok: false, error: 'Criterion name is required.' }
  }
  if (!Number.isFinite(weightRaw) || weightRaw <= 0) {
    return { ok: false, error: 'Weight must be greater than 0.' }
  }

  try {
    await assertCompetitionInSetup(supabase, competitionId)
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }

  const { error } = await supabase
    .from('criteria')
    .update({
      name,
      description,
      weight: weightRaw,
    })
    .eq('id', criterionId)
    .eq('competition_id', competitionId)

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  return { ok: true }
}

export async function moveCriterionAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()
  const criterionId = String(formData.get('criterion_id') ?? '').trim()
  const direction = String(formData.get('direction') ?? 'up')

  try {
    await assertCompetitionInSetup(supabase, competitionId)
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }

  const { data: list } = await supabase
    .from('criteria')
    .select('id, sort_order')
    .eq('competition_id', competitionId)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })

  if (!list || list.length < 2) {
    return { ok: true }
  }

  const idx = list.findIndex((c) => c.id === criterionId)
  if (idx === -1) return { ok: true }

  const swapIdx = direction === 'up' ? idx - 1 : idx + 1
  if (swapIdx < 0 || swapIdx >= list.length) return { ok: true }

  const reordered = [...list]
  const temp = reordered[idx]
  reordered[idx] = reordered[swapIdx]
  reordered[swapIdx] = temp

  for (let i = 0; i < reordered.length; i++) {
    await supabase
      .from('criteria')
      .update({ sort_order: i })
      .eq('id', reordered[i].id)
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  return { ok: true }
}

export async function deleteCriterionAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()
  const criterionId = String(formData.get('criterion_id') ?? '').trim()

  try {
    await assertCompetitionInSetup(supabase, competitionId)
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }

  const { error } = await supabase
    .from('criteria')
    .delete()
    .eq('id', criterionId)
    .eq('competition_id', competitionId)

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  return { ok: true }
}

// ============================================================================
// Issue #5: Prawns and Media (locked outside Setup)
// ============================================================================

export async function addPrawnAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()
  const peelerId = String(formData.get('peeler_id') ?? '').trim()
  const labelInput = String(formData.get('label') ?? '').trim()

  if (!competitionId || !peelerId) {
    return { ok: false, error: 'Please select a Peeler.' }
  }

  try {
    await assertCompetitionInSetup(supabase, competitionId)
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }

  const { data: existingPrawns } = await supabase
    .from('prawns')
    .select('label')
    .eq('competition_id', competitionId)

  const usedLabels = (existingPrawns ?? []).map((p) => p.label)
  const chosenLabel = labelInput || suggestNextFreeLabel(usedLabels) || ''
  const validation = validatePrawnLabel(chosenLabel, usedLabels)
  if (!validation.valid || !validation.normalized) {
    return {
      ok: false,
      error: validation.error ?? 'Please choose an unused Prawn Label (A–Z).',
    }
  }

  const { error } = await supabase.from('prawns').insert({
    competition_id: competitionId,
    peeler_id: peelerId,
    label: validation.normalized,
  })

  if (error) {
    if (error.code === '23505') {
      if (error.message.includes('label')) {
        return {
          ok: false,
          error: `Prawn Label "${validation.normalized}" is already used in this Competition.`,
        }
      }
      return {
        ok: false,
        error: 'That Peeler already has a Prawn in this Competition.',
      }
    }
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  return { ok: true }
}

export async function updatePrawnLabelAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()
  const prawnId = String(formData.get('prawn_id') ?? '').trim()
  const labelInput = String(formData.get('label') ?? '').trim()

  if (!competitionId || !prawnId) {
    return { ok: false, error: 'Competition and Prawn ID are required.' }
  }

  try {
    await assertCompetitionInSetup(supabase, competitionId)
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }

  const { data: otherPrawns } = await supabase
    .from('prawns')
    .select('label')
    .eq('competition_id', competitionId)
    .neq('id', prawnId)

  const usedLabels = (otherPrawns ?? []).map((p) => p.label)
  const validation = validatePrawnLabel(labelInput, usedLabels)
  if (!validation.valid || !validation.normalized) {
    return {
      ok: false,
      error: validation.error ?? 'Please choose an unused Prawn Label (A–Z).',
    }
  }

  const { error } = await supabase
    .from('prawns')
    .update({ label: validation.normalized })
    .eq('id', prawnId)
    .eq('competition_id', competitionId)

  if (error) {
    if (error.code === '23505') {
      return {
        ok: false,
        error: `Prawn Label "${validation.normalized}" is already used in this Competition.`,
      }
    }
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  return { ok: true }
}

export async function deletePrawnAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()
  const prawnId = String(formData.get('prawn_id') ?? '').trim()

  try {
    await assertCompetitionInSetup(supabase, competitionId)
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }

  const { data: mediaRows } = await supabase
    .from('prawn_media')
    .select('storage_path')
    .eq('prawn_id', prawnId)

  if (mediaRows && mediaRows.length > 0) {
    const paths = mediaRows.map((m) => m.storage_path).filter(Boolean)
    if (paths.length > 0) {
      await supabase.storage.from('prawn-media').remove(paths)
    }
  }

  const { error } = await supabase
    .from('prawns')
    .delete()
    .eq('id', prawnId)
    .eq('competition_id', competitionId)

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  revalidatePath('/host')
  return { ok: true }
}

export async function recordPrawnMediaAction(params: {
  competitionId: string
  prawnId: string
  storagePath: string
  kind: 'photo' | 'video'
  mimeType: string
  byteSize: number
  caption: string
}) {
  const supabase = await requireHostClient()

  try {
    await assertCompetitionInSetup(supabase, params.competitionId)
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }

  const { count } = await supabase
    .from('prawn_media')
    .select('id', { count: 'exact', head: true })
    .eq('prawn_id', params.prawnId)

  const { error } = await supabase.from('prawn_media').insert({
    competition_id: params.competitionId,
    prawn_id: params.prawnId,
    storage_path: params.storagePath,
    kind: params.kind,
    mime_type: params.mimeType,
    byte_size: params.byteSize,
    caption: params.caption.trim(),
    sort_order: count ?? 0,
  })

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${params.competitionId}`, 'layout')
  revalidatePath('/host')
  return { ok: true }
}

export async function deletePrawnMediaAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()
  const mediaId = String(formData.get('media_id') ?? '').trim()

  try {
    await assertCompetitionInSetup(supabase, competitionId)
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }

  const { data: row } = await supabase
    .from('prawn_media')
    .select('storage_path')
    .eq('id', mediaId)
    .eq('competition_id', competitionId)
    .single()

  if (row?.storage_path) {
    await supabase.storage.from('prawn-media').remove([row.storage_path])
  }

  const { error } = await supabase
    .from('prawn_media')
    .delete()
    .eq('id', mediaId)
    .eq('competition_id', competitionId)

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  revalidatePath('/host')
  return { ok: true }
}
