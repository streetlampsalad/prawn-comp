import { describe, expect, it } from 'vitest'
import type { Competition, Judge, Prawn, PrawnCommentRecord } from './domain'
import {
  applyHostOptimisticPatch,
  type HostOptimisticState,
} from './host-optimistic'

const state: HostOptimisticState = {
  competition: {
    id: 'c1',
    ai_judge_count_in_results: false,
    active_ai_verdict_id: 'v1',
  } as unknown as Competition,
  prawns: [
    { id: 'p1', disqualified: false },
    { id: 'p2', disqualified: false },
  ] as unknown as Prawn[],
  judges: [
    { id: 'j1', excluded: false },
    { id: 'j2', excluded: false },
  ] as unknown as Judge[],
  comments: [
    { judge_id: 'j1', prawn_id: 'p1', comment: 'a', hidden_in_reveal: false },
    { judge_id: 'j1', prawn_id: 'p2', comment: 'b', hidden_in_reveal: false },
    { judge_id: 'j2', prawn_id: 'p1', comment: 'c', hidden_in_reveal: false },
  ] as PrawnCommentRecord[],
}

describe('applyHostOptimisticPatch', () => {
  it('disqualifies only the targeted Prawn and leaves the input untouched', () => {
    const next = applyHostOptimisticPatch(state, {
      type: 'prawn-disqualified',
      prawnId: 'p2',
      disqualified: true,
    })
    expect(next.prawns.map((p) => p.disqualified)).toEqual([false, true])
    expect(state.prawns[1].disqualified).toBe(false)
    expect(next.judges).toBe(state.judges)
  })

  it('excludes only the targeted Scorecard', () => {
    const next = applyHostOptimisticPatch(state, {
      type: 'judge-excluded',
      judgeId: 'j1',
      excluded: true,
    })
    expect(next.judges.map((j) => j.excluded)).toEqual([true, false])
  })

  it('hides only the comment for that Judge and Prawn', () => {
    const next = applyHostOptimisticPatch(state, {
      type: 'comment-hidden',
      judgeId: 'j1',
      prawnId: 'p1',
      hidden: true,
    })
    expect(next.comments.map((c) => c.hidden_in_reveal)).toEqual([true, false, false])
  })

  it('sets the AI Judge count flag and the active AI Verdict', () => {
    const counted = applyHostOptimisticPatch(state, {
      type: 'ai-count-in-results',
      value: true,
    })
    expect(counted.competition.ai_judge_count_in_results).toBe(true)
    const switched = applyHostOptimisticPatch(counted, {
      type: 'active-ai-verdict',
      verdictId: 'v2',
    })
    expect(switched.competition.active_ai_verdict_id).toBe('v2')
    expect(switched.competition.ai_judge_count_in_results).toBe(true)
  })

  it('applies queued patches in order', () => {
    const a = applyHostOptimisticPatch(state, {
      type: 'prawn-disqualified',
      prawnId: 'p1',
      disqualified: true,
    })
    const b = applyHostOptimisticPatch(a, {
      type: 'prawn-disqualified',
      prawnId: 'p1',
      disqualified: false,
    })
    expect(b.prawns[0].disqualified).toBe(false)
  })
})
