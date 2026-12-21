/**
 * The one place that names the Gemini model each feature uses (ADR 0007).
 *
 * To move a feature to another model, change it here. `scripts/backtest-ai-judge.mjs`
 * is plain Node and cannot import this file, so keep its default model in step with
 * `judgeDefault`.
 */
export const GEMINI_MODELS = {
  /** AI Judge model pre-selected in the picker when nothing was used before. */
  judgeDefault: 'gemini-3.8-flash',
  /** Reveal announcer script. Candidate for `gemini-3.5-flash-lite` (ADR 0007). */
  revealScript: 'gemini-3.8-flash',
  /** Location Briefing with Google Search and Maps grounding. Same candidate as the script. */
  locationBriefing: 'gemini-3.8-flash',
  /** Announcer voice. */
  tts: 'gemini-3.8-flash-tts',
  /** Opening Clip and Podium Clip video. 1.1 shut down on 2026-12-10 and now routes here. */
  video: 'gemini-omni-1.2-flash',
  /** Peeler Cartoon Portraits. */
  cartoonPortrait: 'gemini-nano-banana-2.1',
} as const

/** Strips the `models/` prefix the Gemini API adds and surrounding whitespace. */
export function normalizeModelId(modelId: string | null | undefined): string {
  return (modelId ?? '').trim().replace(/^models\//i, '').trim()
}
