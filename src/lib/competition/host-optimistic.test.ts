import { describe, expect, it } from 'vitest'
import type {
  Competition,
  CompetitionMoment,
  Criterion,
  Judge,
  Prawn,
  PrawnCommentRecord,
} from './domain'
import {
  applyHostOptimisticPatch,
  moveItemById,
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
  criteria: [
    { id: 'k1', sort_order: 0 },
    { id: 'k2', sort_order: 1 },
    { id: 'k3', sort_order: 2 },
  ] as unknown as Criterion[],
  moments: [
    { id: 'm1', sort_order: 0 },
    { id: 'm2', sort_order: 1 },
  ] as unknown as CompetitionMoment[],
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

  it('sets the AI Judge tone', () => {
    const next = applyHostOptimisticPatch(state, { type: 'ai-judge-tone', value: 'adult' })
    expect(next.competition.ai_judge_tone).toBe('adult')
  })

  it('relabels only the targeted Prawn', () => {
    const next = applyHostOptimisticPatch(
      { ...state, prawns: [{ id: 'p1', label: 'A' }, { id: 'p2', label: 'B' }] as unknown as Prawn[] },
      { type: 'prawn-label', prawnId: 'p1', label: 'C' }
    )
    expect(next.prawns.map((p) => p.label)).toEqual(['C', 'B'])
  })

  it('moves a Criterion and a Moment one place', () => {
    const c = applyHostOptimisticPatch(state, {
      type: 'criterion-moved',
      criterionId: 'k3',
      direction: 'up',
    })
    expect(c.criteria.map((x) => [x.id, x.sort_order])).toEqual([
      ['k1', 0],
      ['k3', 1],
      ['k2', 2],
    ])
    const m = applyHostOptimisticPatch(state, {
      type: 'moment-moved',
      momentId: 'm1',
      direction: 'down',
    })
    expect(m.moments.map((x) => x.id)).toEqual(['m2', 'm1'])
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

describe('moveItemById', () => {
  const list = [
    { id: 'a', sort_order: 0 },
    { id: 'b', sort_order: 1 },
    { id: 'c', sort_order: 2 },
  ]

  it('is a no-op at the ends, like the server', () => {
    expect(moveItemById(list, 'a', 'up').map((x) => x.id)).toEqual(['a', 'b', 'c'])
    expect(moveItemById(list, 'c', 'down').map((x) => x.id)).toEqual(['a', 'b', 'c'])
    expect(moveItemById(list, 'zzz', 'up').map((x) => x.id)).toEqual(['a', 'b', 'c'])
  })

  it('repeated moves compose without disturbing other items', () => {
    const once = moveItemById(list, 'c', 'up')
    const twice = moveItemById(once, 'c', 'up')
    expect(twice.map((x) => [x.id, x.sort_order])).toEqual([
      ['c', 0],
      ['a', 1],
      ['b', 2],
    ])
    expect(list.map((x) => x.id)).toEqual(['a', 'b', 'c'])
  })
})
