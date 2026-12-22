'use server'

import { randomUUID } from 'crypto'
import {
  MAX_BANNER_IMAGE_BYTES,
  bannerDraftsFolder,
  bannerReferencesFolder,
  buildWelcomeBannerEditPrompt,
  buildWelcomeBannerPrompt,
  findReigningChampion,
  generateBannerDraftStoragePath,
  isBannerCompetitionId,
  isBannerDraftPath,
  validateBannerChange,
  validateBannerGenerationInput,
  type BannerPersonalisation,
} from '@/lib/competition/banner'
import { generateWelcomeBannerStoragePath } from '@/lib/competition/domain'
import { HOST_SIGNED_URL_SECONDS } from '@/lib/supabase/signed-urls'
import { requireHostClient } from './_shared'
import { recordWelcomeBannerAction } from './competition'

// ============================================================================
// SPEC-v11 and SPEC-v12: AI-generated Welcome Banners. A generated image is a private
// Banner Draft until the Host accepts it.
// ============================================================================

const BUCKET = 'prawn-media'

type HostClient = Awaited<ReturnType<typeof requireHostClient>>

/** Removes every file directly inside `folder`, except `keepPath`. */
async function emptyFolder(supabase: HostClient, folder: string, keepPath?: string) {
  const { data } = await supabase.storage.from(BUCKET).list(folder)
  const paths = (data ?? [])
    .map((file) => `${folder}/${file.name}`)
    .filter((path) => path !== keepPath)
  if (paths.length > 0) {
    await supabase.storage.from(BUCKET).remove(paths)
  }
}

/**
 * The cartoons to attach, and which one wears the crown (1-based). The champion goes
 * first, because the model crowns the first picture far more reliably than one in the
 * middle; the rest stay in the order ticked. A ticked Peeler is never silently left out.
 */
async function loadCartoons(
  supabase: HostClient,
  competitionYear: number,
  { peelerIds, crownChampion }: BannerPersonalisation
): Promise<
  | { ok: true; blobs: Blob[]; championIndex: number | null }
  | { ok: false; error: string }
> {
  let championIndex: number | null = null
  let orderedIds = peelerIds
  if (crownChampion) {
    const { data: wins } = await supabase.from('peeler_past_wins').select('peeler_id, year')
    const champion = findReigningChampion(wins ?? [], competitionYear)
    if (!champion || !peelerIds.includes(champion.peeler_id)) {
      return { ok: false, error: 'Tick the reigning champion to crown them.' }
    }
    orderedIds = [champion.peeler_id, ...peelerIds.filter((id) => id !== champion.peeler_id)]
    championIndex = 1
  }
  if (peelerIds.length === 0) return { ok: true, blobs: [], championIndex }

  const { data: peelers } = await supabase
    .from('peelers')
    .select('id, name, cartoon_portrait_path, cartoon_status')
    .in('id', peelerIds)
  const chosen: { name: string; path: string }[] = []
  for (const id of orderedIds) {
    const peeler = peelers?.find((p) => p.id === id)
    if (!peeler) {
      return { ok: false, error: 'A chosen Peeler could not be found. Reload the page.' }
    }
    if (peeler.cartoon_status !== 'ready' || !peeler.cartoon_portrait_path) {
      return { ok: false, error: `${peeler.name}'s cartoon isn't ready. Untick them.` }
    }
    chosen.push({ name: peeler.name, path: peeler.cartoon_portrait_path })
  }

  const downloads = await Promise.all(
    chosen.map(async ({ name, path }) => {
      const { data } = await supabase.storage.from('peeler-portraits').download(path)
      return { name, blob: data }
    })
  )
  const blobs: Blob[] = []
  for (const { name, blob } of downloads) {
    if (!blob) {
      return { ok: false, error: `${name}'s cartoon could not be read. Try again.` }
    }
    blobs.push(blob)
  }
  return { ok: true, blobs, championIndex }
}

export async function generateWelcomeBannerDraftAction(params: {
  competitionId: string
  hostPrompt: string
  includeText: boolean
  tagline: string
  referencePaths: string[]
  personalisation: BannerPersonalisation
  /** Change an existing Banner Draft instead of drawing a new one. */
  edit?: { draftPath: string; change: string }
}): Promise<{ ok: boolean; error?: string; draftPath?: string; previewUrl?: string }> {
  const supabase = await requireHostClient()
  const competitionId = params.competitionId.trim()
  const { edit, personalisation } = params
  if (!isBannerCompetitionId(competitionId)) {
    return { ok: false, error: 'Competition not found.' }
  }

  try {
    const validation = validateBannerGenerationInput({
      competitionId,
      hostPrompt: params.hostPrompt,
      tagline: params.tagline,
      referencePaths: params.referencePaths,
      peelerIds: personalisation.peelerIds,
    })
    if (!validation.ok) return validation
    if (edit) {
      const change = validateBannerChange({ competitionId, ...edit })
      if (!change.ok) return change
    }

    const { hasGeminiApiKey } = await import('@/lib/gemini/adapter')
    if (!hasGeminiApiKey()) {
      return { ok: false, error: 'No Gemini API key is configured on the server.' }
    }

    const { data: comp } = await supabase
      .from('competitions')
      .select('name, year, location_nickname, rules')
      .eq('id', competitionId)
      .maybeSingle()
    if (!comp) {
      return { ok: false, error: 'Competition not found.' }
    }

    // A change sends only the current draft, which already shows what was ticked.
    const cartoons = edit
      ? { ok: true as const, blobs: [], championIndex: null }
      : await loadCartoons(supabase, comp.year, personalisation)
    if (!cartoons.ok) return cartoons

    const attached: { blob: Blob; mimeType: string }[] = cartoons.blobs.map((blob) => ({
      blob,
      // Older cartoons are named .png but may hold a JPEG.
      mimeType: blob.type || 'image/png',
    }))
    for (const path of edit ? [edit.draftPath] : params.referencePaths) {
      const { data: blob } = await supabase.storage.from(BUCKET).download(path)
      if (!blob) {
        return {
          ok: false,
          error: edit
            ? 'That banner draft is no longer available. Generate it again.'
            : 'A reference image could not be read. Try again.',
        }
      }
      attached.push({ blob, mimeType: 'image/jpeg' })
    }
    if (attached.reduce((total, { blob }) => total + blob.size, 0) > MAX_BANNER_IMAGE_BYTES) {
      return {
        ok: false,
        error:
          'Those pictures are too large to send together. Untick a Peeler or remove a reference image.',
      }
    }
    const images = await Promise.all(
      attached.map(async ({ blob, mimeType }) => ({
        data: Buffer.from(await blob.arrayBuffer()).toString('base64'),
        mimeType,
      }))
    )

    const { generateWelcomeBannerImage } = await import('@/lib/gemini/banner')
    const result = await generateWelcomeBannerImage({
      prompt: edit
        ? buildWelcomeBannerEditPrompt({ change: edit.change })
        : buildWelcomeBannerPrompt({
            competitionName: comp.name,
            year: comp.year,
            locationNickname: personalisation.includeLocation ? comp.location_nickname : null,
            rules: personalisation.includeRules ? comp.rules : null,
            hostPrompt: params.hostPrompt,
            includeText: params.includeText,
            tagline: params.tagline,
            cartoonCount: cartoons.blobs.length,
            referenceCount: params.referencePaths.length,
            championIndex: cartoons.championIndex,
          }),
      images,
    })
    if (!result.ok) {
      return { ok: false, error: result.error }
    }

    const draftPath = generateBannerDraftStoragePath({
      competitionId,
      randomId: randomUUID(),
    })
    const { error: uploadErr } = await supabase.storage
      .from(BUCKET)
      .upload(draftPath, result.buffer, { contentType: 'image/jpeg' })
    if (uploadErr) {
      return { ok: false, error: uploadErr.message }
    }

    const { data: signed, error: signErr } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(draftPath, HOST_SIGNED_URL_SECONDS)
    if (!signed) {
      return { ok: false, error: signErr?.message ?? 'Could not show the new banner.' }
    }

    // Only now that the new draft is safe do older ones go.
    await emptyFolder(supabase, bannerDraftsFolder(competitionId), draftPath)

    return { ok: true, draftPath, previewUrl: signed.signedUrl }
  } finally {
    await emptyFolder(supabase, bannerReferencesFolder(competitionId))
  }
}

export async function acceptWelcomeBannerDraftAction(params: {
  competitionId: string
  draftPath: string
}): Promise<{ ok: boolean; error?: string }> {
  const supabase = await requireHostClient()
  const competitionId = params.competitionId.trim()
  const { draftPath } = params
  if (!isBannerDraftPath(competitionId, draftPath)) {
    return { ok: false, error: 'That banner draft could not be found.' }
  }

  const storagePath = generateWelcomeBannerStoragePath({
    competitionId,
    mimeType: 'image/jpeg',
    randomId: randomUUID(),
  })
  const { error: moveErr } = await supabase.storage.from(BUCKET).move(draftPath, storagePath)
  if (moveErr) {
    return { ok: false, error: 'That banner draft is no longer available. Generate it again.' }
  }

  const recorded = await recordWelcomeBannerAction({ competitionId, storagePath })
  if (!recorded.ok) {
    await supabase.storage.from(BUCKET).move(storagePath, draftPath)
    return { ok: false, error: recorded.error }
  }
  return { ok: true }
}

export async function discardWelcomeBannerDraftAction(params: {
  competitionId: string
  draftPath: string
}): Promise<{ ok: boolean; error?: string }> {
  const supabase = await requireHostClient()
  const competitionId = params.competitionId.trim()
  if (!isBannerDraftPath(competitionId, params.draftPath)) {
    return { ok: false, error: 'That banner draft could not be found.' }
  }

  const { error } = await supabase.storage.from(BUCKET).remove([params.draftPath])
  return error ? { ok: false, error: error.message } : { ok: true }
}
