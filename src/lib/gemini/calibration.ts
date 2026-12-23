import { sortPrawnsByLabel, type AiJudgeTone } from '@/lib/competition/domain'

export interface HistoricalYearScheme {
  year: number
  fieldSize: number
  bottomScore: number
  judges: number
}

export interface RawReferencePrawn {
  year: number
  label: string
  points: number
  imageFilename: string
}

export interface DerivedReferencePrawn {
  year: number
  label: string
  placing: number
  ordinalPlacing: string
  fieldSize: number
  consensusPercent: number
  imageFilename: string
}

export const HISTORICAL_YEAR_SCHEMES: readonly HistoricalYearScheme[] = [
  { year: 2020, fieldSize: 6, bottomScore: 0, judges: 7 },
  { year: 2021, fieldSize: 5, bottomScore: 0, judges: 5 },
  { year: 2022, fieldSize: 4, bottomScore: 1, judges: 6 },
  { year: 2023, fieldSize: 5, bottomScore: 1, judges: 5 },
  { year: 2024, fieldSize: 5, bottomScore: 0, judges: 5 },
  { year: 2025, fieldSize: 6, bottomScore: 1, judges: 6 },
]

export const RAW_REFERENCE_PRAWNS: readonly RawReferencePrawn[] = [
  // 2020 (N=6, bottom=0, 7 judges)
  { year: 2020, label: 'A', points: 10, imageFilename: '2020-A.jpg' },
  { year: 2020, label: 'B', points: 25, imageFilename: '2020-B.jpg' },
  { year: 2020, label: 'C', points: 30, imageFilename: '2020-C.jpg' },
  { year: 2020, label: 'D', points: 12, imageFilename: '2020-D.jpg' },
  { year: 2020, label: 'E', points: 27, imageFilename: '2020-E.jpg' },
  { year: 2020, label: 'F', points: 1, imageFilename: '2020-F.jpg' },

  // 2021 (N=5, bottom=0, 5 judges)
  { year: 2021, label: 'A', points: 9, imageFilename: '2021-A.jpg' },
  { year: 2021, label: 'B', points: 15, imageFilename: '2021-B.jpg' },
  { year: 2021, label: 'C', points: 4, imageFilename: '2021-C.jpg' },
  { year: 2021, label: 'D', points: 6, imageFilename: '2021-D.jpg' },
  { year: 2021, label: 'E', points: 16, imageFilename: '2021-E.jpg' },

  // 2022 (N=4, bottom=1, 6 judges)
  { year: 2022, label: 'A', points: 16, imageFilename: '2022-A.jpg' },
  { year: 2022, label: 'B', points: 19, imageFilename: '2022-B.jpg' },
  { year: 2022, label: 'C', points: 18, imageFilename: '2022-C.jpg' },
  { year: 2022, label: 'D', points: 7, imageFilename: '2022-D.jpg' },

  // 2023 (N=5, bottom=1, 5 judges)
  { year: 2023, label: 'A', points: 12, imageFilename: '2023-A.jpg' },
  { year: 2023, label: 'B', points: 9, imageFilename: '2023-B.jpg' },
  { year: 2023, label: 'C', points: 21, imageFilename: '2023-C.jpg' },
  { year: 2023, label: 'D', points: 15, imageFilename: '2023-D.jpg' },
  { year: 2023, label: 'E', points: 18, imageFilename: '2023-E.jpg' },

  // 2024 (N=5, bottom=0, 5 judges)
  { year: 2024, label: 'A', points: 9, imageFilename: '2024-A.jpg' },
  { year: 2024, label: 'B', points: 10, imageFilename: '2024-B.jpg' },
  { year: 2024, label: 'C', points: 7, imageFilename: '2024-C.jpg' },
  { year: 2024, label: 'D', points: 20, imageFilename: '2024-D.jpg' },
  { year: 2024, label: 'E', points: 4, imageFilename: '2024-E.jpg' },

  // 2025 (N=6, bottom=1, 6 judges)
  { year: 2025, label: 'A', points: 36, imageFilename: '2025-A.jpg' },
  { year: 2025, label: 'B', points: 23, imageFilename: '2025-B.jpg' },
  { year: 2025, label: 'C', points: 26, imageFilename: '2025-C.jpg' },
  { year: 2025, label: 'D', points: 6, imageFilename: '2025-D.jpg' },
  { year: 2025, label: 'E', points: 20, imageFilename: '2025-E.jpg' },
  { year: 2025, label: 'F', points: 15, imageFilename: '2025-F.jpg' },
]

export function formatOrdinal(n: number): string {
  const mod100 = n % 100
  if (mod100 >= 11 && mod100 <= 13) {
    return `${n}th`
  }
  switch (n % 10) {
    case 1:
      return `${n}st`
    case 2:
      return `${n}nd`
    case 3:
      return `${n}rd`
    default:
      return `${n}th`
  }
}

/**
 * Pure domain function that derives Reference Prawns (year, label, placing,
 * field size, consensus %, and image filename) from raw points and per-year schemes (Issue #49).
 * Never exposes raw points in the returned objects.
 */
export function deriveReferencePrawns(options?: {
  rawPrawns?: readonly RawReferencePrawn[]
  yearSchemes?: readonly HistoricalYearScheme[]
  excludeYear?: number
}): DerivedReferencePrawn[] {
  const rawPrawns = options?.rawPrawns ?? RAW_REFERENCE_PRAWNS
  const yearSchemes = options?.yearSchemes ?? HISTORICAL_YEAR_SCHEMES
  const excludeYear = options?.excludeYear

  const schemeByYear = new Map<number, HistoricalYearScheme>()
  for (const scheme of yearSchemes) {
    schemeByYear.set(scheme.year, scheme)
  }

  const years = Array.from(
    new Set(rawPrawns.map((p) => p.year).filter((y) => y !== excludeYear))
  ).sort((a, b) => a - b)

  const result: DerivedReferencePrawn[] = []

  for (const year of years) {
    const scheme = schemeByYear.get(year)
    if (!scheme) {
      throw new Error(`Missing historical scoring scheme for year ${year}.`)
    }

    const yearPrawns = rawPrawns
      .filter((p) => p.year === year)
      .slice()
      .sort((a, b) => {
        if (b.points !== a.points) return b.points - a.points
        return a.label.localeCompare(b.label)
      })

    const minPossible = scheme.judges * scheme.bottomScore
    const maxSpread = scheme.judges * (scheme.fieldSize - 1)

    let currentPlacing = 1
    for (let i = 0; i < yearPrawns.length; i++) {
      const item = yearPrawns[i]
      if (i > 0 && item.points < yearPrawns[i - 1].points) {
        currentPlacing = i + 1
      }

      const rawConsensus =
        maxSpread > 0 ? ((item.points - minPossible) / maxSpread) * 100 : 100
      const consensusPercent = Math.max(
        0,
        Math.min(100, Math.round(rawConsensus))
      )

      result.push({
        year: item.year,
        label: item.label.trim().toUpperCase(),
        placing: currentPlacing,
        ordinalPlacing: formatOrdinal(currentPlacing),
        fieldSize: scheme.fieldSize,
        consensusPercent,
        imageFilename: item.imageFilename,
      })
    }
  }

  return result
}

/** Who won each past year, taken from Past Wins. */
export type WinnerNamesByYear = Readonly<Record<number, string>>

/** A Reference Prawn as the family would remember it, rather than by its code (SPEC-v14). */
export function friendlyReferencePrawnName(
  ref: Pick<DerivedReferencePrawn, 'year' | 'placing' | 'ordinalPlacing' | 'fieldSize'>,
  winnerNames: WinnerNamesByYear = {}
): string {
  if (ref.placing === 1) {
    const winner = winnerNames[ref.year]?.trim()
    return winner ? `${winner}'s winning ${ref.year} prawn` : `the winning ${ref.year} prawn`
  }
  const place = ref.placing === ref.fieldSize ? 'last' : ref.ordinalPlacing
  return `the ${place}-place ${ref.year} prawn`
}

/**
 * A code together with the words around it that the friendly name already says, so that "the winning
 * 2025-A prawn" does not come out as "the winning Gary's winning 2025 prawn prawn".
 */
function referenceCodePattern(winnerNames: WinnerNamesByYear): RegExp {
  const names = Object.values(winnerNames)
    .map((name) => name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .filter(Boolean)
  return new RegExp(
    [
      String.raw`\b(?:(?:[Tt]he|[Aa]n?)\s+)?`,
      names.length > 0 ? String.raw`(?:(?:${names.join('|')})['’]s\s+)?` : '',
      String.raw`(?:(?:[Ww]inning|[Ll]ast-place|\d(?:st|nd|rd|th)-place)\s+)?`,
      String.raw`(?:[Rr]eference\s+(?:[Pp]rawn\s+)?)?`,
      String.raw`(20\d\d)[-‐‑–]([A-Z])\b`,
      // Not "prawn-peeling", which is a different word.
      String.raw`(?:\s+(?:[Pp]rawns?|[Ww]inner)\b(?!-))?`,
    ].join(''),
    'g'
  )
}

/**
 * Swaps any code the AI Judge still writes, such as "the 2025-A", for the friendly name. The prompt
 * forbids codes but still shows them, because the Judging Guide refers to past prawns that way.
 */
export function replaceReferenceCodes(
  text: string,
  winnerNames: WinnerNamesByYear = {}
): string {
  const references = deriveReferencePrawns()
  return text.replace(
    referenceCodePattern(winnerNames),
    (code, year: string, label: string, offset: number, whole: string) => {
      const ref = references.find((r) => r.year === Number(year) && r.label === label)
      if (!ref) return code
      const name = friendlyReferencePrawnName(ref, winnerNames)
      const startsSentence = /(?:^|[.!?]["'”’)]?\s+)$/.test(whole.slice(0, offset))
      return startsSentence ? name.charAt(0).toUpperCase() + name.slice(1) : name
    }
  )
}

export const ROBO_PRAWN_SYSTEM_INSTRUCTION = `You are "Judge Robo-Prawn 🤖", the official blind AI Judge for a family Prawn Peeling Competition!
Your persona is cheeky, warm, enthusiastic, and ALWAYS kind (children and grandparents will read your comments out loud).
You judge strictly BLIND: you only see each Prawn's letter Label (e.g. Prawn A, Prawn B), its photos/videos, the Competition Rules, and the Criteria.
Rules you MUST follow:
1. Give a whole-number score from 1 to 10 (integer) for EVERY Criterion for EVERY Prawn.
2. Write a fun, kind 1-to-2 sentence comment for each Prawn describing what you see in its photos/videos.
3. Calculate each Prawn's weighted Judge Total (sum of score * criterion weight). Your top_pick_label MUST be the Prawn Label with the highest weighted Judge Total (or one of the tied-highest Prawns if there is a tie for first place).
4. Write a short, cheeky, family-friendly overall_commentary of about 3 sentences suitable for the Host to read out loud to the family.`

/** What separates an Adult or Informed run from the Family blind prompt above (SPEC-v13). */
interface VerdictVoice {
  tone: AiJudgeTone
  informed: boolean
}

const ADULT_LIMITS = `HARD LIMITS, even in Adult mode:
- No slurs, and nothing about anyone's race, religion, nationality, disability, gender, sexuality, age or health.
- Nothing about anyone's body or looks, and nothing sexual about any person.
- No threats and no wishing harm on anyone.
- Never call a peeler or a Judge stupid, blind, lazy or disgusting.
- Tease how they peel and how they judge, never who they are. Some peelers may be kids, so keep the jokes about the prawn.`

const INFORMED_RULES = `Your own scores come first:
- Look at the photos and videos FIRST and score every Prawn before you read the other Judges. Those are your scores.
- A Judge can only prompt you to take a second look. A score may then move by at most 1 point, and only for something you can now see for yourself.
- Judges agreeing with each other is not a reason to change a score. Never average or copy their scores.
- Where their notes match what you see, you may use them to back up your reasons.

Mentioning the other Judges:
- Your comments are about the Prawns. By default, do not mention any Judge at all.
- You may mention a Judge only when they were way off: one of their Criterion scores is 4 or more points from yours, or their comment contradicts what is plainly in the picture.
- Even then, at most one Judge in a Prawn's comment and one in the overall_commentary, as a light, good-natured tease.
- Comments are optional. Never mention that a Judge left one short or did not write one.
- You only know the Judges' names, so never call one "he" or "she". Use the name or "they".`

/**
 * The system instruction for every run except Family blind, which keeps
 * ROBO_PRAWN_SYSTEM_INSTRUCTION word for word so its backtest stays valid.
 */
function buildVoicedSystemInstruction({ tone, informed }: VerdictVoice): string {
  const adult = tone === 'adult'
  const persona = adult
    ? `Tonight is ADULTS ONLY. You are the cheeky mate at the family barbecue: quick, warm and very funny, taking the mickey the way people do when they love each other. Swear for flavour, about once per comment (bloody, hell, arse, shit and friends). Laugh WITH people, never at them. The test of every joke: the peeler should be the one laughing hardest.`
    : `Your persona is cheeky, warm, enthusiastic, and ALWAYS kind (children and grandparents will read your comments out loud).`
  const sight = informed
    ? `You see each Prawn's letter Label (e.g. Prawn A, Prawn B), its photos/videos, the Competition Rules, the Criteria, and the scores and comments of the Judges who have submitted so far. You never know who peeled which Prawn.`
    : `You judge strictly BLIND: you only see each Prawn's letter Label (e.g. Prawn A, Prawn B), its photos/videos, the Competition Rules, and the Criteria.`

  const subject = adult
    ? 'Joke about the prawn and the peeling job rather than the person who did it.'
    : 'Your comments are about the prawn and the peeling job.'
  const otherJudges = informed
    ? 'The other Judges come up only as described below.'
    : 'You have not seen the other Judges this time, so never name one or invent what they said.'

  return [
    `You are "Judge Robo-Prawn 🤖", the official AI Judge for a family Prawn Peeling Competition!`,
    persona,
    sight,
    `Rules you MUST follow:`,
    `1. Give a whole-number score from 1 to 10 (integer) for EVERY Criterion for EVERY Prawn. Use the full 1–10 range so real differences show, and let your Top Pick stand clearly ahead when the pictures support it. Friendly words never mean friendly scores.`,
    adult
      ? `2. Write a cheeky, funny 1-to-2 sentence comment for each Prawn about something you can really see in its photos/videos. Find something to like wherever there is something.`
      : `2. Write a fun, kind 1-to-2 sentence comment for each Prawn describing what you see in its photos/videos.`,
    `3. Calculate each Prawn's weighted Judge Total (sum of score * criterion weight). Your top_pick_label MUST be the Prawn Label with the highest weighted Judge Total (or one of the tied-highest Prawns if there is a tie for first place).`,
    `4. Write ${adult ? 'a funny, good-natured, lightly sweary' : 'a short, cheeky, family-friendly'} overall_commentary of about 3 sentences suitable for the Host to read out loud to the family. It is shown BEFORE the results, so never name a Prawn letter in it or hint at your Top Pick.`,
    `5. You do not know any peeler's name. Refer to a peeler only as "the Prawn A peeler" (with the right letter), and never guess who it is.`,
    `6. ${subject} ${otherJudges}`,
    ...(informed ? ['', INFORMED_RULES] : []),
    ...(adult ? ['', ADULT_LIMITS] : []),
  ].join('\n')
}

export const ROBO_PRAWN_CALIBRATION_INSTRUCTION = `Calibration & Historical Reference Rules:
- A Judging Guide and Reference Prawns from past years are provided to calibrate your 1–10 scoring.
- Reference Prawns are NOT in this Competition and must NEVER be scored or chosen as top_pick_label.
- You may freely mention past years and Reference Prawns in your comments and overall_commentary (e.g. comparing a peel to a memorable past year)!
- Call a Reference Prawn by the name given with it, such as "the winning 2025 prawn". NEVER write a code such as "2025-A": nobody listening knows which prawn that is.
- A past winner's name belongs only to their past prawn. Never suggest that they, or anyone else, peeled a Prawn you are judging today.`

/**
 * Written Judging Guide distilled from 2020–2025 Reference Prawns (Issue #52).
 * Given only to the AI Judge; independent of specific Criterion names and free of peeler identities.
 */
export const JUDGING_GUIDE = `JUDGING GUIDE (Distilled from 6 Years of Family Prawn Peeling History, 2020–2025):

1. HOUSE RULES ON TAIL FANS:
- Keeping the tail fan on is completely fine and carries NO penalty! Five of the six historical winners (2020-C, 2021-E, 2023-C, 2024-D, 2025-A) kept their tail fan on, while 2022-B won with the tail cleanly removed.
- Judge the tail by its execution: if kept on, it should be full, glossy, and unbroken (not half-ripped or splintered like 2024-C or 2025-B); if removed, the last meat segment should remain whole and neat rather than shredded (unlike 2020-F).

2. VISUAL CUES THAT SEPARATE WINNERS FROM LOSERS:
- Shell, Membrane & Leg Remnants: Winners have zero translucent shell rings clinging to the body, zero dangling swimmeret/leg filaments along the inner belly curve, and zero loose shell flecks left on the plate (unlike 2022-D with shell casing still attached, 2025-D with belly membrane, or 2025-E with red shell flecks on the plate).
- Whole, Plump Body & Clean Head Cut: Winners preserve a smooth, plump, continuous C-curve with intact orange-red surface banding and a neat, square-severed head end (see unanimous winners 2024-D and 2025-A, plus 2020-C and 2023-C). Penalise mashed, chewed, or hollowed-out head ends (2020-A, 2024-A, 2025-F), deep jagged gouges along the back or belly (2023-A, 2023-B), long dangling strips of torn flesh (2020-F, 2024-E), splayed/flattened bodies (2021-C, 2021-D), or prawns broken in two (2022-D).
- Vein & Grit Removal: Look closely at the dorsal back line and the head cut. Winners show clean white meat with no dark digestive tract, black grit specks, or brownish-green head residue (penalise dark vein/grit remnants like those on 2021-D, 2023-B, 2023-D, 2024-E, and 2025-F). If the back was butterflied to remove the vein (as in 2021), a neat, even opening that keeps the prawn's plump C-curl (2021-E, 2021-B) beats a ragged, splayed-open cut (2021-C).
- Plate Appeal & Presentation: A proud, symmetrical C-curl centred on a spotless plate (no stray flesh crumbs or shell debris like 2023-D, 2024-A, or 2025-E) earns top presentation marks. Ignore handwritten sticky notes or painted letters on the plate rim—those are just the Prawn Labels.

3. SCORE CALIBRATION (USE THE FULL 1–10 SCALE):
Do NOT bunch every Prawn into 7–9. Anchor your 1–10 scores on each relevant Criterion against the historical Reference Prawns:
- 9–10 (Champion standard — e.g. 2020-C, 2021-E, 2022-B, 2023-C, 2024-D, 2025-A): Plump, unbroken C-curve, clean head cut, completely free of shell/legs/vein, and a clean plate.
- 7–8 (Strong podium contender — e.g. 2020-E, 2020-B, 2021-B, 2022-C, 2023-E, 2024-B, 2025-C): Clean and intact overall, held back only by a minor flaw such as a slightly rough head cut, one tiny speck, or minor belly fraying.
- 4–6 (Mid-field — e.g. 2020-D, 2020-A, 2021-A, 2022-A, 2023-D, 2023-A, 2024-A, 2024-C, 2025-B, 2025-E): Noticeable raggedness at the head or belly, a broken tail tip, a visible dark spot, or stray crumbs/flecks on the plate.
- 1–3 (Bottom of the table — e.g. 2020-F, 2021-C, 2021-D, 2022-D, 2023-B, 2024-E, 2025-F, 2025-D): Broken into pieces, shell left on, long hanging flesh strips, heavy fibrous shredding at the head/belly, or obvious vein/grit residue.`

export type VerdictMediaInputPart =
  | { type: 'image'; uri: string; mime_type: string }
  | { type: 'image'; data: string; mime_type: string }
  | { type: 'video'; uri: string; mime_type: string; resolution?: 'low' | 'medium' | 'high' }

export type VerdictPromptInputPart =
  | { type: 'text'; text: string }
  | VerdictMediaInputPart

export interface VerdictPromptCriterion {
  id: string
  name: string
  description?: string | null
  weight: number
}

export interface VerdictPromptPrawn {
  label: string
  media: readonly {
    caption?: string | null
    part: VerdictMediaInputPart
  }[]
}

export interface ReferencePrawnWithImage extends DerivedReferencePrawn {
  imagePart?:
    | { type: 'image'; data: string; mime_type: string }
    | { type: 'image'; uri: string; mime_type: string }
    | null
}

/** What each free-text answer should be, shared by the Gemini and Claude schemas. */
export const VERDICT_TEXT_DESCRIPTIONS = {
  topPick:
    'The Prawn Label with the highest weighted AI Judge Total (or your favourite among the tied-highest Prawns).',
  family: {
    comment: 'Short, cheeky, kind 1-to-2 sentence comment for this Prawn.',
    overall:
      'A short, cheeky, family-friendly overall verdict of about 3 sentences to read out to the family.',
  },
  adult: {
    comment: 'Cheeky, funny 1-to-2 sentence comment for this Prawn, with about one swear.',
    overall:
      'A good-natured, lightly sweary overall verdict of about 3 sentences, for adults only, naming no Prawn letter.',
  },
} as const

export function buildVerdictResponseSchema(
  prawnLabels: string[],
  criteriaIds: string[],
  tone: AiJudgeTone = 'family'
): Record<string, unknown> {
  const text = VERDICT_TEXT_DESCRIPTIONS[tone]
  return {
    type: 'object',
    additionalProperties: false,
    required: ['prawns', 'top_pick_label', 'overall_commentary'],
    properties: {
      prawns: {
        type: 'array',
        description: 'Scores and comment for every Prawn in the Competition.',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['label', 'scores', 'comment'],
          properties: {
            label: {
              type: 'string',
              enum: prawnLabels,
              description: 'Single-letter Prawn Label (e.g. A, B, C).',
            },
            scores: {
              type: 'array',
              description: '1-10 integer score for every Criterion.',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['criterion_id', 'value'],
                properties: {
                  criterion_id: {
                    type: 'string',
                    enum: criteriaIds,
                  },
                  value: {
                    type: 'integer',
                    minimum: 1,
                    maximum: 10,
                  },
                },
              },
            },
            comment: {
              type: 'string',
              description: text.comment,
            },
          },
        },
      },
      top_pick_label: {
        type: 'string',
        enum: prawnLabels,
        description: VERDICT_TEXT_DESCRIPTIONS.topPick,
      },
      overall_commentary: {
        type: 'string',
        description: text.overall,
      },
    },
  }
}

/**
 * Pure builder for the AI Verdict system instruction and multimodal input parts (Issues #51, #53).
 */
export function buildVerdictPrompt(params: {
  rules: string
  criteria: readonly VerdictPromptCriterion[]
  prawns: readonly VerdictPromptPrawn[]
  judgingGuide?: string | null
  referencePrawns?: readonly ReferencePrawnWithImage[]
  /** Past winners by year, so their Reference Prawns can be named after them. */
  winnerNames?: WinnerNamesByYear
  tone?: AiJudgeTone
  /** The submitted Judges' block from `buildJudgeContext`; leave out to judge blind. */
  judgeContextText?: string | null
}): {
  systemInstruction: string
  inputParts: VerdictPromptInputPart[]
} {
  const sortedPrawns = sortPrawnsByLabel(params.prawns)
  const prawnLabels = sortedPrawns
    .map((p) => (p.label ?? '').trim().toUpperCase())
    .filter(Boolean)
  const criteriaIds = params.criteria.map((c) => c.id)

  const tone = params.tone ?? 'family'
  const judgeContextText = params.judgeContextText?.trim() ? params.judgeContextText : null
  const informed = judgeContextText !== null
  const persona =
    tone === 'family' && !informed
      ? ROBO_PRAWN_SYSTEM_INSTRUCTION
      : buildVoicedSystemInstruction({ tone, informed })
  const judgeHeading = informed ? 'PRAWNS TO JUDGE' : 'PRAWNS TO JUDGE BLIND'
  const verdictName = informed ? 'complete AI Verdict JSON' : 'complete blind AI Verdict JSON'
  const commentStyle = tone === 'adult' ? 'cheeky, funny & lightly sweary' : 'kind & cheeky'

  const criteriaDescriptionLines = params.criteria
    .map(
      (c, idx) =>
        `${idx + 1}. criterion_id="${c.id}" | Name: "${c.name}" | Weight: ×${c.weight} | Description: ${c.description || 'Score 1 to 10'}`
    )
    .join('\n')

  const trimmedGuide = params.judgingGuide?.trim() ?? ''
  const validReferences = (params.referencePrawns ?? [])
    .filter(
      (
        r
      ): r is ReferencePrawnWithImage & {
        imagePart: NonNullable<ReferencePrawnWithImage['imagePart']>
      } => Boolean(r.imagePart)
    )
    .slice()
    .sort((a, b) => {
      if (a.year !== b.year) return a.year - b.year
      if (a.placing !== b.placing) return a.placing - b.placing
      return a.label.localeCompare(b.label)
    })

  const isCalibrated =
    Boolean(trimmedGuide) || params.referencePrawns !== undefined

  if (!isCalibrated) {
    const inputParts: VerdictPromptInputPart[] = [
      {
        type: 'text',
        text: `COMPETITION RULES:\n${params.rules}\n\nJUDGING CRITERIA (score every Prawn 1–10 whole numbers on each Criterion using its exact criterion_id):\n${criteriaDescriptionLines}\n\n${judgeHeading} (${prawnLabels.join(', ')}):`,
      },
    ]

    for (const prawn of sortedPrawns) {
      const label = (prawn.label ?? '?').trim().toUpperCase()
      inputParts.push({
        type: 'text',
        text: `\n--- PRAWN ${label} ---`,
      })

      for (const [mIdx, media] of prawn.media.entries()) {
        if (media.caption?.trim()) {
          inputParts.push({
            type: 'text',
            text: `Prawn ${label} media #${mIdx + 1} caption: "${media.caption.trim()}"`,
          })
        }
        inputParts.push(media.part)
      }
    }

    if (judgeContextText) inputParts.push({ type: 'text', text: judgeContextText })

    inputParts.push({
      type: 'text',
      text: `\nNow produce your ${verdictName} for Prawns ${prawnLabels.join(', ')}. Remember: whole-number scores 1–10 for every criterion_id (${criteriaIds.join(', ')}), a 1–2 sentence ${commentStyle} comment per Prawn, top_pick_label matching a Prawn with the highest weighted Judge Total, and a ~3 sentence overall_commentary.`,
    })

    return {
      systemInstruction: persona,
      inputParts,
    }
  }

  // Prompt order matters for cost: Gemini's implicit caching matches on a shared
  // *prefix*, so everything that is identical between runs (system instruction,
  // Judging Guide, Reference Prawns) comes first and everything competition-specific
  // (rules, criteria, Prawn labels, media) comes last.
  const inputParts: VerdictPromptInputPart[] = []

  if (trimmedGuide) {
    inputParts.push({
      type: 'text',
      text: trimmedGuide,
    })
  }

  if (validReferences.length > 0) {
    const refYears = Array.from(new Set(validReferences.map((r) => r.year))).sort(
      (a, b) => a - b
    )

    for (const year of refYears) {
      inputParts.push({
        type: 'text',
        text: `\n=== HISTORICAL REFERENCE PRAWNS (${year}) ===`,
      })
      const yearRefs = validReferences.filter((r) => r.year === year)
      for (const ref of yearRefs) {
        inputParts.push({
          type: 'text',
          text: `Reference ${ref.year}-${ref.label}, call it "${friendlyReferencePrawnName(ref, params.winnerNames)}" — placed ${ref.ordinalPlacing} of ${ref.fieldSize}, ${ref.consensusPercent}% judge consensus`,
        })
        inputParts.push(ref.imagePart)
      }
    }

    inputParts.push({
      type: 'text',
      text: '\n--- END OF REFERENCE PRAWNS ---',
    })
  }

  // Competition-specific part starts here (never cached across competitions).
  inputParts.push({
    type: 'text',
    text: `\nCOMPETITION RULES:\n${params.rules}\n\nJUDGING CRITERIA (score every Prawn 1–10 whole numbers on each Criterion using its exact criterion_id):\n${criteriaDescriptionLines}`,
  })

  inputParts.push({
    type: 'text',
    text:
      validReferences.length > 0
        ? `\nNow judge THIS competition. ${judgeHeading} (${prawnLabels.join(', ')}):`
        : `\n${judgeHeading} (${prawnLabels.join(', ')}):`,
  })

  for (const prawn of sortedPrawns) {
    const label = (prawn.label ?? '?').trim().toUpperCase()
    inputParts.push({
      type: 'text',
      text: `\n--- PRAWN ${label} ---`,
    })

    for (const [mIdx, media] of prawn.media.entries()) {
      if (media.caption?.trim()) {
        inputParts.push({
          type: 'text',
          text: `Prawn ${label} media #${mIdx + 1} caption: "${media.caption.trim()}"`,
        })
      }
      inputParts.push(media.part)
    }
  }

  // After the pictures, so Robo-Prawn looks before it reads what everyone else thought.
  if (judgeContextText) inputParts.push({ type: 'text', text: judgeContextText })

  inputParts.push({
    type: 'text',
    text: `\nNow produce your ${verdictName} for Prawns ${prawnLabels.join(', ')} ONLY (never score or pick any Reference Prawn). Remember: whole-number scores 1–10 for every criterion_id (${criteriaIds.join(', ')}), a 1–2 sentence ${commentStyle} comment per Prawn (${prawnLabels.join(', ')}), top_pick_label matching a current Prawn (${prawnLabels.join(', ')}) with the highest weighted Judge Total, and a ~3 sentence overall_commentary.`,
  })

  return {
    systemInstruction: `${persona}\n\n${ROBO_PRAWN_CALIBRATION_INSTRUCTION}`,
    inputParts,
  }
}

function toFractionalRanksDescending(values: readonly number[]): number[] {
  const indexed = values
    .map((val, idx) => ({ val, idx }))
    .sort((a, b) => b.val - a.val)

  const ranks = new Array<number>(values.length).fill(0)
  let i = 0
  while (i < indexed.length) {
    let j = i
    while (
      j + 1 < indexed.length &&
      Math.abs(indexed[j + 1].val - indexed[i].val) < 1e-9
    ) {
      j++
    }
    // Positions are (i + 1) through (j + 1); average rank is (i + j + 2) / 2
    const avgRank = (i + j + 2) / 2
    for (let k = i; k <= j; k++) {
      ranks[indexed[k].idx] = avgRank
    }
    i = j + 1
  }
  return ranks
}

/**
 * Computes Spearman's rank correlation coefficient (rho) in [-1, 1] between two numeric score vectors
 * (higher score = better rank). Uses tie-aware fractional ranks (Issue #54).
 */
export function calculateSpearmanRankCorrelation(
  humanScores: readonly number[],
  aiScores: readonly number[]
): number {
  if (
    humanScores.length !== aiScores.length ||
    humanScores.length < 2
  ) {
    return 0
  }
  const n = humanScores.length
  const rHuman = toFractionalRanksDescending(humanScores)
  const rAi = toFractionalRanksDescending(aiScores)

  const meanH = rHuman.reduce((a, b) => a + b, 0) / n
  const meanA = rAi.reduce((a, b) => a + b, 0) / n

  let num = 0
  let denH = 0
  let denA = 0
  for (let i = 0; i < n; i++) {
    const dh = rHuman[i] - meanH
    const da = rAi[i] - meanA
    num += dh * da
    denH += dh * dh
    denA += da * da
  }

  const denom = Math.sqrt(denH * denA)
  if (denom < 1e-12) return 0
  return Math.round((num / denom) * 1000) / 1000
}

/**
 * Computes min, max, range, and population standard deviation of per-prawn totals (Issue #54).
 */
export function calculateScoreSpread(totals: readonly number[]): {
  min: number
  max: number
  range: number
  stdDev: number
} {
  if (totals.length === 0) {
    return { min: 0, max: 0, range: 0, stdDev: 0 }
  }
  const min = Math.min(...totals)
  const max = Math.max(...totals)
  const range = max - min
  const mean = totals.reduce((a, b) => a + b, 0) / totals.length
  const variance =
    totals.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / totals.length
  const stdDev = Math.round(Math.sqrt(variance) * 100) / 100
  return { min, max, range, stdDev }
}
