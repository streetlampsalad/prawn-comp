import 'server-only'
import { extractImageBufferFromInteraction, getGeminiClient } from './adapter'
import { classifyGeminiError, formatGeminiErrorPlainly } from './errors'
import { runInteractionWithRetry } from './interaction-retry'
import { GEMINI_MODELS } from './models'

const REFUSED = "Gemini wouldn't draw this. Try different wording or reference images."

/** The shared advice for a rejected request ("Try a Flash model") does not fit an image model. */
function bannerErrorMessage(err: unknown): string {
  const classified = classifyGeminiError(err)
  if (classified.category !== 'model_rejected') {
    return formatGeminiErrorPlainly(classified)
  }
  return classified.rawCode === 404 ? classified.rawMessage : REFUSED
}

/**
 * Draws one Welcome Banner image (SPEC-v11). The request is not stored by Google
 * (`store: false`), so there is no interaction id to resume: it finishes here or fails.
 */
export async function generateWelcomeBannerImage(params: {
  prompt: string
  images: { data: string; mimeType: string }[]
}): Promise<{ ok: true; buffer: Buffer } | { ok: false; error: string }> {
  try {
    const ai = getGeminiClient()
    const request = {
      model: GEMINI_MODELS.welcomeBanner,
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
        aspect_ratio: '16:9' as const,
        image_size: '1K' as const,
      },
      store: false,
    }

    const outcome = await runInteractionWithRetry({
      budgetMs: 120_000,
      maxAttempts: 2,
      pollIntervalMs: 2000,
      startAttempt: () => ai.interactions.create(request),
      poll: (interactionId) => ai.interactions.get(interactionId),
    })
    if (outcome.kind === 'failed') {
      return { ok: false, error: bannerErrorMessage(outcome.interaction) }
    }

    const image = extractImageBufferFromInteraction({ interaction: outcome.interaction })
    if (!image || image.buffer.byteLength === 0) {
      return { ok: false, error: REFUSED }
    }
    return { ok: true, buffer: image.buffer }
  } catch (err) {
    return { ok: false, error: bannerErrorMessage(err) }
  }
}
