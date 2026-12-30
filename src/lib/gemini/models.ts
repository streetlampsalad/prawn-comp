/**
 * The one place that names the Gemini model each feature uses (ADR 0007). The AI Judge can also
 * run on Claude as a backup (ADR 0013, `src/lib/claude/`).
 *
 * To move a feature to another model, change it here. `scripts/backtest-ai-judge.mjs`
 * is plain Node and cannot import this file, so keep its default model in step with
 * `judgeDefault`.
 */
export const GEMINI_MODELS = {
  /** AI Judge model pre-selected in the picker when nothing was used before (backtest in ADR 0011). */
  judgeDefault: 'gemini-4-neon',
  /** Reveal announcer script. Lite is as good here and several times cheaper (ADR 0007). */
  revealScript: 'gemini-3.5-flash-lite',
  /**
   * Location Briefing with Google Search and Maps grounding. Must stay on a model that
   * accepts both tools in one request: `gemini-3.5-flash-lite` returns a 400 (ADR 0007).
   */
  locationBriefing: 'gemini-3.8-flash',
  /** Announcer voice. */
  tts: 'gemini-3.8-flash-tts',
  /** Opening Clip and Podium Clip video. 1.1 shut down on 2026-12-10 and now routes here. */
  video: 'gemini-omni-1.2-flash',
  /**
   * The Champion's Song. Clip makes a fixed 30 s MP3; the longer Lyria models can't go below
   * about 45 s (ADR 0015). Needs the `v1beta` API.
   */
  championSong: 'lyria-3-clip-preview',
  /** Peeler Cartoon Portraits. */
  cartoonPortrait: 'gemini-nano-banana-3',
  /** AI-generated Welcome Banners (ADR 0008). */
  welcomeBanner: 'gemini-nano-banana-3',
  /** AI-drawn Results Posters (ADR 0016). */
  resultsPoster: 'gemini-nano-banana-3',
} as const

/**
 * How the AI Judge asks its model to look and think (ADR 0011). Photos already default to
 * high detail; videos default to 70 tokens a frame, and `high` raises that to 280.
 * `scripts/backtest-ai-judge.mjs` uses the same values as its defaults.
 */
export const JUDGE_REQUEST_SETTINGS = {
  thinkingLevel: 'high',
  videoResolution: 'high',
} as const

/** Gemini 2.x takes neither setting, and the picker can still list it, so it keeps its defaults. */
function takesJudgeSettings(modelId: string): boolean {
  return !/^gemini-2(?:\.|-|$)/i.test(normalizeModelId(modelId))
}

/** The extra fields for each video in an AI Verdict. */
export function buildJudgeVideoSettings(
  modelId: string
): { resolution?: typeof JUDGE_REQUEST_SETTINGS.videoResolution } {
  return takesJudgeSettings(modelId)
    ? { resolution: JUDGE_REQUEST_SETTINGS.videoResolution }
    : {}
}

/** The `generation_config` for an AI Verdict. */
export function buildJudgeGenerationConfig(
  modelId: string
): { thinking_level: typeof JUDGE_REQUEST_SETTINGS.thinkingLevel } | undefined {
  if (!takesJudgeSettings(modelId)) return undefined
  return { thinking_level: JUDGE_REQUEST_SETTINGS.thinkingLevel }
}

/** Strips the `models/` prefix the Gemini API adds and surrounding whitespace. */
export function normalizeModelId(modelId: string | null | undefined): string {
  return (modelId ?? '').trim().replace(/^models\//i, '').trim()
}
