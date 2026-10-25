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
  classifyGeminiError,
  evaluateGeminiRetryPolicy,
  formatGeminiErrorPlainly,
  type ClassifiedGeminiError,
  type GeminiErrorCategory,
} from './errors'

export {
  classifyGeminiError,
  evaluateGeminiRetryPolicy,
  formatGeminiErrorPlainly,
  type ClassifiedGeminiError,
  type GeminiErrorCategory,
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

const ROBO_PRAWN_SYSTEM_INSTRUCTION = `You are "Judge Robo-Prawn 🤖", the official blind AI Judge for a family Prawn Peeling Competition!
Your persona is cheeky, warm, enthusiastic, and ALWAYS kind (children and grandparents will read your comments out loud).
You judge strictly BLIND: you only see each Prawn's letter Label (e.g. Prawn A, Prawn B), its photos/videos, the Competition Rules, and the Criteria.
Rules you MUST follow:
1. Give a whole-number score from 1 to 10 (integer) for EVERY Criterion for EVERY Prawn.
2. Write a fun, kind 1-to-2 sentence comment for each Prawn describing what you see in its photos/videos.
3. Calculate each Prawn's weighted Judge Total (sum of score * criterion weight). Your top_pick_label MUST be the Prawn Label with the highest weighted Judge Total (or one of the tied-highest Prawns if there is a tie for first place).
4. Write a short, cheeky, family-friendly overall_commentary of about 3 sentences suitable for the Host to read out loud to the family.`

function buildVerdictResponseSchema(
  prawnLabels: string[],
  criteriaIds: string[]
): Record<string, unknown> {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['prawns', 'top_pick_label', 'overall_commentary'],
    properties: {
      prawns: {
        type: 'array',
        description: 'Scores and comment for every Prawn in the Competition.',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['label', 'scores', 'comment'],
          properties: {
            label: {
              type: 'string',
              enum: prawnLabels,
              description: 'Single-letter Prawn Label (e.g. A, B, C).',
            },
            scores: {
              type: 'array',
              description: '1-10 integer score for every Criterion.',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['criterion_id', 'value'],
                properties: {
                  criterion_id: {
                    type: 'string',
                    enum: criteriaIds,
                  },
                  value: {
                    type: 'integer',
                    minimum: 1,
                    maximum: 10,
                  },
                },
              },
            },
            comment: {
              type: 'string',
              description:
                'Short, cheeky, kind 1-to-2 sentence comment for this Prawn.',
            },
          },
        },
      },
      top_pick_label: {
        type: 'string',
        enum: prawnLabels,
        description:
          'The Prawn Label with the highest weighted AI Judge Total (or your favourite among the tied-highest Prawns).',
      },
      overall_commentary: {
        type: 'string',
        description:
          'A short, cheeky, family-friendly overall verdict of about 3 sentences to read out to the family.',
      },
    },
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

/**
 * Executes the blind media upload and Gemini interaction for an already-created `running` verdict row.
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
      { data: mediaData },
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
        .select('id, prawn_id, storage_path, kind, mime_type, caption, sort_order')
        .eq('competition_id', competitionId)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true }),
    ])

    if (!compData) {
      throw new Error('Competition not found.')
    }

    const sortedPrawns = sortPrawnsByLabel(prawnsData ?? [])
    const criteria = criteriaData ?? []
    const allMedia = mediaData ?? []

    if (sortedPrawns.length === 0 || criteria.length === 0) {
      throw new Error(
        'Competition must have at least one Prawn and one Criterion before running the AI Judge.'
      )
    }

    const prawnLabels = sortedPrawns
      .map((p) => (p.label ?? '').trim().toUpperCase())
      .filter(Boolean)
    const criteriaIds = criteria.map((c) => c.id)

    // Build multimodal input content for the Interactions API
    type InputPart =
      | { type: 'text'; text: string }
      | { type: 'image'; uri: string; mime_type: string }
      | { type: 'video'; uri: string; mime_type: string }

    const inputParts: InputPart[] = []

    const criteriaDescriptionLines = criteria
      .map(
        (c, idx) =>
          `${idx + 1}. criterion_id="${c.id}" | Name: "${c.name}" | Weight: ×${c.weight} | Description: ${c.description || 'Score 1 to 10'}`
      )
      .join('\n')

    inputParts.push({
      type: 'text',
      text: `COMPETITION RULES:\n${compData.rules}\n\nJUDGING CRITERIA (score every Prawn 1–10 whole numbers on each Criterion using its exact criterion_id):\n${criteriaDescriptionLines}\n\nPRAWNS TO JUDGE BLIND (${prawnLabels.join(', ')}):`,
    })

    // Upload each Prawn's media via the Gemini Files API with anonymised display names
    for (const prawn of sortedPrawns) {
      const label = (prawn.label ?? '?').trim().toUpperCase()
      const prawnMediaItems = allMedia.filter((m) => m.prawn_id === prawn.id)

      inputParts.push({
        type: 'text',
        text: `\n--- PRAWN ${label} ---`,
      })

      for (const [mIdx, media] of prawnMediaItems.entries()) {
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

        if (uploaded.name) {
          uploadedFileNames.push(uploaded.name)
        }

        // If video, wait until Gemini Files API marks it ACTIVE
        let fileUri = uploaded.uri ?? ''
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

        if (media.caption?.trim()) {
          inputParts.push({
            type: 'text',
            text: `Prawn ${label} media #${mIdx + 1} caption: "${media.caption.trim()}"`,
          })
        }

        if (media.kind === 'video' || media.mime_type.startsWith('video/')) {
          inputParts.push({
            type: 'video',
            uri: fileUri,
            mime_type: media.mime_type,
          })
        } else {
          inputParts.push({
            type: 'image',
            uri: fileUri,
            mime_type: media.mime_type,
          })
        }
      }
    }

    inputParts.push({
      type: 'text',
      text: `\nNow produce your complete blind AI Verdict JSON for Prawns ${prawnLabels.join(', ')}. Remember: whole-number scores 1–10 for every criterion_id (${criteriaIds.join(', ')}), a 1–2 sentence kind & cheeky comment per Prawn, top_pick_label matching a Prawn with the highest weighted Judge Total, and a ~3 sentence overall_commentary.`,
    })

    const schema = buildVerdictResponseSchema(prawnLabels, criteriaIds)
    const runStartedAt = Date.now()
    const retryBudgetCutoffMs = 3.5 * 60 * 1000
    const baseInteractionRequest = {
      model: modelId,
      system_instruction: ROBO_PRAWN_SYSTEM_INSTRUCTION,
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
        try {
          interaction = await ai.interactions.create({
            ...baseInteractionRequest,
            background: true,
          })
        } catch (bgErr) {
          const msg = bgErr instanceof Error ? bgErr.message.toLowerCase() : ''
          if (
            msg.includes('background') ||
            msg.includes('unsupported') ||
            msg.includes('invalid_argument')
          ) {
            interaction = await ai.interactions.create(baseInteractionRequest)
          } else {
            throw bgErr
          }
        }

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
