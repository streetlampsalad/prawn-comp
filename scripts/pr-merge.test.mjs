import { describe, expect, it } from 'vitest'
import { evaluate, REQUIRED_CHECKS } from './pr-merge.mjs'

const passed = (name, startedAt = '2026-01-01T00:00:00Z') => ({
  name,
  status: 'COMPLETED',
  conclusion: 'SUCCESS',
  startedAt,
})

const green = {
  state: 'OPEN',
  isDraft: false,
  baseRefName: 'main',
  mergeable: 'MERGEABLE',
  behindBy: 0,
  checks: [...REQUIRED_CHECKS.map((name) => passed(name)), { context: 'Vercel', state: 'SUCCESS' }],
  reviewRuns: [{ status: 'completed', conclusion: 'success' }],
  threads: [],
  files: [],
}

const action = (changes, options) => evaluate({ ...green, ...changes }, options).action

describe('evaluate', () => {
  it('merges a green PR', () => {
    expect(action({})).toBe('merge')
  })

  it.each([
    ['is merged already', { state: 'MERGED' }],
    ['is a draft', { isDraft: true }],
    ['targets another branch', { baseRefName: 'other' }],
    ['conflicts', { mergeable: 'CONFLICTING', checks: [] }],
    ['is behind main', { behindBy: 2 }],
    ['has an unresolved comment', { threads: [{ isResolved: false, path: 'a.ts' }] }],
  ])('blocks a PR that %s', (_label, changes) => {
    expect(action(changes)).toBe('block')
  })

  it.each([...REQUIRED_CHECKS, 'Vercel'])('waits while %s has not reported', (name) => {
    const checks = green.checks.filter((check) => (check.name ?? check.context) !== name)
    expect(action({ checks })).toBe('wait')
  })

  it('blocks on a failed check', () => {
    const failed = { ...passed(REQUIRED_CHECKS[0]), conclusion: 'FAILURE' }
    expect(action({ checks: [failed, ...green.checks.slice(1)] })).toBe('block')
  })

  it('uses the newest result of a re-run check', () => {
    const failed = { ...passed(REQUIRED_CHECKS[0]), conclusion: 'FAILURE' }
    const rerun = passed(REQUIRED_CHECKS[0], '2026-01-02T00:00:00Z')
    expect(action({ checks: [...green.checks.slice(1), rerun, failed] })).toBe('merge')
  })

  it('waits for the review to start and to finish', () => {
    expect(action({ reviewRuns: [] })).toBe('wait')
    expect(action({ reviewRuns: [{ status: 'completed', conclusion: 'skipped' }] })).toBe('wait')
    const running = { status: 'in_progress', conclusion: '' }
    expect(action({ reviewRuns: [...green.reviewRuns, running] })).toBe('wait')
  })

  it('warns, but does not block, when the review fails', () => {
    const outcome = evaluate({
      ...green,
      reviewRuns: [{ status: 'completed', conclusion: 'failure' }],
    })
    expect(outcome.action).toBe('merge')
    expect(outcome.warnings).toHaveLength(1)
  })

  it('needs confirmation that a new migration is applied', () => {
    const files = [{ status: 'added', filename: 'supabase/migrations/202701010023_x.sql' }]
    expect(action({ files })).toBe('block')
    expect(action({ files }, { migrationsApplied: true })).toBe('merge')
  })
})
