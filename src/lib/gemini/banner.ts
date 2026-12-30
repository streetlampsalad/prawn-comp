import 'server-only'
import { generateGeminiImage, type GeminiImageResult } from './image'
import { GEMINI_MODELS } from './models'

const REFUSED = "Gemini wouldn't draw this. Try different wording or reference images."

/** Draws one Welcome Banner image (SPEC-v11). */
export function generateWelcomeBannerImage(params: {
  prompt: string
  images: { data: string; mimeType: string }[]
}): Promise<GeminiImageResult> {
  return generateGeminiImage({
    ...params,
    model: GEMINI_MODELS.welcomeBanner,
    aspectRatio: '16:9',
    imageSize: '1K',
    budgetMs: 120_000,
    refused: REFUSED,
  })
}
