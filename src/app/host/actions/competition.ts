'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import {
  type CompetitionLocation,
  resolveInitialCompetitionSetup,
  resolveInitialCompetitionLocation,
  type PlaceAutocompleteSuggestion,
  buildGooglePlacesAutocompleteRequest,
  parseGooglePlacesAutocompleteResponse,
  type ResolvedPlaceDetails,
  buildGooglePlaceDetailsRequest,
  parseGooglePlaceDetailsResponse,
  normalizeCompetitionLocationInput,
} from '@/lib/competition/domain'
import { bannerDraftsFolder, bannerReferencesFolder } from '@/lib/competition/banner'
import { removeCompetitionRevealMedia } from '@/lib/supabase/reveal-media-files'
import { requireHostClient } from './_shared'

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

  // Delete all storage files for this Competition first. The Reveal's go before the rest, so
  // that if they cannot be removed nothing else is lost and the Host can try again.
  if (!(await removeCompetitionRevealMedia(supabase, competitionId))) {
    return {
      ok: false,
      error: 'Could not delete this Competition’s files. Please try again.',
    }
  }

  // Then Prawn Media, the Welcome Banner and its temporary files, and Moments.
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

  // Banner Drafts and References have no rows, so list their folders.
  const temporaryBannerPaths = (
    await Promise.all(
      [bannerDraftsFolder(competitionId), bannerReferencesFolder(competitionId)].map(
        async (folder) => {
          const { data } = await supabase.storage.from('prawn-media').list(folder)
          return (data ?? []).map((file) => `${folder}/${file.name}`)
        }
      )
    )
  ).flat()

  const paths = [
    ...(mediaRows ?? []).map((m) => m.storage_path),
    compRow?.welcome_banner_path ?? '',
    ...temporaryBannerPaths,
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
