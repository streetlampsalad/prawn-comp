/**
 * Pure helpers for the Host's stage-tab dashboard (`/host/competitions/[id]/{tab}`).
 * See docs/AUDIT.md (Finding 7) and GLOSSARY.md for the stage names.
 */

export const HOST_TABS = [
  'setup',
  'judges',
  'results',
  'reveal',
  'settings',
] as const

export type HostTab = (typeof HOST_TABS)[number]

export const HOST_TAB_LABELS: Record<HostTab, string> = {
  setup: 'Setup',
  judges: 'Judges',
  results: 'Results',
  reveal: 'Reveal',
  settings: 'Settings',
}

export type HostStage = 'setup' | 'judging' | 'closed'

export function isHostStage(value: unknown): value is HostStage {
  return value === 'setup' || value === 'judging' || value === 'closed'
}

export function isHostTab(value: unknown): value is HostTab {
  return (HOST_TABS as readonly string[]).includes(String(value))
}

/**
 * The tab `/host/competitions/[id]` redirects to: setup goes to Setup, judging to Judges,
 * closed to Results (or Reveal once a Reveal exists).
 */
export function resolveDefaultHostTab(params: {
  stage: string
  hasReveal: boolean
}): HostTab {
  if (params.stage === 'judging') return 'judges'
  if (params.stage === 'closed') return params.hasReveal ? 'reveal' : 'results'
  return 'setup'
}

export interface HostNextAction {
  /** Short imperative label, e.g. "Add Prawns". */
  label: string
  /** The tab the action lives on; the layout links there. */
  tab: HostTab
  /** Secondary text, e.g. why the action is the next one. */
  detail?: string
  /** `ready` highlights the action as the primary step, `waiting` as informational. */
  tone: 'ready' | 'waiting'
}

export interface HostProgressSummary {
  stage: string
  prawnCount: number
  criteriaCount: number
  /** True when the Start Judging checklist passes (see evaluateStartJudgingChecklist). */
  startJudgingReady: boolean
  /** Judges that count toward results (not excluded). */
  judgeCount: number
  submittedJudgeCount: number
  hasReveal: boolean
}

/** The one primary next action shown on every tab. */
export function resolveHostNextAction(
  summary: HostProgressSummary
): HostNextAction {
  if (summary.stage === 'judging') {
    const { judgeCount, submittedJudgeCount } = summary
    if (judgeCount > 0 && submittedJudgeCount >= judgeCount) {
      return {
        label: 'Close Competition',
        tab: 'results',
        detail: `All ${judgeCount} Judge${judgeCount === 1 ? '' : 's'} submitted`,
        tone: 'ready',
      }
    }
    return {
      label: `${submittedJudgeCount} of ${judgeCount} Judge${judgeCount === 1 ? '' : 's'} submitted`,
      tab: 'judges',
      tone: 'waiting',
    }
  }

  if (summary.stage === 'closed') {
    return summary.hasReveal
      ? { label: 'Open the Reveal', tab: 'reveal', tone: 'ready' }
      : { label: 'Create Reveal', tab: 'reveal', tone: 'ready' }
  }

  // Setup
  if (summary.prawnCount === 0) {
    return { label: 'Add Prawns', tab: 'setup', tone: 'ready' }
  }
  if (summary.criteriaCount === 0) {
    return { label: 'Add Criteria', tab: 'setup', tone: 'ready' }
  }
  if (!summary.startJudgingReady) {
    return {
      label: 'Finish Setup',
      tab: 'setup',
      detail: 'Check the Start Judging list',
      tone: 'ready',
    }
  }
  return { label: 'Start Judging', tab: 'setup', tone: 'ready' }
}

export type HostTabHint = 'todo' | 'done' | null

/**
 * A per-tab completion hint: `todo` shows a dot on the tab, `done` a tick. The Setup hint
 * reuses the same check `startJudgingAction` runs.
 */
export function resolveHostTabHints(
  summary: HostProgressSummary
): Record<HostTab, HostTabHint> {
  const hints: Record<HostTab, HostTabHint> = {
    setup: null,
    judges: null,
    results: null,
    reveal: null,
    settings: null,
  }

  if (summary.stage === 'setup') {
    hints.setup = summary.startJudgingReady ? 'done' : 'todo'
    hints.judges = summary.judgeCount > 0 ? 'done' : 'todo'
  } else if (summary.stage === 'judging') {
    hints.judges =
      summary.judgeCount > 0 && summary.submittedJudgeCount >= summary.judgeCount
        ? 'done'
        : 'todo'
  } else if (summary.stage === 'closed') {
    hints.reveal = summary.hasReveal ? 'done' : 'todo'
  }
  return hints
}

/** Tab href for a competition. */
export function hostTabHref(competitionId: string, tab: HostTab): string {
  return `/host/competitions/${competitionId}/${tab}`
}

/** The tab a pathname belongs to, or null when it is not a tab route. */
export function resolveActiveHostTab(
  pathname: string,
  competitionId: string
): HostTab | null {
  const prefix = `/host/competitions/${competitionId}/`
  if (!pathname.startsWith(prefix)) return null
  const segment = pathname.slice(prefix.length).split('/')[0]
  return isHostTab(segment) ? segment : null
}
