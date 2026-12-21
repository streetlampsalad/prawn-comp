'use server'

import { revalidatePath } from 'next/cache'
import { validatePastWinYear, formatPastWinConflictError } from '@/lib/competition/domain'
import { generatePeelerPortraitStoragePath } from '@/lib/competition/reveal'
import { requireHostClient } from './_shared'

// ============================================================================
// Issue #3: Peeler family list actions
// ============================================================================

export async function createPeelerAction(formData: FormData) {
  const supabase = await requireHostClient()
  const name = String(formData.get('name') ?? '').trim()
  if (!name) {
    return { ok: false, error: 'Please enter a Peeler name.' }
  }

  const { error } = await supabase.from('peelers').insert({ name })
  if (error) {
    if (error.code === '23505') {
      return { ok: false, error: `A Peeler named "${name}" already exists.` }
    }
    return { ok: false, error: error.message }
  }

  revalidatePath('/host')
  return { ok: true }
}

export async function renamePeelerAction(formData: FormData) {
  const supabase = await requireHostClient()
  const id = String(formData.get('id') ?? '').trim()
  const name = String(formData.get('name') ?? '').trim()
  if (!id || !name) {
    return { ok: false, error: 'Peeler ID and name are required.' }
  }

  const { error } = await supabase.from('peelers').update({ name }).eq('id', id)
  if (error) {
    if (error.code === '23505') {
      return { ok: false, error: `A Peeler named "${name}" already exists.` }
    }
    return { ok: false, error: error.message }
  }

  revalidatePath('/host')
  return { ok: true }
}

export async function deletePeelerAction(formData: FormData) {
  const supabase = await requireHostClient()
  const id = String(formData.get('id') ?? '').trim()
  if (!id) {
    return { ok: false, error: 'Peeler ID is required.' }
  }

  // Prevent silent deletion of a Peeler already entered or nominating in a Competition
  const [{ count: prawnCount }, { count: judgeCount }] = await Promise.all([
    supabase
      .from('prawns')
      .select('id', { count: 'exact', head: true })
      .eq('peeler_id', id),
    supabase
      .from('judges')
      .select('id', { count: 'exact', head: true })
      .eq('nominator_peeler_id', id),
  ])

  if ((prawnCount ?? 0) > 0 || (judgeCount ?? 0) > 0) {
    return {
      ok: false,
      error:
        'Cannot remove this Peeler because they are already part of a Competition (either entered with a Prawn or listed as a Nominator).',
    }
  }

  const { data: existingPeeler } = await supabase
    .from('peelers')
    .select('portrait_path, cartoon_portrait_path')
    .eq('id', id)
    .maybeSingle()

  const { error } = await supabase.from('peelers').delete().eq('id', id)
  if (error) {
    return { ok: false, error: error.message }
  }

  const pathsToRemove = [
    existingPeeler?.portrait_path ?? '',
    existingPeeler?.cartoon_portrait_path ?? '',
  ].filter(Boolean)
  if (pathsToRemove.length > 0) {
    await supabase.storage.from('peeler-portraits').remove(pathsToRemove)
  }

  revalidatePath('/host')
  return { ok: true }
}

// ============================================================================
// Issue #69: Peeler Portrait upload/replace/remove & Cartoon Portrait generation
// ============================================================================

export async function uploadPeelerPortraitAction(formData: FormData) {
  const supabase = await requireHostClient()
  const peelerId = String(formData.get('peeler_id') ?? '').trim()
  const file = formData.get('file')

  if (!peelerId) {
    return { ok: false, error: 'Peeler ID is required.' }
  }
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, error: 'Please select a photo to upload.' }
  }

  const allowedMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp'])
  if (!allowedMimeTypes.has(file.type)) {
    return {
      ok: false,
      error: 'Portrait must be a JPG, PNG, or WebP photo.',
    }
  }
  if (file.size > 25 * 1024 * 1024) {
    return {
      ok: false,
      error: 'Portrait photo must be 25 MB or smaller.',
    }
  }

  const { data: existingPeeler } = await supabase
    .from('peelers')
    .select('id, portrait_path, cartoon_portrait_path')
    .eq('id', peelerId)
    .maybeSingle()

  if (!existingPeeler) {
    return { ok: false, error: 'Peeler not found.' }
  }

  const storagePath = generatePeelerPortraitStoragePath({
    peelerId,
    mimeType: file.type,
  })
  const arrBuf = await file.arrayBuffer()
  const { error: uploadErr } = await supabase.storage
    .from('peeler-portraits')
    .upload(storagePath, Buffer.from(arrBuf), {
      contentType: file.type,
      upsert: true,
    })

  if (uploadErr) {
    return { ok: false, error: uploadErr.message }
  }

  if (
    existingPeeler.portrait_path &&
    existingPeeler.portrait_path !== storagePath
  ) {
    await supabase.storage
      .from('peeler-portraits')
      .remove([existingPeeler.portrait_path])
  }

  const { hasGeminiApiKey, generatePeelerCartoonPortraitJob } = await import(
    '@/lib/gemini/adapter'
  )
  const canGenerateCartoon = hasGeminiApiKey()

  const { error: updateErr } = await supabase
    .from('peelers')
    .update({
      portrait_path: storagePath,
      cartoon_status: canGenerateCartoon ? 'pending' : 'none',
      cartoon_error: null,
    })
    .eq('id', peelerId)

  if (updateErr) {
    return { ok: false, error: updateErr.message }
  }

  if (canGenerateCartoon) {
    await generatePeelerCartoonPortraitJob({
      supabase,
      peelerId,
    })
  }

  revalidatePath('/host')
  return { ok: true }
}

export async function regeneratePeelerCartoonPortraitAction(params: {
  peelerId: string
}) {
  const supabase = await requireHostClient()
  const peelerId = params.peelerId.trim()
  if (!peelerId) {
    return { ok: false, error: 'Peeler ID is required.' }
  }

  const { generatePeelerCartoonPortraitJob } = await import(
    '@/lib/gemini/adapter'
  )
  const res = await generatePeelerCartoonPortraitJob({
    supabase,
    peelerId,
  })

  revalidatePath('/host')
  return res
}

export async function removePeelerPortraitAction(params: {
  peelerId: string
}) {
  const supabase = await requireHostClient()
  const peelerId = params.peelerId.trim()
  if (!peelerId) {
    return { ok: false, error: 'Peeler ID is required.' }
  }

  const { data: existingPeeler } = await supabase
    .from('peelers')
    .select('portrait_path, cartoon_portrait_path')
    .eq('id', peelerId)
    .maybeSingle()

  const pathsToRemove = [
    existingPeeler?.portrait_path ?? '',
    existingPeeler?.cartoon_portrait_path ?? '',
  ].filter(Boolean)

  if (pathsToRemove.length > 0) {
    await supabase.storage.from('peeler-portraits').remove(pathsToRemove)
  }

  const { error } = await supabase
    .from('peelers')
    .update({
      portrait_path: null,
      cartoon_portrait_path: null,
      cartoon_status: 'none',
      cartoon_error: null,
      cartoon_model_id: null,
    })
    .eq('id', peelerId)

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath('/host')
  return { ok: true }
}

// ============================================================================
// ============================================================================
// Issue #42: Peeler Past Wins actions
// ============================================================================

export async function addPeelerPastWinAction(formData: FormData) {
  const supabase = await requireHostClient()
  const peelerId = String(formData.get('peeler_id') ?? '').trim()
  const yearRaw = String(formData.get('year') ?? '').trim()
  const competitionId = String(formData.get('competition_id') ?? '').trim()

  if (!peelerId) {
    return { ok: false, error: 'Peeler ID is required.' }
  }

  const validation = validatePastWinYear(yearRaw)
  if (!validation.valid || validation.year === undefined) {
    return { ok: false, error: validation.error ?? 'Invalid year.' }
  }
  const year = validation.year

  const { data: existingWin } = await supabase
    .from('peeler_past_wins')
    .select('id, peeler_id, year')
    .eq('year', year)
    .maybeSingle()

  if (existingWin) {
    const { data: holderPeeler } = await supabase
      .from('peelers')
      .select('name')
      .eq('id', existingWin.peeler_id)
      .maybeSingle()
    const holderName = holderPeeler?.name ?? 'another Peeler'
    return {
      ok: false,
      error: formatPastWinConflictError({
        year,
        holderPeelerId: existingWin.peeler_id,
        targetPeelerId: peelerId,
        holderName,
      }),
    }
  }

  const { error } = await supabase
    .from('peeler_past_wins')
    .insert({ peeler_id: peelerId, year })

  if (error) {
    if (error.code === '23505') {
      const { data: conflictRow } = await supabase
        .from('peeler_past_wins')
        .select('peeler_id')
        .eq('year', year)
        .maybeSingle()
      const holderId = conflictRow?.peeler_id ?? ''
      const { data: holderPeeler } = holderId
        ? await supabase
            .from('peelers')
            .select('name')
            .eq('id', holderId)
            .maybeSingle()
        : { data: null }
      return {
        ok: false,
        error: formatPastWinConflictError({
          year,
          holderPeelerId: holderId,
          targetPeelerId: peelerId,
          holderName: holderPeeler?.name ?? 'another Peeler',
        }),
      }
    }
    return { ok: false, error: error.message }
  }

  revalidatePath('/host')
  if (competitionId) {
    revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  }
  return { ok: true }
}

export async function removePeelerPastWinAction(formData: FormData) {
  const supabase = await requireHostClient()
  const id = String(formData.get('id') ?? '').trim()
  if (!id) {
    return { ok: false, error: 'Past Win ID is required.' }
  }

  const { error } = await supabase
    .from('peeler_past_wins')
    .delete()
    .eq('id', id)

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath('/host')
  return { ok: true }
}
