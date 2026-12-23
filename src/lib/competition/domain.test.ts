import { describe, expect, it } from 'vitest'
import {
  countJudgesSubmittedSince,
  normalizeAiJudgeTone,
  summarizeJudgeProgress,
  buildDefaultWhatsAppMessage,
  buildWhatsAppInviteUrl,
  formatCompetitionDisplayName,
  formatPastWinConflictError,
  sortPastWinsAscending,
  validatePastWinYear,
  calculateCompetitionResults,
  canActivateAiVerdict,
  computeJudgeProgress,
  evaluateJudgeScorecardReview,
  evaluateStartJudgingChecklist,
  filterAndSortJudgeCapableModels,
  formatAiVerdictDuration,
  generateAnonymousStoragePath,
  generatePrawnLabels,
  generateWelcomeBannerStoragePath,
  getAvailablePrawnLabels,
  resolveInitialCompetitionSetup,
  resolveModelFailureWarnings,
  selectDefaultJudgeModel,
  sortPrawnsByLabel,
  STARTER_SET,
  suggestNextFreeLabel,
  validatePrawnLabel,
} from './domain'
import { GEMINI_MODELS } from '@/lib/gemini/models'

describe('STARTER_SET (Issue #25)', () => {
  it('provides 4 starter criteria at weight 1 and non-empty fun starter rules', () => {
    expect(STARTER_SET.rules.trim().length).toBeGreaterThan(0)
    expect(STARTER_SET.rules).toBe(
      "🦐 Welcome, Judge! Score each prawn 1–10 for each of the key criteria. You don't know who peeled which prawn, so there's no favouritism here! Look at the photos and videos closely, leave a cheeky comment. Have fun!"
    )
    expect(STARTER_SET.criteria).toHaveLength(4)
    expect(STARTER_SET.criteria.map((c) => c.name)).toEqual([
      'Clean as a Whistle',
      'In One Piece',
      'De-Veined',
      'Plate Appeal',
    ])
    for (const [idx, criterion] of STARTER_SET.criteria.entries()) {
      expect(criterion.weight).toBe(1)
      expect(criterion.sort_order).toBe(idx)
      expect(criterion.description.trim().length).toBeGreaterThan(0)
    }
  })

  it('seeds Starter Set when no copy source is chosen, and replaces Starter Set when copying from a previous Competition', () => {
    const fromStarter = resolveInitialCompetitionSetup(null)
    expect(fromStarter.rules).toBe(STARTER_SET.rules)
    expect(fromStarter.criteria).toHaveLength(4)

    const fromCopy = resolveInitialCompetitionSetup({
      rules: 'Last year custom rules',
      criteria: [
        { name: 'Speed', description: 'Fastest peel', weight: 2, sort_order: 5 },
      ],
    })
    expect(fromCopy.rules).toBe('Last year custom rules')
    expect(fromCopy.criteria).toEqual([
      { name: 'Speed', description: 'Fastest peel', weight: 2, sort_order: 0 },
    ])
  })
})

describe('generatePrawnLabels', () => {
  it('generates sequential alphabetical Prawn Labels', () => {
    expect(generatePrawnLabels(4)).toEqual(['A', 'B', 'C', 'D'])
    expect(generatePrawnLabels(28).slice(25)).toEqual(['Z', 'AA', 'AB'])
  })
})

describe('Host-chosen Prawn Labels (Issue #26)', () => {
  it('suggests the next free letter in alphabetical order, including filling gaps', () => {
    expect(suggestNextFreeLabel([])).toBe('A')
    expect(suggestNextFreeLabel(['A', 'B'])).toBe('C')
    expect(suggestNextFreeLabel(['A', 'C', 'D'])).toBe('B')
    expect(suggestNextFreeLabel(['B', null, undefined, ''])).toBe('A')
    const all26 = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i))
    expect(suggestNextFreeLabel(all26)).toBeNull()
  })

  it('returns only unused letters (plus optional current letter) in getAvailablePrawnLabels', () => {
    const avail = getAvailablePrawnLabels(['A', 'C'])
    expect(avail).not.toContain('A')
    expect(avail).toContain('B')
    expect(avail).not.toContain('C')

    const availEditingA = getAvailablePrawnLabels(['A', 'C'], 'A')
    expect(availEditingA).toContain('A')
    expect(availEditingA).toContain('B')
    expect(availEditingA).not.toContain('C')
  })

  it('validates single letter A-Z format and uniqueness within a Competition', () => {
    expect(validatePrawnLabel('a', ['B'])).toEqual({
      valid: true,
      normalized: 'A',
    })
    expect(validatePrawnLabel('', [])).toMatchObject({
      valid: false,
      normalized: null,
    })
    expect(validatePrawnLabel('AA', [])).toMatchObject({
      valid: false,
      normalized: null,
    })
    expect(validatePrawnLabel('1', [])).toMatchObject({
      valid: false,
      normalized: null,
    })
    expect(validatePrawnLabel('B', ['A', 'B'])).toMatchObject({
      valid: false,
      normalized: 'B',
    })
  })

  it('sorts Prawns in alphabetical order by Prawn Label (A, B, C…) for Judge scoring (Issue #29)', () => {
    const unsorted = [
      { id: 'p-d', label: 'D' },
      { id: 'p-a', label: 'A' },
      { id: 'p-c', label: 'C' },
      { id: 'p-b', label: 'B' },
    ]
    expect(sortPrawnsByLabel(unsorted).map((p) => p.label)).toEqual([
      'A',
      'B',
      'C',
      'D',
    ])
    // Ensure input is not mutated
    expect(unsorted.map((p) => p.label)).toEqual(['D', 'A', 'C', 'B'])
  })
})

describe('evaluateStartJudgingChecklist (Issues #8, #26)', () => {
  it('lists every unmet requirement by name, including Peelers without a Nominated Judge', () => {
    const result = evaluateStartJudgingChecklist({
      prawns: [
        { id: 'p1', peeler_id: 'peeler-mum', peeler_name: 'Mum', label: 'A' },
        { id: 'p2', peeler_id: 'peeler-nan', peeler_name: 'Nan', label: 'B' },
      ],
      criteriaCount: 2,
      rulesText: 'No knives allowed.',
      judges: [
        { id: 'j1', name: 'Uncle Bob', nominator_peeler_id: 'peeler-mum' },
        { id: 'j2', name: 'Bonus Judge Sam', nominator_peeler_id: null },
      ],
    })

    expect(result.ready).toBe(false)
    expect(result.unmetReasons).toEqual(["Nan hasn't nominated a Judge yet."])
  })

  it('rejects missing, invalid, or duplicate Prawn Labels', () => {
    const missingLabel = evaluateStartJudgingChecklist({
      prawns: [
        { id: 'p1', peeler_id: 'peeler-mum', peeler_name: 'Mum', label: 'A' },
        { id: 'p2', peeler_id: 'peeler-nan', peeler_name: 'Nan', label: null },
      ],
      criteriaCount: 2,
      rulesText: 'Peel cleanly.',
      judges: [
        { id: 'j1', name: 'Uncle Bob', nominator_peeler_id: 'peeler-mum' },
        { id: 'j2', name: 'Auntie Sue', nominator_peeler_id: 'peeler-nan' },
      ],
    })
    expect(missingLabel.ready).toBe(false)
    expect(missingLabel.unmetReasons).toContain("Nan's Prawn needs a Prawn Label (A–Z).")

    const duplicateLabel = evaluateStartJudgingChecklist({
      prawns: [
        { id: 'p1', peeler_id: 'peeler-mum', peeler_name: 'Mum', label: 'C' },
        { id: 'p2', peeler_id: 'peeler-nan', peeler_name: 'Nan', label: 'C' },
      ],
      criteriaCount: 2,
      rulesText: 'Peel cleanly.',
      judges: [
        { id: 'j1', name: 'Uncle Bob', nominator_peeler_id: 'peeler-mum' },
        { id: 'j2', name: 'Auntie Sue', nominator_peeler_id: 'peeler-nan' },
      ],
    })
    expect(duplicateLabel.ready).toBe(false)
    expect(duplicateLabel.unmetReasons).toContain(
      'Prawn Label C is assigned to more than one Prawn.'
    )
  })

  it('passes when all Peelers have a Prawn with a unique Label and a Nominated Judge, plus Criteria and Rules', () => {
    const result = evaluateStartJudgingChecklist({
      prawns: [
        { id: 'p1', peeler_id: 'peeler-mum', peeler_name: 'Mum', label: 'A' },
        { id: 'p2', peeler_id: 'peeler-nan', peeler_name: 'Nan', label: 'B' },
      ],
      criteriaCount: 2,
      rulesText: 'Peel cleanly.',
      judges: [
        { id: 'j1', name: 'Uncle Bob', nominator_peeler_id: 'peeler-mum' },
        { id: 'j2', name: 'Auntie Sue', nominator_peeler_id: 'peeler-nan' },
        { id: 'j3', name: 'Bonus Sam', nominator_peeler_id: null },
      ],
    })

    expect(result.ready).toBe(true)
    expect(result.unmetReasons).toEqual([])
  })
})

describe('computeJudgeProgress (Issue #14)', () => {
  it('reports Not opened, In progress (x of N), and Submitted accurately', () => {
    const prawnIds = ['p1', 'p2']
    const criterionIds = ['c1', 'c2']

    expect(
      computeJudgeProgress({
        openedAt: null,
        submittedAt: null,
        prawnIds,
        criterionIds,
        judgeScores: [],
      })
    ).toEqual({
      kind: 'not_opened',
      label: 'Not opened',
      scoredPrawnsCount: 0,
      totalPrawnsCount: 2,
    })

    expect(
      computeJudgeProgress({
        openedAt: '2026-10-17T10:00:00Z',
        submittedAt: null,
        prawnIds,
        criterionIds,
        judgeScores: [
          { prawn_id: 'p1', criterion_id: 'c1', value: 8 },
          { prawn_id: 'p1', criterion_id: 'c2', value: 9 },
          { prawn_id: 'p2', criterion_id: 'c1', value: 7 },
        ],
      })
    ).toEqual({
      kind: 'in_progress',
      label: 'In progress (1 of 2 prawns scored)',
      scoredPrawnsCount: 1,
      totalPrawnsCount: 2,
    })

    expect(
      computeJudgeProgress({
        openedAt: '2026-10-17T10:00:00Z',
        submittedAt: '2026-10-17T10:15:00Z',
        prawnIds,
        criterionIds,
        judgeScores: [
          { prawn_id: 'p1', criterion_id: 'c1', value: 8 },
          { prawn_id: 'p1', criterion_id: 'c2', value: 9 },
          { prawn_id: 'p2', criterion_id: 'c1', value: 7 },
          { prawn_id: 'p2', criterion_id: 'c2', value: 7 },
        ],
      })
    ).toEqual({
      kind: 'submitted',
      label: 'Submitted',
      scoredPrawnsCount: 2,
      totalPrawnsCount: 2,
    })
  })
})

describe('evaluateJudgeScorecardReview (Issue #12)', () => {
  const prawns = [
    { id: 'p1', label: 'A' },
    { id: 'p2', label: 'B' },
  ]
  const criteria = [
    { id: 'c1', weight: 2 },
    { id: 'c2', weight: 1 },
  ]

  it('defaults Top Pick to the single highest-scoring Prawn without requiring a choice', () => {
    const review = evaluateJudgeScorecardReview({
      prawns,
      criteria,
      scores: [
        { prawn_id: 'p1', criterion_id: 'c1', value: 9 }, // 18 + 8 = 26
        { prawn_id: 'p1', criterion_id: 'c2', value: 8 },
        { prawn_id: 'p2', criterion_id: 'c1', value: 7 }, // 14 + 6 = 20
        { prawn_id: 'p2', criterion_id: 'c2', value: 6 },
      ],
      chosenTopPickPrawnId: null,
    })

    expect(review.allPrawnsComplete).toBe(true)
    expect(review.requiresTopPickChoice).toBe(false)
    expect(review.resolvedTopPickPrawnId).toBe('p1')
    expect(review.canSubmit).toBe(true)
  })

  it('requires an explicit Top Pick choice when two Prawns tie for the highest Judge Total', () => {
    const tiedScores = [
      { prawn_id: 'p1', criterion_id: 'c1', value: 8 }, // 16 + 8 = 24
      { prawn_id: 'p1', criterion_id: 'c2', value: 8 },
      { prawn_id: 'p2', criterion_id: 'c1', value: 9 }, // 18 + 6 = 24
      { prawn_id: 'p2', criterion_id: 'c2', value: 6 },
    ]

    const withoutChoice = evaluateJudgeScorecardReview({
      prawns,
      criteria,
      scores: tiedScores,
      chosenTopPickPrawnId: null,
    })

    expect(withoutChoice.requiresTopPickChoice).toBe(true)
    expect(withoutChoice.canSubmit).toBe(false)

    const withChoice = evaluateJudgeScorecardReview({
      prawns,
      criteria,
      scores: tiedScores,
      chosenTopPickPrawnId: 'p2',
    })

    expect(withChoice.requiresTopPickChoice).toBe(true)
    expect(withChoice.resolvedTopPickPrawnId).toBe('p2')
    expect(withChoice.canSubmit).toBe(true)
  })
})

describe('calculateCompetitionResults (Issues #13, #17)', () => {
  const prawns = [
    { id: 'p1', label: 'A', peeler_id: 'pe1', peeler_name: 'Mum', disqualified: false },
    { id: 'p2', label: 'B', peeler_id: 'pe2', peeler_name: 'Dad', disqualified: false },
    { id: 'p3', label: 'C', peeler_id: 'pe3', peeler_name: 'Jack', disqualified: false },
    { id: 'p4', label: 'D', peeler_id: 'pe4', peeler_name: 'Cheater', disqualified: true },
  ]
  const criteria = [
    { id: 'c1', weight: 1 },
    { id: 'c2', weight: 1 },
  ]

  it('computes Final Score from submitted non-excluded Scorecards, breaks ties by Top Pick count, and shares places when still tied', () => {
    const judges = [
      {
        id: 'j1',
        name: 'Nominated 1',
        nominator_peeler_id: 'pe1',
        submitted_at: '2026-10-17T12:00:00Z',
        excluded: false,
        entered_by_host: false,
        top_pick_prawn_id: 'p1',
      },
      {
        id: 'j2',
        name: 'Bonus 1',
        nominator_peeler_id: null,
        submitted_at: '2026-10-17T12:05:00Z',
        excluded: false,
        entered_by_host: true,
        top_pick_prawn_id: 'p2',
      },
      {
        id: 'j3-draft',
        name: 'Draft Judge',
        nominator_peeler_id: 'pe2',
        submitted_at: null,
        excluded: false,
        entered_by_host: false,
        top_pick_prawn_id: null,
      },
      {
        id: 'j4-excluded',
        name: 'Excluded Judge',
        nominator_peeler_id: 'pe3',
        submitted_at: '2026-10-17T12:10:00Z',
        excluded: true,
        entered_by_host: false,
        top_pick_prawn_id: 'p3',
      },
    ]

    // j1 gives p1=18 (top pick), p2=16, p3=17, p4=20
    // j2 gives p1=16, p2=18 (top pick), p3=17, p4=20
    // Both p1 and p2 have Final Score = 17.0 and 1 Top Pick -> tied for 1st!
    // p3 has Final Score = 17.0 and 0 Top Picks -> 3rd place!
    // p4 is disqualified -> excluded from rankedPrawns but present in disqualifiedPrawns.
    const scores = [
      { judge_id: 'j1', prawn_id: 'p1', criterion_id: 'c1', value: 9 },
      { judge_id: 'j1', prawn_id: 'p1', criterion_id: 'c2', value: 9 },
      { judge_id: 'j1', prawn_id: 'p2', criterion_id: 'c1', value: 8 },
      { judge_id: 'j1', prawn_id: 'p2', criterion_id: 'c2', value: 8 },
      { judge_id: 'j1', prawn_id: 'p3', criterion_id: 'c1', value: 9 },
      { judge_id: 'j1', prawn_id: 'p3', criterion_id: 'c2', value: 8 },
      { judge_id: 'j1', prawn_id: 'p4', criterion_id: 'c1', value: 10 },
      { judge_id: 'j1', prawn_id: 'p4', criterion_id: 'c2', value: 10 },

      { judge_id: 'j2', prawn_id: 'p1', criterion_id: 'c1', value: 8 },
      { judge_id: 'j2', prawn_id: 'p1', criterion_id: 'c2', value: 8 },
      { judge_id: 'j2', prawn_id: 'p2', criterion_id: 'c1', value: 9 },
      { judge_id: 'j2', prawn_id: 'p2', criterion_id: 'c2', value: 9 },
      { judge_id: 'j2', prawn_id: 'p3', criterion_id: 'c1', value: 9 },
      { judge_id: 'j2', prawn_id: 'p3', criterion_id: 'c2', value: 8 },
      { judge_id: 'j2', prawn_id: 'p4', criterion_id: 'c1', value: 10 },
      { judge_id: 'j2', prawn_id: 'p4', criterion_id: 'c2', value: 10 },

      // Draft judge scores should be ignored
      { judge_id: 'j3-draft', prawn_id: 'p3', criterion_id: 'c1', value: 1 },
      { judge_id: 'j3-draft', prawn_id: 'p3', criterion_id: 'c2', value: 1 },

      // Excluded judge scores should be ignored
      { judge_id: 'j4-excluded', prawn_id: 'p3', criterion_id: 'c1', value: 10 },
      { judge_id: 'j4-excluded', prawn_id: 'p3', criterion_id: 'c2', value: 10 },
    ]

    const res = calculateCompetitionResults({
      prawns,
      criteria,
      judges,
      scores,
    })

    expect(res.countedJudges.map((j) => j.id)).toEqual(['j1', 'j2'])
    expect(res.excludedJudges.map((j) => j.id)).toEqual(['j4-excluded'])
    expect(res.disqualifiedPrawns.map((p) => p.prawnId)).toEqual(['p4'])

    expect(res.rankedPrawns).toHaveLength(3)
    expect(res.rankedPrawns[0]).toMatchObject({
      prawnId: 'p1',
      place: 1,
      sharedPlace: true,
      settledByTiebreak: false,
      finalScore: 17,
      topPickCount: 1,
    })
    expect(res.rankedPrawns[1]).toMatchObject({
      prawnId: 'p2',
      place: 1,
      sharedPlace: true,
      settledByTiebreak: false,
      finalScore: 17,
      topPickCount: 1,
    })
    expect(res.rankedPrawns[2]).toMatchObject({
      prawnId: 'p3',
      place: 3,
      sharedPlace: false,
      settledByTiebreak: false,
      finalScore: 17,
      topPickCount: 0,
    })
    expect(res.hasUnsettledSharedPlace).toBe(true)
  })

  it('settles a Shared Place when every prawn in the tied group has a distinct tiebreak_position, keeps partial/duplicate ties shared, and ignores stale tiebreak_position on non-tied prawns (Issue #56)', () => {
    const judges = [
      {
        id: 'j1',
        name: 'Nominated 1',
        nominator_peeler_id: 'pe1',
        submitted_at: '2026-10-17T12:00:00Z',
        excluded: false,
        entered_by_host: false,
        top_pick_prawn_id: 'p1',
      },
      {
        id: 'j2',
        name: 'Bonus 1',
        nominator_peeler_id: null,
        submitted_at: '2026-10-17T12:05:00Z',
        excluded: false,
        entered_by_host: true,
        top_pick_prawn_id: 'p2',
      },
    ]

    // p1 and p2 both score 17.0 with 1 Top Pick (tied at 1st/2nd).
    // p3 scores 15.0 with 0 Top Picks (alone at 3rd).
    const scores = [
      { judge_id: 'j1', prawn_id: 'p1', criterion_id: 'c1', value: 9 },
      { judge_id: 'j1', prawn_id: 'p1', criterion_id: 'c2', value: 9 },
      { judge_id: 'j1', prawn_id: 'p2', criterion_id: 'c1', value: 8 },
      { judge_id: 'j1', prawn_id: 'p2', criterion_id: 'c2', value: 8 },
      { judge_id: 'j1', prawn_id: 'p3', criterion_id: 'c1', value: 8 },
      { judge_id: 'j1', prawn_id: 'p3', criterion_id: 'c2', value: 7 },

      { judge_id: 'j2', prawn_id: 'p1', criterion_id: 'c1', value: 8 },
      { judge_id: 'j2', prawn_id: 'p1', criterion_id: 'c2', value: 8 },
      { judge_id: 'j2', prawn_id: 'p2', criterion_id: 'c1', value: 9 },
      { judge_id: 'j2', prawn_id: 'p2', criterion_id: 'c2', value: 9 },
      { judge_id: 'j2', prawn_id: 'p3', criterion_id: 'c1', value: 8 },
      { judge_id: 'j2', prawn_id: 'p3', criterion_id: 'c2', value: 7 },
    ]

    // 1. Fully settled tie: p2 has tiebreak_position=1, p1 has tiebreak_position=2.
    // p3 has a stale tiebreak_position=1 from an earlier tie, which must be ignored because p3 is not in a tied group.
    const settled = calculateCompetitionResults({
      prawns: [
        { id: 'p1', label: 'A', peeler_id: 'pe1', peeler_name: 'Mum', disqualified: false, tiebreak_position: 2 },
        { id: 'p2', label: 'B', peeler_id: 'pe2', peeler_name: 'Dad', disqualified: false, tiebreak_position: 1 },
        { id: 'p3', label: 'C', peeler_id: 'pe3', peeler_name: 'Jack', disqualified: false, tiebreak_position: 1 },
      ],
      criteria,
      judges,
      scores,
    })

    expect(settled.hasUnsettledSharedPlace).toBe(false)
    expect(settled.rankedPrawns.map((r) => ({
      prawnId: r.prawnId,
      place: r.place,
      sharedPlace: r.sharedPlace,
      settledByTiebreak: r.settledByTiebreak,
    }))).toEqual([
      { prawnId: 'p2', place: 1, sharedPlace: false, settledByTiebreak: true },
      { prawnId: 'p1', place: 2, sharedPlace: false, settledByTiebreak: true },
      { prawnId: 'p3', place: 3, sharedPlace: false, settledByTiebreak: false },
    ])

    // 2. Partially set tie-break (p2 has 1, p1 is null) -> group remains a Shared Place
    const partial = calculateCompetitionResults({
      prawns: [
        { id: 'p1', label: 'A', peeler_id: 'pe1', peeler_name: 'Mum', disqualified: false, tiebreak_position: null },
        { id: 'p2', label: 'B', peeler_id: 'pe2', peeler_name: 'Dad', disqualified: false, tiebreak_position: 1 },
        { id: 'p3', label: 'C', peeler_id: 'pe3', peeler_name: 'Jack', disqualified: false, tiebreak_position: null },
      ],
      criteria,
      judges,
      scores,
    })

    expect(partial.hasUnsettledSharedPlace).toBe(true)
    expect(partial.rankedPrawns[0]).toMatchObject({
      place: 1,
      sharedPlace: true,
      settledByTiebreak: false,
    })
    expect(partial.rankedPrawns[1]).toMatchObject({
      place: 1,
      sharedPlace: true,
      settledByTiebreak: false,
    })

    // 3. Duplicate tiebreak_position within the tied group -> remains a Shared Place
    const duplicate = calculateCompetitionResults({
      prawns: [
        { id: 'p1', label: 'A', peeler_id: 'pe1', peeler_name: 'Mum', disqualified: false, tiebreak_position: 1 },
        { id: 'p2', label: 'B', peeler_id: 'pe2', peeler_name: 'Dad', disqualified: false, tiebreak_position: 1 },
        { id: 'p3', label: 'C', peeler_id: 'pe3', peeler_name: 'Jack', disqualified: false, tiebreak_position: null },
      ],
      criteria,
      judges,
      scores,
    })

    expect(duplicate.hasUnsettledSharedPlace).toBe(true)
    expect(duplicate.rankedPrawns[0].sharedPlace).toBe(true)
    expect(duplicate.rankedPrawns[1].sharedPlace).toBe(true)
    expect(duplicate.tieGroups).toEqual([
      {
        startPlace: 1,
        endPlace: 2,
        settled: false,
        rows: [
          expect.objectContaining({ prawnId: 'p1' }),
          expect.objectContaining({ prawnId: 'p2' }),
        ],
      },
    ])
    expect(settled.tieGroups).toEqual([
      {
        startPlace: 1,
        endPlace: 2,
        settled: true,
        rows: [
          expect.objectContaining({ prawnId: 'p2' }),
          expect.objectContaining({ prawnId: 'p1' }),
        ],
      },
    ])
  })
})

describe('WhatsApp and anonymous storage helpers (Issues #5, #7, #27, #30)', () => {
  it('formats Competition display name without doubling the year (Issue #39)', () => {
    expect(
      formatCompetitionDisplayName({
        name: '2026 Bares Family Prawn Peeling Competition',
        year: 2026,
      })
    ).toBe('2026 Bares Family Prawn Peeling Competition')

    expect(
      formatCompetitionDisplayName({
        name: 'Family Prawn Peeling 2026',
        year: 2026,
      })
    ).toBe('Family Prawn Peeling 2026')

    expect(
      formatCompetitionDisplayName({
        name: 'Bares Family Prawn Peeling Competition',
        year: 2026,
      })
    ).toBe('2026 Bares Family Prawn Peeling Competition')

    // A year-like substring inside a longer number does not count as the year
    expect(
      formatCompetitionDisplayName({
        name: 'Room 120265 Prawn Off',
        year: 2026,
      })
    ).toBe('2026 Room 120265 Prawn Off')
  })

  it('builds the new WhatsApp invite message with or without a Deadline and never doubles the year (Issues #7, #39)', () => {
    const withoutDeadline = buildDefaultWhatsAppMessage({
      judgeName: 'Kate',
      competitionName: '2026 Bares Family Prawn Peeling Competition',
      competitionYear: 2026,
      inviteUrl: 'https://prawn-comp.vercel.app/judge/tok-kate',
    })
    expect(withoutDeadline).toBe(
      "G'day Kate! 🦐🎉\n\nYou're an official Judge for the 2026 Bares Family Prawn Peeling Competition 🏆\n\nJudging looks a little different this year, I've built a website to cast your votes. Select a rating out of 1-10 for each of the key criteria and don't forget to add some comments!\n\nTap the link below to start your judging.\nhttps://prawn-comp.vercel.app/judge/tok-kate"
    )
    expect(withoutDeadline.match(/2026/g)).toHaveLength(1)

    const withDeadline = buildDefaultWhatsAppMessage({
      judgeName: 'Grandpa',
      competitionName: 'Christmas Prawns',
      competitionYear: 2026,
      inviteUrl: 'https://prawn-comp.vercel.app/judge/tok123',
      deadline: '2026-12-25T05:00:00Z',
    })
    const formattedDate = new Date('2026-12-25T05:00:00Z').toLocaleDateString('en-AU', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    })
    expect(withDeadline).toBe(
      `G'day Grandpa! 🦐🎉\n\nYou're an official Judge for the 2026 Christmas Prawns 🏆\n\nJudging looks a little different this year, I've built a website to cast your votes. Select a rating out of 1-10 for each of the key criteria and don't forget to add some comments!\n\n⏰ Try to get your scores in by ${formattedDate}!\n\nTap the link below to start your judging.\nhttps://prawn-comp.vercel.app/judge/tok123`
    )

    expect(buildWhatsAppInviteUrl({ phone: '+61 412 345 678', message: 'Hello' })).toBe(
      'https://wa.me/61412345678?text=Hello'
    )
    expect(buildWhatsAppInviteUrl({ phone: '', message: 'Hello' })).toBe(
      'https://wa.me/?text=Hello'
    )
  })

  it('generates anonymous storage paths with zero original filename leakage', () => {
    const path = generateAnonymousStoragePath({
      competitionId: 'comp-1',
      prawnId: 'prawn-2',
      mimeType: 'image/jpeg',
      randomId: 'uuid-999',
    })
    expect(path).toBe('comp-1/prawn-2/uuid-999.jpg')

    const bannerPath = generateWelcomeBannerStoragePath({
      competitionId: 'comp-1',
      mimeType: 'image/jpeg',
      randomId: 'banner-uuid-123',
    })
    expect(bannerPath).toBe('comp-1/banner/banner-uuid-123.jpg')
  })
})

describe('AI Judge model filter and default selection (Issue #33)', () => {
  const sampleModelsList = [
    {
      name: 'models/gemini-3.8-flash-tts',
      displayName: 'Gemini 3.8 Flash TTS',
      description: 'Expressive text-to-speech model',
      inputTokenLimit: 32_000,
      supportedActions: ['generateContent'],
    },
    {
      name: 'models/gemini-nano-banana-2.1',
      displayName: 'Gemini Nano Banana 2.1',
      description: 'Conversational image generation and editing',
      inputTokenLimit: 131_072,
      supportedActions: ['generateContent'],
    },
    {
      name: 'models/gemini-3-pro-image',
      displayName: 'Nano Banana Pro',
      description: 'High quality image generation',
      inputTokenLimit: 65_536,
      supportedActions: ['generateContent'],
    },
    {
      name: 'models/gemini-embedding-2',
      displayName: 'Gemini Embedding 2',
      description: 'Multimodal embeddings',
      inputTokenLimit: 8_192,
      supportedActions: ['embedContent'],
    },
    {
      name: 'models/gemini-3.8-live',
      displayName: 'Gemini 3.8 Live',
      description: 'Bidirectional voice and video streaming',
      inputTokenLimit: 1_048_576,
      supportedActions: ['bidiGenerateContent'],
    },
    {
      name: 'models/gemini-3.5-transcribe',
      displayName: 'Gemini 3.5 Transcribe',
      description: 'Fast speech-to-text transcription',
      inputTokenLimit: 1_048_576,
      supportedActions: ['generateContent'],
    },
    {
      name: 'models/gemini-omni-1.2-flash',
      displayName: 'Gemini Omni 1.2 Flash',
      description: 'Generative video editing and video creation',
      inputTokenLimit: 1_048_576,
      supportedActions: ['generateContent'],
    },
    {
      name: 'models/gemma-4-31b-it',
      displayName: 'Gemma 4 31B IT',
      description: 'Open weights Gemma model',
      inputTokenLimit: 128_000,
      supportedActions: ['generateContent'],
    },
    {
      name: 'models/gemini-3.5-flash-lite',
      displayName: 'Gemini 3.5 Flash-Lite',
      description: 'Fastest, lowest-cost 3.5 model',
      inputTokenLimit: 1_048_576,
      supportedActions: ['generateContent'],
    },
    {
      name: 'models/gemini-3.8-flash',
      displayName: 'Gemini 3.8 Flash',
      description: 'Fast, balanced multimodal performance',
      inputTokenLimit: 1_048_576,
      supportedActions: ['generateContent'],
    },
    {
      name: 'models/gemini-4-carbon',
      displayName: 'Gemini 4 Carbon',
      description: 'Most capable reasoning model',
      inputTokenLimit: 1_048_576,
      supportedActions: ['generateContent'],
    },
    {
      name: 'models/gemini-4-neon',
      displayName: 'Gemini 4 Neon',
      description: 'Frontier intelligence, fast end-to-end',
      inputTokenLimit: 1_048_576,
      supportedActions: ['generateContent'],
    },
    {
      // No "4" in the id: must still sort with the Gemini 4 family
      name: 'models/gemini-helium',
      displayName: 'Gemini Helium',
      description: 'High-volume, general-purpose model',
      inputTokenLimit: 1_048_576,
      supportedActions: ['generateContent'],
    },
    {
      name: 'models/gemini-4-hydrogen',
      displayName: 'Gemini 4 Hydrogen',
      description: 'Everyday coding and agentic workflows',
      inputTokenLimit: 1_048_576,
      supportedActions: ['generateContent'],
    },
    {
      name: 'models/gemini-3.1-flash-lite',
      displayName: 'Gemini 3.1 Flash-Lite',
      description: 'Cost-efficient lightweight model',
      inputTokenLimit: 500_000,
      supportedActions: ['generateContent'],
    },
  ]

  it('keeps only judge-capable Gemini models and sorts newest first with formatted context size', () => {
    const models = filterAndSortJudgeCapableModels(sampleModelsList)
    expect(models.map((m) => m.id)).toEqual([
      'gemini-4-carbon',
      'gemini-4-neon',
      'gemini-4-hydrogen',
      'gemini-helium',
      'gemini-3.8-flash',
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
    ])
    expect(models[0]).toMatchObject({
      id: 'gemini-4-carbon',
      displayName: 'Gemini 4 Carbon',
      contextSizeLabel: '1M tokens',
    })
    expect(models[6].contextSizeLabel).toBe('500k tokens')
  })

  it('treats named Gemini 4 models as one family, including ids without a version number', () => {
    const models = filterAndSortJudgeCapableModels([
      { name: 'models/gemini-3.8-flash', displayName: 'F', description: '', inputTokenLimit: 1, supportedActions: ['generateContent'] },
      { name: 'models/gemini-helium', displayName: 'H', description: '', inputTokenLimit: 1, supportedActions: ['generateContent'] },
      { name: 'models/gemini-4-argon', displayName: 'A', description: '', inputTokenLimit: 1, supportedActions: ['generateContent'] },
    ])
    // Retired argon still ranks first; helium is not buried at the bottom
    expect(models.map((m) => m.id)).toEqual([
      'gemini-4-argon',
      'gemini-helium',
      'gemini-3.8-flash',
    ])
  })

  it('pre-selects the last-used model when available, or the latest Flash model on first use', () => {
    const models = filterAndSortJudgeCapableModels(sampleModelsList)
    expect(selectDefaultJudgeModel(models, null)).toBe(GEMINI_MODELS.judgeDefault)
    expect(selectDefaultJudgeModel(models, 'gemini-4-carbon')).toBe(
      'gemini-4-carbon'
    )
    expect(selectDefaultJudgeModel(models, 'models/gemini-3.5-flash-lite')).toBe(
      'gemini-3.5-flash-lite'
    )
    // Unknown last-used model falls back to the configured default
    expect(selectDefaultJudgeModel(models, 'gemini-99-nonexistent')).toBe(
      GEMINI_MODELS.judgeDefault
    )
  })

  it('falls back to the latest standard Flash model when the configured default is not on the key', () => {
    const withoutDefault = filterAndSortJudgeCapableModels(
      sampleModelsList.filter(
        (m) => m.name !== `models/${GEMINI_MODELS.judgeDefault}`
      )
    )
    expect(withoutDefault.map((m) => m.id)).not.toContain(
      GEMINI_MODELS.judgeDefault
    )
    expect(selectDefaultJudgeModel(withoutDefault, null)).toBe(
      'gemini-3.8-flash'
    )
  })
})

describe('AI Verdict parsing and validation (Issue #34)', () => {
  const prawns = [
    { id: 'p-a', label: 'A' },
    { id: 'p-b', label: 'B' },
  ]
  const criteria = [
    { id: 'c1', name: 'Clean as a Whistle', weight: 1 },
    { id: 'c2', name: 'In One Piece', weight: 2 },
  ]

  it('accepts a complete, valid AI Verdict and computes AI Judge Totals', async () => {
    const { parseAndValidateAiVerdict } = await import('./domain')
    const validPayload = JSON.stringify({
      prawns: [
        {
          label: 'A',
          scores: [
            { criterion_id: 'c1', value: 8 },
            { criterion_id: 'c2', value: 9 },
          ],
          comment: 'Super clean peel with great tail presentation!',
        },
        {
          label: 'B',
          scores: [
            { criterion_id: 'c1', value: 7 },
            { criterion_id: 'c2', value: 8 },
          ],
          comment: 'Very tidy effort, just a tiny nick near the middle.',
        },
      ],
      top_pick_label: 'A',
      overall_commentary:
        'Judge Robo-Prawn is blown away by the peeling skills today! Prawn A edged ahead with a near-flawless body. Great job everyone!',
    })

    const res = parseAndValidateAiVerdict({
      rawJson: validPayload,
      prawns,
      criteria,
    })

    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.topPickPrawnId).toBe('p-a')
      expect(res.judgeTotalsByPrawnId).toEqual({
        'p-a': 26, // 8*1 + 9*2
        'p-b': 23, // 7*1 + 8*2
      })
      expect(res.scores).toHaveLength(4)
      expect(res.comments).toHaveLength(2)
    }
  })

  it('rejects missing prawns, missing criteria, out-of-range/decimal scores, unknown labels, and invalid Top Pick', async () => {
    const { parseAndValidateAiVerdict } = await import('./domain')

    // 1. Missing prawn B
    const missingPrawn = parseAndValidateAiVerdict({
      rawJson: {
        prawns: [
          {
            label: 'A',
            scores: [
              { criterion_id: 'c1', value: 8 },
              { criterion_id: 'c2', value: 9 },
            ],
            comment: 'Great!',
          },
        ],
        top_pick_label: 'A',
        overall_commentary: 'Overall great!',
      },
      prawns,
      criteria,
    })
    expect(missingPrawn.ok).toBe(false)
    if (!missingPrawn.ok) {
      expect(missingPrawn.error).toContain('Missing Prawn B')
    }

    // 2. Out-of-range or decimal score
    const invalidScore = parseAndValidateAiVerdict({
      rawJson: {
        prawns: [
          {
            label: 'A',
            scores: [
              { criterion_id: 'c1', value: 11 },
              { criterion_id: 'c2', value: 9 },
            ],
            comment: 'Great!',
          },
          {
            label: 'B',
            scores: [
              { criterion_id: 'c1', value: 7 },
              { criterion_id: 'c2', value: 8 },
            ],
            comment: 'Nice!',
          },
        ],
        top_pick_label: 'A',
        overall_commentary: 'Overall great!',
      },
      prawns,
      criteria,
    })
    expect(invalidScore.ok).toBe(false)
    if (!invalidScore.ok) {
      expect(invalidScore.error).toContain('whole number from 1 to 10')
    }

    // 3. Unknown Prawn Label
    const unknownLabel = parseAndValidateAiVerdict({
      rawJson: {
        prawns: [
          {
            label: 'Z',
            scores: [
              { criterion_id: 'c1', value: 8 },
              { criterion_id: 'c2', value: 9 },
            ],
            comment: 'Great!',
          },
        ],
        top_pick_label: 'Z',
        overall_commentary: 'Overall great!',
      },
      prawns,
      criteria,
    })
    expect(unknownLabel.ok).toBe(false)
    if (!unknownLabel.ok) {
      expect(unknownLabel.error).toContain('Unknown Prawn Label')
    }

    // 4. Invalid Top Pick (picking B when A has a higher AI Judge Total)
    const wrongTopPick = parseAndValidateAiVerdict({
      rawJson: {
        prawns: [
          {
            label: 'A',
            scores: [
              { criterion_id: 'c1', value: 9 },
              { criterion_id: 'c2', value: 9 },
            ],
            comment: 'Amazing!',
          },
          {
            label: 'B',
            scores: [
              { criterion_id: 'c1', value: 6 },
              { criterion_id: 'c2', value: 6 },
            ],
            comment: 'Good effort!',
          },
        ],
        top_pick_label: 'B',
        overall_commentary: 'Great competition!',
      },
      prawns,
      criteria,
    })
    expect(wrongTopPick.ok).toBe(false)
    if (!wrongTopPick.ok) {
      expect(wrongTopPick.error).toContain('Invalid Top Pick Prawn B')
    }
  })
})

describe('AI Verdict history & Re-judge rules (Issue #35)', () => {
  it('formats elapsed duration between started_at and finished_at', () => {
    expect(formatAiVerdictDuration(null, null)).toBe('—')
    expect(
      formatAiVerdictDuration(
        '2026-10-18T00:00:00.000Z',
        '2026-10-18T00:00:14.200Z'
      )
    ).toBe('14s')
    expect(
      formatAiVerdictDuration(
        '2026-10-18T00:00:00.000Z',
        '2026-10-18T00:02:05.000Z'
      )
    ).toBe('2m 5s')
  })

  it('allows activating only succeeded verdicts and only while Judging is open', () => {
    expect(
      canActivateAiVerdict({ stage: 'judging', verdictStatus: 'succeeded' })
    ).toEqual({ allowed: true })

    expect(
      canActivateAiVerdict({
        stage: 'judging',
        verdictStatus: 'succeeded',
        isAlreadyActive: true,
      }).allowed
    ).toBe(false)

    expect(
      canActivateAiVerdict({ stage: 'judging', verdictStatus: 'failed' }).allowed
    ).toBe(false)

    expect(
      canActivateAiVerdict({ stage: 'judging', verdictStatus: 'running' })
        .allowed
    ).toBe(false)

    expect(
      canActivateAiVerdict({ stage: 'closed', verdictStatus: 'succeeded' })
        .allowed
    ).toBe(false)

    expect(
      canActivateAiVerdict({ stage: 'setup', verdictStatus: 'succeeded' })
        .allowed
    ).toBe(false)
  })
})

describe('Count AI Judge in results (Issue #36)', () => {
  const prawns = [
    {
      id: 'pA',
      label: 'A',
      peeler_id: 'pe1',
      peeler_name: 'Alice',
      disqualified: false,
    },
    {
      id: 'pB',
      label: 'B',
      peeler_id: 'pe2',
      peeler_name: 'Bob',
      disqualified: false,
    },
  ]
  const criteria = [
    { id: 'c1', weight: 1 },
    { id: 'c2', weight: 1 },
  ]
  const judges = [
    {
      id: 'j1',
      name: 'Judge One',
      nominator_peeler_id: 'pe1',
      submitted_at: '2026-10-18T01:00:00Z',
      excluded: false,
      entered_by_host: false,
      top_pick_prawn_id: 'pA',
    },
    {
      id: 'j2',
      name: 'Judge Two',
      nominator_peeler_id: 'pe2',
      submitted_at: '2026-10-18T01:05:00Z',
      excluded: false,
      entered_by_host: false,
      top_pick_prawn_id: 'pB',
    },
  ]
  // Human judges give Prawn A and Prawn B identical Final Scores (16.00) and 1 Top Pick each -> shared 1st place (=1)
  const humanScores = [
    { judge_id: 'j1', prawn_id: 'pA', criterion_id: 'c1', value: 9 },
    { judge_id: 'j1', prawn_id: 'pA', criterion_id: 'c2', value: 9 }, // 18
    { judge_id: 'j1', prawn_id: 'pB', criterion_id: 'c1', value: 7 },
    { judge_id: 'j1', prawn_id: 'pB', criterion_id: 'c2', value: 7 }, // 14
    { judge_id: 'j2', prawn_id: 'pA', criterion_id: 'c1', value: 7 },
    { judge_id: 'j2', prawn_id: 'pA', criterion_id: 'c2', value: 7 }, // 14
    { judge_id: 'j2', prawn_id: 'pB', criterion_id: 'c1', value: 9 },
    { judge_id: 'j2', prawn_id: 'pB', criterion_id: 'c2', value: 9 }, // 18
  ]

  it('leaves results completely unchanged when countedAiVerdict is null (not counted)', () => {
    const res = calculateCompetitionResults({
      prawns,
      criteria,
      judges,
      scores: humanScores,
      countedAiVerdict: null,
    })

    expect(res.countedJudges).toHaveLength(2)
    expect(res.rankedPrawns).toHaveLength(2)
    expect(res.rankedPrawns[0]).toMatchObject({
      prawnId: 'pA',
      finalScore: 16,
      topPickCount: 1,
      place: 1,
      sharedPlace: true,
    })
    expect(res.rankedPrawns[1]).toMatchObject({
      prawnId: 'pB',
      finalScore: 16,
      topPickCount: 1,
      place: 1,
      sharedPlace: true,
    })
  })

  it('includes the Active AI Verdict as one extra scorecard in Final Score averages and Top Pick tie-breaks when counted', () => {
    // Case 1: AI Verdict gives both Prawns 16 (keeps Final Score tied at 16.00), but picks Prawn B as Top Pick -> breaks the tie in favour of Prawn B!
    const tieBreakRes = calculateCompetitionResults({
      prawns,
      criteria,
      judges,
      scores: humanScores,
      countedAiVerdict: {
        id: 'v1',
        modelId: 'gemini-3.8-flash',
        topPickPrawnId: 'pB',
        scores: [
          { prawn_id: 'pA', criterion_id: 'c1', value: 8 },
          { prawn_id: 'pA', criterion_id: 'c2', value: 8 }, // 16
          { prawn_id: 'pB', criterion_id: 'c1', value: 8 },
          { prawn_id: 'pB', criterion_id: 'c2', value: 8 }, // 16
        ],
      },
    })

    expect(tieBreakRes.countedJudges).toHaveLength(3)
    expect(tieBreakRes.countedJudges[2]).toMatchObject({
      id: 'ai-judge',
      isAiJudge: true,
    })
    expect(tieBreakRes.rankedPrawns[0]).toMatchObject({
      prawnId: 'pB',
      finalScore: 16,
      topPickCount: 2,
      place: 1,
      sharedPlace: false,
    })
    expect(tieBreakRes.rankedPrawns[1]).toMatchObject({
      prawnId: 'pA',
      finalScore: 16,
      topPickCount: 1,
      place: 2,
      sharedPlace: false,
    })

    // Case 2: AI Verdict shifts Final Score average (Prawn A gets 20 -> avg (18+14+20)/3 = 17.33; Prawn B gets 14 -> avg (14+18+14)/3 = 15.33)
    const scoreShiftRes = calculateCompetitionResults({
      prawns,
      criteria,
      judges,
      scores: humanScores,
      countedAiVerdict: {
        id: 'v2',
        modelId: 'gemini-3.8-pro',
        topPickPrawnId: 'pA',
        scores: [
          { prawn_id: 'pA', criterion_id: 'c1', value: 10 },
          { prawn_id: 'pA', criterion_id: 'c2', value: 10 }, // 20
          { prawn_id: 'pB', criterion_id: 'c1', value: 7 },
          { prawn_id: 'pB', criterion_id: 'c2', value: 7 }, // 14
        ],
      },
    })

    expect(scoreShiftRes.rankedPrawns[0]).toMatchObject({
      prawnId: 'pA',
      finalScore: 17.33,
      topPickCount: 2,
      place: 1,
      sharedPlace: false,
    })
    expect(scoreShiftRes.rankedPrawns[1]).toMatchObject({
      prawnId: 'pB',
      finalScore: 15.33,
      topPickCount: 1,
      place: 2,
      sharedPlace: false,
    })
  })
})

describe('Peeler Past Wins validation and formatting (Issue #42)', () => {
  it('accepts valid 4-digit years up to the current year and rejects non-numeric, non-4-digit, or future years', () => {
    expect(validatePastWinYear('2023', 2026)).toEqual({
      valid: true,
      year: 2023,
    })
    expect(validatePastWinYear(2026, 2026)).toEqual({
      valid: true,
      year: 2026,
    })

    const nonNumeric = validatePastWinYear('abcd', 2026)
    expect(nonNumeric.valid).toBe(false)
    expect(nonNumeric.error).toContain('4-digit year')

    const threeDigit = validatePastWinYear('999', 2026)
    expect(threeDigit.valid).toBe(false)
    expect(threeDigit.error).toContain('4-digit year')

    const fiveDigit = validatePastWinYear('20260', 2026)
    expect(fiveDigit.valid).toBe(false)
    expect(fiveDigit.error).toContain('4-digit year')

    const future = validatePastWinYear('2027', 2026)
    expect(future.valid).toBe(false)
    expect(future.error).toContain('future')
  })

  it('formats conflict messages naming the current holder or duplicate for the same Peeler, and sorts Past Wins oldest to newest', () => {
    expect(
      formatPastWinConflictError({
        year: 2019,
        holderPeelerId: 'peeler-tom',
        targetPeelerId: 'peeler-kate',
        holderName: 'Tom',
      })
    ).toBe("2019 is already recorded as Tom's win — remove it from Tom first.")

    expect(
      formatPastWinConflictError({
        year: 2019,
        holderPeelerId: 'peeler-kate',
        targetPeelerId: 'peeler-kate',
        holderName: 'Kate',
      })
    ).toBe('Kate already has 2019 recorded as a Past Win.')

    const sorted = sortPastWinsAscending([
      { id: 'w2', peeler_id: 'p1', year: 2023 },
      { id: 'w1', peeler_id: 'p1', year: 2019 },
      { id: 'w3', peeler_id: 'p1', year: 2021 },
    ])
    expect(sorted.map((w) => w.year)).toEqual([2019, 2021, 2023])
  })

  it('resolves one-tap champion Past Win status for a Closed competition (Issue #57)', async () => {
    const { resolveChampionPastWinStatus } = await import('./domain')

    const winnerRow = {
      place: 1,
      sharedPlace: false,
      settledByTiebreak: false,
      prawnId: 'p1',
      label: 'A',
      peelerId: 'pe-kate',
      peelerName: 'Kate',
      disqualified: false,
      finalScore: 34.5,
      topPickCount: 3,
      judgeTotals: {},
    }

    // 1. Not Closed -> hidden
    expect(
      resolveChampionPastWinStatus({
        stage: 'judging',
        competitionYear: 2026,
        rankedPrawns: [winnerRow],
        pastWins: [],
      })
    ).toEqual({ kind: 'hidden' })

    // 2. Closed, but 1st place is a Shared Place -> hidden
    expect(
      resolveChampionPastWinStatus({
        stage: 'closed',
        competitionYear: 2026,
        rankedPrawns: [{ ...winnerRow, sharedPlace: true }],
        pastWins: [],
      })
    ).toEqual({ kind: 'hidden' })

    // 3. Closed, but 1st place has no Final Score -> hidden
    expect(
      resolveChampionPastWinStatus({
        stage: 'closed',
        competitionYear: 2026,
        rankedPrawns: [{ ...winnerRow, finalScore: null }],
        pastWins: [],
      })
    ).toEqual({ kind: 'hidden' })

    // 4. Closed, unambiguous 1st place, year not yet recorded -> can_record
    expect(
      resolveChampionPastWinStatus({
        stage: 'closed',
        competitionYear: 2026,
        rankedPrawns: [winnerRow],
        pastWins: [{ id: 'w1', peeler_id: 'pe-kate', year: 2023 }],
      })
    ).toEqual({
      kind: 'can_record',
      winnerPeelerId: 'pe-kate',
      winnerPeelerName: 'Kate',
      year: 2026,
    })

    // 5. Closed, already recorded for the winning Peeler -> already_recorded_for_winner
    expect(
      resolveChampionPastWinStatus({
        stage: 'closed',
        competitionYear: 2026,
        rankedPrawns: [winnerRow],
        pastWins: [{ id: 'w2', peeler_id: 'pe-kate', year: 2026 }],
      })
    ).toEqual({
      kind: 'already_recorded_for_winner',
      winnerPeelerId: 'pe-kate',
      winnerPeelerName: 'Kate',
      year: 2026,
    })

    // 6. Closed, already recorded for a different Peeler -> can_record (server action surfaces conflict error on click)
    expect(
      resolveChampionPastWinStatus({
        stage: 'closed',
        competitionYear: 2026,
        rankedPrawns: [winnerRow],
        pastWins: [{ id: 'w3', peeler_id: 'pe-tom', year: 2026 }],
      })
    ).toEqual({
      kind: 'can_record',
      winnerPeelerId: 'pe-kate',
      winnerPeelerName: 'Kate',
      year: 2026,
    })
  })
})

describe('AI Judge model picker failure warnings (Issue #46)', () => {
  it('shows the saved plain-English reason for a Claude model, not a Gemini one', () => {
    const warnings = resolveModelFailureWarnings([
      {
        model_id: 'claude-opus-5-6',
        status: 'failed',
        started_at: '2026-12-20T10:00:00Z',
        error_message: 'The Claude account is out of credit.',
        raw_error_code: 400,
        raw_error_status: 'invalid_request_error',
        raw_error_message: 'Your credit balance is too low',
      },
    ])
    expect(JSON.stringify([...Object.entries(warnings)])).toContain('The Claude account is out of credit.')
  })

  it('warns when a model’s latest verdict in this Competition failed, and shows no warning when its latest verdict succeeded or it has no runs', () => {
    const warnings = resolveModelFailureWarnings([
      // gemini-3.8-flash failed earlier, then succeeded later -> NO warning
      {
        model_id: 'gemini-3.8-flash',
        status: 'failed',
        started_at: '2026-10-17T22:51:00Z',
        error_message:
          '500 The model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.',
      },
      {
        model_id: 'gemini-3.8-flash',
        status: 'succeeded',
        started_at: '2026-10-19T06:33:00Z',
        error_message: null,
      },
      // gemini-4-argon failed most recently -> warning with friendly reason
      {
        model_id: 'models/gemini-4-argon',
        status: 'failed',
        started_at: '2026-10-22T06:55:00Z',
        error_message:
          'There was a problem processing your request. You will not be charged.',
      },
      // gemini-3.5-flash failed with 429 most recently -> warning with friendly reason
      {
        model_id: 'gemini-3.5-flash',
        status: 'failed',
        started_at: '2026-10-17T23:01:00Z',
        raw_error_code: 429,
        raw_error_status: 'RESOURCE_EXHAUSTED',
        raw_error_message: 'Too many requests',
        error_message: 'Too many requests. Wait a minute and try again.',
      },
    ])

    expect(warnings['gemini-3.8-flash']).toBeUndefined()
    expect(warnings['gemini-4-argon']).toBe(
      "Failed last time: This model didn't accept the request. Try a Flash model."
    )
    expect(warnings['gemini-3.5-flash']).toBe(
      'Failed last time: Too many requests. Wait a minute and try again.'
    )
  })
})

describe('Competition Location & Places API (New) helpers (Issue #71)', () => {
  it('copies the most recent previous competition Location on create and normalizes Location inputs', async () => {
    const {
      resolveInitialCompetitionLocation,
      normalizeCompetitionLocationInput,
    } = await import('./domain')

    // 1. Copies from explicit copySource when present
    expect(
      resolveInitialCompetitionLocation({
        copySourceLocation: {
          location_nickname: "Nan's backyard",
          location_address: '12 Ocean View Rd, Manly NSW 2095, Australia',
          location_place_id: 'ChIJ123',
          location_lat: -33.7969,
          location_lng: 151.284,
        },
        mostRecentPreviousLocation: {
          location_nickname: 'Old spot',
          location_address: '1 Main St',
          location_place_id: 'ChIJ999',
          location_lat: -34.0,
          location_lng: 150.0,
        },
      })
    ).toEqual({
      location_nickname: "Nan's backyard",
      location_address: '12 Ocean View Rd, Manly NSW 2095, Australia',
      location_place_id: 'ChIJ123',
      location_lat: -33.7969,
      location_lng: 151.284,
    })

    // 2. Falls back to most recent previous competition Location when no copySource is chosen
    expect(
      resolveInitialCompetitionLocation({
        copySourceLocation: null,
        mostRecentPreviousLocation: {
          location_nickname: "Nan's backyard",
          location_address: '12 Ocean View Rd, Manly NSW 2095, Australia',
          location_place_id: 'ChIJ123',
          location_lat: -33.7969,
          location_lng: 151.284,
        },
      })
    ).toEqual({
      location_nickname: "Nan's backyard",
      location_address: '12 Ocean View Rd, Manly NSW 2095, Australia',
      location_place_id: 'ChIJ123',
      location_lat: -33.7969,
      location_lng: 151.284,
    })

    // 3. Normalizes free-text nickname & optional address details
    expect(
      normalizeCompetitionLocationInput({
        nickname: "  Nan's backyard  ",
        address: '  12 Ocean View Rd  ',
        placeId: '  ChIJ123  ',
        lat: '-33.7969',
        lng: '151.284',
      })
    ).toEqual({
      location_nickname: "Nan's backyard",
      location_address: '12 Ocean View Rd',
      location_place_id: 'ChIJ123',
      location_lat: -33.7969,
      location_lng: 151.284,
    })
  })

  it('builds requests and parses responses for Google Places API (New) Autocomplete and Place Details', async () => {
    const {
      buildGooglePlacesAutocompleteRequest,
      parseGooglePlacesAutocompleteResponse,
      buildGooglePlaceDetailsRequest,
      parseGooglePlaceDetailsResponse,
    } = await import('./domain')

    expect(buildGooglePlacesAutocompleteRequest({ query: '   ' })).toBeNull()

    const autoReq = buildGooglePlacesAutocompleteRequest({
      query: '12 Ocean View Rd, Manly',
      sessionToken: 'sess-abc',
    })
    expect(autoReq).toEqual({
      url: 'https://places.googleapis.com/v1/places:autocomplete',
      method: 'POST',
      fieldMask:
        'suggestions.placePrediction.placeId,suggestions.placePrediction.text.text,suggestions.placePrediction.structuredFormat.mainText.text,suggestions.placePrediction.structuredFormat.secondaryText.text',
      body: {
        input: '12 Ocean View Rd, Manly',
        sessionToken: 'sess-abc',
      },
    })

    const suggestions = parseGooglePlacesAutocompleteResponse({
      suggestions: [
        {
          placePrediction: {
            placeId: 'ChIJ123',
            text: { text: '12 Ocean View Rd, Manly NSW, Australia' },
            structuredFormat: {
              mainText: { text: '12 Ocean View Rd' },
              secondaryText: { text: 'Manly NSW, Australia' },
            },
          },
        },
      ],
    })
    expect(suggestions).toEqual([
      {
        placeId: 'ChIJ123',
        primaryText: '12 Ocean View Rd',
        secondaryText: 'Manly NSW, Australia',
        fullText: '12 Ocean View Rd, Manly NSW, Australia',
      },
    ])

    const detailsReq = buildGooglePlaceDetailsRequest({
      placeId: 'ChIJ123',
      sessionToken: 'sess-abc',
    })
    expect(detailsReq).toEqual({
      url: 'https://places.googleapis.com/v1/places/ChIJ123?sessionToken=sess-abc',
      method: 'GET',
      fieldMask: 'id,formattedAddress,location',
    })

    expect(
      parseGooglePlaceDetailsResponse({
        id: 'ChIJ123',
        formattedAddress: '12 Ocean View Rd, Manly NSW 2095, Australia',
        location: {
          latitude: -33.7969,
          longitude: 151.284,
        },
      })
    ).toEqual({
      placeId: 'ChIJ123',
      formattedAddress: '12 Ocean View Rd, Manly NSW 2095, Australia',
      lat: -33.7969,
      lng: 151.284,
    })
  })
})

describe('Competition Moments validation, storage path, and ordering (Issue #74)', () => {
  it('validates that a Moment has at least text or media, generates storage paths, and reorders Moments cleanly', async () => {
    const {
      validateCompetitionMomentInput,
      generateCompetitionMomentStoragePath,
      reorderCompetitionMoments,
    } = await import('./domain')

    // 1. Neither text nor media -> invalid
    expect(
      validateCompetitionMomentInput({
        text: '   ',
        mediaPath: null,
        mediaKind: null,
      })
    ).toEqual({
      valid: false,
      error: 'A Moment must include a description, a photo/video, or both.',
    })

    // 2. Text only -> valid
    expect(
      validateCompetitionMomentInput({
        text: '  Uncle Bob wore a giant foam prawn hat!  ',
        mediaPath: null,
        mediaKind: null,
      })
    ).toEqual({
      valid: true,
      normalizedText: 'Uncle Bob wore a giant foam prawn hat!',
      mediaPath: null,
      mediaKind: null,
      mimeType: null,
    })

    // 3. Media only -> valid
    expect(
      validateCompetitionMomentInput({
        text: '',
        mediaPath: 'comp-1/moments/m1/clip.mp4',
        mediaKind: 'video',
        mimeType: 'video/mp4',
      })
    ).toEqual({
      valid: true,
      normalizedText: null,
      mediaPath: 'comp-1/moments/m1/clip.mp4',
      mediaKind: 'video',
      mimeType: 'video/mp4',
    })

    // 4. Both text and media -> valid
    expect(
      validateCompetitionMomentInput({
        text: 'Morning present handover chaos',
        mediaPath: 'comp-1/moments/m1/photo.jpg',
        mediaKind: 'photo',
        mimeType: 'image/jpeg',
      })
    ).toEqual({
      valid: true,
      normalizedText: 'Morning present handover chaos',
      mediaPath: 'comp-1/moments/m1/photo.jpg',
      mediaKind: 'photo',
      mimeType: 'image/jpeg',
    })

    // 5. Storage path generation
    expect(
      generateCompetitionMomentStoragePath({
        competitionId: 'comp-2026',
        momentId: 'mom-1',
        mimeType: 'image/jpeg',
        randomId: 'rnd123',
      })
    ).toBe('comp-2026/moments/mom-1/rnd123.jpg')

    expect(
      generateCompetitionMomentStoragePath({
        competitionId: 'comp-2026',
        momentId: 'mom-2',
        mimeType: 'video/mp4',
        randomId: 'rnd456',
      })
    ).toBe('comp-2026/moments/mom-2/rnd456.mp4')

    // 6. Reorder helper
    const items = [
      { id: 'm1', sort_order: 0 },
      { id: 'm2', sort_order: 1 },
      { id: 'm3', sort_order: 2 },
    ]
    expect(reorderCompetitionMoments(items, 'm2', 'up')).toEqual([
      { id: 'm2', sort_order: 0 },
      { id: 'm1', sort_order: 1 },
      { id: 'm3', sort_order: 2 },
    ])
    expect(reorderCompetitionMoments(items, 'm2', 'down')).toEqual([
      { id: 'm1', sort_order: 0 },
      { id: 'm3', sort_order: 1 },
      { id: 'm2', sort_order: 2 },
    ])
  })
})

describe('Judge progress for the AI Judge (SPEC-v13)', () => {
  const judge = (id: string, submitted_at: string | null, excluded = false) => ({
    id,
    name: id,
    submitted_at,
    excluded,
  })
  const judges = [
    judge('early', '2026-12-25T01:00:00Z'),
    judge('late', '2026-12-25T03:00:00Z'),
    judge('slow', null),
    judge('out', '2026-12-25T03:00:00Z', true),
  ]

  it('splits the counted Judges into submitted and waiting', () => {
    const progress = summarizeJudgeProgress(judges)
    expect(progress.submitted.map((j) => j.id)).toEqual(['early', 'late'])
    expect(progress.waiting.map((j) => j.id)).toEqual(['slow'])
    expect(progress.total).toBe(3)
  })

  it('counts only Judges who submitted after the verdict started', () => {
    expect(countJudgesSubmittedSince(judges, '2026-12-25T02:00:00Z')).toBe(1)
    expect(countJudgesSubmittedSince(judges, '2026-12-25T04:00:00Z')).toBe(0)
  })

  it('treats any unknown tone as Family', () => {
    expect(normalizeAiJudgeTone('adult')).toBe('adult')
    expect(normalizeAiJudgeTone('ADULT')).toBe('family')
    expect(normalizeAiJudgeTone(null)).toBe('family')
  })
})
