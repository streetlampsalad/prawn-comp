import 'server-only'
import { GoogleGenAI } from '@google/genai'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  GEMINI_MODELS,
  buildJudgeVideoSettings,
  buildJudgeGenerationConfig,
  normalizeModelId,
} from '@/lib/gemini/models'
import {
  filterAndSortJudgeCapableModels,
  parseAndValidateAiVerdict,
  sortPrawnsByLabel,
  type AiJudgeTone,
  type JudgeCapableModel,
  type RawGeminiModel,
} from '@/lib/competition/domain'
import {
  OPENING_CLIP_MAX_CARTOON_REFS,
  PEELER_CARTOON_PORTRAIT_MODEL_ID,
  REVEAL_CLIP_HEARTBEAT_INTERVAL_MS,
  REVEAL_PODIUM_CLIP_MODEL_ID,
  VERBATIM_LINE_MODEL_ID,
  buildGoogleWeatherLookupUrls,
  buildLocationBriefingPrompt,
  buildOpeningClipPrompts,
  buildPeelerCartoonPortraitPrompt,
  buildPodiumClipPrompts,
  selectPodiumClipPlaces,
  buildAdultCondensePrompt,
  buildChampionSongPrompt,
  buildRevealScriptPrompt,
  generateChampionSongStoragePath,
  planChampionSongRun,
  buildRevealTtsRequest,
  computeDeterministicHash,
  computeLocationBriefingFingerprint,
  formatGoogleWeatherSummary,
  generatePeelerCartoonStoragePath,
  generateRevealCartoonSnapshotPath,
  generateRevealClipStoragePath,
  generateRevealOpeningClipStoragePath,
  generateRevealTtsStoragePath,
  getVerbatimRevealLines,
  parseAdultCondenseResponse,
  parseRevealScriptResponse,
  resolveRevealClipResumeInteractionId,
  type PodiumClipPromptPlan,
  type RevealPlaceEntry,
  type RevealPlan,
} from '@/lib/competition/reveal'
import { removeChampionSongFiles } from '@/lib/supabase/champion-song-files'

import {
  describeClaudeError,
  getClaudeKeyState,
  listClaudeJudgeModels,
  requestClaudeVerdict,
} from '@/lib/claude/client'
import { isClaudeModel } from '@/lib/claude/models'
import { framesPerVideo, type VideoFrame } from '@/lib/claude/verdict'
import { extractVideoFrames } from '@/lib/media/video-frames'
import {
  classifyGeminiError,
  evaluateGeminiRetryPolicy,
  formatChampionSongError,
  formatGeminiErrorPlainly,
  type ClassifiedGeminiError,
  type GeminiErrorCategory,
} from './errors'
import { isPassingPollError, runInteractionWithRetry } from './interaction-retry'
import { buildJudgeContext, type JudgeContext } from './judge-context'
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
  replaceReferenceCodes,
  type DerivedReferencePrawn,
  type HistoricalYearScheme,
  type RawReferencePrawn,
  type ReferencePrawnWithImage,
  type VerdictPromptPrawn,
  type WinnerNamesByYear,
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

const LIST_MODELS_TIMEOUT_MS = 15_000

const NO_GEMINI_KEY =
  'No Gemini API key is configured. Add GEMINI_API_KEY to .env.local or Vercel Environment Variables.'

/** Whether the AI Judge can run at all, with Gemini or with Claude as its backup (ADR 0013). */
export function hasAiJudgeKey(): boolean {
  return hasGeminiApiKey() || getClaudeKeyState() === 'ready'
}

/**
 * Creates an authenticated GoogleGenAI client using the server GEMINI_API_KEY.
 * Throws a friendly error if GEMINI_API_KEY is missing.
 */
export function getGeminiClient(apiVersion?: string): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim()
  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    throw new Error(NO_GEMINI_KEY)
  }
  return new GoogleGenAI({
    vertexai: false,
    apiKey,
    ...(apiVersion ? { httpOptions: { apiVersion } } : {}),
  })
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
 * Everything the AI Judge can run on: Gemini first, then Claude as a backup (ADR 0013).
 * One provider being down never hides the other; `notices` says what is missing and why.
 */
export async function listJudgeCapableModels(): Promise<{
  ok: boolean
  models: JudgeCapableModel[]
  notices: string[]
  error?: string
}> {
  const [gemini, claude] = await Promise.all([listGeminiJudgeModels(), listClaudeModelsForPicker()])
  const models = [...gemini.models, ...claude.models]
  const problems = [gemini.error, claude.error].filter((e) => e !== undefined)
  if (models.length === 0) {
    return { ok: false, models, notices: [], error: problems.join(' ') }
  }
  return { ok: true, models, notices: problems }
}

async function listClaudeModelsForPicker(): Promise<{
  models: JudgeCapableModel[]
  error?: string
}> {
  const keyState = getClaudeKeyState()
  if (keyState === 'missing') {
    return { models: [], error: 'To have Claude as a backup, add an ANTHROPIC_API_KEY.' }
  }
  if (keyState === 'subscription') {
    return {
      models: [],
      error:
        'Claude is unavailable: ANTHROPIC_API_KEY holds a Claude subscription token, which only works in Claude Code. Use an API key from the Claude Console.',
    }
  }
  try {
    return { models: await listClaudeJudgeModels() }
  } catch (err) {
    return { models: [], error: `Claude is unavailable: ${describeClaudeError(err).message}` }
  }
}

/** Calls `models.list` live from Gemini and filters/sorts to judge-capable models (Issue #33). */
async function listGeminiJudgeModels(): Promise<{
  models: JudgeCapableModel[]
  error?: string
}> {
  if (!hasGeminiApiKey()) {
    return { models: [], error: NO_GEMINI_KEY }
  }

  // The picker waits for both providers, so a Gemini that never answers must not hide Claude.
  const signal = AbortSignal.timeout(LIST_MODELS_TIMEOUT_MS)
  try {
    const ai = getGeminiClient()
    const pager = await ai.models.list({ config: { pageSize: 100, abortSignal: signal } })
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
        models: [],
        error: 'No judge-capable multimodal Gemini models were returned for this API key.',
      }
    }
    return { models }
  } catch (err) {
    const reason = signal.aborted ? 'It did not answer in time.' : formatGeminiErrorPlainly(err)
    return {
      models: [],
      error: `Gemini is unavailable: ${reason}`,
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

/**
 * Past winners by year, so Robo-Prawn can say "Gary's winning 2025 prawn" (SPEC-v14). Names are a
 * nicety, so a failed read just leaves them out.
 */
async function loadPastWinnerNames(supabase: SupabaseClient): Promise<WinnerNamesByYear> {
  try {
    const [wins, peelers] = await Promise.all([
      supabase.from('peeler_past_wins').select('peeler_id, year'),
      supabase.from('peelers').select('id, name'),
    ])
    const names = new Map((peelers.data ?? []).map((p) => [p.id, p.name]))
    return Object.fromEntries(
      (wins.data ?? []).flatMap((win) => {
        const name = names.get(win.peeler_id)
        return name ? [[win.year, name]] : []
      })
    )
  } catch {
    return {}
  }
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

  const winnerNames = await loadPastWinnerNames(supabase)

  if (parsed.comments.length > 0) {
    const commentRows = parsed.comments.map((c) => ({
      verdict_id: verdictId,
      competition_id: competitionId,
      prawn_id: c.prawn_id,
      comment: replaceReferenceCodes(c.comment, winnerNames),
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
      overall_commentary: replaceReferenceCodes(parsed.overallCommentary, winnerNames),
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
 * Reads the submitted Judges' scorecards for an Informed Verdict. Returns null when nobody has
 * submitted, which makes the run blind. Peeler names are read only so they can be removed.
 */
async function loadJudgeContext(
  supabase: SupabaseClient,
  competitionId: string
): Promise<JudgeContext | null> {
  const [judges, prawns, criteria, scores, comments, peelers] = await Promise.all([
    supabase
      .from('judges')
      .select('id, name, submitted_at, excluded, top_pick_prawn_id')
      .eq('competition_id', competitionId)
      .order('created_at', { ascending: true }),
    supabase.from('prawns').select('id, label').eq('competition_id', competitionId),
    supabase
      .from('criteria')
      .select('id, name, weight')
      .eq('competition_id', competitionId)
      .order('sort_order', { ascending: true }),
    supabase
      .from('scores')
      .select('judge_id, prawn_id, criterion_id, value')
      .eq('competition_id', competitionId),
    supabase
      .from('prawn_comments')
      .select('judge_id, prawn_id, comment, hidden_in_reveal')
      .eq('competition_id', competitionId),
    supabase.from('peelers').select('name'),
  ])
  // Without the names we could not take them out, so any failed read stops the run.
  const failed = [judges, prawns, criteria, scores, comments, peelers].find((q) => q.error)
  if (failed?.error) {
    throw new Error(`Could not load the Judges' scorecards: ${failed.error.message}`)
  }
  return buildJudgeContext({
    judges: judges.data ?? [],
    prawns: prawns.data ?? [],
    criteria: (criteria.data ?? []).map((c) => ({ ...c, weight: Number(c.weight) })),
    scores: scores.data ?? [],
    comments: comments.data ?? [],
    peelerNames: (peelers.data ?? []).map((p) => p.name),
  })
}

type VerdictInputs = Awaited<ReturnType<typeof loadVerdictInputs>>

/** What an AI Verdict is based on, whichever provider judges. */
async function loadVerdictInputs(supabase: SupabaseClient, competitionId: string) {
  // Gather ONLY anonymous inputs: rules, criteria, and each prawn's label, captions, and media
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
  let allMedia: VerdictMediaRow[] = mediaData ?? []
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
    allMedia = plainMedia ?? []
    fileCacheEnabled = false
  }

  const sortedPrawns = sortPrawnsByLabel(prawnsData ?? [])
  const criteria = (criteriaData ?? []).map((c) => ({ ...c, weight: Number(c.weight) }))

  if (sortedPrawns.length === 0 || criteria.length === 0) {
    throw new Error(
      'Competition must have at least one Prawn and one Criterion before running the AI Judge.'
    )
  }

  const prawnLabels = sortedPrawns
    .map((p) => (p.label ?? '').trim().toUpperCase())
    .filter(Boolean)
  const criteriaIds = criteria.map((c) => c.id)

  return {
    rules: compData.rules as string,
    criteria,
    criteriaIds,
    prawnLabels,
    fileCacheEnabled,
    prawns: sortedPrawns.map((prawn) => ({
      label: (prawn.label ?? '?').trim().toUpperCase(),
      media: allMedia.filter((m) => m.prawn_id === prawn.id),
    })),
  }
}

const isVideoMedia = (media: VerdictMediaRow) =>
  media.kind === 'video' || media.mime_type.startsWith('video/')

async function downloadPrawnMedia(
  supabase: SupabaseClient,
  media: VerdictMediaRow,
  label: string
): Promise<Blob> {
  const { data, error } = await supabase.storage.from('prawn-media').download(media.storage_path)
  if (error || !data) {
    throw new Error(`Could not read media for Prawn ${label}: ${error?.message ?? 'missing file'}`)
  }
  return data
}

/** The one prompt both providers judge from, so a backup verdict follows the same rules. */
async function buildPromptForVerdict(params: {
  supabase: SupabaseClient
  inputs: VerdictInputs
  prawns: VerdictPromptPrawn[]
  tone: AiJudgeTone
  judgeContextText: string | null
}) {
  const [referencePrawns, winnerNames] = await Promise.all([
    fetchReferencePrawnsWithInlineImages({ supabase: params.supabase }),
    loadPastWinnerNames(params.supabase),
  ])
  return buildVerdictPrompt({
    rules: params.inputs.rules,
    criteria: params.inputs.criteria,
    prawns: params.prawns,
    judgingGuide: JUDGING_GUIDE,
    referencePrawns,
    winnerNames,
    tone: params.tone,
    judgeContextText: params.judgeContextText,
  })
}

interface VerdictJobParams {
  supabase: SupabaseClient
  verdictId: string
  competitionId: string
  modelId: string
  tone: AiJudgeTone
  judgeContextText: string | null
}

/**
 * Judges an already-created `running` verdict row and saves the result, with whichever provider
 * the model belongs to. `tone` and `judgeContextText` come from `startVerdict`, so the run
 * matches what its row says.
 */
export async function runVerdictGenerationJob(params: VerdictJobParams): Promise<void> {
  return isClaudeModel(params.modelId) ? runClaudeVerdictJob(params) : runGeminiVerdictJob(params)
}

/** The Host pages stop after 300 s, so give up in time to record why. */
const CLAUDE_VERDICT_BUDGET_MS = 270_000

/** Unlike Gemini, Claude has no background mode: the whole verdict happens in this one run. */
async function runClaudeVerdictJob(params: VerdictJobParams): Promise<void> {
  const { supabase, verdictId, competitionId, modelId, tone, judgeContextText } = params
  const signal = AbortSignal.timeout(CLAUDE_VERDICT_BUDGET_MS)
  try {
    const inputs = await loadVerdictInputs(supabase, competitionId)
    const frameCount = framesPerVideo(
      inputs.prawns.flatMap((prawn) => prawn.media).filter(isVideoMedia).length
    )
    const framesByVideo = new Map<string, VideoFrame[]>()
    const prawns: VerdictPromptPrawn[] = []
    for (const { label, media } of inputs.prawns) {
      const prepared: VerdictPromptPrawn['media'][number][] = []
      for (const item of media) {
        const bytes = new Uint8Array(
          await (await downloadPrawnMedia(supabase, item, label)).arrayBuffer()
        )
        if (isVideoMedia(item)) {
          try {
            framesByVideo.set(item.id, await extractVideoFrames(bytes, frameCount, signal))
          } catch (err) {
            if (signal.aborted) throw err
            throw new Error(
              `Could not turn the video for Prawn ${label} into pictures for Claude. Pick a Gemini model.`,
              { cause: err }
            )
          }
        }
        prepared.push({
          caption: item.caption,
          part: isVideoMedia(item)
            ? { type: 'video', uri: item.id, mime_type: item.mime_type }
            : {
                type: 'image',
                data: Buffer.from(bytes).toString('base64'),
                mime_type: item.mime_type,
              },
        })
      }
      prawns.push({ label, media: prepared })
    }

    const { systemInstruction, inputParts } = await buildPromptForVerdict({
      supabase,
      inputs,
      prawns,
      tone,
      judgeContextText,
    })
    const answer = await requestClaudeVerdict({
      modelId,
      systemInstruction,
      inputParts,
      framesByVideo,
      prawnLabels: inputs.prawnLabels,
      criteriaIds: inputs.criteriaIds,
      tone,
      signal,
    })
    await finalizeVerdictFromOutput({ supabase, verdictId, competitionId, ...answer })
  } catch (err) {
    console.error('Claude AI Verdict failed', err)
    const { message, rawCode, rawStatus, rawMessage } = describeClaudeError(err)
    await supabase
      .from('ai_verdicts')
      .update({
        status: 'failed',
        finished_at: new Date().toISOString(),
        error_message: message,
        raw_error_code: rawCode,
        raw_error_status: rawStatus,
        raw_error_message: rawMessage,
      })
      .eq('id', verdictId)
  }
}

/**
 * Uploads the media to Gemini and runs the interaction. Uploads are reused across runs for up
 * to 46h when the cache columns exist (see file-cache.ts).
 */
async function runGeminiVerdictJob(params: VerdictJobParams): Promise<void> {
  const { supabase, verdictId, competitionId, modelId, tone, judgeContextText } = params
  const uploadedFileNames: string[] = []
  const ai = getGeminiClient()

  try {
    const inputs = await loadVerdictInputs(supabase, competitionId)
    const { fileCacheEnabled } = inputs

    // Upload each Prawn's media via the Gemini Files API with anonymised display names
    const preparedPrawns: VerdictPromptPrawn[] = []

    for (const { label, media: prawnMediaItems } of inputs.prawns) {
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
          const uploaded = await ai.files.upload({
            file: await downloadPrawnMedia(supabase, media, label),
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
          isVideoMedia(media)
            ? ({
                type: 'video' as const,
                uri: fileUri,
                mime_type: media.mime_type,
                ...buildJudgeVideoSettings(modelId),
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

    const { systemInstruction, inputParts } = await buildPromptForVerdict({
      supabase,
      inputs,
      prawns: preparedPrawns,
      tone,
      judgeContextText,
    })

    const schema = buildVerdictResponseSchema(inputs.prawnLabels, inputs.criteriaIds, tone)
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
      generation_config: buildJudgeGenerationConfig(modelId),
      // Returns an id straight away, so refreshVerdict() can pick the run up again if a
      // slow model outlasts this function (ADR 0011).
      background: true,
    }

    // Retry loop (Issues #45, #47): reuses uploaded inputParts without re-uploading media
    const outcome = await runInteractionWithRetry({
      startedAt: runStartedAt,
      budgetMs: retryBudgetCutoffMs,
      pollIntervalMs: 2000,
      startAttempt: async (attempt) => {
        await supabase
          .from('ai_verdicts')
          .update({ attempt_count: attempt })
          .eq('id', verdictId)
        const created = await ai.interactions.create(baseInteractionRequest)
        if (created.id) {
          await supabase
            .from('ai_verdicts')
            .update({ gemini_interaction_id: created.id, attempt_count: attempt })
            .eq('id', verdictId)
        }
        return created
      },
      poll: (interactionId) => ai.interactions.get(interactionId),
      keepPollingOnPassingError: true,
      onRetry: async () => {
        await supabase
          .from('ai_verdicts')
          .update({ gemini_interaction_id: null })
          .eq('id', verdictId)
      },
    })

    if (outcome.kind === 'completed') {
      const { interaction } = outcome
      await finalizeVerdictFromOutput({
        supabase,
        verdictId,
        competitionId,
        outputText: interaction.output_text ?? '',
        tokensUsed: interaction.usage?.total_tokens ?? null,
      })
      for (const name of uploadedFileNames) {
        await ai.files.delete({ name }).catch(() => undefined)
      }
      return
    }

    if (outcome.kind === 'failed') {
      const { interaction, classified } = outcome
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
  /** Show it the submitted Judges' scores and comments. With none submitted it judges blind. */
  includeJudges: boolean
}): Promise<
  | { ok: true; verdictId: string; tone: AiJudgeTone; judgeContextText: string | null }
  | { ok: false; error: string }
> {
  const { supabase, competitionId } = params
  const modelId = normalizeModelId(params.modelId)

  if (!modelId) {
    return { ok: false, error: 'Please choose a model.' }
  }

  if (isClaudeModel(modelId)) {
    if (getClaudeKeyState() !== 'ready') {
      return {
        ok: false,
        error:
          'No Claude API key is configured. Add ANTHROPIC_API_KEY to .env.local or Vercel Environment Variables, or pick a Gemini model.',
      }
    }
  } else if (!hasGeminiApiKey()) {
    return { ok: false, error: NO_GEMINI_KEY }
  }

  // Taken before the scorecards are read, so a Judge who submits meanwhile counts as later.
  const startedAt = new Date().toISOString()
  let judgeContext: JudgeContext | null = null
  if (params.includeJudges) {
    try {
      judgeContext = await loadJudgeContext(supabase, competitionId)
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  }

  // Save last-used model and ensure AI Judge is enabled
  const { data: comp, error: compErr } = await supabase
    .from('competitions')
    .update({ ai_judge_enabled: true, ai_last_model_id: modelId })
    .eq('id', competitionId)
    .select('ai_judge_tone')
    .single()
  if (compErr || !comp) {
    return { ok: false, error: compErr?.message ?? 'Competition not found.' }
  }
  const tone = comp.ai_judge_tone

  const { data: inserted, error: insertErr } = await supabase
    .from('ai_verdicts')
    .insert({
      competition_id: competitionId,
      model_id: modelId,
      status: 'running',
      started_at: startedAt,
      tone,
      judges_seen_count: judgeContext?.judgeCount ?? 0,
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

  return {
    ok: true,
    verdictId: inserted.id,
    tone,
    judgeContextText: judgeContext?.text ?? null,
  }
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
    // A Claude verdict never gets an interaction id, so allow it the page's full 300 s.
    const isClaude = isClaudeModel(verdict.model_id)
    if (ageMs > (isClaude ? 5.5 : 4) * 60 * 1000) {
      const timeoutMsg = isClaude
        ? 'Claude did not finish this AI Verdict in time. Please click Retry or pick another model.'
        : 'AI Verdict timed out while uploading media or waiting for Gemini. Please click Retry or pick another model.'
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

  // A background interaction has no deadline of its own. Without one here, a stuck run
  // would block every later verdict for this Competition.
  const isOverdue =
    Date.now() - new Date(verdict.started_at).getTime() > 20 * 60 * 1000

  try {
    const ai = getGeminiClient()
    let interaction
    try {
      interaction = await ai.interactions.get(verdict.gemini_interaction_id)
    } catch (pollErr) {
      // Gemini is still working even when one check on it fails, so look again next time.
      if (!isOverdue && isPassingPollError(pollErr)) {
        return { ok: true, status: 'running' }
      }
      throw pollErr
    }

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

    if (isOverdue) {
      const timeoutMsg =
        'Gemini did not finish this AI Verdict within 20 minutes. Please click Retry or pick another model.'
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
  const modelId = normalizeModelId(
    params.modelId || GEMINI_MODELS.revealScript
  )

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

    const beatMetaByKey = new Map(plan.flatBeats.map((b) => [b.beatKey, b]))
    const saveLines = async (lines: Map<string, string>, writtenBy: string) => {
      const { data: existingRows } = await supabase
        .from('reveal_lines')
        .select('beat_key, edited_by_host')
        .eq('reveal_id', revealId)
      const editedKeys = new Set(
        (existingRows ?? []).filter((row) => row.edited_by_host).map((row) => row.beat_key)
      )
      const rows = [...lines]
        .filter(([beatKey]) => overwriteHostEdited || !editedKeys.has(beatKey))
        .map(([beatKey, text]) => ({
          reveal_id: revealId,
          competition_id: competitionId,
          beat_key: beatKey,
          text,
          edited_by_host: false,
          source_fingerprint: beatMetaByKey.get(beatKey)?.sourceFingerprint ?? '',
          model_id: writtenBy,
          audio_status: 'pending' as const,
          audio_error: null,
          updated_at: new Date().toISOString(),
        }))
      if (rows.length > 0) {
        await supabase
          .from('reveal_lines')
          .upsert(rows, { onConflict: 'reveal_id,beat_key' })
      }
    }

    const runStartedAt = Date.now()
    const retryBudgetCutoffMs = 2.5 * 60 * 1000

    // Adult Robo-Prawn lines skip the script writer. His long comments are shortened on their own.
    const verbatimLines = getVerbatimRevealLines(plan, onlyBeatKeys)
    const condense = buildAdultCondensePrompt({ plan, onlyBeatKeys })
    if (condense) {
      try {
        const outcome = await runInteractionWithRetry({
          startedAt: runStartedAt,
          budgetMs: retryBudgetCutoffMs,
          pollIntervalMs: 1500,
          startAttempt: () =>
            ai.interactions.create({
              model: modelId,
              system_instruction: condense.systemInstruction,
              input: condense.inputText,
              response_format: {
                type: 'text',
                mime_type: 'application/json',
                schema: condense.responseSchema,
              },
            }),
          poll: (interactionId) => ai.interactions.get(interactionId),
        })
        if (outcome.kind === 'completed') {
          const shortened = parseAdultCondenseResponse({
            rawJson: outcome.interaction.output_text ?? '',
            beatKeys: condense.beatKeys,
          })
          for (const [beatKey, line] of shortened) verbatimLines.set(beatKey, line)
        }
      } catch {
        // His first sentence is already in verbatimLines.
      }
    }
    if (verbatimLines.size > 0) await saveLines(verbatimLines, VERBATIM_LINE_MODEL_ID)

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

    const scriptOutcome = await runInteractionWithRetry({
      startedAt: runStartedAt,
      budgetMs: retryBudgetCutoffMs,
      pollIntervalMs: 1500,
      startAttempt: () =>
        ai.interactions.create({
          model: modelId,
          system_instruction: prompt.systemInstruction,
          input: inputParts,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: prompt.responseSchema,
          },
        }),
      poll: (interactionId) => ai.interactions.get(interactionId),
    })
    if (scriptOutcome.kind !== 'completed') {
      throw new Error(formatGeminiErrorPlainly(scriptOutcome.interaction))
    }
    outputText = scriptOutcome.interaction.output_text ?? ''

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

    await saveLines(parsed.linesByBeatKey, modelId)

    await supabase
      .from('reveals')
      .update({
        status: 'ready',
        error_message: null,
        updated_at: new Date().toISOString(),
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
    const ttsAudioOf = (interaction: unknown) =>
      (interaction as { output_audio?: { data?: string } | null }).output_audio
        ?.data
    const ttsOutcome = await runInteractionWithRetry({
      startedAt: runStartedAt,
      budgetMs: retryBudgetCutoffMs,
      pollIntervalMs: 1000,
      // A completed interaction without audio is a failure, as before.
      isCompleted: (interaction) =>
        interaction.status === 'completed' && Boolean(ttsAudioOf(interaction)),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      startAttempt: () => ai.interactions.create(ttsReq as any),
      poll: (interactionId) => ai.interactions.get(interactionId),
    })
    if (ttsOutcome.kind !== 'completed') {
      throw new Error(formatGeminiErrorPlainly(ttsOutcome.interaction))
    }
    base64Audio = ttsAudioOf(ttsOutcome.interaction) ?? ''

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

/**
 * Makes the Champion's Song with Lyria and saves it (SPEC-v16). Never throws: a failure is
 * recorded on the Reveal for the Host to see.
 */
export async function generateChampionSongJob(params: {
  supabase: SupabaseClient
  revealId: string
  competitionId: string
  plan: RevealPlan
  /** Lyrics the Host typed. */
  lyrics?: string
}): Promise<{ ok: boolean; error?: string }> {
  const { supabase, revealId, competitionId, plan } = params
  if (!hasGeminiApiKey()) {
    return { ok: false, error: 'No Gemini API key is configured on the server.' }
  }

  const update = (values: Record<string, unknown>) =>
    supabase
      .from('reveals')
      .update({ ...values, updated_at: new Date().toISOString() })
      .eq('id', revealId)

  const { data: reveal } = await supabase
    .from('reveals')
    .select('song_status, song_source, song_path, song_lyrics, song_fingerprint')
    .eq('id', revealId)
    .maybeSingle()
  if (!reveal) return { ok: false, error: 'Create the Reveal first.' }

  const run = planChampionSongRun({
    plan,
    reveal: reveal as Parameters<typeof planChampionSongRun>[0]['reveal'],
    lyrics: params.lyrics,
  })
  if (!run) return { ok: false, error: 'There is no champion to sing about yet.' }

  // An upload, a removal or a newer request made while Lyria is working wins over this one.
  const runId = crypto.randomUUID()
  const finish = (values: Record<string, unknown>) =>
    update(values).eq('song_status', 'generating').eq('song_run_id', runId).select('id')

  const fail = async (err: unknown) => {
    const plain = formatChampionSongError(err)
    await finish({ song_status: 'failed', song_error: plain })
    return { ok: false, error: plain }
  }

  await update({
    song_status: 'generating',
    song_error: null,
    song_lyrics: run.lyrics,
    song_fingerprint: run.fingerprint,
    song_run_id: runId,
    ...(run.dropCurrentSong ? { song_path: null, song_source: null } : {}),
  })

  try {
    const ai = getGeminiClient('v1beta')
    const audioOf = (interaction: unknown) =>
      (interaction as { output_audio?: { data?: string } | null }).output_audio?.data
    const outcome = await runInteractionWithRetry({
      budgetMs: 2 * 60 * 1000,
      pollIntervalMs: 2000,
      isCompleted: (interaction) =>
        interaction.status === 'completed' && Boolean(audioOf(interaction)),
      startAttempt: () =>
        ai.interactions.create({
          model: GEMINI_MODELS.championSong,
          input: buildChampionSongPrompt(run.lyrics),
        }),
      poll: (interactionId) => ai.interactions.get(interactionId),
    })
    // The interaction itself, so the message can say what was wrong with the song.
    if (outcome.kind !== 'completed') return await fail(outcome.interaction)

    const path = generateChampionSongStoragePath({
      competitionId,
      name: `ai-${Date.now()}`,
      extension: 'mp3',
    })
    const { error: uploadErr } = await supabase.storage
      .from('reveal-media')
      .upload(path, Buffer.from(audioOf(outcome.interaction) ?? '', 'base64'), {
        contentType: 'audio/mpeg',
        upsert: true,
      })
    if (uploadErr) throw new Error(uploadErr.message)

    const { data: saved, error: saveErr } = await finish({
      song_status: 'ready',
      song_source: 'ai',
      song_path: path,
      song_error: null,
    })
    if (saveErr) throw new Error(saveErr.message)
    if (!saved?.length) {
      await supabase.storage.from('reveal-media').remove([path])
      return { ok: false, error: 'The song changed while this one was being made, so it was dropped.' }
    }
    await removeChampionSongFiles(supabase, competitionId, path)
    return { ok: true }
  } catch (err) {
    // A blocked request is not retried: the same words would be blocked again.
    return await fail(err)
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
// Issue #61: Reveal clips (Gemini Omni 1.1 Flash): one single-turn generation each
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

type RevealClipJobTarget =
  | { kind: 'opening'; plan: RevealPlan }
  | {
      kind: 'podium'
      competitionYear: number
      placeEntry: RevealPlaceEntry
    }

type ClipImagePart = { type: 'image'; data: string; mime_type: string }

async function downloadClipImagePart(params: {
  supabase: SupabaseClient
  bucket: 'prawn-media' | 'reveal-media'
  path: string
  mimeType: string
}): Promise<ClipImagePart | null> {
  const { data: blobData, error: dlErr } = await params.supabase.storage
    .from(params.bucket)
    .download(params.path)
  if (dlErr || !blobData) return null
  const arrBuf = await blobData.arrayBuffer()
  if (arrBuf.byteLength === 0) return null
  return {
    type: 'image',
    data: Buffer.from(arrBuf).toString('base64'),
    mime_type: params.mimeType,
  }
}

/**
 * Generates one Reveal clip (the Opening Clip or the 1st-place Podium Clip) as a single
 * 10 s Gemini interaction. There is no chaining: the interaction is created once, polled
 * within the time budget, and, if the budget runs out first, resumed later by polling the
 * stored `gemini_interaction_id`.
 */
export async function generateRevealClipJob(params: {
  supabase: SupabaseClient
  revealId: string
  competitionId: string
  clip: RevealClipJobTarget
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
    clip,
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

  const isOpening = clip.kind === 'opening'
  const place = isOpening ? 0 : clip.placeEntry.place
  const clipLabel = isOpening
    ? 'the Opening Clip'
    : `${clip.placeEntry.ordinalPlace} place`

  // Opening Clip inputs: the line-up of Cartoon Portrait snapshots, the venue nickname
  // and the Location Briefing.
  let openingContext: {
    nickname: string | null
    briefing: string | null
    cartoonPaths: string[]
  } | null = null
  let promptPlan: PodiumClipPromptPlan
  let sourceFp: string

  if (clip.kind === 'opening') {
    const [{ data: compRow }, { data: revealRow }, { data: cartoonFiles }] =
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
        supabase.storage.from('reveal-media').list(`${competitionId}/cartoons`),
      ])
    const cartoonPaths = (cartoonFiles ?? [])
      .filter((f) => Boolean(f.name && f.name.endsWith('.png')))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((f) => `${competitionId}/cartoons/${f.name}`)
    openingContext = {
      nickname: compRow?.location_nickname ?? null,
      briefing: revealRow?.location_briefing ?? null,
      cartoonPaths,
    }
    const includeLineup =
      cartoonPaths.length >= 1 &&
      cartoonPaths.length <= OPENING_CLIP_MAX_CARTOON_REFS
    promptPlan = buildOpeningClipPrompts({
      competitionDisplayName: clip.plan.competitionDisplayName,
      year: clip.plan.competitionYear,
      locationNickname: openingContext.nickname,
      locationBriefing: openingContext.briefing,
      cartoonCount: includeLineup ? cartoonPaths.length : 0,
    })
    sourceFp = computeDeterministicHash({
      kind: 'opening',
      competitionId,
      year: clip.plan.competitionYear,
      displayName: clip.plan.competitionDisplayName,
    })
  } else {
    promptPlan = buildPodiumClipPrompts(clip.placeEntry, clip.competitionYear)
    sourceFp = clip.placeEntry.clipSourceFingerprint ?? ''
  }

  const { data: existingRow } = await supabase
    .from('reveal_clips')
    .select(
      'status, storage_path, gemini_interaction_id, last_completed_interaction_id, source_fingerprint'
    )
    .eq('reveal_id', revealId)
    .eq('place', place)
    .maybeSingle()

  if (
    resumeExisting &&
    existingRow?.status === 'ready' &&
    existingRow.storage_path
  ) {
    return { ok: true, status: 'ready', storagePath: existingRow.storage_path }
  }

  let interactionId = resolveRevealClipResumeInteractionId({
    resumeExisting,
    existingRow,
    sourceFingerprint: sourceFp,
  })

  await supabase.from('reveal_clips').upsert(
    {
      reveal_id: revealId,
      competition_id: competitionId,
      kind: isOpening ? 'opening' : 'podium',
      place,
      prawn_id: clip.kind === 'podium' ? clip.placeEntry.prawnId : null,
      target_seconds: promptPlan.targetSeconds,
      status: 'generating',
      model_id: promptPlan.model,
      gemini_interaction_id: interactionId,
      error_message: null,
      raw_error_code: null,
      raw_error_status: null,
      raw_error_message: null,
      source_fingerprint: sourceFp,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'reveal_id,place' }
  )

  const patchClipRow = (patch: Record<string, unknown>) =>
    supabase
      .from('reveal_clips')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('reveal_id', revealId)
      .eq('place', place)

  /** Builds the Gemini input parts (reference images + prompt text) for a fresh interaction. */
  const buildCreateInput = async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const inputParts: any[] = []
    let promptText = promptPlan.turns[0]?.prompt ?? ''

    if (clip.kind === 'opening' && openingContext) {
      const lineupParts: ClipImagePart[] = []
      if (
        openingContext.cartoonPaths.length >= 1 &&
        openingContext.cartoonPaths.length <= OPENING_CLIP_MAX_CARTOON_REFS
      ) {
        for (const path of openingContext.cartoonPaths) {
          const part = await downloadClipImagePart({
            supabase,
            bucket: 'reveal-media',
            path,
            mimeType: 'image/png',
          })
          if (part) lineupParts.push(part)
        }
      }
      inputParts.push(...lineupParts)
      if (lineupParts.length !== openingContext.cartoonPaths.length) {
        // Some portraits could not be loaded: re-word the prompt for what we actually have.
        promptText =
          buildOpeningClipPrompts({
            competitionDisplayName: clip.plan.competitionDisplayName,
            year: clip.plan.competitionYear,
            locationNickname: openingContext.nickname,
            locationBriefing: openingContext.briefing,
            cartoonCount: lineupParts.length,
          }).turns[0]?.prompt ?? promptText
      }
    } else if (clip.kind === 'podium') {
      const { placeEntry, competitionYear } = clip
      const photoItem =
        placeEntry.media.find((m) => m.kind === 'photo') ??
        placeEntry.media[0] ??
        null
      const cartoonPath = placeEntry.peelerCartoonStoragePath?.trim()
      const [imgPart, cartoonPart] = await Promise.all([
        photoItem && photoItem.kind === 'photo'
          ? downloadClipImagePart({
              supabase,
              bucket: 'prawn-media',
              path: photoItem.storage_path,
              mimeType: photoItem.mime_type || 'image/jpeg',
            })
          : Promise.resolve(null),
        cartoonPath
          ? downloadClipImagePart({
              supabase,
              bucket: 'reveal-media',
              path: cartoonPath,
              mimeType: 'image/png',
            })
          : Promise.resolve(null),
      ])
      // Describe exactly the reference images that loaded (prawn photo first, then the
      // cartoon Peeler); the prompt names them by position, not by control tag.
      if (imgPart) inputParts.push(imgPart)
      if (cartoonPart) inputParts.push(cartoonPart)
      if (!imgPart || !cartoonPart) {
        promptText =
          buildPodiumClipPrompts(placeEntry, competitionYear, {
            hasCartoonPortrait: Boolean(cartoonPart),
            hasPrawnPhoto: Boolean(imgPart),
          }).turns[0]?.prompt ?? promptText
      }
    }

    inputParts.push({ type: 'text', text: promptText })
    return inputParts
  }

  const ai = getGeminiClient()
  const runStartedAt = Date.now()
  const clipHeartbeat = createClipHeartbeat({ supabase, revealId, place })
  const turn = promptPlan.turns[0]

  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let finalInteraction: any = null

    const clipOutcome = await runInteractionWithRetry({
      startedAt: runStartedAt,
      budgetMs: timeBudgetMs,
      pollIntervalMs: 2500,
      startAttempt: async (attempt) => {
        await patchClipRow({ attempt_count: attempt })
        if (interactionId && attempt === 1) {
          return ai.interactions.get(interactionId)
        }
        // A failed or unusable interaction cannot be resumed: a retry creates a new one.
        const created = await ai.interactions.create({
          model: promptPlan.model,
          input: await buildCreateInput(),
          response_format: {
            type: 'video',
            aspect_ratio: promptPlan.aspectRatio,
            resolution: promptPlan.resolution,
            duration: `${turn.durationSeconds}s`,
          },
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any)
        if (created.id) {
          interactionId = created.id
          await patchClipRow({ gemini_interaction_id: created.id })
        }
        return created
      },
      poll: (pollId) => ai.interactions.get(pollId),
      onPoll: () => clipHeartbeat(),
      onRetry: () => {
        interactionId = null
      },
    })

    if (clipOutcome.kind === 'running') {
      // Time budget exhausted while Gemini is still working: yield; the stored
      // gemini_interaction_id lets the next invocation pick it up.
      return { ok: true, status: 'generating' }
    }
    if (clipOutcome.kind === 'failed') {
      throw clipOutcome.interaction
    }
    finalInteraction = clipOutcome.interaction
    await patchClipRow({
      completed_turns: 1,
      last_completed_interaction_id: finalInteraction.id ?? null,
      gemini_interaction_id: finalInteraction.id ?? null,
    })

    const videoBuffer = await extractVideoBufferFromInteraction({
      interaction: finalInteraction,
    })
    if (!videoBuffer || videoBuffer.byteLength === 0) {
      throw new Error(
        `Gemini Omni Flash completed without returning video bytes for ${clipLabel}.`
      )
    }

    const storagePath =
      clip.kind === 'opening'
        ? generateRevealOpeningClipStoragePath({
            competitionId,
            sourceFingerprint: sourceFp,
          })
        : generateRevealClipStoragePath({
            competitionId,
            place,
            sourceFingerprint: sourceFp || 'default',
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

    await patchClipRow({
      status: 'ready',
      model_id: REVEAL_PODIUM_CLIP_MODEL_ID,
      storage_path: storagePath,
      error_message: null,
      raw_error_code: null,
      raw_error_status: null,
      raw_error_message: null,
    })

    return { ok: true, status: 'ready', storagePath }
  } catch (err) {
    const classified = classifyGeminiError(err)
    const plain = formatGeminiErrorPlainly(classified)
    await patchClipRow({
      status: 'failed',
      error_message: plain,
      raw_error_code: classified.rawCode,
      raw_error_status: classified.rawStatus,
      raw_error_message: classified.rawMessage,
    })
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

  const placesToGenerate = selectPodiumClipPlaces(podiumSeg.places).filter((p) => {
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
      generateRevealClipJob({
        supabase,
        revealId,
        competitionId,
        clip: {
          kind: 'podium',
          competitionYear: plan.competitionYear,
          placeEntry,
        },
        resumeExisting,
      })
    ),
    ...(generateOpening
      ? [
          generateRevealClipJob({
            supabase,
            revealId,
            competitionId,
            clip: { kind: 'opening', plan },
            resumeExisting,
          }),
        ]
      : []),
  ])

  return { ok: true }
}

// ============================================================================
// Issue #69: Peeler Cartoon Portrait Generation (Gemini Nano Banana)
// ============================================================================

export function extractImageBufferFromInteraction(params: {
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
      response_format: {
        type: 'image',
        // Stored as cartoon.png, so ask for PNG: the model may otherwise answer with JPEG.
        mime_type: 'image/png',
        aspect_ratio: promptConfig.aspectRatio,
        image_size: '1K',
      },
    })

    const extracted = extractImageBufferFromInteraction({ interaction })
    if (!extracted || extracted.buffer.byteLength === 0) {
      throw new Error(
        'Gemini completed without returning a Cartoon Portrait image.'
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
  const modelId = normalizeModelId(
    params.modelId || GEMINI_MODELS.locationBriefing
  )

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

    // One attempt (no retry policy): a tool the model rejects falls back to a plain call.
    const briefingOutcome = await runInteractionWithRetry({
      budgetMs: 45_000,
      pollIntervalMs: 1500,
      maxAttempts: 1,
      startAttempt: async () => {
        try {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          return await (ai.interactions as any).create({
            model: modelId,
            system_instruction: briefingPrompt.systemInstruction,
            input: [{ type: 'text', text: briefingPrompt.prompt }],
            tools,
          })
        } catch {
          // Fall back to standard text call if a tool is unsupported on the selected model
          return await ai.interactions.create({
            model: modelId,
            system_instruction: briefingPrompt.systemInstruction,
            input: [{ type: 'text', text: briefingPrompt.prompt }],
          })
        }
      },
      poll: (interactionId) => ai.interactions.get(interactionId),
    })
    const interaction = briefingOutcome.interaction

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





