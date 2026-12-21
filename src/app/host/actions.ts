'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { after } from 'next/server'
import { randomBytes } from 'crypto'
import { createClient } from '@/lib/supabase/server'
import { isHostEmail } from '@/lib/auth/host'
import {
  buildGooglePlaceDetailsRequest,
  buildGooglePlacesAutocompleteRequest,
  calculateCompetitionResults,
  canActivateAiVerdict,
  evaluateStartJudgingChecklist,
  formatCompetitionDisplayName,
  formatPastWinConflictError,
  normalizeCompetitionLocationInput,
  parseGooglePlaceDetailsResponse,
  parseGooglePlacesAutocompleteResponse,
  reorderCompetitionMoments,
  resolveInitialCompetitionLocation,
  resolveInitialCompetitionSetup,
  suggestNextFreeLabel,
  validateCompetitionMomentInput,
  validatePastWinYear,
  validatePrawnLabel,
  type AiVerdictStatus,
  type CompetitionLocation,
  type CompetitionMomentMediaKind,
  type CompetitionStage,
  type PlaceAutocompleteSuggestion,
  type PrawnMedia,
  type ResolvedPlaceDetails,
} from '@/lib/competition/domain'
import {
  buildRevealPlan,
  canCreateReveal,
  computeDeterministicHash,
  evaluateRevealStaleness,
  REVEAL_CLIP_SECONDS,
  selectClipPlacesToRegenerate,
  selectPodiumClipPlaces,
  generatePeelerPortraitStoragePath,
  generateRevealCartoonSnapshotPath,
  type RevealClipRecord,
  type RevealLineRecord,
  type RevealRecord,
} from '@/lib/competition/reveal'
import { deriveReferencePrawns } from '@/lib/gemini/calibration'

async function requireHostClient() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user || !isHostEmail(user.email)) {
    throw new Error('Unauthorized: Host sign-in required.')
  }

  return supabase
}

function generateInviteToken(): string {
  return randomBytes(24).toString('hex')
}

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

// ============================================================================
// Issues #4, #20, #21: Competition creation, copy setup, update, delete
// ============================================================================

export async function createCompetitionAction(formData: FormData) {
  const supabase = await requireHostClient()
  const name = String(formData.get('name') ?? '').trim()
  const yearRaw = Number(formData.get('year') ?? new Date().getFullYear())
  const deadlineRaw = String(formData.get('deadline') ?? '').trim()
  const copyFromCompetitionId = String(
    formData.get('copy_from_competition_id') ?? ''
  ).trim()

  if (!name) {
    return { ok: false, error: 'Competition name is required.' }
  }
  if (!Number.isInteger(yearRaw) || yearRaw < 2000 || yearRaw > 2100) {
    return { ok: false, error: 'Please enter a valid year (2000–2100).' }
  }

  let copySource: {
    rules: string
    criteria: {
      name: string
      description: string
      weight: number
      sort_order: number
    }[]
  } | null = null
  let copySourceLocation: Partial<CompetitionLocation> | null = null

  // Always fetch the most recent previous competition's Location so a new competition starts with it filled in (#71)
  const { data: mostRecentComp } = await supabase
    .from('competitions')
    .select(
      'location_nickname, location_address, location_place_id, location_lat, location_lng'
    )
    .order('year', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  // Issue #20 & #25: Copy Criteria, Weights and Rules from a previous Competition (never Prawns or Judges),
  // or seed the Starter Set when no copy source is chosen.
  if (copyFromCompetitionId) {
    const [{ data: sourceComp }, { data: criteriaRows }] = await Promise.all([
      supabase
        .from('competitions')
        .select(
          'rules, location_nickname, location_address, location_place_id, location_lat, location_lng'
        )
        .eq('id', copyFromCompetitionId)
        .single(),
      supabase
        .from('criteria')
        .select('name, description, weight, sort_order')
        .eq('competition_id', copyFromCompetitionId)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true }),
    ])

    copySource = {
      rules: sourceComp?.rules ?? '',
      criteria: (criteriaRows ?? []).map((c, idx) => ({
        name: c.name,
        description: c.description ?? '',
        weight: Number(c.weight ?? 1),
        sort_order: idx,
      })),
    }
    copySourceLocation = sourceComp ?? null
  }

  const { rules: initialRules, criteria: sourceCriteria } =
    resolveInitialCompetitionSetup(copySource)
  const initialLocation = resolveInitialCompetitionLocation({
    copySourceLocation,
    mostRecentPreviousLocation: mostRecentComp ?? null,
  })

  const deadlineIso = deadlineRaw ? new Date(deadlineRaw).toISOString() : null

  const { data: created, error } = await supabase
    .from('competitions')
    .insert({
      name,
      year: yearRaw,
      deadline: deadlineIso,
      rules: initialRules,
      stage: 'setup',
      location_nickname: initialLocation.location_nickname,
      location_address: initialLocation.location_address,
      location_place_id: initialLocation.location_place_id,
      location_lat: initialLocation.location_lat,
      location_lng: initialLocation.location_lng,
    })
    .select('id')
    .single()

  if (error || !created) {
    return { ok: false, error: error?.message ?? 'Failed to create Competition.' }
  }

  if (sourceCriteria.length > 0) {
    await supabase.from('criteria').insert(
      sourceCriteria.map((c) => ({
        competition_id: created.id,
        name: c.name,
        description: c.description,
        weight: c.weight,
        sort_order: c.sort_order,
      }))
    )
  }

  revalidatePath('/host')
  return { ok: true, competitionId: created.id }
}

export async function updateCompetitionDetailsAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()
  const name = String(formData.get('name') ?? '').trim()
  const yearRaw = Number(formData.get('year'))
  const deadlineRaw = String(formData.get('deadline') ?? '').trim()

  if (!competitionId || !name || !Number.isInteger(yearRaw)) {
    return { ok: false, error: 'Competition name and valid year are required.' }
  }

  const deadlineIso = deadlineRaw ? new Date(deadlineRaw).toISOString() : null

  const { error } = await supabase
    .from('competitions')
    .update({
      name,
      year: yearRaw,
      deadline: deadlineIso,
    })
    .eq('id', competitionId)

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  revalidatePath('/host')
  return { ok: true }
}

// ============================================================================
// Issue #71: Competition Location (nickname + Google Places API (New) search)
// ============================================================================

export async function searchLocationAutocompleteAction(params: {
  query: string
  sessionToken?: string | null
}): Promise<{
  ok: boolean
  suggestions?: PlaceAutocompleteSuggestion[]
  error?: string
}> {
  await requireHostClient()

  const apiKey = (process.env.GOOGLE_MAPS_API_KEY ?? '').trim()
  if (!apiKey) {
    return {
      ok: false,
      error:
        'No Google Maps API key is configured. Set GOOGLE_MAPS_API_KEY in .env.local or Vercel Environment Variables.',
    }
  }

  const req = buildGooglePlacesAutocompleteRequest({
    query: params.query,
    sessionToken: params.sessionToken,
  })
  if (!req) {
    return { ok: true, suggestions: [] }
  }

  try {
    const resp = await fetch(req.url, {
      method: req.method,
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': req.fieldMask,
      },
      body: JSON.stringify(req.body),
      cache: 'no-store',
    })

    if (!resp.ok) {
      const errJson = (await resp.json().catch(() => null)) as {
        error?: { message?: string }
      } | null
      return {
        ok: false,
        error:
          errJson?.error?.message ??
          `Google Places Autocomplete returned HTTP ${resp.status}.`,
      }
    }

    const json = await resp.json()
    return {
      ok: true,
      suggestions: parseGooglePlacesAutocompleteResponse(json),
    }
  } catch (err) {
    return {
      ok: false,
      error: (err as Error).message || 'Could not reach Google Places API.',
    }
  }
}

export async function resolveLocationPlaceDetailsAction(params: {
  placeId: string
  sessionToken?: string | null
}): Promise<{
  ok: boolean
  details?: ResolvedPlaceDetails
  error?: string
}> {
  await requireHostClient()

  const apiKey = (process.env.GOOGLE_MAPS_API_KEY ?? '').trim()
  if (!apiKey) {
    return {
      ok: false,
      error:
        'No Google Maps API key is configured. Set GOOGLE_MAPS_API_KEY in .env.local or Vercel Environment Variables.',
    }
  }

  const req = buildGooglePlaceDetailsRequest({
    placeId: params.placeId,
    sessionToken: params.sessionToken,
  })
  if (!req) {
    return { ok: false, error: 'Missing Place ID.' }
  }

  try {
    const resp = await fetch(req.url, {
      method: req.method,
      headers: {
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': req.fieldMask,
      },
      cache: 'no-store',
    })

    if (!resp.ok) {
      const errJson = (await resp.json().catch(() => null)) as {
        error?: { message?: string }
      } | null
      return {
        ok: false,
        error:
          errJson?.error?.message ??
          `Google Place Details returned HTTP ${resp.status}.`,
      }
    }

    const json = await resp.json()
    const details = parseGooglePlaceDetailsResponse(json)
    if (!details) {
      return {
        ok: false,
        error: 'Google Place Details returned an empty place record.',
      }
    }
    return { ok: true, details }
  } catch (err) {
    return {
      ok: false,
      error: (err as Error).message || 'Could not reach Google Places API.',
    }
  }
}

export async function updateCompetitionLocationAction(params: {
  competitionId: string
  nickname?: string | null
  address?: string | null
  placeId?: string | null
  lat?: number | string | null
  lng?: number | string | null
}) {
  const supabase = await requireHostClient()
  const competitionId = params.competitionId.trim()

  if (!competitionId) {
    return { ok: false, error: 'Missing Competition ID.' }
  }

  const normalized = normalizeCompetitionLocationInput({
    nickname: params.nickname,
    address: params.address,
    placeId: params.placeId,
    lat: params.lat,
    lng: params.lng,
  })

  const { error } = await supabase
    .from('competitions')
    .update({
      location_nickname: normalized.location_nickname,
      location_address: normalized.location_address,
      location_place_id: normalized.location_place_id,
      location_lat: normalized.location_lat,
      location_lng: normalized.location_lng,
    })
    .eq('id', competitionId)

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  revalidatePath('/host')
  return { ok: true, location: normalized }
}

export async function updateCompetitionRulesAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()
  const rules = String(formData.get('rules') ?? '')

  const { data: comp } = await supabase
    .from('competitions')
    .select('stage')
    .eq('id', competitionId)
    .single()

  if (!comp) {
    return { ok: false, error: 'Competition not found.' }
  }
  if (comp.stage !== 'setup') {
    return {
      ok: false,
      error: 'Rules are locked once Judging starts.',
    }
  }

  const { error } = await supabase
    .from('competitions')
    .update({ rules })
    .eq('id', competitionId)

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  return { ok: true }
}

export async function deleteCompetitionAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()
  if (!competitionId) {
    return { ok: false, error: 'Competition ID is required.' }
  }

  // Delete all storage files (Prawn Media + Welcome Banner + Moments) for this Competition first
  const [{ data: mediaRows }, { data: compRow }, { data: momentRows }] =
    await Promise.all([
      supabase
        .from('prawn_media')
        .select('storage_path')
        .eq('competition_id', competitionId),
      supabase
        .from('competitions')
        .select('welcome_banner_path')
        .eq('id', competitionId)
        .single(),
      supabase
        .from('competition_moments')
        .select('media_path')
        .eq('competition_id', competitionId),
    ])

  const paths = [
    ...(mediaRows ?? []).map((m) => m.storage_path),
    compRow?.welcome_banner_path ?? '',
  ].filter(Boolean)

  if (paths.length > 0) {
    await supabase.storage.from('prawn-media').remove(paths)
  }

  const momentPaths = (momentRows ?? [])
    .map((m) => m.media_path ?? '')
    .filter(Boolean)
  if (momentPaths.length > 0) {
    await supabase.storage.from('competition-moments').remove(momentPaths)
  }

  const { error } = await supabase
    .from('competitions')
    .delete()
    .eq('id', competitionId)

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath('/host')
  redirect('/host')
}

export async function recordWelcomeBannerAction(params: {
  competitionId: string
  storagePath: string
}) {
  const supabase = await requireHostClient()
  const competitionId = params.competitionId.trim()
  const storagePath = params.storagePath.trim()

  if (!competitionId || !storagePath) {
    return { ok: false, error: 'Competition ID and storage path are required.' }
  }

  const { data: comp } = await supabase
    .from('competitions')
    .select('welcome_banner_path')
    .eq('id', competitionId)
    .single()

  if (!comp) {
    return { ok: false, error: 'Competition not found.' }
  }

  const previousBannerPath = comp.welcome_banner_path

  const { error } = await supabase
    .from('competitions')
    .update({ welcome_banner_path: storagePath })
    .eq('id', competitionId)

  if (error) {
    return { ok: false, error: error.message }
  }

  if (previousBannerPath && previousBannerPath !== storagePath) {
    await supabase.storage.from('prawn-media').remove([previousBannerPath])
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  return { ok: true }
}

export async function removeWelcomeBannerAction(formData: FormData) {
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()
  if (!competitionId) {
    return { ok: false, error: 'Competition ID is required.' }
  }

  const { data: comp } = await supabase
    .from('competitions')
    .select('welcome_banner_path')
    .eq('id', competitionId)
    .single()

  if (!comp) {
    return { ok: false, error: 'Competition not found.' }
  }

  const previousBannerPath = comp.welcome_banner_path

  const { error } = await supabase
    .from('competitions')
    .update({ welcome_banner_path: null })
    .eq('id', competitionId)

  if (error) {
    return { ok: false, error: error.message }
  }

  if (previousBannerPath) {
    await supabase.storage.from('prawn-media').remove([previousBannerPath])
  }

  revalidatePath(`/host/competitions/${competitionId}`, 'layout')
  return { ok: true }
}

// ============================================================================
// Issue #4: Criteria CRUD & reorder (locked outside Setup)
// ============================================================================

async function assertCompetitionInSetup(
  supabase: Awaited<ReturnType<typeof requireHostClient>>,
  competitionId: string
) {
  const { data: comp } = await supabase
    .from('competitions')
    .select('stage')
    .eq('id', competitionId)
    .single()
  if (!comp) {
    throw new Error('Competition not found.')
  }
  if (comp.stage !== 'setup') {
    throw new Error(
      'Prawns, Media, Criteria, Weights, and Rules are locked once Judging starts.'
    )
  }
}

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

  // Issue #34: If AI Judge is enabled, automatically start an AI Verdict when Judging starts
  if (comp.ai_judge_enabled) {
    const { hasGeminiApiKey, startVerdict, runVerdictGenerationJob } =
      await import('@/lib/gemini/adapter')
    if (hasGeminiApiKey()) {
      const modelToRun = chosenModelId || 'gemini-3.8-flash'
      const verdictStart = await startVerdict({
        supabase,
        competitionId,
        modelId: modelToRun,
      })
      if (verdictStart.ok && verdictStart.verdictId) {
        const verdictId = verdictStart.verdictId
        after(async () => {
          const bgSupabase = await createClient()
          await runVerdictGenerationJob({
            supabase: bgSupabase,
            verdictId,
            competitionId,
            modelId: modelToRun,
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
    p_chosen_top_pick_prawn_id: params.chosenTopPickPrawnId,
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
// Issue #32: AI Judge foundation — toggle AI Judge on/off
// ============================================================================

export async function toggleAiJudgeEnabledAction(formData: FormData) {
  const { hasGeminiApiKey } = await import('@/lib/gemini/adapter')
  const supabase = await requireHostClient()
  const competitionId = String(formData.get('competition_id') ?? '').trim()
  const enabled = formData.get('enabled') === 'true'

  if (enabled && !hasGeminiApiKey()) {
    return {
      ok: false,
      error:
        'No Gemini API key is configured. Add GEMINI_API_KEY to .env.local or Vercel Environment Variables before enabling the AI Judge.',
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
    return { ok: false, error: 'Please select a Gemini model.' }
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
    return { ok: false, error: 'Please select a Gemini model.' }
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
  })

  if (!res.ok || !res.verdictId) {
    return { ok: false, error: res.error ?? 'Failed to start AI Verdict.' }
  }

  const verdictId = res.verdictId
  after(async () => {
    const bgSupabase = await createClient()
    await runVerdictGenerationJob({
      supabase: bgSupabase,
      verdictId,
      competitionId,
      modelId,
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
      .select('id, model_id, status, overall_commentary, top_pick_prawn_id')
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

  const allMediaRows = (mediaData ?? []) as PrawnMedia[]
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
    .select('id')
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
              model_id: 'gemini-omni-1.1-flash',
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
          model_id: 'gemini-omni-1.1-flash',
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
        model_id: 'gemini-omni-1.1-flash',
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
        model_id: 'gemini-omni-1.1-flash',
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
      .select('id, competition_id, status, plan_fingerprint, created_at, updated_at')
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
    revealLines: (linesData ?? []) as RevealLineRecord[],
    revealClips: (clipsData ?? []) as RevealClipRecord[],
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
        model_id: 'gemini-omni-1.1-flash',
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

  await supabase
    .from('reveals')
    .update({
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
    .select('id')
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
              model_id: 'gemini-omni-1.1-flash',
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
          model_id: 'gemini-omni-1.1-flash',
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
  const insertRow: Record<string, unknown> = {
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







