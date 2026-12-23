import { isClaudeModel } from '@/lib/claude/models'
import { formatGeminiErrorPlainly } from '@/lib/gemini/errors'
import { GEMINI_MODELS, normalizeModelId } from '@/lib/gemini/models'

export type CompetitionStage = 'setup' | 'judging' | 'closed'

export interface PeelerPastWin {
  id: string
  peeler_id: string
  year: number
  created_at?: string
}

export type PeelerCartoonStatus = 'none' | 'pending' | 'ready' | 'failed'

export interface Peeler {
  id: string
  name: string
  portrait_path?: string | null
  portrait_url?: string | null
  cartoon_portrait_path?: string | null
  cartoon_portrait_url?: string | null
  cartoon_status?: PeelerCartoonStatus
  cartoon_error?: string | null
  cartoon_model_id?: string | null
  created_at?: string
  past_wins?: PeelerPastWin[]
}

export type AiVerdictStatus = 'running' | 'succeeded' | 'failed'

export interface AiVerdictScore {
  id?: string
  verdict_id: string
  competition_id?: string
  prawn_id: string
  criterion_id: string
  value: number
}

export interface AiVerdictComment {
  id?: string
  verdict_id: string
  competition_id?: string
  prawn_id: string
  comment: string
}

/** How the AI Judge writes its comments. Tone never changes its scores (SPEC-v13). */
export type AiJudgeTone = 'family' | 'adult'

/** Anything unexpected is Family, so a bad value can never turn swearing on. */
export function normalizeAiJudgeTone(value: unknown): AiJudgeTone {
  return value === 'adult' ? 'adult' : 'family'
}

export interface AiVerdict {
  id: string
  competition_id: string
  model_id: string
  status: AiVerdictStatus
  gemini_interaction_id: string | null
  started_at: string
  finished_at: string | null
  tokens_used: number | null
  error_message: string | null
  raw_error_code?: number | null
  raw_error_status?: string | null
  raw_error_message?: string | null
  attempt_count?: number
  overall_commentary: string | null
  top_pick_prawn_id: string | null
  tone?: AiJudgeTone
  /** Submitted Judges this verdict was shown; 0 is a Blind Verdict. */
  judges_seen_count?: number
  created_at?: string
}

export interface CompetitionLocation {
  location_nickname: string | null
  location_address: string | null
  location_place_id: string | null
  location_lat: number | null
  location_lng: number | null
}

export interface Competition {
  id: string
  name: string
  year: number
  deadline: string | null
  rules: string
  stage: CompetitionStage
  welcome_banner_path?: string | null
  welcome_banner_url?: string | null
  ai_judge_enabled?: boolean
  ai_judge_count_in_results?: boolean
  ai_judge_tone?: AiJudgeTone
  active_ai_verdict_id?: string | null
  ai_last_model_id?: string | null
  location_nickname?: string | null
  location_address?: string | null
  location_place_id?: string | null
  location_lat?: number | null
  location_lng?: number | null
  created_at?: string
}

export interface Criterion {
  id: string
  competition_id?: string
  name: string
  description: string
  weight: number
  sort_order: number
}

export interface PrawnMedia {
  id: string
  competition_id?: string
  prawn_id?: string
  storage_path: string
  kind: 'photo' | 'video'
  mime_type: string
  byte_size?: number
  caption: string
  sort_order: number
  signed_url?: string
}

export interface Prawn {
  id: string
  competition_id?: string
  peeler_id: string
  peeler_name?: string
  label: string | null
  disqualified: boolean
  tiebreak_position?: number | null
  media: PrawnMedia[]
}

export interface Judge {
  id: string
  competition_id?: string
  name: string
  phone: string
  nominator_peeler_id: string | null
  nominator_name?: string | null
  invite_token: string
  opened_at: string | null
  rules_confirmed_at: string | null
  submitted_at: string | null
  entered_by_host: boolean
  excluded: boolean
  top_pick_prawn_id: string | null
  prawn_order?: string[]
}

export interface ScoreRecord {
  prawn_id: string
  criterion_id: string
  value: number
  judge_id?: string
}

export interface PrawnCommentRecord {
  prawn_id: string
  comment: string
  judge_id?: string
  hidden_in_reveal?: boolean
}

export type JudgeStatusKind = 'not_opened' | 'in_progress' | 'submitted'

export interface JudgeProgressStatus {
  kind: JudgeStatusKind
  label: string
  scoredPrawnsCount: number
  totalPrawnsCount: number
}

export interface StarterCriterion {
  name: string
  description: string
  weight: number
  sort_order: number
}

export const STARTER_SET: {
  rules: string
  criteria: readonly StarterCriterion[]
} = {
  rules:
    "🦐 Welcome, Judge! Score each prawn 1–10 for each of the key criteria. You don't know who peeled which prawn, so there's no favouritism here! Look at the photos and videos closely, leave a cheeky comment. Have fun!",
  criteria: [
    {
      name: 'Clean as a Whistle',
      description: 'No shell, legs or bits left behind',
      weight: 1,
      sort_order: 0,
    },
    {
      name: 'In One Piece',
      description: 'No tears or chunks missing',
      weight: 1,
      sort_order: 1,
    },
    {
      name: 'De-Veined',
      description: 'The vein is fully out',
      weight: 1,
      sort_order: 2,
    },
    {
      name: 'Plate Appeal',
      description: 'Presentation, vibes, the overall wow',
      weight: 1,
      sort_order: 3,
    },
  ],
}

/**
 * Resolves initial Competition Rules and Criteria: uses the copied Competition's Rules and Criteria
 * when copySource is provided, or seeds the Starter Set when no copySource is provided (Issue #25).
 */
export function resolveInitialCompetitionSetup(copySource?: {
  rules: string
  criteria: { name: string; description: string; weight: number; sort_order: number }[]
} | null): {
  rules: string
  criteria: StarterCriterion[]
} {
  if (copySource) {
    return {
      rules: copySource.rules ?? '',
      criteria: copySource.criteria.map((c, idx) => ({
        name: c.name,
        description: c.description ?? '',
        weight: Number(c.weight ?? 1),
        sort_order: idx,
      })),
    }
  }
  return {
    rules: STARTER_SET.rules,
    criteria: STARTER_SET.criteria.map((c) => ({ ...c })),
  }
}

/**
 * Computes Prawn Labels ('A', 'B', ..., 'Z', 'AA', 'AB', ...) for N prawns.
 */
export function generatePrawnLabels(count: number): string[] {
  const labels: string[] = []
  for (let i = 0; i < count; i++) {
    let n = i
    let label = ''
    do {
      label = String.fromCharCode(65 + (n % 26)) + label
      n = Math.floor(n / 26) - 1
    } while (n >= 0)
    labels.push(label)
  }
  return labels
}

/**
 * Deterministically or randomly shuffles an array using Fisher-Yates.
 */
export function shuffleArray<T>(items: readonly T[], rng: () => number = Math.random): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const temp = copy[i]
    copy[i] = copy[j]
    copy[j] = temp
  }
  return copy
}

export const ALL_PRAWN_LABELS: readonly string[] = Array.from(
  { length: 26 },
  (_, i) => String.fromCharCode(65 + i)
)

/**
 * Suggests the next free single-letter Prawn Label ('A'..'Z') in alphabetical order
 * given the set of labels already used in a Competition (Issue #26).
 */
export function suggestNextFreeLabel(
  usedLabels: readonly (string | null | undefined)[]
): string | null {
  const used = new Set(
    usedLabels
      .map((l) => (l ?? '').trim().toUpperCase())
      .filter((l) => l.length > 0)
  )
  for (const letter of ALL_PRAWN_LABELS) {
    if (!used.has(letter)) {
      return letter
    }
  }
  return null
}

/**
 * Returns the list of available Prawn Labels ('A'..'Z') for a picker, excluding labels used by other Prawns
 * while keeping currentLabel available when editing an existing Prawn (Issue #26).
 */
export function getAvailablePrawnLabels(
  usedLabels: readonly (string | null | undefined)[],
  currentLabel?: string | null
): string[] {
  const normalizedCurrent = (currentLabel ?? '').trim().toUpperCase()
  const used = new Set(
    usedLabels
      .map((l) => (l ?? '').trim().toUpperCase())
      .filter((l) => l.length > 0 && l !== normalizedCurrent)
  )
  return ALL_PRAWN_LABELS.filter((letter) => !used.has(letter))
}

/**
 * Validates that a Prawn Label is a single uppercase letter A-Z and unique among usedLabels (Issue #26).
 */
export function validatePrawnLabel(
  label: string | null | undefined,
  usedLabels: readonly (string | null | undefined)[] = []
): { valid: boolean; normalized: string | null; error?: string } {
  const normalized = (label ?? '').trim().toUpperCase()
  if (!/^[A-Z]$/.test(normalized)) {
    return {
      valid: false,
      normalized: null,
      error: 'Prawn Label must be a single letter from A to Z.',
    }
  }

  const used = new Set(
    usedLabels
      .map((l) => (l ?? '').trim().toUpperCase())
      .filter((l) => l.length > 0)
  )
  if (used.has(normalized)) {
    return {
      valid: false,
      normalized,
      error: `Prawn Label "${normalized}" is already used by another Prawn in this Competition.`,
    }
  }

  return { valid: true, normalized }
}

/**
 * Sorts Prawns in alphabetical order by Prawn Label ('A', 'B', 'C'…) so every Judge
 * scores Prawns in the same alphabetical plate order (Issue #29).
 */
export function sortPrawnsByLabel<
  T extends { label?: string | null | undefined },
>(prawns: readonly T[]): T[] {
  return [...prawns].sort((a, b) => {
    const labelA = (a.label ?? '').trim().toUpperCase()
    const labelB = (b.label ?? '').trim().toUpperCase()
    if (!labelA && !labelB) return 0
    if (!labelA) return 1
    if (!labelB) return -1
    return labelA.localeCompare(labelB)
  })
}

/**
 * Evaluates all preconditions before a Competition can move from Setup to Judging (Issues #8, #26).
 */
export function evaluateStartJudgingChecklist(params: {
  prawns: { id: string; peeler_id: string; peeler_name: string; label?: string | null }[]
  criteriaCount: number
  rulesText: string
  judges: { id: string; name: string; nominator_peeler_id: string | null }[]
}): { ready: boolean; unmetReasons: string[] } {
  const unmetReasons: string[] = []

  if (params.prawns.length === 0) {
    unmetReasons.push('Add at least one Prawn to the Competition.')
  }

  if (params.criteriaCount === 0) {
    unmetReasons.push('Add at least one Criterion to score Prawns against.')
  }

  if (!params.rulesText || params.rulesText.trim().length === 0) {
    unmetReasons.push('Write the Competition Rules for Judges to read and confirm.')
  }

  // Every Prawn must have a valid single-letter Prawn Label (A-Z) and no two Prawns can share a Label (Issue #26)
  const labelCounts = new Map<string, number>()
  for (const prawn of params.prawns) {
    const normalized = (prawn.label ?? '').trim().toUpperCase()
    if (!/^[A-Z]$/.test(normalized)) {
      unmetReasons.push(`${prawn.peeler_name}'s Prawn needs a Prawn Label (A–Z).`)
    } else {
      labelCounts.set(normalized, (labelCounts.get(normalized) ?? 0) + 1)
    }
  }

  for (const [label, count] of labelCounts.entries()) {
    if (count > 1) {
      unmetReasons.push(`Prawn Label ${label} is assigned to more than one Prawn.`)
    }
  }

  // Every Peeler entered in the Competition must have nominated exactly one Judge
  const nominatedByPeeler = new Map<string, number>()
  for (const j of params.judges) {
    if (j.nominator_peeler_id) {
      nominatedByPeeler.set(
        j.nominator_peeler_id,
        (nominatedByPeeler.get(j.nominator_peeler_id) ?? 0) + 1
      )
    }
  }

  for (const prawn of params.prawns) {
    const count = nominatedByPeeler.get(prawn.peeler_id) ?? 0
    if (count === 0) {
      unmetReasons.push(`${prawn.peeler_name} hasn't nominated a Judge yet.`)
    } else if (count > 1) {
      unmetReasons.push(`${prawn.peeler_name} has more than one Nominated Judge.`)
    }
  }

  return {
    ready: unmetReasons.length === 0,
    unmetReasons,
  }
}

export const evaluateStartJudgingReadiness = evaluateStartJudgingChecklist

/**
 * Computes how many Prawns a Judge has completely scored (all Criteria have a 1-10 Score)
 * and their overall Judge Status (Issue #14).
 */
export function computeJudgeProgress(params: {
  openedAt: string | null
  submittedAt: string | null
  prawnIds: string[]
  criterionIds: string[]
  judgeScores: ScoreRecord[]
}): JudgeProgressStatus {
  const totalPrawnsCount = params.prawnIds.length
  const totalCriteriaCount = params.criterionIds.length

  if (totalPrawnsCount === 0 || totalCriteriaCount === 0) {
    if (params.submittedAt) {
      return {
        kind: 'submitted',
        label: 'Submitted',
        scoredPrawnsCount: totalPrawnsCount,
        totalPrawnsCount,
      }
    }
    if (params.openedAt) {
      return {
        kind: 'in_progress',
        label: `In progress (0 of ${totalPrawnsCount} prawns scored)`,
        scoredPrawnsCount: 0,
        totalPrawnsCount,
      }
    }
    return {
      kind: 'not_opened',
      label: 'Not opened',
      scoredPrawnsCount: 0,
      totalPrawnsCount,
    }
  }

  const criterionSet = new Set(params.criterionIds)
  const scoresByPrawn = new Map<string, Set<string>>()

  for (const s of params.judgeScores) {
    if (criterionSet.has(s.criterion_id) && s.value >= 1 && s.value <= 10) {
      let set = scoresByPrawn.get(s.prawn_id)
      if (!set) {
        set = new Set()
        scoresByPrawn.set(s.prawn_id, set)
      }
      set.add(s.criterion_id)
    }
  }

  let scoredPrawnsCount = 0
  for (const pid of params.prawnIds) {
    const scoredCriteria = scoresByPrawn.get(pid)
    if (scoredCriteria && scoredCriteria.size === totalCriteriaCount) {
      scoredPrawnsCount++
    }
  }

  if (params.submittedAt) {
    return {
      kind: 'submitted',
      label: 'Submitted',
      scoredPrawnsCount,
      totalPrawnsCount,
    }
  }

  if (params.openedAt || params.judgeScores.length > 0) {
    return {
      kind: 'in_progress',
      label: `In progress (${scoredPrawnsCount} of ${totalPrawnsCount} prawns scored)`,
      scoredPrawnsCount,
      totalPrawnsCount,
    }
  }

  return {
    kind: 'not_opened',
    label: 'Not opened',
    scoredPrawnsCount: 0,
    totalPrawnsCount,
  }
}

export interface JudgeScorecardPrawnSummary {
  prawnId: string
  label: string
  judgeTotal: number
  isComplete: boolean
  missingCriteriaCount: number
  impliedPlace: number
}

export interface JudgeScorecardReview {
  prawnSummaries: JudgeScorecardPrawnSummary[]
  allPrawnsComplete: boolean
  highestTotal: number | null
  highestPrawnIds: string[]
  requiresTopPickChoice: boolean
  resolvedTopPickPrawnId: string | null
  canSubmit: boolean
  blockingReasons: string[]
}

/**
 * Computes a single Judge's Scorecard review summary, implied order, and Top Pick tie state (Issue #12).
 */
export function evaluateJudgeScorecardReview(params: {
  prawns: { id: string; label: string }[]
  criteria: { id: string; weight: number }[]
  scores: ScoreRecord[]
  chosenTopPickPrawnId: string | null
}): JudgeScorecardReview {
  const scoreMap = new Map<string, number>()
  for (const s of params.scores) {
    scoreMap.set(`${s.prawn_id}:${s.criterion_id}`, s.value)
  }

  const rawSummaries = params.prawns.map((prawn) => {
    let total = 0
    let missing = 0
    for (const c of params.criteria) {
      const val = scoreMap.get(`${prawn.id}:${c.id}`)
      if (typeof val === 'number' && val >= 1 && val <= 10) {
        total += val * Number(c.weight)
      } else {
        missing++
      }
    }
    const roundedTotal = Math.round(total * 100) / 100
    return {
      prawnId: prawn.id,
      label: prawn.label,
      judgeTotal: roundedTotal,
      isComplete: missing === 0 && params.criteria.length > 0,
      missingCriteriaCount: missing,
      impliedPlace: 1,
    }
  })

  // Sort by judgeTotal descending, then label ascending
  const sorted = [...rawSummaries].sort((a, b) => {
    if (b.judgeTotal !== a.judgeTotal) {
      return b.judgeTotal - a.judgeTotal
    }
    return a.label.localeCompare(b.label)
  })

  // Assign implied places with standard competition ranking (1, 1, 3)
  for (let i = 0; i < sorted.length; i++) {
    if (i === 0) {
      sorted[i].impliedPlace = 1
    } else if (sorted[i].judgeTotal === sorted[i - 1].judgeTotal) {
      sorted[i].impliedPlace = sorted[i - 1].impliedPlace
    } else {
      sorted[i].impliedPlace = i + 1
    }
  }

  const allPrawnsComplete =
    params.prawns.length > 0 &&
    params.criteria.length > 0 &&
    sorted.every((s) => s.isComplete)

  let highestTotal: number | null = null
  let highestPrawnIds: string[] = []

  if (sorted.length > 0 && allPrawnsComplete) {
    highestTotal = sorted[0].judgeTotal
    highestPrawnIds = sorted
      .filter((s) => s.judgeTotal === highestTotal)
      .map((s) => s.prawnId)
  }

  const requiresTopPickChoice = allPrawnsComplete && highestPrawnIds.length > 1

  let resolvedTopPickPrawnId: string | null = null
  if (allPrawnsComplete) {
    if (highestPrawnIds.length === 1) {
      resolvedTopPickPrawnId = highestPrawnIds[0]
    } else if (
      params.chosenTopPickPrawnId &&
      highestPrawnIds.includes(params.chosenTopPickPrawnId)
    ) {
      resolvedTopPickPrawnId = params.chosenTopPickPrawnId
    }
  }

  const blockingReasons: string[] = []
  if (!allPrawnsComplete) {
    const incompleteCount = sorted.filter((s) => !s.isComplete).length
    blockingReasons.push(
      `Finish scoring all the prawns first! (${incompleteCount} prawn${
        incompleteCount === 1 ? '' : 's'
      } still need${incompleteCount === 1 ? 's' : ''} scores.)`
    )
  } else if (requiresTopPickChoice && !resolvedTopPickPrawnId) {
    blockingReasons.push(
      "You've got a tie at the top! Tap your #1 favourite prawn above to break the tie."
    )
  }

  return {
    prawnSummaries: sorted,
    allPrawnsComplete,
    highestTotal,
    highestPrawnIds,
    requiresTopPickChoice,
    resolvedTopPickPrawnId,
    canSubmit: allPrawnsComplete && Boolean(resolvedTopPickPrawnId),
    blockingReasons,
  }
}

export interface RankedPrawnRow {
  place: number
  sharedPlace: boolean
  settledByTiebreak: boolean
  tiebreakPosition?: number | null
  prawnId: string
  label: string
  peelerId: string
  peelerName: string
  disqualified: boolean
  finalScore: number | null
  topPickCount: number
  judgeTotals: Record<string, number | null> // judgeId -> judgeTotal
}

export interface CountedAiVerdictInput {
  id: string
  modelId: string
  topPickPrawnId: string | null
  scores: {
    prawn_id: string
    criterion_id: string
    value: number
  }[]
}

export interface TieGroupSummary {
  startPlace: number
  endPlace: number
  settled: boolean
  rows: RankedPrawnRow[]
}

export interface CompetitionResultsSummary {
  countedJudges: {
    id: string
    name: string
    enteredByHost: boolean
    isBonus: boolean
    isAiJudge?: boolean
  }[]
  excludedJudges: {
    id: string
    name: string
  }[]
  rankedPrawns: RankedPrawnRow[]
  disqualifiedPrawns: RankedPrawnRow[]
  hasUnsettledSharedPlace: boolean
  tieGroups: TieGroupSummary[]
}

/**
 * Computes Competition Final Scores, Top Pick counts, tie-breaks, and shared places (Issues #13, #17, #36).
 *
 * Rules:
 * - Judge Total(judge, prawn) = sum over criteria (Score * Weight)
 * - Final Score(prawn) = average of Judge Total over submitted, non-excluded Scorecards (plus the Active AI Verdict when counted)
 * - Bonus Judges, Nominated Judges, and a counted AI Verdict count equally
 * - Disqualified prawns are left out of the Ranking, but their scores are kept
 * - Tie-break: higher Top Pick count from counted Scorecards ranks higher; if still tied, share the place.
 */
export function calculateCompetitionResults(params: {
  prawns: {
    id: string
    label: string | null
    peeler_id: string
    peeler_name: string
    disqualified: boolean
    tiebreak_position?: number | null
  }[]
  criteria: { id: string; weight: number }[]
  judges: {
    id: string
    name: string
    nominator_peeler_id: string | null
    submitted_at: string | null
    excluded: boolean
    entered_by_host: boolean
    top_pick_prawn_id: string | null
  }[]
  scores: {
    judge_id: string
    prawn_id: string
    criterion_id: string
    value: number
  }[]
  countedAiVerdict?: CountedAiVerdictInput | null
}): CompetitionResultsSummary {
  const countedJudges: {
    id: string
    name: string
    enteredByHost: boolean
    isBonus: boolean
    isAiJudge?: boolean
    topPickPrawnId: string | null
  }[] = params.judges
    .filter((j) => Boolean(j.submitted_at) && !j.excluded)
    .map((j) => ({
      id: j.id,
      name: j.name,
      enteredByHost: j.entered_by_host,
      isBonus: j.nominator_peeler_id === null,
      isAiJudge: false,
      topPickPrawnId: j.top_pick_prawn_id,
    }))

  const scoreLookup = new Map<string, number>()
  for (const s of params.scores) {
    scoreLookup.set(`${s.judge_id}:${s.prawn_id}:${s.criterion_id}`, s.value)
  }

  if (params.countedAiVerdict) {
    const aiJudgeKey = 'ai-judge'
    countedJudges.push({
      id: aiJudgeKey,
      name: `🤖 Judge Robo-Prawn (${params.countedAiVerdict.modelId})`,
      enteredByHost: false,
      isBonus: true,
      isAiJudge: true,
      topPickPrawnId: params.countedAiVerdict.topPickPrawnId,
    })
    for (const s of params.countedAiVerdict.scores) {
      scoreLookup.set(
        `${aiJudgeKey}:${s.prawn_id}:${s.criterion_id}`,
        s.value
      )
    }
  }

  const excludedJudges = params.judges
    .filter((j) => Boolean(j.submitted_at) && j.excluded)
    .map((j) => ({
      id: j.id,
      name: j.name,
    }))

  // Count Top Picks per prawn from counted Scorecards
  // If a judge's top_pick_prawn_id is null, derive it if they have a unique highest total
  const topPickCountByPrawn = new Map<string, number>()
  for (const j of countedJudges) {
    let pickId = j.topPickPrawnId
    if (!pickId) {
      let maxVal = -Infinity
      let maxIds: string[] = []
      for (const p of params.prawns) {
        let jt = 0
        for (const c of params.criteria) {
          const val = scoreLookup.get(`${j.id}:${p.id}:${c.id}`) ?? 0
          jt += val * Number(c.weight)
        }
        const rounded = Math.round(jt * 100) / 100
        if (rounded > maxVal) {
          maxVal = rounded
          maxIds = [p.id]
        } else if (rounded === maxVal) {
          maxIds.push(p.id)
        }
      }
      if (maxIds.length === 1) {
        pickId = maxIds[0]
      }
    }
    if (pickId) {
      topPickCountByPrawn.set(pickId, (topPickCountByPrawn.get(pickId) ?? 0) + 1)
    }
  }

  const allRows: RankedPrawnRow[] = params.prawns.map((p) => {
    const judgeTotals: Record<string, number | null> = {}
    let sumTotals = 0
    let countedForPrawn = 0

    for (const j of countedJudges) {
      let jt = 0
      let hasAny = false
      for (const c of params.criteria) {
        const val = scoreLookup.get(`${j.id}:${p.id}:${c.id}`)
        if (typeof val === 'number') {
          jt += val * Number(c.weight)
          hasAny = true
        }
      }
      if (hasAny) {
        const roundedJt = Math.round(jt * 100) / 100
        judgeTotals[j.id] = roundedJt
        sumTotals += roundedJt
        countedForPrawn++
      } else {
        judgeTotals[j.id] = null
      }
    }

    const finalScore =
      countedForPrawn > 0
        ? Math.round((sumTotals / countedForPrawn) * 100) / 100
        : null

    return {
      place: 0,
      sharedPlace: false,
      settledByTiebreak: false,
      tiebreakPosition: p.tiebreak_position ?? null,
      prawnId: p.id,
      label: p.label ?? '?',
      peelerId: p.peeler_id,
      peelerName: p.peeler_name,
      disqualified: p.disqualified,
      finalScore,
      topPickCount: topPickCountByPrawn.get(p.id) ?? 0,
      judgeTotals,
    }
  })

  const activeRows = allRows.filter((r) => !r.disqualified)
  const disqualifiedRows = allRows
    .filter((r) => r.disqualified)
    .sort((a, b) => a.label.localeCompare(b.label))

  activeRows.sort((a, b) => {
    const scoreA = a.finalScore ?? -1
    const scoreB = b.finalScore ?? -1
    if (scoreB !== scoreA) {
      return scoreB - scoreA
    }
    if (b.topPickCount !== a.topPickCount) {
      return b.topPickCount - a.topPickCount
    }
    const tbA =
      typeof a.tiebreakPosition === 'number' ? a.tiebreakPosition : Infinity
    const tbB =
      typeof b.tiebreakPosition === 'number' ? b.tiebreakPosition : Infinity
    if (tbA !== tbB) {
      return tbA - tbB
    }
    return a.label.localeCompare(b.label)
  })

  // Group consecutive active rows tied on both finalScore and topPickCount
  const tieGroups: TieGroupSummary[] = []
  let idx = 0
  while (idx < activeRows.length) {
    let groupEnd = idx + 1
    while (
      groupEnd < activeRows.length &&
      activeRows[groupEnd].finalScore === activeRows[idx].finalScore &&
      activeRows[groupEnd].topPickCount === activeRows[idx].topPickCount
    ) {
      groupEnd++
    }

    const groupSize = groupEnd - idx
    if (groupSize === 1) {
      activeRows[idx].place = idx + 1
      activeRows[idx].sharedPlace = false
      activeRows[idx].settledByTiebreak = false
    } else {
      const groupSlice = activeRows.slice(idx, groupEnd)
      const positions = groupSlice.map((r) => r.tiebreakPosition)
      const allHaveNumericPosition = positions.every(
        (pos): pos is number => typeof pos === 'number' && Number.isFinite(pos)
      )
      const allDistinct =
        allHaveNumericPosition && new Set(positions).size === groupSize

      if (allDistinct) {
        for (let k = idx; k < groupEnd; k++) {
          activeRows[k].place = k + 1
          activeRows[k].sharedPlace = false
          activeRows[k].settledByTiebreak = true
        }
      } else {
        for (let k = idx; k < groupEnd; k++) {
          activeRows[k].place = idx + 1
          activeRows[k].sharedPlace = true
          activeRows[k].settledByTiebreak = false
        }
      }

      tieGroups.push({
        startPlace: idx + 1,
        endPlace: groupEnd,
        settled: allDistinct,
        rows: activeRows.slice(idx, groupEnd),
      })
    }

    idx = groupEnd
  }

  const hasUnsettledSharedPlace = activeRows.some((r) => r.sharedPlace)

  return {
    countedJudges: countedJudges.map(
      ({ id, name, enteredByHost, isBonus, isAiJudge }) => ({
        id,
        name,
        enteredByHost,
        isBonus,
        ...(isAiJudge ? { isAiJudge: true } : {}),
      })
    ),
    excludedJudges,
    rankedPrawns: activeRows,
    disqualifiedPrawns: disqualifiedRows,
    hasUnsettledSharedPlace,
    tieGroups,
  }
}

/**
 * Formats a WhatsApp Invite Link URL and default message for a Judge (Issue #7).
 */
export function buildWhatsAppInviteUrl(params: {
  phone?: string | null
  message: string
}): string {
  const digits = (params.phone ?? '').replace(/[^\d]/g, '')
  const encodedText = encodeURIComponent(params.message)
  if (digits.length > 0) {
    return `https://wa.me/${digits}?text=${encodedText}`
  }
  return `https://wa.me/?text=${encodedText}`
}

/**
 * Formats a Competition's display name from its name and year without doubling the year (Issue #39).
 * If the name already contains the year as a standalone 4-digit number, returns the name unchanged;
 * otherwise returns "{year} {name}".
 */
export function formatCompetitionDisplayName(params: {
  name: string
  year: number
}): string {
  const trimmed = params.name.trim()
  const yearStr = String(params.year)
  const containsStandaloneYear = new RegExp(`(?<!\\d)${yearStr}(?!\\d)`).test(
    trimmed
  )
  if (containsStandaloneYear) {
    return trimmed
  }
  return `${yearStr} ${trimmed}`
}

export function buildDefaultWhatsAppMessage(params: {
  judgeName: string
  competitionName: string
  competitionYear: number
  inviteUrl: string
  deadline?: string | null
}): string {
  const displayName = formatCompetitionDisplayName({
    name: params.competitionName,
    year: params.competitionYear,
  })
  const deadlineBlock = params.deadline
    ? `\n\n⏰ Try to get your scores in by ${new Date(params.deadline).toLocaleDateString('en-AU', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })}!`
    : ''

  return `G'day ${params.judgeName}! 🦐🎉\n\nYou're an official Judge for the ${displayName} 🏆\n\nJudging looks a little different this year, I've built a website to cast your votes. Select a rating out of 1-10 for each of the key criteria and don't forget to add some comments!${deadlineBlock}\n\nTap the link below to start your judging.\n${params.inviteUrl}`
}

/**
 * Sanitizes and anonymizes an uploaded Media file path so original filenames cannot leak Peeler identity (Issue #5).
 */
export function generateAnonymousStoragePath(params: {
  competitionId: string
  prawnId: string
  mimeType: string
  randomId: string
}): string {
  const mime = params.mimeType.toLowerCase()
  let ext = 'bin'
  if (mime.includes('jpeg') || mime.includes('jpg')) ext = 'jpg'
  else if (mime.includes('png')) ext = 'png'
  else if (mime.includes('webp')) ext = 'webp'
  else if (mime.includes('mp4')) ext = 'mp4'
  else if (mime.includes('quicktime') || mime.includes('mov')) ext = 'mov'
  else if (mime.includes('webm')) ext = 'webm'

  return `${params.competitionId}/${params.prawnId}/${params.randomId}.${ext}`
}

/**
 * Generates an anonymised storage path for a Competition's optional Welcome Banner image (Issue #27).
 */
export function generateWelcomeBannerStoragePath(params: {
  competitionId: string
  mimeType: string
  randomId: string
}): string {
  const mime = params.mimeType.toLowerCase()
  let ext = 'jpg'
  if (mime.includes('png')) ext = 'png'
  else if (mime.includes('webp')) ext = 'webp'
  else if (mime.includes('jpeg') || mime.includes('jpg')) ext = 'jpg'

  return `${params.competitionId}/banner/${params.randomId}.${ext}`
}

// ============================================================================
// Issue #33: AI Judge model picker — pure filter, sort, and default selection
// ============================================================================

export interface RawGeminiModel {
  name?: string | null
  displayName?: string | null
  description?: string | null
  inputTokenLimit?: number | null
  supportedActions?: string[] | null
  version?: string | null
}

export interface JudgeCapableModel {
  id: string
  displayName: string
  description: string
  inputTokenLimit: number | null
  contextSizeLabel: string
}

export function formatContextSizeLabel(limit: number | null | undefined): string {
  if (!limit || limit <= 0) return 'Standard context'
  if (limit >= 1_000_000) {
    const millions = Math.round((limit / 1_000_000) * 10) / 10
    return `${millions}M tokens`
  }
  if (limit >= 1_000) {
    return `${Math.round(limit / 1_000)}k tokens`
  }
  return `${limit} tokens`
}

/**
 * Gemini 4 models are named, not numbered: `gemini-4-carbon`, `gemini-4-neon`,
 * `gemini-helium`, `gemini-4-hydrogen` (and the retired `gemini-4-argon`).
 * `gemini-helium` has no "4" in its id, so the family name is matched too.
 */
const GEMINI_4_FAMILY_RANKS: ReadonlyArray<readonly [string, number]> = [
  ['argon', 4.5],
  ['carbon', 4],
  ['neon', 3.5],
  ['helium', 2.5],
  ['hydrogen', 2.5],
]

function findGemini4Family(id: string): number | null {
  const lower = id.toLowerCase()
  if (!/^gemini-(?:4-)?(?:argon|carbon|neon|helium|hydrogen)(?:-|$)/.test(lower)) {
    return null
  }
  const hit = GEMINI_4_FAMILY_RANKS.find(([name]) => lower.includes(name))
  return hit ? hit[1] : null
}

function extractModelVersionScore(id: string): number {
  if (findGemini4Family(id) !== null) return 4
  const match = id.match(/^gemini-(\d+(?:\.\d+)?)/i)
  if (!match) return 0
  const parsed = Number.parseFloat(match[1])
  return Number.isFinite(parsed) ? parsed : 0
}

function extractModelTierRank(id: string): number {
  const gemini4 = findGemini4Family(id)
  if (gemini4 !== null) return gemini4
  const lower = id.toLowerCase()
  if (lower.includes('ultra')) return 4
  if (lower.includes('pro')) return 3
  if (lower.includes('flash') && !lower.includes('lite')) return 2
  if (lower.includes('flash-lite') || lower.includes('lite')) return 1
  return 0
}

/**
 * Pure filter and sort for Gemini `models.list` output (Issue #33).
 * Keeps multimodal content-generation Gemini models and drops speech/TTS,
 * image generation, embedding, live, audio/transcribe, Omni video generation, and Gemma.
 * Sorts newest version first.
 */
export function filterAndSortJudgeCapableModels(
  rawModels: RawGeminiModel[]
): JudgeCapableModel[] {
  const seenIds = new Set<string>()
  const filtered: JudgeCapableModel[] = []

  for (const raw of rawModels) {
    const rawName = (raw.name ?? '').trim()
    if (!rawName) continue

    const id = normalizeModelId(rawName)
    if (!id || seenIds.has(id)) continue

    const lowerId = id.toLowerCase()
    const lowerDisplay = (raw.displayName ?? '').toLowerCase()

    // Must be a Gemini family model (excludes gemma, imagen, veo, lyria, aqa, etc.)
    if (!lowerId.startsWith('gemini-')) continue
    if (lowerId.includes('gemma') || lowerDisplay.includes('gemma')) continue

    // If supportedActions is populated, require content generation support
    if (Array.isArray(raw.supportedActions) && raw.supportedActions.length > 0) {
      const canGenerate = raw.supportedActions.some(
        (action) =>
          action === 'generateContent' ||
          action === 'createInteraction' ||
          action === 'generate'
      )
      if (!canGenerate) continue
    }

    // Drop unsuitable specialized models:
    // - speech / TTS
    // - image generation (nano-banana, -image, imagen)
    // - embeddings
    // - live / bidirectional audio / transcription
    // - Omni video generation
    // - computer-use / robotics
    const excludedIdPattern =
      /(?:^|-)(?:tts|speech|image|imagen|nano-banana|embedding|embeddings|live|transcribe|audio|native-audio|omni|gemma|robotics|computer-use|learnlm|aqa)(?:-|$)/i
    if (excludedIdPattern.test(lowerId)) continue

    if (
      lowerDisplay.includes('tts') ||
      lowerDisplay.includes('text-to-speech') ||
      lowerDisplay.includes('embedding') ||
      lowerDisplay.includes('nano banana') ||
      lowerDisplay.includes('image generation') ||
      lowerDisplay.includes('transcribe') ||
      lowerDisplay.includes('omni')
    ) {
      continue
    }

    seenIds.add(id)
    const inputTokenLimit =
      typeof raw.inputTokenLimit === 'number' && raw.inputTokenLimit > 0
        ? raw.inputTokenLimit
        : null

    filtered.push({
      id,
      displayName: (raw.displayName ?? '').trim() || id,
      description:
        (raw.description ?? '').trim() ||
        'Multimodal Gemini model for photo and video judging.',
      inputTokenLimit,
      contextSizeLabel: formatContextSizeLabel(inputTokenLimit),
    })
  }

  return filtered.sort((a, b) => {
    const vDiff = extractModelVersionScore(b.id) - extractModelVersionScore(a.id)
    if (vDiff !== 0) return vDiff

    const tierDiff = extractModelTierRank(b.id) - extractModelTierRank(a.id)
    if (tierDiff !== 0) return tierDiff

    const aPreview = a.id.includes('preview') || a.id.includes('exp') ? 1 : 0
    const bPreview = b.id.includes('preview') || b.id.includes('exp') ? 1 : 0
    if (aPreview !== bPreview) return aPreview - bPreview

    return a.id.localeCompare(b.id)
  })
}

/**
 * Selects the default model for the AI Judge model picker (Issue #33):
 * - Pre-selects `lastUsedModelId` if it exists in the available list
 * - Otherwise selects the configured default (`GEMINI_MODELS.judgeDefault`) if available
 * - Otherwise the latest non-lite Flash model (or any Flash model)
 * - Falls back to the first model in the sorted list
 */
export function selectDefaultJudgeModel(
  models: JudgeCapableModel[],
  lastUsedModelId?: string | null
): string {
  if (models.length === 0) return ''

  if (lastUsedModelId) {
    const normalizedLast = normalizeModelId(lastUsedModelId)
    const match = models.find((m) => m.id === normalizedLast)
    if (match) return match.id
  }

  const configured = models.find((m) => m.id === GEMINI_MODELS.judgeDefault)
  if (configured) return configured.id

  const latestStandardFlash = models.find(
    (m) =>
      m.id.toLowerCase().includes('flash') &&
      !m.id.toLowerCase().includes('lite')
  )
  if (latestStandardFlash) return latestStandardFlash.id

  const anyFlash = models.find((m) => m.id.toLowerCase().includes('flash'))
  if (anyFlash) return anyFlash.id

  return models[0].id
}

// ============================================================================
// Issue #34: AI Judge background verdict — pure parsing and validation
// ============================================================================

export interface RawAiVerdictPrawnScore {
  criterion_id?: string
  criterion_name?: string
  value?: unknown
}

export interface RawAiVerdictPrawnEntry {
  label?: string
  scores?: RawAiVerdictPrawnScore[]
  comment?: string
}

export interface RawAiVerdictPayload {
  prawns?: RawAiVerdictPrawnEntry[]
  top_pick_label?: string
  overall_commentary?: string
}

export type ParsedAiVerdictResult =
  | {
      ok: true
      topPickPrawnId: string
      overallCommentary: string
      scores: { prawn_id: string; criterion_id: string; value: number }[]
      comments: { prawn_id: string; comment: string }[]
      judgeTotalsByPrawnId: Record<string, number>
    }
  | {
      ok: false
      error: string
    }

function normalizeLabelToken(raw: string | undefined | null): string {
  const cleaned = (raw ?? '').trim().toUpperCase()
  const withoutPrefix = cleaned.replace(/^PRAWN\s+/i, '').trim()
  return withoutPrefix
}

/**
 * Computes the weighted Judge Total for a single Prawn given its 1–10 Criterion Scores and Criteria Weights.
 * Returns null if no valid scores are present.
 */
export function calculateJudgeTotal(
  scores: { criterion_id: string; value: number }[],
  criteria: { id: string; weight: number }[]
): number | null {
  if (criteria.length === 0 || scores.length === 0) return null
  const scoreMap = new Map<string, number>()
  for (const s of scores) {
    scoreMap.set(s.criterion_id, s.value)
  }
  let total = 0
  let hasAny = false
  for (const c of criteria) {
    const val = scoreMap.get(c.id)
    if (typeof val === 'number' && val >= 1 && val <= 10) {
      total += val * Number(c.weight)
      hasAny = true
    }
  }
  return hasAny ? Math.round(total * 100) / 100 : null
}

interface JudgeProgress {
  id: string
  name: string
  submitted_at: string | null
  excluded: boolean
}

/**
 * Who an AI Verdict started now would see, and who has not submitted yet (SPEC-v13).
 * Excluded Judges are left out of both.
 */
export function summarizeJudgeProgress<T extends JudgeProgress>(
  judges: readonly T[]
): { submitted: T[]; waiting: T[]; total: number } {
  const counted = judges.filter((j) => !j.excluded)
  return {
    submitted: counted.filter((j) => Boolean(j.submitted_at)),
    waiting: counted.filter((j) => !j.submitted_at),
    total: counted.length,
  }
}

/** How many Judges have submitted since an AI Verdict started, and so are not in it. */
export function countJudgesSubmittedSince(
  judges: readonly JudgeProgress[],
  verdictStartedAt: string
): number {
  const startedAt = new Date(verdictStartedAt).getTime()
  return summarizeJudgeProgress(judges).submitted.filter(
    (j) => new Date(j.submitted_at ?? 0).getTime() > startedAt
  ).length
}

/**
 * Pure parser and validator for Gemini's structured JSON output (Issue #34).
 * Rejects the verdict if:
 * - JSON is malformed or missing required top-level fields
 * - Any unknown Prawn Label is returned
 * - Any expected Prawn or Criterion is missing
 * - Any score is outside 1–10 or not a whole number
 * - Top Pick is unknown or is not among the Prawns tied on the highest AI Judge Total
 */
export function parseAndValidateAiVerdict(params: {
  rawJson: string | RawAiVerdictPayload
  prawns: { id: string; label: string | null }[]
  criteria: { id: string; name?: string; weight: number }[]
}): ParsedAiVerdictResult {
  let payload: RawAiVerdictPayload
  if (typeof params.rawJson === 'string') {
    const trimmed = params.rawJson.trim()
    if (!trimmed) {
      return { ok: false, error: 'AI Verdict response was empty.' }
    }
    try {
      payload = JSON.parse(trimmed) as RawAiVerdictPayload
    } catch {
      return {
        ok: false,
        error: 'AI Verdict response was not valid JSON.',
      }
    }
  } else if (params.rawJson && typeof params.rawJson === 'object') {
    payload = params.rawJson
  } else {
    return { ok: false, error: 'AI Verdict response was empty.' }
  }

  if (!Array.isArray(payload.prawns)) {
    return {
      ok: false,
      error: 'AI Verdict response is missing the prawns array.',
    }
  }

  const overallCommentary = (payload.overall_commentary ?? '').trim()
  if (!overallCommentary) {
    return {
      ok: false,
      error: 'AI Verdict response is missing overall_commentary.',
    }
  }

  const topPickLabel = normalizeLabelToken(payload.top_pick_label)
  if (!topPickLabel) {
    return {
      ok: false,
      error: 'AI Verdict response is missing top_pick_label.',
    }
  }

  const prawnByLabel = new Map<string, { id: string; label: string }>()
  for (const p of params.prawns) {
    const lbl = normalizeLabelToken(p.label)
    if (!lbl) {
      return {
        ok: false,
        error: 'Every Prawn must have a Label before validating an AI Verdict.',
      }
    }
    prawnByLabel.set(lbl, { id: p.id, label: lbl })
  }

  const criterionById = new Map(params.criteria.map((c) => [c.id, c]))
  const criterionByLowerName = new Map(
    params.criteria
      .filter((c) => Boolean(c.name))
      .map((c) => [c.name!.trim().toLowerCase(), c])
  )

  const seenPrawnLabels = new Set<string>()
  const validatedScores: {
    prawn_id: string
    criterion_id: string
    value: number
  }[] = []
  const validatedComments: { prawn_id: string; comment: string }[] = []

  for (const entry of payload.prawns) {
    const lbl = normalizeLabelToken(entry?.label)
    const knownPrawn = prawnByLabel.get(lbl)
    if (!knownPrawn) {
      return {
        ok: false,
        error: `Unknown Prawn Label "${entry?.label ?? ''}" in AI Verdict.`,
      }
    }
    if (seenPrawnLabels.has(lbl)) {
      return {
        ok: false,
        error: `Duplicate Prawn Label "${lbl}" in AI Verdict.`,
      }
    }
    seenPrawnLabels.add(lbl)

    const comment = (entry?.comment ?? '').trim()
    if (!comment) {
      return {
        ok: false,
        error: `Missing comment for Prawn ${lbl} in AI Verdict.`,
      }
    }
    validatedComments.push({ prawn_id: knownPrawn.id, comment })

    if (!Array.isArray(entry?.scores)) {
      return {
        ok: false,
        error: `Missing scores array for Prawn ${lbl} in AI Verdict.`,
      }
    }

    const scoresByCriterionId = new Map<string, number>()
    for (const sc of entry.scores) {
      const rawCritId = (sc?.criterion_id ?? '').trim()
      const rawCritName = (sc?.criterion_name ?? '').trim().toLowerCase()
      const crit =
        criterionById.get(rawCritId) ??
        criterionByLowerName.get(rawCritId.toLowerCase()) ??
        (rawCritName ? criterionByLowerName.get(rawCritName) : undefined)

      if (!crit) {
        return {
          ok: false,
          error: `Unknown Criterion "${rawCritId || rawCritName}" for Prawn ${lbl} in AI Verdict.`,
        }
      }

      const val = sc?.value
      if (
        typeof val !== 'number' ||
        !Number.isInteger(val) ||
        val < 1 ||
        val > 10
      ) {
        return {
          ok: false,
          error: `Invalid score (${String(val)}) for Prawn ${lbl} on Criterion "${crit.name ?? crit.id}": must be a whole number from 1 to 10.`,
        }
      }

      scoresByCriterionId.set(crit.id, val)
    }

    for (const expectedCrit of params.criteria) {
      const val = scoresByCriterionId.get(expectedCrit.id)
      if (val === undefined) {
        return {
          ok: false,
          error: `Missing score for Prawn ${lbl} on Criterion "${expectedCrit.name ?? expectedCrit.id}".`,
        }
      }
      validatedScores.push({
        prawn_id: knownPrawn.id,
        criterion_id: expectedCrit.id,
        value: val,
      })
    }
  }

  // Ensure every expected Prawn is present
  for (const [lbl] of prawnByLabel.entries()) {
    if (!seenPrawnLabels.has(lbl)) {
      return {
        ok: false,
        error: `Missing Prawn ${lbl} in AI Verdict.`,
      }
    }
  }

  const topPickPrawn = prawnByLabel.get(topPickLabel)
  if (!topPickPrawn) {
    return {
      ok: false,
      error: `Unknown Top Pick Prawn Label "${payload.top_pick_label ?? ''}" in AI Verdict.`,
    }
  }

  // Compute AI Judge Totals per Prawn and verify Top Pick is among the tied-highest Prawns
  const judgeTotalsByPrawnId: Record<string, number> = {}
  let highestTotal = -Infinity

  for (const p of params.prawns) {
    const prawnScores = validatedScores.filter((s) => s.prawn_id === p.id)
    const total = calculateJudgeTotal(prawnScores, params.criteria)
    const numericTotal = total ?? 0
    judgeTotalsByPrawnId[p.id] = numericTotal
    if (numericTotal > highestTotal) {
      highestTotal = numericTotal
    }
  }

  const tiedTopPrawnIds = new Set(
    params.prawns
      .filter((p) => Math.abs((judgeTotalsByPrawnId[p.id] ?? 0) - highestTotal) < 1e-9)
      .map((p) => p.id)
  )

  if (!tiedTopPrawnIds.has(topPickPrawn.id)) {
    return {
      ok: false,
      error: `Invalid Top Pick Prawn ${topPickPrawn.label}: its AI Judge Total (${judgeTotalsByPrawnId[topPickPrawn.id]}) is lower than the highest AI Judge Total (${highestTotal}).`,
    }
  }

  return {
    ok: true,
    topPickPrawnId: topPickPrawn.id,
    overallCommentary,
    scores: validatedScores,
    comments: validatedComments,
    judgeTotalsByPrawnId,
  }
}

// ============================================================================
// Issue #35: AI Verdict history & Re-judge helpers
// ============================================================================

/**
 * Formats the elapsed duration of an AI Verdict between started_at and finished_at (Issue #35).
 */
export function formatAiVerdictDuration(
  startedAt: string | null | undefined,
  finishedAt: string | null | undefined
): string {
  if (!startedAt || !finishedAt) return '—'
  const startMs = new Date(startedAt).getTime()
  const endMs = new Date(finishedAt).getTime()
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
    return '—'
  }
  const totalSeconds = Math.max(1, Math.round((endMs - startMs) / 1000))
  if (totalSeconds < 60) {
    return `${totalSeconds}s`
  }
  const mins = Math.floor(totalSeconds / 60)
  const secs = totalSeconds % 60
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`
}

/**
 * Pure check for whether an AI Verdict can be made the Active AI Verdict (Issue #35):
 * - Only allowed while the Competition is in Judging
 * - Only succeeded verdicts can be made active (never running or failed)
 */
export function canActivateAiVerdict(params: {
  stage: CompetitionStage
  verdictStatus: AiVerdictStatus
  isAlreadyActive?: boolean
}): { allowed: boolean; reason?: string } {
  if (params.stage !== 'judging') {
    return {
      allowed: false,
      reason:
        'The Active AI Verdict can only be changed while Judging is open.',
    }
  }
  if (params.verdictStatus !== 'succeeded') {
    return {
      allowed: false,
      reason: 'Only a succeeded AI Verdict can be made active.',
    }
  }
  if (params.isAlreadyActive) {
    return {
      allowed: false,
      reason: 'This AI Verdict is already active.',
    }
  }
  return { allowed: true }
}

// ============================================================================
// Issue #42: Peeler Past Wins — pure validation, conflict message, and sorting
// ============================================================================

export function validatePastWinYear(
  rawYear: string | number,
  currentYear: number = new Date().getFullYear()
): {
  valid: boolean
  year?: number
  error?: string
} {
  const str = String(rawYear ?? '').trim()
  if (!/^\d{4}$/.test(str)) {
    return {
      valid: false,
      error: 'Please enter a valid 4-digit year (e.g. 2023).',
    }
  }
  const year = Number(str)
  if (!Number.isInteger(year) || year < 1000 || year > 9999) {
    return {
      valid: false,
      error: 'Please enter a valid 4-digit year (e.g. 2023).',
    }
  }
  if (year > currentYear) {
    return {
      valid: false,
      error: `Past Win year cannot be in the future (max ${currentYear}).`,
    }
  }
  return { valid: true, year }
}

export function formatPastWinConflictError(params: {
  year: number
  holderPeelerId: string
  targetPeelerId: string
  holderName: string
}): string {
  if (params.holderPeelerId === params.targetPeelerId) {
    return `${params.holderName} already has ${params.year} recorded as a Past Win.`
  }
  return `${params.year} is already recorded as ${params.holderName}'s win — remove it from ${params.holderName} first.`
}

export function sortPastWinsAscending<T extends { year: number }>(
  wins: readonly T[]
): T[] {
  return [...wins].sort((a, b) => a.year - b.year)
}

export type ChampionPastWinStatus =
  | { kind: 'hidden' }
  | {
      kind: 'can_record'
      winnerPeelerId: string
      winnerPeelerName: string
      year: number
    }
  | {
      kind: 'already_recorded_for_winner'
      winnerPeelerId: string
      winnerPeelerName: string
      year: number
    }

/**
 * Resolves the state of the one-tap "Record [winner] as [year] champion" button
 * for a Closed competition (Issue #57).
 */
export function resolveChampionPastWinStatus(params: {
  stage: CompetitionStage
  competitionYear: number
  rankedPrawns: readonly RankedPrawnRow[]
  pastWins: readonly { id?: string; peeler_id: string; year: number }[]
}): ChampionPastWinStatus {
  if (params.stage !== 'closed') {
    return { kind: 'hidden' }
  }

  const firstPlaceRows = params.rankedPrawns.filter((r) => r.place === 1)
  if (firstPlaceRows.length !== 1) {
    return { kind: 'hidden' }
  }

  const winner = firstPlaceRows[0]
  if (winner.sharedPlace || winner.finalScore === null) {
    return { kind: 'hidden' }
  }

  const existingForYear = params.pastWins.find(
    (w) => w.year === params.competitionYear
  )
  if (existingForYear && existingForYear.peeler_id === winner.peelerId) {
    return {
      kind: 'already_recorded_for_winner',
      winnerPeelerId: winner.peelerId,
      winnerPeelerName: winner.peelerName,
      year: params.competitionYear,
    }
  }

  return {
    kind: 'can_record',
    winnerPeelerId: winner.peelerId,
    winnerPeelerName: winner.peelerName,
    year: params.competitionYear,
  }
}

// ============================================================================
// Issue #46: AI Judge model picker — per-model latest failure warning
// ============================================================================

export function resolveModelFailureWarnings(
  verdicts: readonly Pick<
    AiVerdict,
    | 'model_id'
    | 'status'
    | 'started_at'
    | 'error_message'
    | 'raw_error_code'
    | 'raw_error_status'
    | 'raw_error_message'
  >[]
): Record<string, string> {
  const sorted = [...verdicts]
    .filter((v) => v.status === 'succeeded' || v.status === 'failed')
    .sort(
      (a, b) =>
        new Date(b.started_at).getTime() - new Date(a.started_at).getTime()
    )

  const seenModels = new Set<string>()
  const warnings: Record<string, string> = {}

  for (const verdict of sorted) {
    const modelId = verdict.model_id.replace(/^models\//i, '').trim()
    if (!modelId || seenModels.has(modelId)) continue
    seenModels.add(modelId)

    if (verdict.status === 'failed') {
      // Claude's saved message is already in plain words, and its error codes are not Gemini's.
      const friendly = isClaudeModel(modelId)
        ? (verdict.error_message ?? 'Previous run failed.')
        : formatGeminiErrorPlainly({
            status: verdict.raw_error_code ?? undefined,
            code: verdict.raw_error_status ?? undefined,
            message:
              verdict.raw_error_message ??
              verdict.error_message ??
              'Previous run failed.',
          })
      warnings[modelId] = `Failed last time: ${friendly}`
    }
  }

  return warnings
}

// ============================================================================
// Issue #71: Competition Location & Google Places API (New) helpers
// ============================================================================

export function normalizeCompetitionLocationInput(params: {
  nickname?: string | null
  address?: string | null
  placeId?: string | null
  lat?: number | string | null
  lng?: number | string | null
}): CompetitionLocation {
  const nickname = (params.nickname ?? '').trim() || null
  const address = (params.address ?? '').trim() || null
  const placeId = (params.placeId ?? '').trim() || null

  const parseCoord = (v: number | string | null | undefined): number | null => {
    if (v === null || v === undefined || v === '') return null
    const num = typeof v === 'number' ? v : Number(String(v).trim())
    return Number.isFinite(num) ? num : null
  }

  const lat = parseCoord(params.lat)
  const lng = parseCoord(params.lng)

  return {
    location_nickname: nickname,
    location_address: address,
    location_place_id: placeId,
    location_lat: lat !== null && lng !== null ? lat : null,
    location_lng: lat !== null && lng !== null ? lng : null,
  }
}

export function resolveInitialCompetitionLocation(params: {
  copySourceLocation?: Partial<CompetitionLocation> | null
  mostRecentPreviousLocation?: Partial<CompetitionLocation> | null
}): CompetitionLocation {
  const hasAnyField = (loc?: Partial<CompetitionLocation> | null) =>
    Boolean(
      loc &&
        (loc.location_nickname ||
          loc.location_address ||
          loc.location_place_id ||
          loc.location_lat !== null ||
          loc.location_lng !== null)
    )

  const chosen = hasAnyField(params.copySourceLocation)
    ? params.copySourceLocation
    : hasAnyField(params.mostRecentPreviousLocation)
      ? params.mostRecentPreviousLocation
      : null

  return normalizeCompetitionLocationInput({
    nickname: chosen?.location_nickname ?? null,
    address: chosen?.location_address ?? null,
    placeId: chosen?.location_place_id ?? null,
    lat: chosen?.location_lat ?? null,
    lng: chosen?.location_lng ?? null,
  })
}

export interface PlaceAutocompleteSuggestion {
  placeId: string
  primaryText: string
  secondaryText: string
  fullText: string
}

export interface ResolvedPlaceDetails {
  placeId: string
  formattedAddress: string
  lat: number | null
  lng: number | null
}

export function buildGooglePlacesAutocompleteRequest(params: {
  query: string
  sessionToken?: string | null
}): {
  url: string
  method: 'POST'
  fieldMask: string
  body: { input: string; sessionToken?: string }
} | null {
  const input = params.query.trim()
  if (input.length < 2) return null

  const sessionToken = params.sessionToken?.trim()
  return {
    url: 'https://places.googleapis.com/v1/places:autocomplete',
    method: 'POST',
    fieldMask:
      'suggestions.placePrediction.placeId,suggestions.placePrediction.text.text,suggestions.placePrediction.structuredFormat.mainText.text,suggestions.placePrediction.structuredFormat.secondaryText.text',
    body: {
      input,
      ...(sessionToken ? { sessionToken } : {}),
    },
  }
}

export function parseGooglePlacesAutocompleteResponse(
  raw: unknown
): PlaceAutocompleteSuggestion[] {
  if (!raw || typeof raw !== 'object') return []
  const suggestions = (raw as { suggestions?: unknown }).suggestions
  if (!Array.isArray(suggestions)) return []

  const results: PlaceAutocompleteSuggestion[] = []
  for (const item of suggestions) {
    if (!item || typeof item !== 'object') continue
    const pred = (
      item as {
        placePrediction?: {
          placeId?: unknown
          text?: { text?: unknown }
          structuredFormat?: {
            mainText?: { text?: unknown }
            secondaryText?: { text?: unknown }
          }
        }
      }
    ).placePrediction
    if (!pred) continue
    const placeId = String(pred.placeId ?? '').trim()
    const fullText = String(pred.text?.text ?? '').trim()
    const primaryText =
      String(pred.structuredFormat?.mainText?.text ?? '').trim() || fullText
    const secondaryText = String(
      pred.structuredFormat?.secondaryText?.text ?? ''
    ).trim()
    if (placeId && primaryText) {
      results.push({
        placeId,
        primaryText,
        secondaryText,
        fullText: fullText || primaryText,
      })
    }
  }
  return results
}

export function buildGooglePlaceDetailsRequest(params: {
  placeId: string
  sessionToken?: string | null
}): {
  url: string
  method: 'GET'
  fieldMask: string
} | null {
  const placeId = params.placeId.trim()
  if (!placeId) return null
  const sessionToken = params.sessionToken?.trim()
  const qs = sessionToken
    ? `?sessionToken=${encodeURIComponent(sessionToken)}`
    : ''
  return {
    url: `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}${qs}`,
    method: 'GET',
    fieldMask: 'id,formattedAddress,location',
  }
}

export function parseGooglePlaceDetailsResponse(
  raw: unknown
): ResolvedPlaceDetails | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as {
    id?: unknown
    formattedAddress?: unknown
    location?: { latitude?: unknown; longitude?: unknown }
  }
  const placeId = String(obj.id ?? '').trim()
  const formattedAddress = String(obj.formattedAddress ?? '').trim()
  if (!placeId && !formattedAddress) return null

  const latRaw = obj.location?.latitude
  const lngRaw = obj.location?.longitude
  const lat =
    typeof latRaw === 'number' && Number.isFinite(latRaw) ? latRaw : null
  const lng =
    typeof lngRaw === 'number' && Number.isFinite(lngRaw) ? lngRaw : null

  return {
    placeId,
    formattedAddress,
    lat,
    lng,
  }
}

// ============================================================================
// Issue #74: Competition Moments (optional day-of context notes & photos/videos)
// ============================================================================

export type CompetitionMomentMediaKind = 'photo' | 'video'

export interface CompetitionMoment {
  id: string
  competition_id: string
  sort_order: number
  text: string | null
  media_path: string | null
  media_kind: CompetitionMomentMediaKind | null
  mime_type: string | null
  signed_url?: string | null
  created_at?: string
  updated_at?: string
}

export function validateCompetitionMomentInput(params: {
  text?: string | null
  mediaPath?: string | null
  mediaKind?: CompetitionMomentMediaKind | string | null
  mimeType?: string | null
}):
  | {
      valid: true
      normalizedText: string | null
      mediaPath: string | null
      mediaKind: CompetitionMomentMediaKind | null
      mimeType: string | null
    }
  | {
      valid: false
      error: string
    } {
  const normalizedText = params.text?.trim() ? params.text.trim() : null
  const mediaPath = params.mediaPath?.trim() ? params.mediaPath.trim() : null
  const rawKind = params.mediaKind?.trim() || null
  const mediaKind: CompetitionMomentMediaKind | null =
    mediaPath && (rawKind === 'photo' || rawKind === 'video')
      ? rawKind
      : mediaPath
        ? 'photo'
        : null
  const mimeType =
    mediaPath && params.mimeType?.trim() ? params.mimeType.trim() : null

  if (!normalizedText && !mediaPath) {
    return {
      valid: false,
      error: 'A Moment must include a description, a photo/video, or both.',
    }
  }

  return {
    valid: true,
    normalizedText,
    mediaPath,
    mediaKind,
    mimeType,
  }
}

export function generateCompetitionMomentStoragePath(params: {
  competitionId: string
  momentId: string
  mimeType: string
  randomId: string
}): string {
  const mime = params.mimeType.toLowerCase()
  let ext = 'bin'
  if (mime.includes('jpeg') || mime.includes('jpg')) ext = 'jpg'
  else if (mime.includes('png')) ext = 'png'
  else if (mime.includes('webp')) ext = 'webp'
  else if (mime.includes('mp4')) ext = 'mp4'
  else if (mime.includes('quicktime') || mime.includes('mov')) ext = 'mov'
  else if (mime.includes('webm')) ext = 'webm'

  return `${params.competitionId}/moments/${params.momentId}/${params.randomId}.${ext}`
}

export function reorderCompetitionMoments<
  T extends { id: string; sort_order: number },
>(items: readonly T[], momentId: string, direction: 'up' | 'down'): T[] {
  const sorted = [...items].sort((a, b) => a.sort_order - b.sort_order)
  const index = sorted.findIndex((item) => item.id === momentId)
  if (index === -1) return sorted.map((item, idx) => ({ ...item, sort_order: idx }))

  const targetIndex = direction === 'up' ? index - 1 : index + 1
  if (targetIndex < 0 || targetIndex >= sorted.length) {
    return sorted.map((item, idx) => ({ ...item, sort_order: idx }))
  }

  const copy = [...sorted]
  const [moved] = copy.splice(index, 1)
  copy.splice(targetIndex, 0, moved)
  return copy.map((item, idx) => ({ ...item, sort_order: idx }))
}

