import 'server-only'
import { extractImageBufferFromInteraction, getGeminiClient } from './adapter'
import { classifyGeminiError, formatGeminiErrorPlainly } from './errors'
import { runInteractionWithRetry } from './interaction-retry'

export type GeminiImageResult = { ok: true; buffer: Buffer } | { ok: false; error: string }

/** The shared advice for a rejected request ("Try a Flash model") does not fit an image model. */
function imageErrorMessage(err: unknown, refused: string): string {
  const classified = classifyGeminiError(err)
  if (classified.category !== 'model_rejected') {
    return formatGeminiErrorPlainly(classified)
  }
  return classified.rawCode === 404 ? classified.rawMessage : refused
}

/**
 * Draws one JPEG. The request is not stored by Google (`store: false`), so there is no
 * interaction id to resume: it finishes here or fails.
 */
export async function generateGeminiImage(params: {
  model: string
  prompt: string
  images: { data: string; mimeType: string }[]
  aspectRatio: '16:9' | '9:16'
  imageSize: '1K' | '2K'
  thinkingLevel?: 'high'
  budgetMs: number
  /** What to tell the Host when the model will not draw it. */
  refused: string
}): Promise<GeminiImageResult> {
  try {
    const ai = getGeminiClient()
    const request = {
      model: params.model,
      input: [
        ...params.images.map((image) => ({
          type: 'image' as const,
          data: image.data,
          mime_type: image.mimeType,
        })),
        { type: 'text' as const, text: params.prompt },
      ],
      response_format: {
        type: 'image' as const,
        mime_type: 'image/jpeg' as const,
        aspect_ratio: params.aspectRatio,
        image_size: params.imageSize,
      },
      ...(params.thinkingLevel
        ? { generation_config: { thinking_level: params.thinkingLevel } }
        : {}),
      store: false,
    }

    const outcome = await runInteractionWithRetry({
      budgetMs: params.budgetMs,
      maxAttempts: 2,
      pollIntervalMs: 2000,
      startAttempt: () => ai.interactions.create(request),
      poll: (interactionId) => ai.interactions.get(interactionId),
    })
    if (outcome.kind === 'failed') {
      return { ok: false, error: imageErrorMessage(outcome.interaction, params.refused) }
    }

    const image = extractImageBufferFromInteraction({ interaction: outcome.interaction })
    if (!image || image.buffer.byteLength === 0) {
      return { ok: false, error: params.refused }
    }
    return { ok: true, buffer: image.buffer }
  } catch (err) {
    return { ok: false, error: imageErrorMessage(err, params.refused) }
  }
}
