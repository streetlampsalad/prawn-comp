import { describe, expect, it } from 'vitest'
import {
  HOST_TABS,
  hostTabHref,
  resolveActiveHostTab,
  resolveDefaultHostTab,
  resolveHostNextAction,
  resolveHostTabHints,
  type HostProgressSummary,
} from './host-tabs'

const base: HostProgressSummary = {
  stage: 'setup',
  prawnCount: 0,
  criteriaCount: 0,
  startJudgingReady: false,
  judgeCount: 0,
  submittedJudgeCount: 0,
  hasReveal: false,
}

describe('resolveDefaultHostTab', () => {
  it('follows the stage', () => {
    expect(resolveDefaultHostTab({ stage: 'setup', hasReveal: false })).toBe('setup')
    expect(resolveDefaultHostTab({ stage: 'judging', hasReveal: false })).toBe('judges')
    expect(resolveDefaultHostTab({ stage: 'closed', hasReveal: false })).toBe('results')
  })

  it('goes to Reveal once a closed competition has a Reveal', () => {
    expect(resolveDefaultHostTab({ stage: 'closed', hasReveal: true })).toBe('reveal')
    // A stray Reveal never pulls a live or setup competition off its stage tab
    expect(resolveDefaultHostTab({ stage: 'judging', hasReveal: true })).toBe('judges')
    expect(resolveDefaultHostTab({ stage: 'setup', hasReveal: true })).toBe('setup')
  })

  it('falls back to Setup for an unknown stage', () => {
    expect(resolveDefaultHostTab({ stage: 'weird', hasReveal: false })).toBe('setup')
  })
})

describe('resolveHostNextAction', () => {
  it('walks Setup from Prawns to Criteria to the checklist to Start Judging', () => {
    expect(resolveHostNextAction(base)).toMatchObject({ label: 'Add Prawns', tab: 'setup' })
    expect(resolveHostNextAction({ ...base, prawnCount: 3 })).toMatchObject({
      label: 'Add Criteria',
    })
    expect(
      resolveHostNextAction({ ...base, prawnCount: 3, criteriaCount: 2 })
    ).toMatchObject({ label: 'Finish Setup', tab: 'setup' })
    expect(
      resolveHostNextAction({
        ...base,
        prawnCount: 3,
        criteriaCount: 2,
        startJudgingReady: true,
      })
    ).toMatchObject({ label: 'Start Judging', tab: 'setup', tone: 'ready' })
  })

  it('shows Judge progress while judging and offers Close once everyone submitted', () => {
    const judging = { ...base, stage: 'judging', judgeCount: 4, submittedJudgeCount: 1 }
    expect(resolveHostNextAction(judging)).toEqual({
      label: '1 of 4 Judges submitted',
      tab: 'judges',
      tone: 'waiting',
    })
    expect(
      resolveHostNextAction({ ...judging, judgeCount: 1, submittedJudgeCount: 0 }).label
    ).toBe('0 of 1 Judge submitted')
    expect(
      resolveHostNextAction({ ...judging, submittedJudgeCount: 4 })
    ).toMatchObject({ label: 'Close Competition', tab: 'results', tone: 'ready' })
  })

  it('does not offer Close when there are no Judges', () => {
    expect(
      resolveHostNextAction({ ...base, stage: 'judging', judgeCount: 0 }).label
    ).toBe('0 of 0 Judges submitted')
  })

  it('moves on to the Reveal once the competition is closed', () => {
    expect(resolveHostNextAction({ ...base, stage: 'closed' })).toMatchObject({
      label: 'Create Reveal',
      tab: 'reveal',
    })
    expect(
      resolveHostNextAction({ ...base, stage: 'closed', hasReveal: true })
    ).toMatchObject({ label: 'Open the Reveal', tab: 'reveal' })
  })
})

describe('resolveHostTabHints', () => {
  it('puts a to-do dot on Setup until the Start Judging check passes', () => {
    expect(resolveHostTabHints(base).setup).toBe('todo')
    expect(
      resolveHostTabHints({ ...base, prawnCount: 2, criteriaCount: 1, startJudgingReady: true })
        .setup
    ).toBe('done')
  })

  it('tracks Judge submissions while judging', () => {
    const judging = { ...base, stage: 'judging', judgeCount: 3, submittedJudgeCount: 2 }
    expect(resolveHostTabHints(judging).judges).toBe('todo')
    expect(resolveHostTabHints({ ...judging, submittedJudgeCount: 3 }).judges).toBe('done')
    expect(resolveHostTabHints(judging).setup).toBeNull()
  })

  it('flags the Reveal tab only for a closed competition', () => {
    expect(resolveHostTabHints({ ...base, stage: 'closed' }).reveal).toBe('todo')
    expect(resolveHostTabHints({ ...base, stage: 'closed', hasReveal: true }).reveal).toBe('done')
    expect(resolveHostTabHints(base).reveal).toBeNull()
  })

  it('has an entry for every tab', () => {
    expect(Object.keys(resolveHostTabHints(base)).sort()).toEqual([...HOST_TABS].sort())
  })
})

describe('tab routing helpers', () => {
  it('builds tab hrefs', () => {
    expect(hostTabHref('abc', 'results')).toBe('/host/competitions/abc/results')
  })

  it('resolves the active tab from a pathname', () => {
    expect(resolveActiveHostTab('/host/competitions/abc/judges', 'abc')).toBe('judges')
    expect(
      resolveActiveHostTab('/host/competitions/abc/judges/j1/scorecard', 'abc')
    ).toBe('judges')
    expect(resolveActiveHostTab('/host/competitions/abc', 'abc')).toBeNull()
    expect(resolveActiveHostTab('/host/competitions/abc/nope', 'abc')).toBeNull()
    expect(resolveActiveHostTab('/host/competitions/other/setup', 'abc')).toBeNull()
  })
})
