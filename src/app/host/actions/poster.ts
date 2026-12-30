'use server'

import {
  buildPosterEditPrompt,
  buildPosterFacts,
  buildPosterPrompt,
  canCreatePoster,
  computePosterFingerprint,
  generatePosterStoragePath,
  MAX_KEPT_POSTERS,
  parsePosterPath,
  selectPosterPortraitIds,
  validatePosterRequest,
} from '@/lib/competition/poster'
import { removeResultsPosterFiles } from '@/lib/supabase/results-poster-files'
import { loadCompetitionRevealPlanForHost } from './_reveal-plan'
import { requireHostClient } from './_shared'

// ============================================================================
// SPEC-v17: the Results Poster, drawn by AI and sent to Judges by the Host
// ============================================================================

const BUCKET = 'reveal-media'

type HostClient = Awaited<ReturnType<typeof requireHostClient>>

type PortraitPeeler = { id: string; name: string; path: string }

/** The Peelers in this Ranking who have a Cartoon Portrait to attach. */
async function findReadyPortraits(
  supabase: HostClient,
  peelerIds: string[],
): Promise<Map<string, PortraitPeeler>> {
  const { data } = await supabase
    .from('peelers')
    .select('id, name, cartoon_portrait_path, cartoon_status')
    .in('id', peelerIds)
  const ready = new Map<string, PortraitPeeler>()
  for (const peeler of data ?? []) {
    if (peeler.cartoon_status === 'ready' && peeler.cartoon_portrait_path) {
      ready.set(peeler.id, {
        id: peeler.id,
        name: peeler.name,
        path: peeler.cartoon_portrait_path,
      })
    }
  }
  return ready
}

export async function generateResultsPosterAction(params: {
  competitionId: string
  /** The Host's words about the look; ignored for a change. */
  description: string
  /** Change an existing poster instead of drawing a new one. */
  edit?: { path: string; change: string }
}): Promise<{ ok: boolean; error?: string; path?: string }> {
  const supabase = await requireHostClient()
  const competitionId = params.competitionId.trim()
  const { edit } = params

  const validation = validatePosterRequest({ ...params, competitionId })
  if (!validation.ok) return validation

  const { hasGeminiApiKey } = await import('@/lib/gemini/adapter')
  if (!hasGeminiApiKey()) {
    return { ok: false, error: 'No Gemini API key is configured on the server.' }
  }

  const { comp, results } = await loadCompetitionRevealPlanForHost(supabase, competitionId)
  const allowed = canCreatePoster({ stage: comp.stage, results })
  if (!allowed.allowed) return { ok: false, error: allowed.reason }

  const facts = buildPosterFacts({ competition: comp, results })
  const fingerprint = computePosterFingerprint(facts)
  if (edit && parsePosterPath(competitionId, edit.path)?.fingerprint !== fingerprint) {
    return { ok: false, error: 'The results have changed since that poster. Draw it again.' }
  }

  const ready = await findReadyPortraits(
    supabase,
    facts.rows.map((row) => row.peelerId),
  )
  // A change attaches the poster itself first, which takes one of the picture slots.
  const portraitPeelerIds = selectPosterPortraitIds({
    facts,
    readyPeelerIds: new Set(ready.keys()),
    reserved: edit ? 1 : 0,
  })

  const images: { data: string; mimeType: string }[] = []
  if (edit) {
    const { data: blob } = await supabase.storage.from(BUCKET).download(edit.path)
    if (!blob) {
      return { ok: false, error: 'That poster is no longer available. Draw it again.' }
    }
    images.push({
      data: Buffer.from(await blob.arrayBuffer()).toString('base64'),
      mimeType: 'image/jpeg',
    })
  }

  const { shrinkToJpeg } = await import('@/lib/media/shrink-image')
  const portraits = await Promise.all(
    portraitPeelerIds.map(async (id) => {
      const peeler = ready.get(id)!
      const { data: blob } = await supabase.storage.from('peeler-portraits').download(peeler.path)
      if (!blob) return { name: peeler.name, jpeg: null }
      return { name: peeler.name, jpeg: await shrinkToJpeg(Buffer.from(await blob.arrayBuffer())) }
    }),
  )
  for (const { name, jpeg } of portraits) {
    if (!jpeg) return { ok: false, error: `${name}'s cartoon could not be read. Try again.` }
    images.push({ data: jpeg.toString('base64'), mimeType: 'image/jpeg' })
  }

  const { generateResultsPosterImage } = await import('@/lib/gemini/poster')
  const drawn = await generateResultsPosterImage({
    prompt: edit
      ? buildPosterEditPrompt({ facts, portraitPeelerIds, change: edit.change })
      : buildPosterPrompt({ facts, portraitPeelerIds, hostPrompt: params.description }),
    images,
  })
  if (!drawn.ok) return { ok: false, error: drawn.error }

  const path = generatePosterStoragePath({ competitionId, createdAt: Date.now(), fingerprint })
  const { error: uploadErr } = await supabase.storage
    .from(BUCKET)
    .upload(path, drawn.buffer, { contentType: 'image/jpeg' })
  if (uploadErr) return { ok: false, error: uploadErr.message }

  // Only now that the new poster is safe do the oldest go.
  await removeResultsPosterFiles(supabase, competitionId, MAX_KEPT_POSTERS)

  return { ok: true, path }
}
