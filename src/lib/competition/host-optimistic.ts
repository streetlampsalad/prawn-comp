import type {
  AiJudgeTone,
  Competition,
  CompetitionMoment,
  Criterion,
  Judge,
  Prawn,
  PrawnCommentRecord,
} from './domain'

/**
 * The slice of Host dashboard data that the quick toggles change. The dashboard shows
 * `applyHostOptimisticPatch(serverState, patch)` while a toggle's Server Action is in
 * flight, so the Ranking and totals (derived from this state) update at once. When the
 * action settles React drops the patch and shows the server's data instead, which is
 * also how a failed action rolls back.
 */
export interface HostOptimisticState {
  competition: Competition
  prawns: Prawn[]
  judges: Judge[]
  comments: PrawnCommentRecord[]
  criteria: Criterion[]
  moments: CompetitionMoment[]
}

export type HostOptimisticPatch =
  | { type: 'prawn-disqualified'; prawnId: string; disqualified: boolean }
  | { type: 'judge-excluded'; judgeId: string; excluded: boolean }
  | {
      type: 'comment-hidden'
      judgeId: string
      prawnId: string
      hidden: boolean
    }
  | { type: 'ai-count-in-results'; value: boolean }
  | { type: 'ai-judge-tone'; value: AiJudgeTone }
  | { type: 'active-ai-verdict'; verdictId: string }
  | { type: 'prawn-label'; prawnId: string; label: string }
  | { type: 'criterion-moved'; criterionId: string; direction: 'up' | 'down' }
  | { type: 'moment-moved'; momentId: string; direction: 'up' | 'down' }

/**
 * Swaps an item with its neighbour (and their `sort_order` values, so anything that
 * re-sorts by it agrees). Returns the same array when the move is not possible, which
 * is also what the server does at either end of the list.
 */
export function moveItemById<T extends { id: string; sort_order: number }>(
  list: readonly T[],
  id: string,
  direction: 'up' | 'down'
): T[] {
  const idx = list.findIndex((item) => item.id === id)
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1
  if (idx === -1 || swapIdx < 0 || swapIdx >= list.length) return [...list]
  const next = [...list]
  // The neighbour takes the moved item's slot and sort_order, and vice versa.
  next[idx] = { ...list[swapIdx], sort_order: list[idx].sort_order }
  next[swapIdx] = { ...list[idx], sort_order: list[swapIdx].sort_order }
  return next
}

export function applyHostOptimisticPatch(
  state: HostOptimisticState,
  patch: HostOptimisticPatch
): HostOptimisticState {
  switch (patch.type) {
    case 'prawn-disqualified':
      return {
        ...state,
        prawns: state.prawns.map((p) =>
          p.id === patch.prawnId ? { ...p, disqualified: patch.disqualified } : p
        ),
      }
    case 'judge-excluded':
      return {
        ...state,
        judges: state.judges.map((j) =>
          j.id === patch.judgeId ? { ...j, excluded: patch.excluded } : j
        ),
      }
    case 'comment-hidden':
      return {
        ...state,
        comments: state.comments.map((c) =>
          c.judge_id === patch.judgeId && c.prawn_id === patch.prawnId
            ? { ...c, hidden_in_reveal: patch.hidden }
            : c
        ),
      }
    case 'ai-count-in-results':
      return {
        ...state,
        competition: {
          ...state.competition,
          ai_judge_count_in_results: patch.value,
        },
      }
    case 'ai-judge-tone':
      return {
        ...state,
        competition: { ...state.competition, ai_judge_tone: patch.value },
      }
    case 'prawn-label':
      return {
        ...state,
        prawns: state.prawns.map((p) =>
          p.id === patch.prawnId ? { ...p, label: patch.label } : p
        ),
      }
    case 'criterion-moved':
      return {
        ...state,
        criteria: moveItemById(state.criteria, patch.criterionId, patch.direction),
      }
    case 'moment-moved':
      return {
        ...state,
        moments: moveItemById(state.moments, patch.momentId, patch.direction),
      }
    case 'active-ai-verdict':
      return {
        ...state,
        competition: {
          ...state.competition,
          active_ai_verdict_id: patch.verdictId,
        },
      }
  }
}
