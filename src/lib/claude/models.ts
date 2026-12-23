/**
 * The Claude side of the AI Judge (ADR 0013). Claude is a backup: Gemini's `judgeDefault`
 * stays the default, and the Host can pick Claude in the same model picker.
 */

/** Backtested as a backup in ADR 0011. Its result is shown in the picker. */
export const TESTED_CLAUDE_JUDGE_MODEL = 'claude-opus-5-6'

/** Where the Host checks what the AI Judge has cost and tops up. */
export const AI_USAGE_URLS = {
  gemini: 'https://aistudio.google.com/usage',
  claude: 'https://platform.claude.com/spending/billing',
} as const

export function usageUrlFor(modelId: string | null | undefined): string {
  return isClaudeModel(modelId) ? AI_USAGE_URLS.claude : AI_USAGE_URLS.gemini
}

/** Claude defaults to `medium` here. The backtest used `high`, like Gemini's thinking level. */
export const CLAUDE_JUDGE_EFFORT = 'high'

/** Whether a verdict with this model goes to Claude rather than Gemini. */
export function isClaudeModel(modelId: string | null | undefined): boolean {
  return /^claude-/i.test((modelId ?? '').trim())
}
