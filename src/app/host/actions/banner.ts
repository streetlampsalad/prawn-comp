'use server'

import { randomUUID } from 'crypto'
import {
  bannerDraftsFolder,
  bannerReferencesFolder,
  buildWelcomeBannerEditPrompt,
  buildWelcomeBannerPrompt,
  generateBannerDraftStoragePath,
  isBannerCompetitionId,
  isBannerDraftPath,
  validateBannerChange,
  validateBannerGenerationInput,
} from '@/lib/competition/banner'
import { generateWelcomeBannerStoragePath } from '@/lib/competition/domain'
import { HOST_SIGNED_URL_SECONDS } from '@/lib/supabase/signed-urls'
import { requireHostClient } from './_shared'
import { recordWelcomeBannerAction } from './competition'

// ============================================================================
// SPEC-v11: AI-generated Welcome Banners. A generated image is a private Banner
// Draft until the Host accepts it.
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

export async function generateWelcomeBannerDraftAction(params: {
  competitionId: string
  hostPrompt: string
  includeText: boolean
  referencePaths: string[]
  /** Change an existing Banner Draft instead of drawing a new one. */
  edit?: { draftPath: string; change: string }
}): Promise<{ ok: boolean; error?: string; draftPath?: string; previewUrl?: string }> {
  const supabase = await requireHostClient()
  const competitionId = params.competitionId.trim()
  const { edit } = params
  if (!isBannerCompetitionId(competitionId)) {
    return { ok: false, error: 'Competition not found.' }
  }

  try {
    const validation = validateBannerGenerationInput({
      competitionId,
      hostPrompt: params.hostPrompt,
      referencePaths: params.referencePaths,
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
      .select('name, year, location_nickname')
      .eq('id', competitionId)
      .maybeSingle()
    if (!comp) {
      return { ok: false, error: 'Competition not found.' }
    }

    const images: { data: string; mimeType: string }[] = []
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
      images.push({
        data: Buffer.from(await blob.arrayBuffer()).toString('base64'),
        mimeType: 'image/jpeg',
      })
    }

    const { generateWelcomeBannerImage } = await import('@/lib/gemini/banner')
    const result = await generateWelcomeBannerImage({
      prompt: edit
        ? buildWelcomeBannerEditPrompt({ change: edit.change })
        : buildWelcomeBannerPrompt({
            competitionName: comp.name,
            year: comp.year,
            locationNickname: comp.location_nickname,
            hostPrompt: params.hostPrompt,
            includeText: params.includeText,
            referenceCount: images.length,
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
