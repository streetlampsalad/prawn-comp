import 'server-only'
import { GoogleGenAI } from '@google/genai'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  filterAndSortJudgeCapableModels,
  parseAndValidateAiVerdict,
  sortPrawnsByLabel,
  type JudgeCapableModel,
  type RawGeminiModel,
} from '@/lib/competition/domain'
import {
  OPENING_CLIP_MAX_CARTOON_REFS,
  PEELER_CARTOON_PORTRAIT_MODEL_ID,
  REVEAL_CLIP_HEARTBEAT_INTERVAL_MS,
  REVEAL_PODIUM_CLIP_MODEL_ID,
  buildGoogleWeatherLookupUrls,
  buildLocationBriefingPrompt,
  buildOpeningClipPrompts,
  buildPeelerCartoonPortraitPrompt,
  buildPodiumClipPrompts,
  buildRevealScriptPrompt,
  buildRevealTtsRequest,
  computeDeterministicHash,
  computeLocationBriefingFingerprint,
  formatGoogleWeatherSummary,
  generatePeelerCartoonStoragePath,
  generateRevealCartoonSnapshotPath,
  generateRevealClipStoragePath,
  generateRevealOpeningClipStoragePath,
  generateRevealTtsStoragePath,
  parseRevealScriptResponse,
  planNextRevealClipStep,
  type RevealPlaceEntry,
  type RevealPlan,
} from '@/lib/competition/reveal'

import {
  classifyGeminiError,
  evaluateGeminiRetryPolicy,
  formatGeminiErrorPlainly,
  type ClassifiedGeminiError,
  type GeminiErrorCategory,
} from './errors'
import { createKeyedAsyncCache, pickReusableGeminiFileHandle } from './file-cache'
import {
  HISTORICAL_YEAR_SCHEMES,
  JUDGING_GUIDE,
  RAW_REFERENCE_PRAWNS,
  ROBO_PRAWN_CALIBRATION_INSTRUCTION,
  ROBO_PRAWN_SYSTEM_INSTRUCTION,
  buildVerdictPrompt,
  buildVerdictResponseSchema,
  deriveReferencePrawns,
  type DerivedReferencePrawn,
  type HistoricalYearScheme,
  type RawReferencePrawn,
  type ReferencePrawnWithImage,
  type VerdictPromptPrawn,
} from './calibration'

export {
  classifyGeminiError,
  evaluateGeminiRetryPolicy,
  formatGeminiErrorPlainly,
  type ClassifiedGeminiError,
  type GeminiErrorCategory,
  HISTORICAL_YEAR_SCHEMES,
  JUDGING_GUIDE,
  RAW_REFERENCE_PRAWNS,
  ROBO_PRAWN_CALIBRATION_INSTRUCTION,
  ROBO_PRAWN_SYSTEM_INSTRUCTION,
  buildVerdictPrompt,
  buildVerdictResponseSchema,
  deriveReferencePrawns,
  type DerivedReferencePrawn,
  type HistoricalYearScheme,
  type RawReferencePrawn,
  type ReferencePrawnWithImage,
}
/**
 * Returns true when a non-empty GEMINI_API_KEY is configured on the server.
 * Never exposes the key itself to callers.
 */
export function hasGeminiApiKey(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim()
  return Boolean(key && key !== 'your_gemini_api_key_here')
}

/**
 * Creates an authenticated GoogleGenAI client using the server GEMINI_API_KEY.
 * Throws a friendly error if GEMINI_API_KEY is missing.
 */
export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim()
  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    throw new Error(
      'No Gemini API key is configured. Add GEMINI_API_KEY to .env.local or Vercel Environment Variables.'
    )
  }
  return new GoogleGenAI({ vertexai: false, apiKey })
}

/**
 * Confirms that the configured GEMINI_API_KEY can reach the Gemini API.
 */
export async function verifyGeminiConnection(): Promise<{
  ok: boolean
  error?: string
}> {
  if (!hasGeminiApiKey()) {
    return {
      ok: false,
      error: 'No Gemini API key is configured on the server.',
    }
  }
  try {
    const ai = getGeminiClient()
    const pager = await ai.models.list({ config: { pageSize: 1 } })
    for await (const model of pager) {
      if (model) break
    }
    return { ok: true }
  } catch (err) {
    return {
      ok: false,
      error: formatGeminiErrorPlainly(err),
    }
  }
}

/**
 * Calls `models.list` live from Gemini and filters/sorts to judge-capable models (Issue #33).
 */
export async function listJudgeCapableModels(): Promise<{
  ok: boolean
  models: JudgeCapableModel[]
  error?: string
}> {
  if (!hasGeminiApiKey()) {
    return {
      ok: false,
      models: [],
      error:
        'No Gemini API key is configured. Add GEMINI_API_KEY to .env.local or Vercel Environment Variables.',
    }
  }

  try {
    const ai = getGeminiClient()
    const pager = await ai.models.list({ config: { pageSize: 100 } })
    const rawModels: RawGeminiModel[] = []
    for await (const model of pager) {
      rawModels.push({
        name: model.name ?? null,
        displayName: model.displayName ?? null,
        description: model.description ?? null,
        inputTokenLimit: model.inputTokenLimit ?? null,
        supportedActions: model.supportedActions ?? null,
        version: model.version ?? null,
      })
    }
    const models = filterAndSortJudgeCapableModels(rawModels)
    if (models.length === 0) {
      return {
        ok: false,
        models: [],
        error:
          'No judge-capable multimodal Gemini models were returned for this API key.',
      }
    }
    return { ok: true, models }
  } catch (err) {
    return {
      ok: false,
      models: [],
      error: formatGeminiErrorPlainly(err),
    }
  }
}

export const REFERENCE_PRAWNS_BUCKET = 'reference-prawns'

/**
 * Fetches Reference Prawn stills from the public `reference-prawns` Supabase Storage bucket
 * as inline base64 image parts (Issue #53). Any missing or failed image fetch is skipped
 * so storage blips never fail an AI Verdict run.
 */
// Reference Prawn stills never change between verdict runs, so the encoded set is kept
// per server instance. Incomplete sets (a failed fetch) are never cached.
const referencePrawnCache = createKeyedAsyncCache<
  string,
  ReferencePrawnWithImage[]
>()

export function fetchReferencePrawnsWithInlineImages(params: {
  supabase: SupabaseClient
  excludeYear?: number
}): Promise<ReferencePrawnWithImage[]> {
  return referencePrawnCache.getOrLoad(
    String(params.excludeYear ?? 'all'),
    () => loadReferencePrawnsWithInlineImages(params),
    { shouldCache: (set) => set.every((r) => r.imagePart !== null) }
  )
}

async function loadReferencePrawnsWithInlineImages(params: {
  supabase: SupabaseClient
  excludeYear?: number
}): Promise<ReferencePrawnWithImage[]> {
  const derived = deriveReferencePrawns({ excludeYear: params.excludeYear })

  return Promise.all(
    derived.map(async (ref): Promise<ReferencePrawnWithImage> => {
      try {
        const { data } = params.supabase.storage
          .from(REFERENCE_PRAWNS_BUCKET)
          .getPublicUrl(ref.imageFilename)
        const publicUrl = data?.publicUrl
        if (!publicUrl) {
          return { ...ref, imagePart: null }
        }
        const resp = await fetch(publicUrl)
        if (!resp.ok) {
          return { ...ref, imagePart: null }
        }
        const arrayBuf = await resp.arrayBuffer()
        if (arrayBuf.byteLength === 0) {
          return { ...ref, imagePart: null }
        }
        return {
          ...ref,
          imagePart: {
            type: 'image' as const,
            data: Buffer.from(arrayBuf).toString('base64'),
            mime_type: 'image/jpeg',
          },
        }
      } catch {
        return { ...ref, imagePart: null }
      }
    })
  )
}

async function finalizeVerdictFromOutput(params: {
  supabase: SupabaseClient
  verdictId: string
  competitionId: string
  outputText: string
  tokensUsed: number | null
}) {
  const { supabase, verdictId, competitionId, outputText, tokensUsed } = params

  const [{ data: prawnsData }, { data: criteriaData }] = await Promise.all([
    supabase
      .from('prawns')
      .select('id, label')
      .eq('competition_id', competitionId),
    supabase
      .from('criteria')
      .select('id, name, weight, sort_order')
      .eq('competition_id', competitionId)
      .order('sort_order', { ascending: true }),
  ])

  const parsed = parseAndValidateAiVerdict({
    rawJson: outputText,
    prawns: (prawnsData ?? []).map((p) => ({ id: p.id, label: p.label })),
    criteria: (criteriaData ?? []).map((c) => ({
      id: c.id,
      name: c.name,
      weight: Number(c.weight),
    })),
  })

  const finishedAt = new Date().toISOString()

  if (!parsed.ok) {
    await supabase
      .from('ai_verdicts')
      .update({
        status: 'failed',
        finished_at: finishedAt,
        tokens_used: tokensUsed,
        error_message: parsed.error,
      })
      .eq('id', verdictId)
    return { ok: false as const, status: 'failed' as const, error: parsed.error }
  }

  // Insert validated scores and comments
  if (parsed.scores.length > 0) {
    const scoreRows = parsed.scores.map((s) => ({
      verdict_id: verdictId,
      competition_id: competitionId,
      prawn_id: s.prawn_id,
      criterion_id: s.criterion_id,
      value: s.value,
    }))
    const { error: scoreErr } = await supabase
      .from('ai_verdict_scores')
      .upsert(scoreRows, { onConflict: 'verdict_id,prawn_id,criterion_id' })

    if (scoreErr) {
      await supabase
        .from('ai_verdicts')
        .update({
          status: 'failed',
          finished_at: finishedAt,
          tokens_used: tokensUsed,
          error_message: `Failed to save AI Verdict scores: ${scoreErr.message}`,
        })
        .eq('id', verdictId)
      return {
        ok: false as const,
        status: 'failed' as const,
        error: scoreErr.message,
      }
    }
  }

  if (parsed.comments.length > 0) {
    const commentRows = parsed.comments.map((c) => ({
      verdict_id: verdictId,
      competition_id: competitionId,
      prawn_id: c.prawn_id,
      comment: c.comment,
    }))
    const { error: commentErr } = await supabase
      .from('ai_verdict_comments')
      .upsert(commentRows, { onConflict: 'verdict_id,prawn_id' })

    if (commentErr) {
      await supabase
        .from('ai_verdicts')
        .update({
          status: 'failed',
          finished_at: finishedAt,
          tokens_used: tokensUsed,
          error_message: `Failed to save AI Verdict comments: ${commentErr.message}`,
        })
        .eq('id', verdictId)
      return {
        ok: false as const,
        status: 'failed' as const,
        error: commentErr.message,
      }
    }
  }

  await supabase
    .from('ai_verdicts')
    .update({
      status: 'succeeded',
      finished_at: finishedAt,
      tokens_used: tokensUsed,
      overall_commentary: parsed.overallCommentary,
      top_pick_prawn_id: parsed.topPickPrawnId,
      error_message: null,
      raw_error_code: null,
      raw_error_status: null,
      raw_error_message: null,
    })
    .eq('id', verdictId)

  // Automatically make the latest succeeded verdict active (Spec v2 #58)
  await supabase
    .from('competitions')
    .update({ active_ai_verdict_id: verdictId })
    .eq('id', competitionId)

  return { ok: true as const, status: 'succeeded' as const }
}

const VERDICT_MEDIA_COLUMNS =
  'id, prawn_id, storage_path, kind, mime_type, caption, sort_order'
const VERDICT_MEDIA_CACHE_COLUMNS =
  'gemini_file_name, gemini_file_uri, gemini_file_uploaded_at'

interface VerdictMediaRow {
  id: string
  prawn_id: string
  storage_path: string
  kind: string
  mime_type: string
  caption: string | null
  sort_order: number
  gemini_file_name?: string | null
  gemini_file_uri?: string | null
  gemini_file_uploaded_at?: string | null
}

/**
 * Executes the blind media upload and Gemini interaction for an already-created `running` verdict row.
 * Uploads are reused across runs for up to 46h when the cache columns exist (see file-cache.ts).
 */
export async function runVerdictGenerationJob(params: {
  supabase: SupabaseClient
  verdictId: string
  competitionId: string
  modelId: string
}): Promise<void> {
  const { supabase, verdictId, competitionId, modelId } = params
  const uploadedFileNames: string[] = []
  const ai = getGeminiClient()

  try {
    // Gather ONLY blind inputs: rules, criteria, and each prawn's label, captions, and media
    // (Never query peeler_id or peeler names!)
    const [
      { data: compData },
      { data: criteriaData },
      { data: prawnsData },
      { data: mediaData, error: mediaErr },
    ] = await Promise.all([
      supabase
        .from('competitions')
        .select('id, rules')
        .eq('id', competitionId)
        .single(),
      supabase
        .from('criteria')
        .select('id, name, description, weight, sort_order')
        .eq('competition_id', competitionId)
        .order('sort_order', { ascending: true }),
      supabase
        .from('prawns')
        .select('id, label')
        .eq('competition_id', competitionId),
      supabase
        .from('prawn_media')
        .select(`${VERDICT_MEDIA_COLUMNS}, ${VERDICT_MEDIA_CACHE_COLUMNS}`)
        .eq('competition_id', competitionId)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true }),
    ])

    if (!compData) {
      throw new Error('Competition not found.')
    }

    // Upload reuse needs the gemini_file_* columns (migration 202612210021). If they are
    // not there yet, fall back to the original upload-then-delete behaviour.
    let fileCacheEnabled = !mediaErr
    let allMedia: VerdictMediaRow[] = (mediaData ?? []) as unknown as VerdictMediaRow[]
    if (mediaErr) {
      const { data: plainMedia, error: plainMediaErr } = await supabase
        .from('prawn_media')
        .select(VERDICT_MEDIA_COLUMNS)
        .eq('competition_id', competitionId)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true })
      if (plainMediaErr) {
        throw new Error(`Could not load Prawn media: ${plainMediaErr.message}`)
      }
      allMedia = (plainMedia ?? []) as unknown as VerdictMediaRow[]
      fileCacheEnabled = false
    }

    const sortedPrawns = sortPrawnsByLabel(prawnsData ?? [])
    const criteria = criteriaData ?? []

    if (sortedPrawns.length === 0 || criteria.length === 0) {
      throw new Error(
        'Competition must have at least one Prawn and one Criterion before running the AI Judge.'
      )
    }

    const prawnLabels = sortedPrawns
      .map((p) => (p.label ?? '').trim().toUpperCase())
      .filter(Boolean)
    const criteriaIds = criteria.map((c) => c.id)

    // Upload each Prawn's media via the Gemini Files API with anonymised display names
    const preparedPrawns: VerdictPromptPrawn[] = []

    for (const prawn of sortedPrawns) {
      const label = (prawn.label ?? '?').trim().toUpperCase()
      const prawnMediaItems = allMedia.filter((m) => m.prawn_id === prawn.id)
      const preparedMedia: VerdictPromptPrawn['media'][number][] = []

      for (const [mIdx, media] of prawnMediaItems.entries()) {
        // Reuse a recent upload of this exact media row when Gemini still has it.
        let fileUri = ''
        const reusable = fileCacheEnabled
          ? pickReusableGeminiFileHandle({
              name: media.gemini_file_name,
              uri: media.gemini_file_uri,
              uploadedAt: media.gemini_file_uploaded_at,
            })
          : null
        if (reusable) {
          try {
            const info = await ai.files.get({ name: reusable.name })
            if (String(info.state ?? 'ACTIVE') === 'ACTIVE') {
              fileUri = info.uri || reusable.uri
            }
          } catch {
            // Expired or deleted on Gemini's side: upload again below.
          }
        }

        if (!fileUri) {
          const { data: blobData, error: dlErr } = await supabase.storage
            .from('prawn-media')
            .download(media.storage_path)

          if (dlErr || !blobData) {
            throw new Error(
              `Could not read media for Prawn ${label}: ${dlErr?.message ?? 'missing file'}`
            )
          }

          const uploaded = await ai.files.upload({
            file: blobData,
            config: {
              mimeType: media.mime_type,
              displayName: `prawn-${label}-item-${mIdx + 1}`,
            },
          })

          // Without the cache columns uploads are single-use, so clean them up afterwards.
          if (uploaded.name && !fileCacheEnabled) {
            uploadedFileNames.push(uploaded.name)
          }

          // If video, wait until Gemini Files API marks it ACTIVE
          fileUri = uploaded.uri ?? ''
          let fileState = String(uploaded.state ?? 'ACTIVE')
          if (uploaded.name && fileState === 'PROCESSING') {
            for (let attempt = 0; attempt < 25; attempt++) {
              await new Promise((r) => setTimeout(r, 2000))
              const info = await ai.files.get({ name: uploaded.name })
              fileState = String(info.state ?? 'ACTIVE')
              if (info.uri) fileUri = info.uri
              if (fileState === 'ACTIVE') break
              if (fileState === 'FAILED') {
                throw new Error(
                  `Gemini could not process the video for Prawn ${label}.`
                )
              }
            }
          }

          if (!fileUri) {
            throw new Error(`Gemini file upload for Prawn ${label} did not return a URI.`)
          }

          // Remember the handle so the next run (for example with another model) skips
          // the upload. Best effort: a failed write only costs a re-upload next time.
          if (fileCacheEnabled && uploaded.name) {
            await supabase
              .from('prawn_media')
              .update({
                gemini_file_name: uploaded.name,
                gemini_file_uri: fileUri,
                gemini_file_uploaded_at: new Date().toISOString(),
              })
              .eq('id', media.id)
          }
        }

        const part =
          media.kind === 'video' || media.mime_type.startsWith('video/')
            ? ({
                type: 'video' as const,
                uri: fileUri,
                mime_type: media.mime_type,
              })
            : ({
                type: 'image' as const,
                uri: fileUri,
                mime_type: media.mime_type,
              })

        preparedMedia.push({
          caption: media.caption,
          part,
        })
      }

      preparedPrawns.push({
        label,
        media: preparedMedia,
      })
    }

    const referencePrawns = await fetchReferencePrawnsWithInlineImages({
      supabase,
    })

    const { systemInstruction, inputParts } = buildVerdictPrompt({
      rules: compData.rules,
      criteria: criteria.map((c) => ({
        id: c.id,
        name: c.name,
        description: c.description,
        weight: Number(c.weight),
      })),
      prawns: preparedPrawns,
      judgingGuide: JUDGING_GUIDE,
      referencePrawns,
    })

    const schema = buildVerdictResponseSchema(prawnLabels, criteriaIds)
    const runStartedAt = Date.now()
    const retryBudgetCutoffMs = 3.5 * 60 * 1000
    const baseInteractionRequest = {
      model: modelId,
      system_instruction: systemInstruction,
      input: inputParts,
      response_format: {
        type: 'text' as const,
        mime_type: 'application/json',
        schema,
      },
    }

    // Retry loop (Issues #45, #47): reuses uploaded inputParts without re-uploading media
    for (let attempt = 1; ; attempt++) {
      await supabase
        .from('ai_verdicts')
        .update({ attempt_count: attempt })
        .eq('id', verdictId)

      let interaction: Awaited<ReturnType<typeof ai.interactions.create>>
      try {
        interaction = await ai.interactions.create(baseInteractionRequest)

        if (interaction.id) {
          await supabase
            .from('ai_verdicts')
            .update({ gemini_interaction_id: interaction.id, attempt_count: attempt })
            .eq('id', verdictId)
        }

        // Poll background interaction until terminal status or retryBudgetCutoffMs (Issue #47)
        while (
          interaction.id &&
          (interaction.status === 'in_progress' || interaction.status === 'queued') &&
          Date.now() - runStartedAt < retryBudgetCutoffMs
        ) {
          await new Promise((r) => setTimeout(r, 2000))
          interaction = await ai.interactions.get(interaction.id)
        }
      } catch (attemptErr) {
        const classified = classifyGeminiError(attemptErr)
        const decision = evaluateGeminiRetryPolicy({
          category: classified.category,
          attemptNumber: attempt,
        })
        if (
          decision.shouldRetry &&
          Date.now() - runStartedAt + decision.delayMs < retryBudgetCutoffMs
        ) {
          await supabase
            .from('ai_verdicts')
            .update({ gemini_interaction_id: null })
            .eq('id', verdictId)
          await new Promise((r) => setTimeout(r, decision.delayMs))
          continue
        }
        throw attemptErr
      }

      if (interaction.status === 'completed') {
        const outputText = interaction.output_text ?? ''
        const tokensUsed = interaction.usage?.total_tokens ?? null
        await finalizeVerdictFromOutput({
          supabase,
          verdictId,
          competitionId,
          outputText,
          tokensUsed,
        })
        for (const name of uploadedFileNames) {
          await ai.files.delete({ name }).catch(() => undefined)
        }
        return
      }

      if (
        interaction.status === 'failed' ||
        interaction.status === 'cancelled' ||
        interaction.status === 'incomplete'
      ) {
        const classified = classifyGeminiError(interaction)
        const decision = evaluateGeminiRetryPolicy({
          category: classified.category,
          attemptNumber: attempt,
        })
        if (
          decision.shouldRetry &&
          Date.now() - runStartedAt + decision.delayMs < retryBudgetCutoffMs
        ) {
          await supabase
            .from('ai_verdicts')
            .update({ gemini_interaction_id: null })
            .eq('id', verdictId)
          await new Promise((r) => setTimeout(r, decision.delayMs))
          continue
        }

        const errDetail =
          interaction.errors?.[0]?.message ??
          `Gemini interaction ended with status "${interaction.status}".`
        await supabase
          .from('ai_verdicts')
          .update({
            status: 'failed',
            finished_at: new Date().toISOString(),
            error_message: formatGeminiErrorPlainly(interaction),
            raw_error_code: classified.rawCode,
            raw_error_status: classified.rawStatus,
            raw_error_message: errDetail,
          })
          .eq('id', verdictId)
        for (const name of uploadedFileNames) {
          await ai.files.delete({ name }).catch(() => undefined)
        }
        return
      }

      // Otherwise still in_progress after retryBudgetCutoffMs: refreshVerdict() will continue polling
      return
    }
  } catch (err) {
    const classified = classifyGeminiError(err)
    await supabase
      .from('ai_verdicts')
      .update({
        status: 'failed',
        finished_at: new Date().toISOString(),
        error_message: formatGeminiErrorPlainly(classified),
        raw_error_code: classified.rawCode,
        raw_error_status: classified.rawStatus,
        raw_error_message: classified.rawMessage,
      })
      .eq('id', verdictId)

    for (const name of uploadedFileNames) {
      await ai.files.delete({ name }).catch(() => undefined)
    }
  }
}
/**
 * Creates a new `running` AI Verdict row for a Competition and returns its ID so the caller
 * can run `runVerdictGenerationJob` in the background (Issue #34).
 */
export async function startVerdict(params: {
  supabase: SupabaseClient
  competitionId: string
  modelId: string
}): Promise<{ ok: boolean; verdictId?: string; error?: string }> {
  const { supabase, competitionId } = params
  const modelId = params.modelId.replace(/^models\//i, '').trim()

  if (!hasGeminiApiKey()) {
    return {
      ok: false,
      error:
        'No Gemini API key is configured. Add GEMINI_API_KEY to .env.local or Vercel Environment Variables.',
    }
  }

  if (!modelId) {
    return { ok: false, error: 'Please choose a Gemini model.' }
  }

  // Save last-used model and ensure AI Judge is enabled
  await supabase
    .from('competitions')
    .update({ ai_judge_enabled: true, ai_last_model_id: modelId })
    .eq('id', competitionId)

  const { data: inserted, error: insertErr } = await supabase
    .from('ai_verdicts')
    .insert({
      competition_id: competitionId,
      model_id: modelId,
      status: 'running',
      started_at: new Date().toISOString(),
    })
    .select('id')
    .single()

  if (insertErr || !inserted) {
    if (insertErr?.code === '23505') {
      return {
        ok: false,
        error:
          'Judge Robo-Prawn is already running a verdict for this Competition. Please wait for it to finish.',
      }
    }
    return {
      ok: false,
      error: insertErr?.message ?? 'Could not start AI Verdict.',
    }
  }

  return { ok: true, verdictId: inserted.id }
}

/**
 * Checks progress on a running AI Verdict and, when complete, parses and saves the result (Issue #34).
 */
export async function refreshVerdict(params: {
  supabase: SupabaseClient
  verdictId: string
}): Promise<{
  ok: boolean
  status: 'running' | 'succeeded' | 'failed'
  error?: string
}> {
  const { supabase, verdictId } = params

  const { data: verdict, error: fetchErr } = await supabase
    .from('ai_verdicts')
    .select(
      'id, competition_id, model_id, status, gemini_interaction_id, started_at, error_message, attempt_count'
    )
    .eq('id', verdictId)
    .single()

  if (fetchErr || !verdict) {
    return {
      ok: false,
      status: 'failed',
      error: fetchErr?.message ?? 'AI Verdict not found.',
    }
  }

  if (verdict.status !== 'running') {
    return {
      ok: verdict.status === 'succeeded',
      status: verdict.status as 'succeeded' | 'failed',
      error: verdict.error_message ?? undefined,
    }
  }

  if (!verdict.gemini_interaction_id) {
    const ageMs = Date.now() - new Date(verdict.started_at).getTime()
    if (ageMs > 4 * 60 * 1000) {
      const timeoutMsg =
        'AI Verdict timed out while uploading media or waiting for Gemini. Please click Retry or pick another model.'
      await supabase
        .from('ai_verdicts')
        .update({
          status: 'failed',
          finished_at: new Date().toISOString(),
          error_message: timeoutMsg,
        })
        .eq('id', verdict.id)
      return { ok: false, status: 'failed', error: timeoutMsg }
    }
    return { ok: true, status: 'running' }
  }

  try {
    const ai = getGeminiClient()
    const interaction = await ai.interactions.get(verdict.gemini_interaction_id)

    if (interaction.status === 'completed') {
      const outputText = interaction.output_text ?? ''
      const tokensUsed = interaction.usage?.total_tokens ?? null
      return await finalizeVerdictFromOutput({
        supabase,
        verdictId: verdict.id,
        competitionId: verdict.competition_id,
        outputText,
        tokensUsed,
      })
    }

    if (
      interaction.status === 'failed' ||
      interaction.status === 'cancelled' ||
      interaction.status === 'incomplete'
    ) {
      const errDetail =
        interaction.errors?.[0]?.message ??
        `Gemini interaction ended with status "${interaction.status}".`
      const classified = classifyGeminiError(interaction)
      const ageMs = Date.now() - new Date(verdict.started_at).getTime()
      const retryDecision = evaluateGeminiRetryPolicy({
        category: classified.category,
        attemptNumber: Number(verdict.attempt_count ?? 1),
      })
      if (retryDecision.shouldRetry && ageMs < 3.5 * 60 * 1000) {
        return { ok: true, status: 'running' }
      }
      const plainErr = formatGeminiErrorPlainly(interaction)
      await supabase
        .from('ai_verdicts')
        .update({
          status: 'failed',
          finished_at: new Date().toISOString(),
          error_message: plainErr,
          raw_error_code: classifyGeminiError(interaction).rawCode,
          raw_error_status: classifyGeminiError(interaction).rawStatus,
          raw_error_message: errDetail,
        })
        .eq('id', verdict.id)
      return { ok: false, status: 'failed', error: plainErr }
    }

    return { ok: true, status: 'running' }
  } catch (err) {
    const classified = classifyGeminiError(err)
    const ageMs = Date.now() - new Date(verdict.started_at).getTime()
    const retryDecision = evaluateGeminiRetryPolicy({
      category: classified.category,
      attemptNumber: Number(verdict.attempt_count ?? 1),
    })
    if (retryDecision.shouldRetry && ageMs < 3.5 * 60 * 1000) {
      return { ok: true, status: 'running' }
    }
    const plainErr = formatGeminiErrorPlainly(classified)
    await supabase
      .from('ai_verdicts')
      .update({
        status: 'failed',
        finished_at: new Date().toISOString(),
        error_message: plainErr,
        raw_error_code: classified.rawCode,
        raw_error_status: classified.rawStatus,
        raw_error_message: classified.rawMessage,
      })
      .eq('id', verdict.id)
    return { ok: false, status: 'failed', error: plainErr }
  }
}

// ============================================================================
// Issue #59: Reveal Script generation (PG family-roast announcer lines)
// ============================================================================

export async function runRevealScriptGenerationJob(params: {
  supabase: SupabaseClient
  revealId: string
  competitionId: string
  plan: RevealPlan
  onlyBeatKeys?: readonly string[]
  overwriteHostEdited?: boolean
  modelId?: string
  locationNickname?: string | null
  locationBriefing?: string | null
}): Promise<{ ok: boolean; error?: string }> {
  const {
    supabase,
    revealId,
    competitionId,
    plan,
    onlyBeatKeys,
    overwriteHostEdited = false,
  } = params
  const modelId = (params.modelId || 'gemini-3.8-flash')
    .replace(/^models\//i, '')
    .trim()

  if (!hasGeminiApiKey()) {
    await supabase
      .from('reveals')
      .update({
        status: 'ready',
        updated_at: new Date().toISOString(),
      })
      .eq('id', revealId)
    return { ok: true }
  }

  try {
    let locationNickname = params.locationNickname
    let locationBriefing = params.locationBriefing
    if (locationNickname === undefined || locationBriefing === undefined) {
      const [{ data: compRow }, { data: revealRow }] = await Promise.all([
        supabase
          .from('competitions')
          .select('location_nickname')
          .eq('id', competitionId)
          .maybeSingle(),
        supabase
          .from('reveals')
          .select('location_briefing')
          .eq('id', revealId)
          .maybeSingle(),
      ])
      if (locationNickname === undefined) {
        locationNickname = compRow?.location_nickname ?? null
      }
      if (locationBriefing === undefined) {
        locationBriefing = revealRow?.location_briefing ?? null
      }
    }

    const ai = getGeminiClient()
    const prompt = buildRevealScriptPrompt({
      plan,
      onlyBeatKeys,
      locationNickname,
      locationBriefing,
    })

    if (prompt.beatKeys.length === 0) {
      await supabase
        .from('reveals')
        .update({
          status: 'ready',
          error_message: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', revealId)
      return { ok: true }
    }

    const runStartedAt = Date.now()
    const retryBudgetCutoffMs = 2.5 * 60 * 1000
    let outputText = ''

    // Issue #75: Attach inline Moment photos from `competition-moments` so the announcer can react to visual Moments
    const inputParts: Array<
      | { type: 'text'; text: string }
      | { type: 'image'; data: string; mime_type: string }
    > = [{ type: 'text', text: prompt.inputText }]

    const momentsSeg = plan.segments.find((s) => s.kind === 'moments')
    if (momentsSeg && momentsSeg.kind === 'moments') {
      for (let i = 0; i < momentsSeg.moments.length; i++) {
        const m = momentsSeg.moments[i]
        if (m.mediaPath && m.mediaKind === 'photo') {
          try {
            const { data: blob } = await supabase.storage
              .from('competition-moments')
              .download(m.mediaPath)
            if (blob) {
              const arrayBuf = await blob.arrayBuffer()
              if (arrayBuf.byteLength > 0) {
                inputParts.push({
                  type: 'text',
                  text: `Attached photo for Moment #${i + 1} [${m.beatKey}]${m.text ? ` ("${m.text}")` : ''}:`,
                })
                inputParts.push({
                  type: 'image',
                  data: Buffer.from(arrayBuf).toString('base64'),
                  mime_type: m.mimeType || 'image/jpeg',
                })
              }
            }
          } catch {
            // Best-effort inline Moment photo attachment
          }
        }
      }
    }

    for (let attempt = 1; ; attempt++) {
      try {
        let interaction = await ai.interactions.create({
          model: modelId,
          system_instruction: prompt.systemInstruction,
          input: inputParts,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: prompt.responseSchema,
          },
        })

        while (
          interaction.id &&
          (interaction.status === 'in_progress' ||
            interaction.status === 'queued') &&
          Date.now() - runStartedAt < retryBudgetCutoffMs
        ) {
          await new Promise((r) => setTimeout(r, 1500))
          interaction = await ai.interactions.get(interaction.id)
        }

        if (interaction.status === 'completed') {
          outputText = interaction.output_text ?? ''
          break
        }

        const classified = classifyGeminiError(interaction)
        const decision = evaluateGeminiRetryPolicy({
          category: classified.category,
          attemptNumber: attempt,
        })
        if (
          decision.shouldRetry &&
          Date.now() - runStartedAt + decision.delayMs < retryBudgetCutoffMs
        ) {
          await new Promise((r) => setTimeout(r, decision.delayMs))
          continue
        }
        throw new Error(formatGeminiErrorPlainly(interaction))
      } catch (attemptErr) {
        const classified = classifyGeminiError(attemptErr)
        const decision = evaluateGeminiRetryPolicy({
          category: classified.category,
          attemptNumber: attempt,
        })
        if (
          decision.shouldRetry &&
          Date.now() - runStartedAt + decision.delayMs < retryBudgetCutoffMs
        ) {
          await new Promise((r) => setTimeout(r, decision.delayMs))
          continue
        }
        throw attemptErr
      }
    }

    const parsed = parseRevealScriptResponse({
      rawJson: outputText,
      plan,
      requestedBeatKeys: prompt.beatKeys,
    })

    if (!parsed.ok) {
      await supabase
        .from('reveals')
        .update({
          status: 'ready',
          error_message: parsed.error,
          updated_at: new Date().toISOString(),
        })
        .eq('id', revealId)
      return { ok: false, error: parsed.error }
    }

    const { data: existingRows } = await supabase
      .from('reveal_lines')
      .select('beat_key, edited_by_host')
      .eq('reveal_id', revealId)

    const editedSet = new Set(
      (existingRows ?? [])
        .filter((r) => Boolean(r.edited_by_host))
        .map((r) => r.beat_key)
    )

    const beatMetaByKey = new Map(
      plan.flatBeats.map((b) => [b.beatKey, b])
    )
    const nowIso = new Date().toISOString()

    const rowsToUpsert = Array.from(parsed.linesByBeatKey.entries())
      .filter(([beatKey]) => overwriteHostEdited || !editedSet.has(beatKey))
      .map(([beatKey, text]) => {
        const beatMeta = beatMetaByKey.get(beatKey)
        return {
          reveal_id: revealId,
          competition_id: competitionId,
          beat_key: beatKey,
          text,
          edited_by_host: false,
          source_fingerprint: beatMeta?.sourceFingerprint ?? '',
          model_id: modelId,
          audio_status: 'pending' as const,
          audio_error: null,
          updated_at: nowIso,
        }
      })

    if (rowsToUpsert.length > 0) {
      await supabase
        .from('reveal_lines')
        .upsert(rowsToUpsert, { onConflict: 'reveal_id,beat_key' })
    }

    await supabase
      .from('reveals')
      .update({
        status: 'ready',
        error_message: null,
        updated_at: nowIso,
      })
      .eq('id', revealId)

    return { ok: true }
  } catch (err) {
    const plain = formatGeminiErrorPlainly(err)
    await supabase
      .from('reveals')
      .update({
        status: 'ready',
        error_message: plain,
        updated_at: new Date().toISOString(),
      })
      .eq('id', revealId)
    return { ok: false, error: plain }
  }
}

// ============================================================================
// Issue #60: Announcer voices (Gemini TTS) generation & storage
// ============================================================================

export async function generateSingleRevealLineTts(params: {
  supabase: SupabaseClient
  revealId: string
  competitionId: string
  beatKey: string
  text: string
  sourceFingerprint: string
  modelId?: string
}): Promise<{ ok: boolean; audioPath?: string; error?: string }> {
  const { supabase, revealId, competitionId, beatKey, text, sourceFingerprint } =
    params

  if (!hasGeminiApiKey()) {
    return {
      ok: false,
      error: 'No Gemini API key is configured on the server.',
    }
  }

  const trimmedText = text.trim()
  if (!trimmedText) {
    return { ok: false, error: 'Cannot synthesize empty script line.' }
  }

  const ai = getGeminiClient()
  const ttsReq = buildRevealTtsRequest({
    text: trimmedText,
    modelId: params.modelId,
  })

  const runStartedAt = Date.now()
  const retryBudgetCutoffMs = 90 * 1000

  try {
    let base64Audio = ''
    for (let attempt = 1; ; attempt++) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        let interaction = await ai.interactions.create(ttsReq as any)

        while (
          interaction.id &&
          (interaction.status === 'in_progress' ||
            interaction.status === 'queued') &&
          Date.now() - runStartedAt < retryBudgetCutoffMs
        ) {
          await new Promise((r) => setTimeout(r, 1000))
          interaction = await ai.interactions.get(interaction.id)
        }

        const outAudio = (
          interaction as unknown as {
            output_audio?: { data?: string } | null
          }
        ).output_audio

        if (interaction.status === 'completed' && outAudio?.data) {
          base64Audio = outAudio.data
          break
        }

        const classified = classifyGeminiError(interaction)
        const decision = evaluateGeminiRetryPolicy({
          category: classified.category,
          attemptNumber: attempt,
        })
        if (
          decision.shouldRetry &&
          Date.now() - runStartedAt + decision.delayMs < retryBudgetCutoffMs
        ) {
          await new Promise((r) => setTimeout(r, decision.delayMs))
          continue
        }
        throw new Error(formatGeminiErrorPlainly(interaction))
      } catch (attemptErr) {
        const classified = classifyGeminiError(attemptErr)
        const decision = evaluateGeminiRetryPolicy({
          category: classified.category,
          attemptNumber: attempt,
        })
        if (
          decision.shouldRetry &&
          Date.now() - runStartedAt + decision.delayMs < retryBudgetCutoffMs
        ) {
          await new Promise((r) => setTimeout(r, decision.delayMs))
          continue
        }
        throw attemptErr
      }
    }

    const audioBuffer = Buffer.from(base64Audio, 'base64')
    const contentHash = computeDeterministicHash({
      beatKey,
      text: trimmedText,
      sourceFingerprint,
    })
    const storagePath = generateRevealTtsStoragePath({
      competitionId,
      beatKey,
      sourceFingerprint: contentHash,
    })

    const { error: uploadErr } = await supabase.storage
      .from('reveal-media')
      .upload(storagePath, audioBuffer, {
        contentType: 'audio/wav',
        upsert: true,
      })

    if (uploadErr) {
      throw new Error(uploadErr.message)
    }

    await supabase
      .from('reveal_lines')
      .update({
        audio_path: storagePath,
        audio_status: 'ready',
        audio_error: null,
        updated_at: new Date().toISOString(),
      })
      .eq('reveal_id', revealId)
      .eq('beat_key', beatKey)

    return { ok: true, audioPath: storagePath }
  } catch (err) {
    const plain = formatGeminiErrorPlainly(err)
    await supabase
      .from('reveal_lines')
      .update({
        audio_status: 'failed',
        audio_error: plain,
        updated_at: new Date().toISOString(),
      })
      .eq('reveal_id', revealId)
      .eq('beat_key', beatKey)
    return { ok: false, error: plain }
  }
}

export async function runRevealTtsBatchJob(params: {
  supabase: SupabaseClient
  revealId: string
  competitionId: string
  onlyBeatKeys?: readonly string[]
  concurrency?: number
}): Promise<{ ok: boolean }> {
  const {
    supabase,
    revealId,
    competitionId,
    onlyBeatKeys,
    concurrency = 3,
  } = params

  if (!hasGeminiApiKey()) {
    return { ok: true }
  }

  const { data: lines } = await supabase
    .from('reveal_lines')
    .select(
      'beat_key, text, source_fingerprint, audio_status, audio_path'
    )
    .eq('reveal_id', revealId)

  const requestedSet = onlyBeatKeys ? new Set(onlyBeatKeys) : null
  const targets = (lines ?? []).filter((l) => {
    if (requestedSet && !requestedSet.has(l.beat_key)) return false
    if (requestedSet) return true
    return l.audio_status !== 'ready' || !l.audio_path
  })

  if (targets.length === 0) {
    return { ok: true }
  }

  let cursor = 0
  const workers = Array.from(
    { length: Math.min(concurrency, targets.length) },
    async () => {
      while (cursor < targets.length) {
        const idx = cursor++
        const item = targets[idx]
        if (!item) break
        await generateSingleRevealLineTts({
          supabase,
          revealId,
          competitionId,
          beatKey: item.beat_key,
          text: item.text,
          sourceFingerprint: item.source_fingerprint,
        })
      }
    }
  )

  await Promise.all(workers)
  return { ok: true }
}

// ============================================================================
// Issue #61: Podium Clips (Gemini Omni 1.1 Flash) generation & extension
// ============================================================================

/**
 * Returns a function that refreshes a clip row's `updated_at` liveness heartbeat at
 * most once per REVEAL_CLIP_HEARTBEAT_INTERVAL_MS. `reveal_clips` is a realtime table,
 * so writing on every poll tick would make the host page refresh constantly; the
 * heartbeat only has to outpace REVEAL_CLIP_STUCK_THRESHOLD_MS.
 */
function createClipHeartbeat(params: {
  supabase: SupabaseClient
  revealId: string
  place: number
}): () => Promise<void> {
  const { supabase, revealId, place } = params
  let lastBeatAt = Date.now()
  return async () => {
    if (Date.now() - lastBeatAt < REVEAL_CLIP_HEARTBEAT_INTERVAL_MS) return
    lastBeatAt = Date.now()
    await supabase
      .from('reveal_clips')
      .update({ updated_at: new Date().toISOString() })
      .eq('reveal_id', revealId)
      .eq('place', place)
  }
}

async function fetchVideoUriBytes(uri: string): Promise<Buffer | null> {
  const apiKey = (process.env.GEMINI_API_KEY ?? '').trim()
  const headers: Record<string, string> = {}
  if (apiKey) {
    headers['x-goog-api-key'] = apiKey
  }
  const resp = await fetch(uri, { headers })
  if (!resp.ok) return null
  const arr = await resp.arrayBuffer()
  return arr.byteLength > 0 ? Buffer.from(arr) : null
}

async function extractVideoBufferFromInteraction(params: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  interaction: any
}): Promise<Buffer | null> {
  const { interaction } = params
  const outVid = interaction?.output_video
  if (outVid?.data && typeof outVid.data === 'string') {
    return Buffer.from(outVid.data, 'base64')
  }
  if (outVid?.uri && typeof outVid.uri === 'string') {
    const buf = await fetchVideoUriBytes(outVid.uri)
    if (buf) return buf
  }
  const steps = Array.isArray(interaction?.steps) ? interaction.steps : []
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const content = Array.isArray(steps[i]?.content) ? steps[i].content : []
    for (const part of content) {
      if (part?.type === 'video') {
        if (typeof part.data === 'string' && part.data.length > 0) {
          return Buffer.from(part.data, 'base64')
        }
        if (typeof part.uri === 'string' && part.uri.length > 0) {
          const buf = await fetchVideoUriBytes(part.uri)
          if (buf) return buf
        }
      }
    }
  }
  return null
}

export async function generateSinglePodiumClipJob(params: {
  supabase: SupabaseClient
  revealId: string
  competitionId: string
  competitionYear: number
  placeEntry: RevealPlaceEntry
  resumeExisting?: boolean
  timeBudgetMs?: number
}): Promise<{
  ok: boolean
  status: 'ready' | 'generating' | 'failed'
  storagePath?: string
  error?: string
}> {
  const {
    supabase,
    revealId,
    competitionId,
    competitionYear,
    placeEntry,
    resumeExisting = false,
    timeBudgetMs = 150 * 1000,
  } = params

  if (!hasGeminiApiKey()) {
    return {
      ok: false,
      status: 'failed',
      error: 'No Gemini API key is configured on the server.',
    }
  }

  const promptPlan = buildPodiumClipPrompts(placeEntry, competitionYear)
  const nowIso = new Date().toISOString()

  const { data: existingRow } = await supabase
    .from('reveal_clips')
    .select(
      'status, storage_path, gemini_interaction_id, completed_turns, last_completed_interaction_id, attempt_count, source_fingerprint'
    )
    .eq('reveal_id', revealId)
    .eq('place', placeEntry.place)
    .maybeSingle()

  if (
    resumeExisting &&
    existingRow?.status === 'ready' &&
    existingRow.storage_path
  ) {
    return {
      ok: true,
      status: 'ready',
      storagePath: existingRow.storage_path,
    }
  }

  const canResumeTurns =
    resumeExisting &&
    existingRow &&
    existingRow.source_fingerprint === (placeEntry.clipSourceFingerprint ?? '')

  let completedTurns = canResumeTurns
    ? Math.max(0, Number(existingRow.completed_turns ?? 0))
    : 0
  let lastCompletedInteractionId = canResumeTurns
    ? (existingRow.last_completed_interaction_id ?? null)
    : null
  let inFlightInteractionId = canResumeTurns
    ? (existingRow.gemini_interaction_id ?? null)
    : null

  await supabase
    .from('reveal_clips')
    .upsert(
      {
        reveal_id: revealId,
        competition_id: competitionId,
        place: placeEntry.place,
        prawn_id: placeEntry.prawnId,
        target_seconds: promptPlan.targetSeconds,
        status: 'generating',
        model_id: promptPlan.model,
        completed_turns: completedTurns,
        last_completed_interaction_id: lastCompletedInteractionId,
        gemini_interaction_id: inFlightInteractionId,
        error_message: null,
        raw_error_code: null,
        raw_error_status: null,
        raw_error_message: null,
        source_fingerprint: placeEntry.clipSourceFingerprint ?? '',
        updated_at: nowIso,
      },
      { onConflict: 'reveal_id,place' }
    )

  const ai = getGeminiClient()
  const runStartedAt = Date.now()
  const clipHeartbeat = createClipHeartbeat({
    supabase,
    revealId,
    place: placeEntry.place,
  })

  try {
    let refImagePart:
      | {
          type: 'image'
          data: string
          mime_type: string
        }
      | null
      | undefined = undefined

    let cartoonImagePart:
      | {
          type: 'image'
          data: string
          mime_type: string
        }
      | null
      | undefined = undefined

    const loadReferenceImageIfNeeded = async () => {
      if (refImagePart !== undefined) return refImagePart
      refImagePart = null
      const photoItem =
        placeEntry.media.find((m) => m.kind === 'photo') ??
        placeEntry.media[0] ??
        null
      if (photoItem && photoItem.kind === 'photo') {
        const { data: blobData, error: dlErr } = await supabase.storage
          .from('prawn-media')
          .download(photoItem.storage_path)
        if (!dlErr && blobData) {
          const arrBuf = await blobData.arrayBuffer()
          if (arrBuf.byteLength > 0) {
            refImagePart = {
              type: 'image',
              data: Buffer.from(arrBuf).toString('base64'),
              mime_type: photoItem.mime_type || 'image/jpeg',
            }
          }
        }
      }
      return refImagePart
    }

    const loadCartoonImageIfNeeded = async () => {
      if (cartoonImagePart !== undefined) return cartoonImagePart
      cartoonImagePart = null
      const cartoonPath = placeEntry.peelerCartoonStoragePath?.trim()
      if (cartoonPath) {
        const { data: blobData, error: dlErr } = await supabase.storage
          .from('reveal-media')
          .download(cartoonPath)
        if (!dlErr && blobData) {
          const arrBuf = await blobData.arrayBuffer()
          if (arrBuf.byteLength > 0) {
            cartoonImagePart = {
              type: 'image',
              data: Buffer.from(arrBuf).toString('base64'),
              mime_type: 'image/png',
            }
          }
        }
      }
      return cartoonImagePart
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let finalInteraction: any = null

    while (true) {
      const step = planNextRevealClipStep({
        promptPlan,
        completedTurns,
        lastCompletedInteractionId,
        inFlightInteractionId,
      })

      if (step.kind === 'finalize') {
        if (!finalInteraction && step.finalInteractionId) {
          finalInteraction = await ai.interactions.get(step.finalInteractionId)
        }
        break
      }

      if (Date.now() - runStartedAt >= timeBudgetMs) {
        return { ok: true, status: 'generating' }
      }

      const turn = step.turn
      for (let attempt = 1; ; attempt++) {
        await supabase
          .from('reveal_clips')
          .update({
            attempt_count: attempt,
            updated_at: new Date().toISOString(),
          })
          .eq('reveal_id', revealId)
          .eq('place', placeEntry.place)

        try {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          let interaction: any = null

          if (step.kind === 'poll_turn' && attempt === 1) {
            interaction = await ai.interactions.get(step.interactionId)
          } else {
            let turnPromptText = turn.prompt
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const inputParts: any[] = []
            if (turn.turnIndex === 0) {
              const [imgPart, cartoonPart] = await Promise.all([
                loadReferenceImageIfNeeded(),
                loadCartoonImageIfNeeded(),
              ])
              if (!cartoonPart) {
                // Fall back to the non-cartoon prompt if no Cartoon Portrait is available
                turnPromptText =
                  buildPodiumClipPrompts(placeEntry, competitionYear, {
                    hasCartoonPortrait: false,
                  }).turns[0]?.prompt ?? turnPromptText
              }
              if (imgPart) {
                inputParts.push(imgPart)
                if (cartoonPart) {
                  inputParts.push(cartoonPart)
                }
              } else {
                turnPromptText = turnPromptText
                  .replace(/\s*in <IMAGE_REF_0>/g, '')
                  .replace(/\s*from <IMAGE_REF_0>/g, '')
                if (cartoonPart) {
                  inputParts.push(cartoonPart)
                  turnPromptText = turnPromptText.replace(
                    /<IMAGE_REF_1>/g,
                    '<IMAGE_REF_0>'
                  )
                }
              }
            }
            inputParts.push({
              type: 'text',
              text: turnPromptText,
            })

            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const reqPayload: any = {
              model: promptPlan.model,
              input: inputParts,
              response_format: {
                type: 'video',
                aspect_ratio: promptPlan.aspectRatio,
                resolution: promptPlan.resolution,
                duration: `${turn.durationSeconds}s`,
              },
            }
            const prevId =
              turn.turnIndex > 0 ? lastCompletedInteractionId : null
            if (prevId) {
              reqPayload.previous_interaction_id = prevId
            }

            interaction = await ai.interactions.create(reqPayload)
            if (interaction.id) {
              inFlightInteractionId = interaction.id
              await supabase
                .from('reveal_clips')
                .update({
                  gemini_interaction_id: interaction.id,
                  updated_at: new Date().toISOString(),
                })
                .eq('reveal_id', revealId)
                .eq('place', placeEntry.place)
            }
          }

          while (
            interaction.id &&
            (interaction.status === 'in_progress' ||
              interaction.status === 'queued') &&
            Date.now() - runStartedAt < timeBudgetMs
          ) {
            await new Promise((r) => setTimeout(r, 2500))
            interaction = await ai.interactions.get(interaction.id)
            await clipHeartbeat()
          }

          if (
            interaction.status === 'in_progress' ||
            interaction.status === 'queued'
          ) {
            // Time budget exhausted while this turn is still running on Gemini: yield cleanly for next step/resume
            return { ok: true, status: 'generating' }
          }

          if (interaction.status === 'completed') {
            completedTurns = step.turnIndex + 1
            lastCompletedInteractionId = interaction.id ?? null
            inFlightInteractionId = interaction.id ?? null
            finalInteraction = interaction
            await supabase
              .from('reveal_clips')
              .update({
                completed_turns: completedTurns,
                last_completed_interaction_id: lastCompletedInteractionId,
                gemini_interaction_id: inFlightInteractionId,
                updated_at: new Date().toISOString(),
              })
              .eq('reveal_id', revealId)
              .eq('place', placeEntry.place)
            break
          }

          // Clear stale inFlightInteractionId so retry creates a fresh turn
          inFlightInteractionId = null
          const classified = classifyGeminiError(interaction)
          const decision = evaluateGeminiRetryPolicy({
            category: classified.category,
            attemptNumber: attempt,
          })
          if (
            decision.shouldRetry &&
            Date.now() - runStartedAt + decision.delayMs < timeBudgetMs
          ) {
            await new Promise((r) => setTimeout(r, decision.delayMs))
            continue
          }
          throw interaction
        } catch (attemptErr) {
          inFlightInteractionId = null
          const classified = classifyGeminiError(attemptErr)
          const decision = evaluateGeminiRetryPolicy({
            category: classified.category,
            attemptNumber: attempt,
          })
          if (
            decision.shouldRetry &&
            Date.now() - runStartedAt + decision.delayMs < timeBudgetMs
          ) {
            await new Promise((r) => setTimeout(r, decision.delayMs))
            continue
          }
          throw attemptErr
        }
      }
    }

    const videoBuffer = await extractVideoBufferFromInteraction({
      interaction: finalInteraction,
    })

    if (!videoBuffer || videoBuffer.byteLength === 0) {
      throw new Error(
        `Gemini Omni Flash completed without returning video bytes for ${placeEntry.ordinalPlace} place.`
      )
    }

    const storagePath = generateRevealClipStoragePath({
      competitionId,
      place: placeEntry.place,
      sourceFingerprint: placeEntry.clipSourceFingerprint ?? 'default',
    })

    const { error: uploadErr } = await supabase.storage
      .from('reveal-media')
      .upload(storagePath, videoBuffer, {
        contentType: 'video/mp4',
        upsert: true,
      })

    if (uploadErr) {
      throw new Error(uploadErr.message)
    }

    await supabase
      .from('reveal_clips')
      .update({
        status: 'ready',
        model_id: REVEAL_PODIUM_CLIP_MODEL_ID,
        completed_turns: promptPlan.turns.length,
        storage_path: storagePath,
        error_message: null,
        raw_error_code: null,
        raw_error_status: null,
        raw_error_message: null,
        updated_at: new Date().toISOString(),
      })
      .eq('reveal_id', revealId)
      .eq('place', placeEntry.place)

    return { ok: true, status: 'ready', storagePath }
  } catch (err) {
    const classified = classifyGeminiError(err)
    const plain = formatGeminiErrorPlainly(classified)
    await supabase
      .from('reveal_clips')
      .update({
        status: 'failed',
        error_message: plain,
        raw_error_code: classified.rawCode,
        raw_error_status: classified.rawStatus,
        raw_error_message: classified.rawMessage,
        updated_at: new Date().toISOString(),
      })
      .eq('reveal_id', revealId)
      .eq('place', placeEntry.place)
    return { ok: false, status: 'failed', error: plain }
  }
}

export async function runRevealClipsBatchJob(params: {
  supabase: SupabaseClient
  revealId: string
  competitionId: string
  plan: RevealPlan
  onlyPlaces?: readonly number[]
  resumeExisting?: boolean
}): Promise<{ ok: boolean }> {
  const {
    supabase,
    revealId,
    competitionId,
    plan,
    onlyPlaces,
    resumeExisting = true,
  } = params
  if (!hasGeminiApiKey()) {
    return { ok: true }
  }

  const podiumSeg = plan.segments.find((s) => s.kind === 'podium')
  if (!podiumSeg || podiumSeg.kind !== 'podium') {
    return { ok: true }
  }

  const { data: existingClips } = await supabase
    .from('reveal_clips')
    .select('place, status, storage_path, source_fingerprint')
    .eq('reveal_id', revealId)

  const clipMap = new Map(
    (existingClips ?? []).map((c) => [Number(c.place), c])
  )
  const requestedSet = onlyPlaces ? new Set(onlyPlaces) : null

  const placesToGenerate = podiumSeg.places.filter((p) => {
    if (requestedSet && !requestedSet.has(p.place)) return false
    if (requestedSet) return true
    const existing = clipMap.get(p.place)
    if (
      existing &&
      existing.status === 'ready' &&
      existing.storage_path &&
      existing.source_fingerprint === (p.clipSourceFingerprint ?? '')
    ) {
      return false
    }
    return true
  })

  const shouldIncludeOpening = requestedSet ? requestedSet.has(0) : true
  let generateOpening = false
  if (shouldIncludeOpening) {
    if (requestedSet) {
      generateOpening = true
    } else {
      const existingOpening = clipMap.get(0)
      if (
        !existingOpening ||
        existingOpening.status !== 'ready' ||
        !existingOpening.storage_path
      ) {
        generateOpening = true
      }
    }
  }

  await Promise.all([
    ...placesToGenerate.map((placeEntry) =>
      generateSinglePodiumClipJob({
        supabase,
        revealId,
        competitionId,
        competitionYear: plan.competitionYear,
        placeEntry,
        resumeExisting,
      })
    ),
    ...(generateOpening
      ? [
          generateOpeningClipJob({
            supabase,
            revealId,
            competitionId,
            plan,
            resumeExisting,
          }),
        ]
      : []),
  ])

  return { ok: true }
}

// ============================================================================
// Issue #73: Opening Clip Generation (Omni Flash 10-20s sports-broadcast intro)
// ============================================================================

export async function generateOpeningClipJob(params: {
  supabase: SupabaseClient
  revealId: string
  competitionId: string
  plan: RevealPlan
  resumeExisting?: boolean
  timeBudgetMs?: number
}): Promise<{
  ok: boolean
  status?: 'generating' | 'ready' | 'failed'
  storagePath?: string
  error?: string
}> {
  const {
    supabase,
    revealId,
    competitionId,
    plan,
    resumeExisting = true,
    timeBudgetMs = 150_000,
  } = params

  if (!hasGeminiApiKey()) {
    return {
      ok: false,
      status: 'failed',
      error: 'No Gemini API key is configured on the server.',
    }
  }

  const [{ data: compRow }, { data: revealRow }, { data: cartoonFiles }, { data: existingRow }] =
    await Promise.all([
      supabase
        .from('competitions')
        .select('location_nickname')
        .eq('id', competitionId)
        .maybeSingle(),
      supabase
        .from('reveals')
        .select('location_briefing')
        .eq('id', revealId)
        .maybeSingle(),
      supabase.storage
        .from('reveal-media')
        .list(`${competitionId}/cartoons`),
      supabase
        .from('reveal_clips')
        .select(
          'id, status, completed_turns, last_completed_interaction_id, gemini_interaction_id, source_fingerprint, storage_path'
        )
        .eq('reveal_id', revealId)
        .eq('place', 0)
        .maybeSingle(),
    ])

  const cartoonSnapshotPaths = (cartoonFiles ?? [])
    .filter((f) => Boolean(f.name && f.name.endsWith('.png')))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((f) => `${competitionId}/cartoons/${f.name}`)

  const includeLineup =
    cartoonSnapshotPaths.length >= 1 &&
    cartoonSnapshotPaths.length <= OPENING_CLIP_MAX_CARTOON_REFS

  const promptPlan = buildOpeningClipPrompts({
    competitionDisplayName: plan.competitionDisplayName,
    year: plan.competitionYear,
    locationNickname: compRow?.location_nickname ?? null,
    locationBriefing: revealRow?.location_briefing ?? null,
    cartoonCount: includeLineup ? cartoonSnapshotPaths.length : 0,
    targetSeconds: 20,
  })

  const sourceFp = computeDeterministicHash({
    kind: 'opening',
    competitionId,
    year: plan.competitionYear,
    displayName: plan.competitionDisplayName,
  })

  const canResume = Boolean(
    resumeExisting &&
      existingRow &&
      existingRow.source_fingerprint === sourceFp
  )

  let completedTurns = canResume
    ? Math.max(0, Number(existingRow?.completed_turns ?? 0))
    : 0
  let lastCompletedInteractionId = canResume
    ? existingRow?.last_completed_interaction_id?.trim() || null
    : null
  let inFlightInteractionId = canResume
    ? existingRow?.gemini_interaction_id?.trim() || null
    : null

  await supabase.from('reveal_clips').upsert(
    {
      reveal_id: revealId,
      competition_id: competitionId,
      kind: 'opening',
      place: 0,
      prawn_id: null,
      target_seconds: promptPlan.targetSeconds,
      status: 'generating',
      model_id: REVEAL_PODIUM_CLIP_MODEL_ID,
      completed_turns: completedTurns,
      last_completed_interaction_id: lastCompletedInteractionId,
      gemini_interaction_id: inFlightInteractionId,
      error_message: null,
      raw_error_code: null,
      raw_error_status: null,
      raw_error_message: null,
      source_fingerprint: sourceFp,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'reveal_id,place' }
  )

  try {
    const ai = getGeminiClient()
    const runStartedAt = Date.now()
    const clipHeartbeat = createClipHeartbeat({ supabase, revealId, place: 0 })

    const loadCartoonLineupPartsIfNeeded = async () => {
      if (!includeLineup) return []
      const parts: Array<{ type: 'image'; data: string; mime_type: string }> =
        []
      for (const path of cartoonSnapshotPaths) {
        const { data: blobData, error: dlErr } = await supabase.storage
          .from('reveal-media')
          .download(path)
        if (!dlErr && blobData) {
          const arrBuf = await blobData.arrayBuffer()
          if (arrBuf.byteLength > 0) {
            parts.push({
              type: 'image',
              data: Buffer.from(arrBuf).toString('base64'),
              mime_type: 'image/png',
            })
          }
        }
      }
      return parts
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let finalInteraction: any = null

    while (true) {
      const step = planNextRevealClipStep({
        promptPlan,
        completedTurns,
        lastCompletedInteractionId,
        inFlightInteractionId,
      })

      if (step.kind === 'finalize') {
        if (!finalInteraction && step.finalInteractionId) {
          finalInteraction = await ai.interactions.get(step.finalInteractionId)
        }
        break
      }

      if (Date.now() - runStartedAt >= timeBudgetMs) {
        return { ok: true, status: 'generating' }
      }

      const turn = step.turn
      for (let attempt = 1; ; attempt++) {
        await supabase
          .from('reveal_clips')
          .update({
            attempt_count: attempt,
            updated_at: new Date().toISOString(),
          })
          .eq('reveal_id', revealId)
          .eq('place', 0)

        try {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          let interaction: any = null

          if (step.kind === 'poll_turn' && attempt === 1) {
            interaction = await ai.interactions.get(step.interactionId)
          } else {
            let turnPromptText = turn.prompt
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const inputParts: any[] = []
            if (turn.turnIndex === 0) {
              const lineupParts = await loadCartoonLineupPartsIfNeeded()
              if (
                lineupParts.length >= 1 &&
                lineupParts.length <= OPENING_CLIP_MAX_CARTOON_REFS
              ) {
                for (const p of lineupParts) {
                  inputParts.push(p)
                }
                if (lineupParts.length !== cartoonSnapshotPaths.length) {
                  turnPromptText =
                    buildOpeningClipPrompts({
                      competitionDisplayName: plan.competitionDisplayName,
                      year: plan.competitionYear,
                      locationNickname: compRow?.location_nickname ?? null,
                      locationBriefing: revealRow?.location_briefing ?? null,
                      cartoonCount: lineupParts.length,
                      targetSeconds: 20,
                    }).turns[0]?.prompt ?? turnPromptText
                }
              } else {
                turnPromptText =
                  buildOpeningClipPrompts({
                    competitionDisplayName: plan.competitionDisplayName,
                    year: plan.competitionYear,
                    locationNickname: compRow?.location_nickname ?? null,
                    locationBriefing: revealRow?.location_briefing ?? null,
                    cartoonCount: 0,
                    targetSeconds: 20,
                  }).turns[0]?.prompt ?? turnPromptText
              }
            }
            inputParts.push({
              type: 'text',
              text: turnPromptText,
            })

            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const reqPayload: any = {
              model: promptPlan.model,
              input: inputParts,
              response_format: {
                type: 'video',
                aspect_ratio: promptPlan.aspectRatio,
                resolution: promptPlan.resolution,
                duration: `${turn.durationSeconds}s`,
              },
            }
            const prevId =
              turn.turnIndex > 0 ? lastCompletedInteractionId : null
            if (prevId) {
              reqPayload.previous_interaction_id = prevId
            }

            interaction = await ai.interactions.create(reqPayload)
            if (interaction.id) {
              inFlightInteractionId = interaction.id
              await supabase
                .from('reveal_clips')
                .update({
                  gemini_interaction_id: interaction.id,
                  updated_at: new Date().toISOString(),
                })
                .eq('reveal_id', revealId)
                .eq('place', 0)
            }
          }

          while (
            interaction.id &&
            (interaction.status === 'in_progress' ||
              interaction.status === 'queued') &&
            Date.now() - runStartedAt < timeBudgetMs
          ) {
            await new Promise((r) => setTimeout(r, 2500))
            interaction = await ai.interactions.get(interaction.id)
            await clipHeartbeat()
          }

          if (
            interaction.status === 'in_progress' ||
            interaction.status === 'queued'
          ) {
            return { ok: true, status: 'generating' }
          }

          if (interaction.status === 'completed') {
            completedTurns = step.turnIndex + 1
            lastCompletedInteractionId = interaction.id ?? null
            inFlightInteractionId = interaction.id ?? null
            finalInteraction = interaction
            await supabase
              .from('reveal_clips')
              .update({
                completed_turns: completedTurns,
                last_completed_interaction_id: lastCompletedInteractionId,
                gemini_interaction_id: inFlightInteractionId,
                updated_at: new Date().toISOString(),
              })
              .eq('reveal_id', revealId)
              .eq('place', 0)
            break
          }

          inFlightInteractionId = null
          const classified = classifyGeminiError(interaction)
          const decision = evaluateGeminiRetryPolicy({
            category: classified.category,
            attemptNumber: attempt,
          })
          if (
            decision.shouldRetry &&
            Date.now() - runStartedAt + decision.delayMs < timeBudgetMs
          ) {
            await new Promise((r) => setTimeout(r, decision.delayMs))
            continue
          }
          throw interaction
        } catch (attemptErr) {
          inFlightInteractionId = null
          const classified = classifyGeminiError(attemptErr)
          const decision = evaluateGeminiRetryPolicy({
            category: classified.category,
            attemptNumber: attempt,
          })
          if (
            decision.shouldRetry &&
            Date.now() - runStartedAt + decision.delayMs < timeBudgetMs
          ) {
            await new Promise((r) => setTimeout(r, decision.delayMs))
            continue
          }
          throw attemptErr
        }
      }
    }

    const videoBuffer = await extractVideoBufferFromInteraction({
      interaction: finalInteraction,
    })

    if (!videoBuffer || videoBuffer.byteLength === 0) {
      throw new Error(
        'Gemini Omni Flash completed without returning video bytes for the Opening Clip.'
      )
    }

    const storagePath = generateRevealOpeningClipStoragePath({
      competitionId,
      sourceFingerprint: sourceFp,
    })

    const { error: uploadErr } = await supabase.storage
      .from('reveal-media')
      .upload(storagePath, videoBuffer, {
        contentType: 'video/mp4',
        upsert: true,
      })

    if (uploadErr) {
      throw new Error(uploadErr.message)
    }

    await supabase
      .from('reveal_clips')
      .update({
        status: 'ready',
        model_id: REVEAL_PODIUM_CLIP_MODEL_ID,
        completed_turns: promptPlan.turns.length,
        storage_path: storagePath,
        error_message: null,
        raw_error_code: null,
        raw_error_status: null,
        raw_error_message: null,
        updated_at: new Date().toISOString(),
      })
      .eq('reveal_id', revealId)
      .eq('place', 0)

    return { ok: true, status: 'ready', storagePath }
  } catch (err) {
    const classified = classifyGeminiError(err)
    const plain = formatGeminiErrorPlainly(classified)
    await supabase
      .from('reveal_clips')
      .update({
        status: 'failed',
        error_message: plain,
        raw_error_code: classified.rawCode,
        raw_error_status: classified.rawStatus,
        raw_error_message: classified.rawMessage,
        updated_at: new Date().toISOString(),
      })
      .eq('reveal_id', revealId)
      .eq('place', 0)
    return { ok: false, status: 'failed', error: plain }
  }
}

// ============================================================================
// Issue #69: Peeler Cartoon Portrait Generation (Gemini Nano Banana 2.1)
// ============================================================================

function extractImageBufferFromInteraction(params: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  interaction: any
}): { buffer: Buffer; mimeType: string } | null {
  const { interaction } = params
  if (!interaction) return null

  if (
    interaction.output_image &&
    typeof interaction.output_image.data === 'string' &&
    interaction.output_image.data.length > 0
  ) {
    return {
      buffer: Buffer.from(interaction.output_image.data, 'base64'),
      mimeType: interaction.output_image.mime_type || 'image/png',
    }
  }

  const steps = Array.isArray(interaction.steps) ? interaction.steps : []
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const step = steps[i]
    if (!step || step.type !== 'model_output') continue
    const content = Array.isArray(step.content) ? step.content : []
    for (let j = content.length - 1; j >= 0; j -= 1) {
      const part = content[j]
      if (
        part &&
        part.type === 'image' &&
        typeof part.data === 'string' &&
        part.data.length > 0
      ) {
        return {
          buffer: Buffer.from(part.data, 'base64'),
          mimeType: part.mime_type || 'image/png',
        }
      }
    }
  }

  return null
}

export async function generatePeelerCartoonPortraitJob(params: {
  supabase: SupabaseClient
  peelerId: string
}): Promise<{ ok: boolean; error?: string; cartoonPath?: string }> {
  const { supabase, peelerId } = params

  if (!hasGeminiApiKey()) {
    await supabase
      .from('peelers')
      .update({
        cartoon_status: 'failed',
        cartoon_error: 'No Gemini API key is configured on the server.',
      })
      .eq('id', peelerId)
    return {
      ok: false,
      error: 'No Gemini API key is configured on the server.',
    }
  }

  const { data: peelerRow } = await supabase
    .from('peelers')
    .select('id, name, portrait_path')
    .eq('id', peelerId)
    .maybeSingle()

  if (!peelerRow || !peelerRow.portrait_path) {
    return {
      ok: false,
      error: 'Upload a Portrait photo for this Peeler first.',
    }
  }

  await supabase
    .from('peelers')
    .update({
      cartoon_status: 'pending',
      cartoon_error: null,
      cartoon_model_id: PEELER_CARTOON_PORTRAIT_MODEL_ID,
    })
    .eq('id', peelerId)

  try {
    const { data: blobData, error: dlErr } = await supabase.storage
      .from('peeler-portraits')
      .download(peelerRow.portrait_path)

    if (dlErr || !blobData) {
      throw new Error(
        dlErr?.message ?? 'Could not download Peeler Portrait photo.'
      )
    }

    const arrBuf = await blobData.arrayBuffer()
    if (arrBuf.byteLength === 0) {
      throw new Error('Uploaded Peeler Portrait file is empty.')
    }

    const mimeType = peelerRow.portrait_path.endsWith('.png')
      ? 'image/png'
      : peelerRow.portrait_path.endsWith('.webp')
        ? 'image/webp'
        : 'image/jpeg'

    const promptConfig = buildPeelerCartoonPortraitPrompt({
      peelerName: peelerRow.name,
    })

    const ai = getGeminiClient()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const interaction = await (ai.interactions as any).create({
      model: promptConfig.model,
      input: [
        {
          type: 'image',
          data: Buffer.from(arrBuf).toString('base64'),
          mime_type: mimeType,
        },
        {
          type: 'text',
          text: promptConfig.prompt,
        },
      ],
      response_format: [{ type: 'image' }],
    })

    const extracted = extractImageBufferFromInteraction({ interaction })
    if (!extracted || extracted.buffer.byteLength === 0) {
      throw new Error(
        'Gemini Nano Banana 2.1 completed without returning a Cartoon Portrait image.'
      )
    }

    const cartoonPath = generatePeelerCartoonStoragePath({ peelerId })
    const { error: uploadErr } = await supabase.storage
      .from('peeler-portraits')
      .upload(cartoonPath, extracted.buffer, {
        contentType: extracted.mimeType || 'image/png',
        upsert: true,
      })

    if (uploadErr) {
      throw new Error(uploadErr.message)
    }

    await supabase
      .from('peelers')
      .update({
        cartoon_portrait_path: cartoonPath,
        cartoon_status: 'ready',
        cartoon_error: null,
        cartoon_model_id: PEELER_CARTOON_PORTRAIT_MODEL_ID,
      })
      .eq('id', peelerId)

    return { ok: true, cartoonPath }
  } catch (err) {
    const classified = classifyGeminiError(err)
    const plain = formatGeminiErrorPlainly(classified)
    await supabase
      .from('peelers')
      .update({
        cartoon_status: 'failed',
        cartoon_error: plain,
        cartoon_model_id: PEELER_CARTOON_PORTRAIT_MODEL_ID,
      })
      .eq('id', peelerId)
    return { ok: false, error: plain }
  }
}

export async function snapshotPeelerCartoonsForReveal(params: {
  supabase: SupabaseClient
  competitionId: string
}): Promise<Map<string, string>> {
  const { supabase, competitionId } = params
  const snapshotByPeelerId = new Map<string, string>()

  const [{ data: prawnsData }, { data: peelersData }, { data: existingFiles }] =
    await Promise.all([
      supabase
        .from('prawns')
        .select('peeler_id')
        .eq('competition_id', competitionId),
      supabase
        .from('peelers')
        .select('id, cartoon_portrait_path, cartoon_status'),
      supabase.storage
        .from('reveal-media')
        .list(`${competitionId}/cartoons`),
    ])

  const competitionPeelerIds = new Set(
    (prawnsData ?? []).map((p) => p.peeler_id)
  )
  const readyCartoonByPeelerId = new Map<string, string>()
  for (const peeler of peelersData ?? []) {
    if (
      competitionPeelerIds.has(peeler.id) &&
      peeler.cartoon_status === 'ready' &&
      peeler.cartoon_portrait_path
    ) {
      readyCartoonByPeelerId.set(peeler.id, peeler.cartoon_portrait_path)
    }
  }

  // Remove any stale snapshot files for peelers who no longer have a Cartoon Portrait
  const pathsToRemove: string[] = []
  for (const file of existingFiles ?? []) {
    if (!file.name || !file.name.endsWith('.png')) continue
    const peelerId = file.name.slice(0, -4)
    if (!readyCartoonByPeelerId.has(peelerId)) {
      pathsToRemove.push(`${competitionId}/cartoons/${file.name}`)
    }
  }
  if (pathsToRemove.length > 0) {
    await supabase.storage.from('reveal-media').remove(pathsToRemove)
  }

  // Copy each ready Cartoon Portrait from peeler-portraits into reveal-media
  await Promise.all(
    Array.from(readyCartoonByPeelerId.entries()).map(
      async ([peelerId, sourcePath]) => {
        const { data: blobData, error: dlErr } = await supabase.storage
          .from('peeler-portraits')
          .download(sourcePath)
        if (dlErr || !blobData) return
        const arrBuf = await blobData.arrayBuffer()
        if (arrBuf.byteLength === 0) return
        const snapshotPath = generateRevealCartoonSnapshotPath({
          competitionId,
          peelerId,
        })
        const { error: upErr } = await supabase.storage
          .from('reveal-media')
          .upload(snapshotPath, Buffer.from(arrBuf), {
            contentType: 'image/png',
            upsert: true,
          })
        if (!upErr) {
          snapshotByPeelerId.set(peelerId, snapshotPath)
        }
      }
    )
  )

  return snapshotByPeelerId
}

// ============================================================================
// Issue #72: Location Briefing (Google Weather API + Gemini Grounding)
// ============================================================================

export async function generateLocationBriefingJob(params: {
  supabase: SupabaseClient
  revealId: string
  competitionId: string
  competitionDisplayName: string
  year: number
  modelId?: string
  /** Regenerate even when the location, name and year are unchanged since the stored briefing. */
  force?: boolean
}): Promise<{
  ok: boolean
  briefing?: string | null
  error?: string
  skipped?: boolean
}> {
  const {
    supabase,
    revealId,
    competitionId,
    competitionDisplayName,
    year,
    force = false,
  } = params
  const modelId = (params.modelId || 'gemini-3.8-flash')
    .replace(/^models\//i, '')
    .trim()

  const { data: compRow } = await supabase
    .from('competitions')
    .select('location_nickname, location_lat, location_lng')
    .eq('id', competitionId)
    .maybeSingle()

  const nickname = compRow?.location_nickname?.trim() || null
  const lat =
    typeof compRow?.location_lat === 'number' &&
    Number.isFinite(compRow.location_lat)
      ? compRow.location_lat
      : null
  const lng =
    typeof compRow?.location_lng === 'number' &&
    Number.isFinite(compRow.location_lng)
      ? compRow.location_lng
      : null

  if (!nickname && (lat === null || lng === null)) {
    await supabase
      .from('reveals')
      .update({
        briefing_status: 'none',
        briefing_error: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', revealId)
    return { ok: true, briefing: null }
  }

  if (!hasGeminiApiKey()) {
    await supabase
      .from('reveals')
      .update({
        briefing_status: 'none',
        briefing_error: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', revealId)
    return { ok: true, briefing: null }
  }

  // Grounded Gemini calls are billed, and the briefing only depends on the name, year
  // and location: skip when nothing changed since the stored briefing was written.
  const briefingFingerprint = computeLocationBriefingFingerprint({
    competitionDisplayName,
    year,
    nickname,
    lat,
    lng,
  })
  if (!force) {
    const { data: storedReveal, error: storedErr } = await supabase
      .from('reveals')
      .select('location_briefing, briefing_fingerprint')
      .eq('id', revealId)
      .maybeSingle()
    const storedBriefing = storedReveal?.location_briefing?.trim()
    if (
      !storedErr &&
      storedBriefing &&
      storedReveal?.briefing_fingerprint === briefingFingerprint
    ) {
      return { ok: true, briefing: storedBriefing, skipped: true }
    }
  }

  await supabase
    .from('reveals')
    .update({
      briefing_status: 'generating',
      briefing_error: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', revealId)

  let weatherSummary: string | null = null
  const mapsApiKey = (process.env.GOOGLE_MAPS_API_KEY ?? '').trim()
  if (mapsApiKey && lat !== null && lng !== null) {
    const urls = buildGoogleWeatherLookupUrls({
      apiKey: mapsApiKey,
      lat,
      lng,
    })
    if (urls) {
      try {
        const [curResp, histResp] = await Promise.all([
          fetch(urls.currentConditionsUrl, { cache: 'no-store' }).catch(
            () => null
          ),
          fetch(urls.hourlyHistoryUrl, { cache: 'no-store' }).catch(
            () => null
          ),
        ])
        const currentRaw =
          curResp && curResp.ok
            ? await curResp.json().catch(() => null)
            : null
        const historyRaw =
          histResp && histResp.ok
            ? await histResp.json().catch(() => null)
            : null
        weatherSummary = formatGoogleWeatherSummary({
          currentRaw,
          historyRaw,
        })
      } catch {
        // Weather API failure is non-fatal; Gemini grounding still runs or skips gracefully
      }
    }
  }

  try {
    const ai = getGeminiClient()
    const briefingPrompt = buildLocationBriefingPrompt({
      competitionDisplayName,
      year,
      locationNickname: nickname,
      lat,
      lng,
      weatherSummary,
    })

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const tools: any[] = [{ type: 'google_search' }]
    if (lat !== null && lng !== null) {
      tools.push({
        type: 'google_maps',
        latitude: lat,
        longitude: lng,
      })
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let interaction: any = null
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      interaction = await (ai.interactions as any).create({
        model: modelId,
        system_instruction: briefingPrompt.systemInstruction,
        input: [{ type: 'text', text: briefingPrompt.prompt }],
        tools,
      })
    } catch {
      // Fall back to standard text call if a tool is unsupported on the selected model
      interaction = await ai.interactions.create({
        model: modelId,
        system_instruction: briefingPrompt.systemInstruction,
        input: [{ type: 'text', text: briefingPrompt.prompt }],
      })
    }

    const startedAt = Date.now()
    while (
      interaction?.id &&
      (interaction.status === 'in_progress' ||
        interaction.status === 'queued') &&
      Date.now() - startedAt < 45_000
    ) {
      await new Promise((r) => setTimeout(r, 1500))
      interaction = await ai.interactions.get(interaction.id)
    }

    const briefingText = String(interaction?.output_text ?? '').trim()
    if (!briefingText) {
      throw new Error(
        'Gemini completed without returning Location Briefing text.'
      )
    }

    const briefingUpdate = {
      location_briefing: briefingText,
      briefing_status: 'ready',
      briefing_error: null,
      updated_at: new Date().toISOString(),
    }
    const { error: fpWriteErr } = await supabase
      .from('reveals')
      .update({ ...briefingUpdate, briefing_fingerprint: briefingFingerprint })
      .eq('id', revealId)
    if (fpWriteErr) {
      // The fingerprint column (migration 202612210022) may not exist yet: still save the text.
      await supabase.from('reveals').update(briefingUpdate).eq('id', revealId)
    }

    return { ok: true, briefing: briefingText }
  } catch (err) {
    const classified = classifyGeminiError(err)
    const plain = formatGeminiErrorPlainly(classified)
    await supabase
      .from('reveals')
      .update({
        briefing_status: 'failed',
        briefing_error: plain,
        updated_at: new Date().toISOString(),
      })
      .eq('id', revealId)
    return { ok: false, briefing: null, error: plain }
  }
}





