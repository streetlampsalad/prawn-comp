import { describe, expect, it } from 'vitest'
import { HOST_TABS } from './host-tabs'
import { resolveHostTabDataNeeds } from './host-tab-data'

describe('resolveHostTabDataNeeds', () => {
  it('settings only needs the competition row', () => {
    expect(resolveHostTabDataNeeds('settings').size).toBe(0)
  })

  it('only the Reveal tab loads Reveal tables and Moments', () => {
    for (const tab of HOST_TABS) {
      const needs = resolveHostTabDataNeeds(tab)
      const hasReveal =
        needs.has('reveal') ||
        needs.has('revealLines') ||
        needs.has('revealClips') ||
        needs.has('moments')
      expect(hasReveal).toBe(tab === 'reveal')
    }
  })

  it('only Setup and Reveal sign media and the Welcome Banner', () => {
    for (const tab of HOST_TABS) {
      const needs = resolveHostTabDataNeeds(tab)
      expect(needs.has('prawnMedia')).toBe(tab === 'setup' || tab === 'reveal')
      expect(needs.has('welcomeBanner')).toBe(tab === 'setup' || tab === 'reveal')
    }
  })

  it('only Setup and Results sign Cartoon Portraits, and Setup knows the Past Wins', () => {
    for (const tab of HOST_TABS) {
      const needs = resolveHostTabDataNeeds(tab)
      expect(needs.has('cartoonPortraits')).toBe(tab === 'setup' || tab === 'results')
      expect(needs.has('resultsPosters')).toBe(tab === 'results')
    }
    expect(resolveHostTabDataNeeds('setup').has('pastWins')).toBe(true)
  })

  it('Setup does not read scores or comments; Judges does not read comments', () => {
    expect(resolveHostTabDataNeeds('setup').has('scores')).toBe(false)
    expect(resolveHostTabDataNeeds('setup').has('comments')).toBe(false)
    expect(resolveHostTabDataNeeds('judges').has('scores')).toBe(true)
    expect(resolveHostTabDataNeeds('judges').has('comments')).toBe(false)
  })

  it('Results has everything the ranking and champion Past Win need', () => {
    const needs = resolveHostTabDataNeeds('results')
    for (const key of [
      'prawns',
      'criteria',
      'judges',
      'scores',
      'comments',
      'pastWins',
      'peelers',
      'aiVerdicts',
      'aiVerdictScores',
    ] as const) {
      expect(needs.has(key)).toBe(true)
    }
  })

  it('every tab that builds Prawns also loads Peelers for their names', () => {
    for (const tab of HOST_TABS) {
      const needs = resolveHostTabDataNeeds(tab)
      if (needs.has('prawns')) expect(needs.has('peelers')).toBe(true)
    }
  })
})
