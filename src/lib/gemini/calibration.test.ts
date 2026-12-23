import { describe, expect, it } from 'vitest'
import {
  HISTORICAL_YEAR_SCHEMES,
  JUDGING_GUIDE,
  RAW_REFERENCE_PRAWNS,
  ROBO_PRAWN_SYSTEM_INSTRUCTION,
  buildVerdictPrompt,
  buildVerdictResponseSchema,
  calculateScoreSpread,
  calculateSpearmanRankCorrelation,
  deriveReferencePrawns,
  friendlyReferencePrawnName,
  replaceReferenceCodes,
} from './calibration'

describe('Reference Prawn details and past-score calculation (Issue #49)', () => {
  it('contains all 31 Reference Prawns across 2020–2025', () => {
    expect(HISTORICAL_YEAR_SCHEMES).toHaveLength(6)
    expect(RAW_REFERENCE_PRAWNS).toHaveLength(31)
  })

  it('derives placings, field sizes, and consensus % matching the Spec v4 table for every prawn, without exposing raw points', () => {
    const derived = deriveReferencePrawns()
    expect(derived).toHaveLength(31)

    for (const prawn of derived) {
      expect('points' in prawn).toBe(false)
      expect(prawn.imageFilename).toBe(`${prawn.year}-${prawn.label}.jpg`)
    }

    const summaryByYear: Record<number, string[]> = {}
    for (const p of derived) {
      if (!summaryByYear[p.year]) summaryByYear[p.year] = []
      summaryByYear[p.year].push(
        `${p.ordinalPlacing}:${p.label} (${p.consensusPercent}% of ${p.fieldSize})`
      )
    }

    expect(summaryByYear).toEqual({
      2020: [
        '1st:C (86% of 6)',
        '2nd:E (77% of 6)',
        '3rd:B (71% of 6)',
        '4th:D (34% of 6)',
        '5th:A (29% of 6)',
        '6th:F (3% of 6)',
      ],
      2021: [
        '1st:E (80% of 5)',
        '2nd:B (75% of 5)',
        '3rd:A (45% of 5)',
        '4th:D (30% of 5)',
        '5th:C (20% of 5)',
      ],
      2022: [
        '1st:B (72% of 4)',
        '2nd:C (67% of 4)',
        '3rd:A (56% of 4)',
        '4th:D (6% of 4)',
      ],
      2023: [
        '1st:C (80% of 5)',
        '2nd:E (65% of 5)',
        '3rd:D (50% of 5)',
        '4th:A (35% of 5)',
        '5th:B (20% of 5)',
      ],
      2024: [
        '1st:D (100% of 5)',
        '2nd:B (50% of 5)',
        '3rd:A (45% of 5)',
        '4th:C (35% of 5)',
        '5th:E (20% of 5)',
      ],
      2025: [
        '1st:A (100% of 6)',
        '2nd:C (67% of 6)',
        '3rd:B (57% of 6)',
        '4th:E (47% of 6)',
        '5th:F (30% of 6)',
        '6th:D (0% of 6)',
      ],
    })
  })

  it('handles 100% unanimous winners (2024-D, 2025-A) and 0% unanimous last place (2025-D)', () => {
    const derived = deriveReferencePrawns()

    const d2024 = derived.find((p) => p.year === 2024 && p.label === 'D')
    expect(d2024).toMatchObject({
      placing: 1,
      ordinalPlacing: '1st',
      fieldSize: 5,
      consensusPercent: 100,
    })

    const a2025 = derived.find((p) => p.year === 2025 && p.label === 'A')
    expect(a2025).toMatchObject({
      placing: 1,
      ordinalPlacing: '1st',
      fieldSize: 6,
      consensusPercent: 100,
    })

    const d2025 = derived.find((p) => p.year === 2025 && p.label === 'D')
    expect(d2025).toMatchObject({
      placing: 6,
      ordinalPlacing: '6th',
      fieldSize: 6,
      consensusPercent: 0,
    })
  })

  it('assigns tied prawns the shared higher placing and advances the next placing appropriately', () => {
    const derived = deriveReferencePrawns({
      yearSchemes: [{ year: 2026, fieldSize: 4, bottomScore: 0, judges: 5 }],
      rawPrawns: [
        { year: 2026, label: 'A', points: 15, imageFilename: '2026-A.jpg' },
        { year: 2026, label: 'B', points: 10, imageFilename: '2026-B.jpg' },
        { year: 2026, label: 'C', points: 10, imageFilename: '2026-C.jpg' },
        { year: 2026, label: 'D', points: 2, imageFilename: '2026-D.jpg' },
      ],
    })

    expect(
      derived.map((p) => ({
        label: p.label,
        placing: p.placing,
        ordinalPlacing: p.ordinalPlacing,
      }))
    ).toEqual([
      { label: 'A', placing: 1, ordinalPlacing: '1st' },
      { label: 'B', placing: 2, ordinalPlacing: '2nd' },
      { label: 'C', placing: 2, ordinalPlacing: '2nd' },
      { label: 'D', placing: 4, ordinalPlacing: '4th' },
    ])
  })

  it('supports leaving out a specific year for leave-one-year-out backtesting', () => {
    const without2023 = deriveReferencePrawns({ excludeYear: 2023 })
    expect(without2023).toHaveLength(26)
    expect(without2023.some((p) => p.year === 2023)).toBe(false)
    expect(without2023.some((p) => p.year === 2020)).toBe(true)
    expect(without2023.some((p) => p.year === 2025)).toBe(true)
  })
})

describe('Pure AI Verdict prompt builder prefactor (Issue #51)', () => {
  it('preserves every original Robo-Prawn persona and rule line word for word and builds identical input parts', () => {
    const prompt = buildVerdictPrompt({
      rules: 'Peel clean and fast!',
      criteria: [
        {
          id: 'crit-1',
          name: 'Cleanliness',
          description: 'No shell left',
          weight: 2,
        },
        {
          id: 'crit-2',
          name: 'Intactness',
          description: '',
          weight: 1,
        },
      ],
      prawns: [
        {
          label: 'b',
          media: [
            {
              caption: '  Side angle  ',
              part: {
                type: 'video',
                uri: 'https://files.gemini/vid-b1',
                mime_type: 'video/mp4',
              },
            },
          ],
        },
        {
          label: 'A',
          media: [
            {
              caption: null,
              part: {
                type: 'image',
                uri: 'https://files.gemini/img-a1',
                mime_type: 'image/jpeg',
              },
            },
          ],
        },
      ],
    })

    expect(prompt.systemInstruction).toBe(ROBO_PRAWN_SYSTEM_INSTRUCTION)
    expect(prompt.systemInstruction).toContain(
      'You are "Judge Robo-Prawn 🤖", the official blind AI Judge for a family Prawn Peeling Competition!'
    )
    expect(prompt.systemInstruction).toContain(
      'Your persona is cheeky, warm, enthusiastic, and ALWAYS kind (children and grandparents will read your comments out loud).'
    )
    expect(prompt.systemInstruction).toContain(
      '1. Give a whole-number score from 1 to 10 (integer) for EVERY Criterion for EVERY Prawn.'
    )
    expect(prompt.systemInstruction).toContain(
      '4. Write a short, cheeky, family-friendly overall_commentary of about 3 sentences suitable for the Host to read out loud to the family.'
    )

    expect(prompt.inputParts).toEqual([
      {
        type: 'text',
        text:
          'COMPETITION RULES:\nPeel clean and fast!\n\n' +
          'JUDGING CRITERIA (score every Prawn 1–10 whole numbers on each Criterion using its exact criterion_id):\n' +
          '1. criterion_id="crit-1" | Name: "Cleanliness" | Weight: ×2 | Description: No shell left\n' +
          '2. criterion_id="crit-2" | Name: "Intactness" | Weight: ×1 | Description: Score 1 to 10\n\n' +
          'PRAWNS TO JUDGE BLIND (A, B):',
      },
      {
        type: 'text',
        text: '\n--- PRAWN A ---',
      },
      {
        type: 'image',
        uri: 'https://files.gemini/img-a1',
        mime_type: 'image/jpeg',
      },
      {
        type: 'text',
        text: '\n--- PRAWN B ---',
      },
      {
        type: 'text',
        text: 'Prawn B media #1 caption: "Side angle"',
      },
      {
        type: 'video',
        uri: 'https://files.gemini/vid-b1',
        mime_type: 'video/mp4',
      },
      {
        type: 'text',
        text: '\nNow produce your complete blind AI Verdict JSON for Prawns A, B. Remember: whole-number scores 1–10 for every criterion_id (crit-1, crit-2), a 1–2 sentence kind & cheeky comment per Prawn, top_pick_label matching a Prawn with the highest weighted Judge Total, and a ~3 sentence overall_commentary.',
      },
    ])
  })
})

describe('Calibrated AI Verdict prompt builder with Judging Guide and Reference Prawns (Issue #53)', () => {
  const baseCriteria = [
    {
      id: 'c1',
      name: 'Cleanliness',
      description: 'No shell left',
      weight: 1,
    },
  ]

  const basePrawns = [
    {
      label: 'B',
      media: [
        {
          caption: null,
          part: {
            type: 'image' as const,
            uri: 'https://files.gemini/current-b',
            mime_type: 'image/jpeg',
          },
        },
      ],
    },
    {
      label: 'A',
      media: [
        {
          caption: 'Top view',
          part: {
            type: 'image' as const,
            uri: 'https://files.gemini/current-a',
            mime_type: 'image/jpeg',
          },
        },
      ],
    },
  ]

  it('includes original persona/rule lines plus calibration instructions, places Judging Guide before Reference Prawns grouped by year, and separates references from current prawns with a divider', () => {
    const derived2020 = deriveReferencePrawns().filter((p) => p.year === 2020)
    const derived2024 = deriveReferencePrawns().filter((p) => p.year === 2024)

    const ref2020C = {
      ...derived2020.find((p) => p.label === 'C')!,
      imagePart: {
        type: 'image' as const,
        data: 'base64-2020-c',
        mime_type: 'image/jpeg',
      },
    }
    const ref2020FMissing = {
      ...derived2020.find((p) => p.label === 'F')!,
      imagePart: null,
    }
    const ref2024D = {
      ...derived2024.find((p) => p.label === 'D')!,
      imagePart: {
        type: 'image' as const,
        data: 'base64-2024-d',
        mime_type: 'image/jpeg',
      },
    }

    // Pass out of year order to verify ascending year grouping, and include a missing imagePart
    const prompt = buildVerdictPrompt({
      rules: 'Standard rules',
      criteria: baseCriteria,
      prawns: basePrawns,
      judgingGuide: JUDGING_GUIDE,
      referencePrawns: [ref2024D, ref2020FMissing, ref2020C],
    })

    // 1. Original persona & rules preserved word for word + calibration instructions added
    expect(prompt.systemInstruction).toContain(ROBO_PRAWN_SYSTEM_INSTRUCTION)
    expect(prompt.systemInstruction).toContain('Judging Guide')
    expect(prompt.systemInstruction).toContain('Reference Prawns')
    expect(prompt.systemInstruction).toContain('must NEVER be scored')
    expect(prompt.systemInstruction).toContain('mention past years')

    const textParts = prompt.inputParts
      .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
      .map((p) => p.text)
    const fullText = textParts.join('\n')

    // 2. Order (static prefix first for prompt caching): Judging Guide -> Reference 2020-C -> Reference 2024-D -> Divider -> Rules/Criteria -> Current Prawn A -> Current Prawn B -> Closing instruction
    const rulesIdx = fullText.indexOf('COMPETITION RULES:')
    const guideIdx = fullText.indexOf('JUDGING GUIDE')
    const ref2020Idx = fullText.indexOf(
      'Reference 2020-C, call it \"the winning 2020 prawn\" — placed 1st of 6, 86% judge consensus'
    )
    const ref2024Idx = fullText.indexOf(
      'Reference 2024-D, call it \"the winning 2024 prawn\" — placed 1st of 5, 100% judge consensus'
    )
    const dividerIdx = fullText.indexOf('END OF REFERENCE PRAWNS')
    const prawnAIdx = fullText.indexOf('--- PRAWN A ---')
    const prawnBIdx = fullText.indexOf('--- PRAWN B ---')
    const closingIdx = fullText.indexOf(
      'Now produce your complete blind AI Verdict JSON for Prawns A, B'
    )

    expect(guideIdx).toBeGreaterThanOrEqual(0)
    expect(ref2020Idx).toBeGreaterThan(guideIdx)
    expect(ref2024Idx).toBeGreaterThan(ref2020Idx)
    expect(dividerIdx).toBeGreaterThan(ref2024Idx)
    expect(rulesIdx).toBeGreaterThan(dividerIdx)
    expect(prawnAIdx).toBeGreaterThan(rulesIdx)
    expect(prawnBIdx).toBeGreaterThan(prawnAIdx)
    expect(closingIdx).toBeGreaterThan(prawnBIdx)

    // 3. Reference without imagePart (2020-F) is left out cleanly
    expect(fullText).not.toContain('Reference 2020-F')

    // 4. Inline base64 image parts are positioned right after their Reference YYYY-L text
    const ref2020PartIdx = prompt.inputParts.findIndex(
      (p) => p.type === 'text' && p.text.includes('Reference 2020-C')
    )
    expect(prompt.inputParts[ref2020PartIdx + 1]).toEqual({
      type: 'image',
      data: 'base64-2020-c',
      mime_type: 'image/jpeg',
    })
  })

  it('keeps a byte-identical static prefix (guide + Reference Prawns) across different competitions so Gemini can cache it', () => {
    const derived = deriveReferencePrawns().filter((p) => p.year === 2022)
    const references = derived.slice(0, 3).map((r, i) => ({
      ...r,
      imagePart: {
        type: 'image' as const,
        data: `base64-ref-${i}`,
        mime_type: 'image/jpeg',
      },
    }))

    const promptA = buildVerdictPrompt({
      rules: 'Rules for 2026',
      criteria: baseCriteria,
      prawns: basePrawns,
      judgingGuide: JUDGING_GUIDE,
      referencePrawns: references,
    })
    const promptB = buildVerdictPrompt({
      rules: 'Completely different rules',
      criteria: [{ id: 'x9', name: 'Speed', description: 'Fast', weight: 3 }],
      prawns: [basePrawns[1], { ...basePrawns[0], label: 'C' }],
      judgingGuide: JUDGING_GUIDE,
      referencePrawns: references,
    })

    const dividerIndex = (parts: typeof promptA.inputParts) =>
      parts.findIndex(
        (p) => p.type === 'text' && p.text.includes('END OF REFERENCE PRAWNS')
      )
    const idxA = dividerIndex(promptA.inputParts)
    const idxB = dividerIndex(promptB.inputParts)
    expect(idxA).toBeGreaterThan(0)
    expect(idxA).toBe(idxB)
    expect(promptA.inputParts.slice(0, idxA + 1)).toEqual(
      promptB.inputParts.slice(0, idxB + 1)
    )
    expect(promptA.systemInstruction).toBe(promptB.systemInstruction)
    // Competition-specific content only appears after the shared prefix.
    expect(
      JSON.stringify(promptA.inputParts.slice(0, idxA + 1))
    ).not.toContain('Rules for 2026')
  })

  it('builds cleanly with just the Judging Guide when no Reference Prawn images are available', () => {
    const prompt = buildVerdictPrompt({
      rules: 'Standard rules',
      criteria: baseCriteria,
      prawns: basePrawns,
      judgingGuide: JUDGING_GUIDE,
      referencePrawns: [],
    })

    expect(prompt.systemInstruction).toContain(ROBO_PRAWN_SYSTEM_INSTRUCTION)
    const fullText = prompt.inputParts
      .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
      .map((p) => p.text)
      .join('\n')

    expect(fullText).toContain('JUDGING GUIDE')
    expect(fullText).toContain('--- PRAWN A ---')
    expect(fullText).toContain('--- PRAWN B ---')
  })
})

describe('Backtest metrics: Spearman rank correlation and score spread (Issue #54)', () => {
  it('computes +1 for identical rankings, -1 for reversed rankings, and handles ties', () => {
    expect(
      calculateSpearmanRankCorrelation([30, 27, 25, 12, 10, 1], [40, 36, 32, 24, 20, 8])
    ).toBe(1)

    expect(
      calculateSpearmanRankCorrelation([30, 27, 25, 12, 10, 1], [8, 20, 24, 32, 36, 40])
    ).toBe(-1)

    expect(calculateSpearmanRankCorrelation([20, 10, 5], [30, 30, 30])).toBe(0)
  })

  it('computes min, max, range, and standard deviation of per-prawn totals', () => {
    const spread = calculateScoreSpread([10, 20, 30, 40])
    expect(spread.min).toBe(10)
    expect(spread.max).toBe(40)
    expect(spread.range).toBe(30)
    expect(spread.stdDev).toBeCloseTo(11.18, 2)
  })
})

describe('AI Verdict tone and judge context (SPEC-v13)', () => {
  const judgesBlock = '=== WHAT THE OTHER JUDGES SAID (1 submitted) ===\nJudge "Sue"'
  const build = (options: Partial<Parameters<typeof buildVerdictPrompt>[0]> = {}) => {
    const { systemInstruction, inputParts } = buildVerdictPrompt({
      rules: 'No forks.',
      criteria: [{ id: 'c1', name: 'Shell', weight: 1 }],
      prawns: [
        {
          label: 'A',
          media: [{ part: { type: 'image', uri: 'files/a', mime_type: 'image/jpeg' } }],
        },
      ],
      judgingGuide: JUDGING_GUIDE,
      ...options,
    })
    return { systemInstruction, inputParts, all: JSON.stringify([systemInstruction, inputParts]) }
  }

  it('leaves a Family blind prompt exactly as it was', () => {
    expect(build({ tone: 'family', judgeContextText: null })).toEqual(build())
    expect(build().systemInstruction.startsWith(ROBO_PRAWN_SYSTEM_INSTRUCTION)).toBe(true)
  })

  it('puts the Judges after the pictures and stops calling the run blind', () => {
    const { inputParts, systemInstruction, all } = build({ judgeContextText: judgesBlock })
    const mediaAt = inputParts.findIndex((p) => p.type === 'image')
    const judgesAt = inputParts.findIndex((p) => p.type === 'text' && p.text === judgesBlock)
    expect(judgesAt).toBeGreaterThan(mediaAt)
    expect(judgesAt).toBe(inputParts.length - 2)
    expect(all).not.toMatch(/blind AI|JUDGE BLIND|strictly BLIND/)
    expect(systemInstruction).toContain('Never average or copy their scores.')
    expect(systemInstruction).toContain('never call one "he" or "she"')
    expect(systemInstruction).toContain('ALWAYS kind')
  })

  it('swears in Adult mode, inside its limits, without touching the scoring rules', () => {
    const { systemInstruction, all } = build({ tone: 'adult', judgeContextText: judgesBlock })
    expect(systemInstruction).toContain('ADULTS ONLY')
        expect(systemInstruction).toContain('No slurs')
    expect(systemInstruction).toContain('Friendly words never mean friendly scores.')
    expect(systemInstruction).toContain('"the Prawn A peeler"')
    expect(all).not.toMatch(/\bkind\b/)
  })

  it('tells a blind Adult run not to invent Judges', () => {
    const { systemInstruction } = build({ tone: 'adult' })
    expect(systemInstruction).toContain('never name one or invent what they said')
    expect(systemInstruction).toContain('strictly BLIND')
  })

  it('describes the comments in the right tone in the response schema', () => {
    const family = JSON.stringify(buildVerdictResponseSchema(['A'], ['c1']))
    const adult = JSON.stringify(buildVerdictResponseSchema(['A'], ['c1'], 'adult'))
    expect(family).toContain('Short, cheeky, kind')
    expect(adult).toContain('Cheeky, funny')
    expect(adult).not.toContain('kind')
  })
})

describe('Judge Robo-Prawn feedback (SPEC-v14)', () => {
  const winnerNames = { 2024: 'Scott', 2025: 'Gary' }
  const refs = deriveReferencePrawns()
  const ref = (code: string) => refs.find((r) => `${r.year}-${r.label}` === code)!
  const build = (options: Partial<Parameters<typeof buildVerdictPrompt>[0]> = {}) =>
    buildVerdictPrompt({
      rules: 'No forks.',
      criteria: [{ id: 'c1', name: 'Shell', weight: 1 }],
      prawns: [{ label: 'A', media: [] }],
      judgingGuide: JUDGING_GUIDE,
      ...options,
    })
  const informed = '=== WHAT THE OTHER JUDGES SAID (1 submitted) ==='

  it('names past prawns the way the family would remember them', () => {
    expect(friendlyReferencePrawnName(ref('2025-A'), winnerNames)).toBe("Gary's winning 2025 prawn")
    expect(friendlyReferencePrawnName(ref('2023-C'), winnerNames)).toBe('the winning 2023 prawn')
    expect(friendlyReferencePrawnName(ref('2024-E'), winnerNames)).toBe('the last-place 2024 prawn')
    expect(friendlyReferencePrawnName(ref('2024-B'), winnerNames)).toBe('the 2nd-place 2024 prawn')
  })

  it('tells the AI each Reference Prawn by that name and never to write its code', () => {
    const { systemInstruction, inputParts } = build({
      referencePrawns: [{ ...ref('2025-A'), imagePart: { type: 'image', data: 'x', mime_type: 'image/jpeg' } }],
      winnerNames,
    })
    expect(JSON.stringify(inputParts)).toContain('call it \\"Gary\'s winning 2025 prawn\\"')
    expect(systemInstruction).toContain('NEVER write a code such as "2025-A"')
    expect(systemInstruction).toContain('Never suggest that they, or anyone else, peeled')
  })

  it('swaps any code the AI still writes for the friendly name', () => {
    expect(
      replaceReferenceCodes("Up there with the 2024-D and 2025-A legends, unlike 2025-E's mess.", winnerNames)
    ).toBe(
      "Up there with Scott's winning 2024 prawn and Gary's winning 2025 prawn legends, unlike the 4th-place 2025 prawn's mess."
    )
    expect(replaceReferenceCodes('2024-E was rough. A 2025-D moment! Reference Prawn 2023-C agrees.')).toBe(
      'The last-place 2024 prawn was rough. The last-place 2025 prawn moment! The winning 2023 prawn agrees.'
    )
  })

  it.each([
    ['Cleaner than the 2025-A prawn.', "Cleaner than Gary's winning 2025 prawn."],
    ['Not quite the winning 2025-A standard.', "Not quite Gary's winning 2025 prawn standard."],
    ["Gary's 2025-A prawn's curl.", "Gary's winning 2025 prawn's curl."],
    ["Winning 2025-A energy, like Gary's winning 2025-A.", "Gary's winning 2025 prawn energy, like Gary's winning 2025 prawn."],
    ['Not the 2025-A winner.', "Not Gary's winning 2025 prawn."],
    ['The last-place 2025-D prawn wept.', 'The last-place 2025 prawn wept.'],
    ['Like the 2024-D and 2025-A prawns.', "Like Scott's winning 2024 prawn and Gary's winning 2025 prawn."],
    ['A 2025-A prawn-peeling classic.', "Gary's winning 2025 prawn prawn-peeling classic."],
  ])('does not double words around a code: %s', (written, saved) => {
    expect(replaceReferenceCodes(written, winnerNames)).toBe(saved)
  })

  it('takes a winner name with regex characters literally', () => {
    expect(replaceReferenceCodes("J.J.'s 2025-A prawn.", { 2025: 'J.J.' })).toBe("J.J.'s winning 2025 prawn.")
  })

  it('leaves text that is not a known Reference Prawn alone', () => {
    const text = 'Six years, 2020–2025, a lovely C-curl and no 2019-A or 2024-Z.'
    expect(replaceReferenceCodes(text, winnerNames)).toBe(text)
  })

  it.each(['family', 'adult'] as const)(
    'only lets an informed %s verdict mention a Judge who was way off',
    (tone) => {
      const { systemInstruction } = build({ tone, judgeContextText: informed })
      expect(systemInstruction).toContain('do not mention any Judge at all')
      expect(systemInstruction).toContain('4 or more points')
      expect(systemInstruction).toContain('Comments are optional')
      expect(systemInstruction).toContain('at most 1 point')
      expect(systemInstruction).toContain('Use the full 1–10 range')
      expect(systemInstruction).not.toContain('nobody is safe')
    }
  )

  it('keeps Judge rules out of a blind run', () => {
    const { systemInstruction } = build({ tone: 'adult' })
    expect(systemInstruction).not.toContain('4 or more points')
    expect(systemInstruction).not.toContain('at most 1 point')
  })

  it('asks for cheeky Adult comments rather than savage ones', () => {
    const { systemInstruction, inputParts } = build({ tone: 'adult', judgeContextText: informed })
    const everything = JSON.stringify([
      systemInstruction,
      inputParts,
      buildVerdictResponseSchema(['A'], ['c1'], 'adult'),
    ])
    expect(everything).not.toMatch(/savage|brutal|filthy|foul|roast/i)
    expect(systemInstruction).toContain('about once per comment')
    expect(systemInstruction).toContain('Laugh WITH people, never at them.')
    expect(systemInstruction).toContain('stupid, blind, lazy or disgusting')
  })
})
