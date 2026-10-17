import 'server-only'
import { GoogleGenAI } from '@google/genai'
import {
  filterAndSortJudgeCapableModels,
  type JudgeCapableModel,
  type RawGeminiModel,
} from '@/lib/competition/domain'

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
      error: err instanceof Error ? err.message : 'Unable to reach Gemini API.',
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
      error:
        err instanceof Error
          ? err.message
          : 'Failed to load models from the Gemini API.',
    }
  }
}
