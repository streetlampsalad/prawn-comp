import type {
  Competition,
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
  | { type: 'active-ai-verdict'; verdictId: string }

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
