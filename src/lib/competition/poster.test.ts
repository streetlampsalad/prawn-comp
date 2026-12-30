import { describe, expect, it } from 'vitest'
import { calculateCompetitionResults } from './domain'
import {
  MAX_KEPT_POSTERS,
  MAX_POSTER_IMAGES,
  MAX_POSTER_PROMPT_CHARS,
  buildPosterEditPrompt,
  buildPosterFacts,
  buildPosterPrompt,
  canCreatePoster,
  computePosterFingerprint,
  generatePosterStoragePath,
  listPosterPaths,
  parsePosterPath,
  posterTextBlocks,
  selectPosterPortraitIds,
  validatePosterRequest,
} from './poster'

const NAMES = ['Ann', 'Bob', 'Cat', 'Dan']

/** Judge totals per peeler decide the order; `dq` removes one from the Ranking. */
function results(
  totals: number[],
  options: { dq?: string; tiebreak?: Record<string, number>; topPick?: string | null } = {},
) {
  const names = NAMES.length >= totals.length ? NAMES : totals.map((_, i) => `Peeler ${i + 1}`)
  const prawns = totals.map((_, i) => ({
    id: `r${i}`,
    label: String.fromCharCode(65 + i),
    peeler_id: `p${i}`,
    peeler_name: names[i],
    disqualified: names[i] === options.dq,
    tiebreak_position: options.tiebreak?.[names[i]] ?? null,
  }))
  return calculateCompetitionResults({
    prawns,
    criteria: [{ id: 'c', weight: 1 }],
    judges: [
      {
        id: 'j',
        name: 'Judge',
        nominator_peeler_id: null,
        submitted_at: '2026-12-25T00:00:00Z',
        excluded: false,
        entered_by_host: false,
        top_pick_prawn_id: options.topPick ?? null,
      },
    ],
    scores: totals.map((value, i) => ({ judge_id: 'j', prawn_id: `r${i}`, criterion_id: 'c', value })),
  })
}

const factsFor = (summary: ReturnType<typeof results>) =>
  buildPosterFacts({ competition: { name: 'Prawn Cup', year: 2026 }, results: summary })

describe('buildPosterFacts', () => {
  it('lists the ranking first to last with whole scores and Prawn Labels', () => {
    const facts = factsFor(results([7, 9, 8]))

    expect(facts.title).toBe('2026 Prawn Cup')
    expect(facts.rows.map((r) => [r.ordinal, r.name, r.prawnLabel, r.score, r.topPicks])).toEqual([
      ['1st', 'Bob', 'B', '9', 1],
      ['2nd', 'Cat', 'C', '8', 0],
      ['3rd', 'Ann', 'A', '7', 0],
    ])
    expect(facts.disqualified).toEqual([])
  })

  it('keeps disqualified Peelers out of the rows and names them apart', () => {
    const facts = factsFor(results([7, 9, 8], { dq: 'Bob' }))

    expect(facts.rows.map((r) => r.name)).toEqual(['Cat', 'Ann'])
    expect(facts.disqualified).toEqual(['Bob'])
  })

  it('follows a Host Tie-break', () => {
    const facts = factsFor(results([8, 8], { topPick: null, tiebreak: { Ann: 2, Bob: 1 } }))

    expect(facts.rows.map((r) => r.name)).toEqual(['Bob', 'Ann'])
    expect(facts.rows.map((r) => r.ordinal)).toEqual(['1st', '2nd'])
  })

  it('tidies names so they cannot break the quoting in a prompt', () => {
    const summary = results([9])
    summary.rankedPrawns[0].peelerName = '  Sam "Shrimp"\n Lee '

    expect(factsFor(summary).rows[0].name).toBe("Sam 'Shrimp' Lee")
  })
})

describe('posterTextBlocks', () => {
  it('writes the champion, the others and the Hall of Shame', () => {
    const facts = factsFor(results([7, 9, 8, 2], { dq: 'Dan', topPick: 'r1' }))

    expect(posterTextBlocks(facts)).toEqual([
      ['2026 Prawn Cup'],
      ['CHAMPION', 'Bob', 'Score 9 · Prawn B · 1 Top Pick'],
      ['2nd', 'Cat', 'Score 8 · Prawn C'],
      ['3rd', 'Ann', 'Score 7 · Prawn A'],
      ['Hall of Shame: Dan'],
    ])
  })

  it('counts more than one Top Pick and copes with no Final Score', () => {
    const facts = factsFor(results([9, 8]))
    facts.rows[0].topPicks = 3
    facts.rows[1].score = null

    expect(posterTextBlocks(facts)[1][2]).toBe('Score 9 · Prawn A · 3 Top Picks')
    expect(posterTextBlocks(facts)[2][2]).toBe('Prawn B')
  })
})

describe('canCreatePoster', () => {
  it('allows a Closed Competition with a settled Ranking', () => {
    expect(canCreatePoster({ stage: 'closed', results: results([9, 8]) })).toEqual({ allowed: true })
  })

  it.each(['setup', 'judging'] as const)('refuses during %s', (stage) => {
    expect(canCreatePoster({ stage, results: results([9]) })).toMatchObject({
      allowed: false,
      reason: expect.stringMatching(/close/i),
    })
  })

  it('refuses without a scored Prawn', () => {
    const unscored = calculateCompetitionResults({
      prawns: [{ id: 'r', label: 'A', peeler_id: 'p', peeler_name: 'Ann', disqualified: false }],
      criteria: [],
      judges: [],
      scores: [],
    })

    expect(canCreatePoster({ stage: 'closed', results: unscored })).toMatchObject({
      allowed: false,
      reason: expect.stringMatching(/final score/i),
    })
  })

  it('refuses while a Shared Place is unsettled', () => {
    expect(canCreatePoster({ stage: 'closed', results: results([8, 8]) })).toMatchObject({
      allowed: false,
      reason: expect.stringMatching(/tie-break/i),
    })
  })
})

describe('selectPosterPortraitIds', () => {
  it('keeps ranking order and skips Peelers with no cartoon', () => {
    const facts = factsFor(results([7, 9, 8]))

    expect(selectPosterPortraitIds({ facts, readyPeelerIds: new Set(['p0', 'p1']) })).toEqual([
      'p1',
      'p0',
    ])
  })

  it('drops the lowest placed beyond what the model takes', () => {
    const facts = factsFor(results(Array.from({ length: 16 }, (_, i) => 16 - i)))
    const ready = new Set(facts.rows.map((r) => r.peelerId))

    const ids = selectPosterPortraitIds({ facts, readyPeelerIds: ready })

    expect(ids).toHaveLength(MAX_POSTER_IMAGES)
    expect(ids[0]).toBe('p0')
    expect(ids).not.toContain('p15')
    expect(selectPosterPortraitIds({ facts, readyPeelerIds: ready, reserved: 1 })).toHaveLength(
      MAX_POSTER_IMAGES - 1,
    )
  })
})

describe('buildPosterPrompt', () => {
  const facts = factsFor(results([7, 9, 8, 2], { dq: 'Dan' }))
  const prompt = buildPosterPrompt({ facts, portraitPeelerIds: ['p1', 'p0'], hostPrompt: '' })

  it('ties each attached picture to one person', () => {
    expect(prompt).toContain('Attached image 1 is the cartoon portrait of Bob, the champion')
    expect(prompt).toContain('Attached image 2 is the cartoon portrait of Ann, in 3rd place')
  })

  it('draws a prawn, not an invented face, for a Peeler with no cartoon', () => {
    expect(prompt).toMatch(/No portrait is attached for Cat.*cartoon prawn/)
    expect(prompt).not.toMatch(/No portrait is attached for Dan/)
  })

  it('quotes every line to letter and allows no others', () => {
    for (const block of posterTextBlocks(facts)) {
      for (const line of block) expect(prompt).toContain(`"${line}"`)
    }
    expect(prompt).toMatch(/no other words, letters or numbers/i)
  })

  it('asks for a tall phone poster with the champion on top and no hands on prawns', () => {
    expect(prompt).toMatch(/9:16/)
    expect(prompt).toMatch(/champion.*top/i)
    expect(prompt).toMatch(/may not use their hands/i)
    expect(prompt).not.toMatch(/Host's description/)
  })

  it("adds the Host's description", () => {
    expect(
      buildPosterPrompt({ facts, portraitPeelerIds: [], hostPrompt: '  80s action film ' }),
    ).toMatch(/Host's description.*80s action film/)
  })
})

describe('buildPosterEditPrompt', () => {
  it('leaves anyone without an attached cartoon as they are on the poster', () => {
    const facts = factsFor(results([7, 9]))

    // Bob's cartoon can miss out here: the poster being changed takes one of the model's slots.
    const prompt = buildPosterEditPrompt({ facts, portraitPeelerIds: ['p0'], change: 'x' })

    expect(prompt).toMatch(/No portrait is attached for Bob.*exactly as they are.*image 1/)
    expect(prompt).not.toMatch(/cartoon prawn character/)
  })

  it('makes one change and repeats every fact, numbering cartoons after the poster', () => {
    const facts = factsFor(results([7, 9]))

    const prompt = buildPosterEditPrompt({
      facts,
      portraitPeelerIds: ['p1'],
      change: ' fix the score ',
    })

    expect(prompt).toContain('Attached image 1 is the current results poster')
    expect(prompt).toContain('fix the score')
    expect(prompt).toContain('Attached image 2 is the cartoon portrait of Bob')
    expect(prompt).toContain('"Score 9 · Prawn B · 1 Top Pick"')
  })
})

describe('validatePosterRequest', () => {
  const path = 'c1/posters/1765000000000-0123456789abcdef.jpg'

  it('accepts a draw and a change', () => {
    expect(validatePosterRequest({ competitionId: 'c1', description: '' })).toEqual({ ok: true })
    expect(
      validatePosterRequest({ competitionId: 'c1', description: '', edit: { path, change: 'x' } }),
    ).toEqual({ ok: true })
  })

  it.each([
    ['a bad Competition', { competitionId: '../x', description: '' }],
    ['a long description', { competitionId: 'c1', description: 'x'.repeat(MAX_POSTER_PROMPT_CHARS + 1) }],
    ['an empty change', { competitionId: 'c1', description: '', edit: { path, change: '  ' } }],
    [
      "another Competition's poster",
      { competitionId: 'c2', description: '', edit: { path, change: 'x' } },
    ],
  ])('refuses %s', (_name, request) => {
    expect(validatePosterRequest(request).ok).toBe(false)
  })
})

describe('poster storage paths', () => {
  const fingerprint = computePosterFingerprint(factsFor(results([9, 8])))

  it('carries when it was drawn and which results it shows', () => {
    const path = generatePosterStoragePath({ competitionId: 'c1', createdAt: 1765000000000, fingerprint })

    expect(path).toBe(`c1/posters/1765000000000-${fingerprint}.jpg`)
    expect(parsePosterPath('c1', path)).toEqual({ createdAt: 1765000000000, fingerprint })
    expect(parsePosterPath('c2', path)).toBeNull()
    expect(parsePosterPath('c1', 'c1/posters/../song/a.jpg')).toBeNull()
  })

  it('changes the fingerprint when the results change', () => {
    expect(computePosterFingerprint(factsFor(results([9, 8])))).toBe(fingerprint)
    expect(computePosterFingerprint(factsFor(results([9, 7])))).not.toBe(fingerprint)
  })

  it('lists posters newest first and ignores other files', () => {
    const older = `1765000000000-${fingerprint}.jpg`
    const newer = `1765000009000-${fingerprint}.jpg`

    expect(listPosterPaths('c1', [older, 'notes.txt', newer])).toEqual([
      `c1/posters/${newer}`,
      `c1/posters/${older}`,
    ])
    expect(MAX_KEPT_POSTERS).toBe(4)
  })
})
