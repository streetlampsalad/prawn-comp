'use server'

import type { TablesInsert } from '@/lib/supabase/database.helpers'
import { revalidatePath } from 'next/cache'
import { type CompetitionMomentMediaKind, validateCompetitionMomentInput, reorderCompetitionMoments } from '@/lib/competition/domain'
import { requireHostClient } from './_shared'

// ============================================================================
// Issue #74: Competition Moments CRUD & Reorder (usable in any stage)
// ============================================================================

export async function addCompetitionMomentAction(params: {
  id?: string
  competitionId: string
  text?: string | null
  mediaPath?: string | null
  mediaKind?: CompetitionMomentMediaKind | string | null
  mimeType?: string | null
}) {
  const supabase = await requireHostClient()
  const competitionId = params.competitionId.trim()
  if (!competitionId) {
    return { ok: false, error: 'Missing Competition ID.' }
  }

  const validation = validateCompetitionMomentInput({
    text: params.text,
    mediaPath: params.mediaPath,
    mediaKind: params.mediaKind,
    mimeType: params.mimeType,
  })
  if (!validation.valid) {
    return { ok: false, error: validation.error }
  }

  const { data: existingList } = await supabase
    .from('competition_moments')
    .select('sort_order')
    .eq('competition_id', competitionId)
    .order('sort_order', { ascending: false })
    .limit(1)

  const nextSortOrder =
    existingList && existingList.length > 0
      ? Number(existingList[0].sort_order ?? 0) + 1
      : 0

  const nowIso = new Date().toISOString()
  const insertRow: TablesInsert<'competition_moments'> = {
    competition_id: competitionId,
    sort_order: nextSortOrder,
    text: validation.normalizedText,
    media_path: validation.mediaPath,
    media_kind: validation.mediaKind,
    mime_type: validation.mimeType,
    created_at: nowIso,
    updated_at: nowIso,
  }
  if (params.id?.trim()) {
    insertRow.id = params.id.trim()
  }

  const { data: created, error } = await supabase
    .from('competition_moments')
    .insert(insertRow)
    .select('id')
    .single()

  if (error || !created) {
    return {
      ok: false,
      error: error?.message ?? 'Failed to add Competition Moment.',
    }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  revalidatePath(`/reveal/${competitionId}`)
  return { ok: true, id: created.id }
}

export async function updateCompetitionMomentAction(params: {
  id: string
  competitionId: string
  text?: string | null
  mediaPath?: string | null
  mediaKind?: CompetitionMomentMediaKind | string | null
  mimeType?: string | null
}) {
  const supabase = await requireHostClient()
  const id = params.id.trim()
  const competitionId = params.competitionId.trim()
  if (!id || !competitionId) {
    return { ok: false, error: 'Missing Moment ID or Competition ID.' }
  }

  const validation = validateCompetitionMomentInput({
    text: params.text,
    mediaPath: params.mediaPath,
    mediaKind: params.mediaKind,
    mimeType: params.mimeType,
  })
  if (!validation.valid) {
    return { ok: false, error: validation.error }
  }

  const { data: existingRow } = await supabase
    .from('competition_moments')
    .select('media_path')
    .eq('id', id)
    .eq('competition_id', competitionId)
    .maybeSingle()

  if (!existingRow) {
    return { ok: false, error: 'Moment not found.' }
  }

  const oldPath = existingRow.media_path
  const { error } = await supabase
    .from('competition_moments')
    .update({
      text: validation.normalizedText,
      media_path: validation.mediaPath,
      media_kind: validation.mediaKind,
      mime_type: validation.mimeType,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .eq('competition_id', competitionId)

  if (error) {
    return { ok: false, error: error.message }
  }

  if (oldPath && oldPath !== validation.mediaPath) {
    await supabase.storage.from('competition-moments').remove([oldPath])
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  revalidatePath(`/reveal/${competitionId}`)
  return { ok: true }
}

export async function deleteCompetitionMomentAction(params: {
  id: string
  competitionId: string
}) {
  const supabase = await requireHostClient()
  const id = params.id.trim()
  const competitionId = params.competitionId.trim()
  if (!id || !competitionId) {
    return { ok: false, error: 'Missing Moment ID or Competition ID.' }
  }

  const { data: existingRow } = await supabase
    .from('competition_moments')
    .select('media_path')
    .eq('id', id)
    .eq('competition_id', competitionId)
    .maybeSingle()

  if (existingRow?.media_path) {
    await supabase.storage
      .from('competition-moments')
      .remove([existingRow.media_path])
  }

  const { error } = await supabase
    .from('competition_moments')
    .delete()
    .eq('id', id)
    .eq('competition_id', competitionId)

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  revalidatePath(`/reveal/${competitionId}`)
  return { ok: true }
}

export async function moveCompetitionMomentAction(params: {
  id: string
  competitionId: string
  direction: 'up' | 'down'
}) {
  const supabase = await requireHostClient()
  const id = params.id.trim()
  const competitionId = params.competitionId.trim()
  if (!id || !competitionId) {
    return { ok: false, error: 'Missing Moment ID or Competition ID.' }
  }

  const { data: list } = await supabase
    .from('competition_moments')
    .select('id, sort_order')
    .eq('competition_id', competitionId)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })

  if (!list || list.length < 2) {
    return { ok: true }
  }

  const normalizedInput = list.map((item, idx) => ({
    id: item.id,
    sort_order: idx,
  }))
  const reordered = reorderCompetitionMoments(
    normalizedInput,
    id,
    params.direction
  )

  const nowIso = new Date().toISOString()
  for (const item of reordered) {
    await supabase
      .from('competition_moments')
      .update({ sort_order: item.sort_order, updated_at: nowIso })
      .eq('id', item.id)
      .eq('competition_id', competitionId)
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  revalidatePath(`/reveal/${competitionId}`)
  return { ok: true }
}
