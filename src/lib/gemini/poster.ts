import 'server-only'
import { generateGeminiImage, type GeminiImageResult } from './image'
import { GEMINI_MODELS } from './models'

const REFUSED = "Gemini wouldn't draw this. Try different wording."

/**
 * Draws one Results Poster (SPEC-v17): phone shaped, and at 2K with high thinking because
 * the model letters every name and number itself.
 */
export function generateResultsPosterImage(params: {
  prompt: string
  images: { data: string; mimeType: string }[]
}): Promise<GeminiImageResult> {
  return generateGeminiImage({
    ...params,
    model: GEMINI_MODELS.resultsPoster,
    aspectRatio: '9:16',
    imageSize: '2K',
    thinkingLevel: 'high',
    // Leaves room inside the page's 300 s limit to read the cartoons and save the poster.
    budgetMs: 240_000,
    refused: REFUSED,
  })
}
