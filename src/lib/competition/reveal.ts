import {
  formatCompetitionDisplayName,
  sortPastWinsAscending,
  type AiJudgeTone,
  type CompetitionResultsSummary,
  type CompetitionStage,
  type PrawnMedia,
  type RankedPrawnRow,
} from './domain'
import { formatOrdinal, type DerivedReferencePrawn } from '@/lib/gemini/calibration'
import { GEMINI_MODELS, normalizeModelId } from '@/lib/gemini/models'

export type RevealStatus = 'generating' | 'ready' | 'failed'
export type RevealAudioStatus = 'pending' | 'ready' | 'failed'
export type RevealClipStatus = 'pending' | 'generating' | 'ready' | 'failed'
export type RevealClipKind = 'podium' | 'opening'
export type RevealBriefingStatus = 'none' | 'generating' | 'ready' | 'failed'

export type RevealSongStatus = 'none' | 'generating' | 'ready' | 'failed'
/** Who the Champion's Song came from: Lyria, or a file the Host uploaded. */
export type RevealSongSource = 'ai' | 'upload'

export interface RevealRecord {
  id: string
  competition_id: string
  status: RevealStatus
  plan_fingerprint: string
  location_briefing?: string | null
  briefing_status?: RevealBriefingStatus
  briefing_error?: string | null
  song_status?: RevealSongStatus
  song_source?: RevealSongSource | null
  song_path?: string | null
  song_lyrics?: string | null
  song_error?: string | null
  /** The champion the song and its lyrics were made for. */
  song_fingerprint?: string | null
  /** Added by the player page; not a column. */
  song_signed_url?: string | null
  created_at: string
  updated_at: string
}

export interface RevealLineRecord {
  id: string
  reveal_id: string
  beat_key: string
  text: string
  edited_by_host: boolean
  source_fingerprint: string
  model_id: string | null
  audio_path: string | null
  audio_status: RevealAudioStatus
  audio_error: string | null
  audio_signed_url?: string | null
}

export interface RevealClipRecord {
  id: string
  reveal_id: string
  kind?: RevealClipKind
  place: number
  prawn_id: string | null
  target_seconds: number
  status: RevealClipStatus
  model_id: string | null
  gemini_interaction_id: string | null
  completed_turns?: number | null
  last_completed_interaction_id?: string | null
  storage_path: string | null
  error_message: string | null
  raw_error_code?: number | null
  raw_error_status?: string | null
  raw_error_message?: string | null
  attempt_count?: number
  source_fingerprint: string
  updated_at?: string | null
  signed_url?: string | null
}

export interface RevealJudgeRollCallItem {
  id: string
  name: string
  nominatorName: string | null
  isBonus: boolean
}

export interface RevealHallOfFameChampion {
  year: number
  peelerId: string
  peelerName: string
  referencePrawnLabel: string | null
  referenceImageUrl: string | null
}

export interface RevealDisqualifiedPrawn {
  prawnId: string
  label: string
  peelerId: string
  peelerName: string
  finalScore: number | null
  media: PrawnMedia[]
}

export interface RevealPastWinFlair {
  winCount: number
  years: number[]
  isDefendingChampion: boolean
  badgeText: string | null
}

export interface RevealMomentItem {
  id: string
  sortOrder: number
  text: string | null
  mediaPath: string | null
  mediaKind: 'photo' | 'video' | null
  mimeType: string | null
  signedUrl: string | null
}

export interface RevealMomentBeatEntry {
  id: string
  sortOrder: number
  beatKey: string
  sourceFingerprint: string
  defaultText: string
  text: string | null
  mediaPath: string | null
  mediaKind: 'photo' | 'video' | null
  mimeType: string | null
  signedUrl: string | null
}

export type RevealPlaceBeat =
  | {
      kind: 'teaser'
      beatKey: string
      sourceFingerprint: string
      defaultText: string
      place: number
      ordinalPlace: string
    }
  | {
      kind: 'judgeComment'
      beatKey: string
      sourceFingerprint: string
      defaultText: string
      judgeId: string
      judgeName: string
      nominatorName: string | null
      isBonus: boolean
      comment: string
      isTopPick: boolean
    }
  | {
      kind: 'roboComment'
      beatKey: string
      sourceFingerprint: string
      defaultText: string
      modelId: string
      comment: string
      countedInResults: boolean
      isTopPick: boolean
      /** Adult lines are read out as written, never rewritten by the PG script writer. */
      tone: AiJudgeTone
    }
  | {
      kind: 'scores'
      beatKey: string
      sourceFingerprint: string
      defaultText: string
      judgeTotals: {
        judgeId: string
        judgeName: string
        total: number | null
        isTopPick: boolean
        isAiJudge: boolean
      }[]
      finalScore: number | null
      topPickCount: number
      settledByTiebreak: boolean
    }
  | {
      kind: 'unmask'
      beatKey: string
      sourceFingerprint: string
      defaultText: string
      place: number
      ordinalPlace: string
      prawnId: string
      prawnLabel: string
      peelerId: string
      peelerName: string
      peelerCartoonUrl: string | null
      bestPhoto: PrawnMedia | null
      finalScore: number | null
      pastWinFlair: RevealPastWinFlair
      isPodium: boolean
      targetClipSeconds: number | null
    }

export interface RevealPlaceEntry {
  place: number
  ordinalPlace: string
  prawnId: string
  prawnLabel: string
  peelerId: string
  peelerName: string
  peelerCartoonUrl: string | null
  peelerCartoonStoragePath: string | null
  finalScore: number | null
  topPickCount: number
  settledByTiebreak: boolean
  isPodium: boolean
  targetClipSeconds: number | null
  clipSourceFingerprint: string | null
  pastWinFlair: RevealPastWinFlair
  bestPhoto: PrawnMedia | null
  media: PrawnMedia[]
  beats: RevealPlaceBeat[]
}

export type RevealSegment =
  | {
      kind: 'intro'
      beatKey: string
      sourceFingerprint: string
      defaultText: string
      competitionName: string
      competitionDisplayName: string
      year: number
      welcomeBannerUrl: string | null
      locationNickname: string | null
      openingClipUrl: string | null
      prawnCount: number
      judgesRollCall: RevealJudgeRollCallItem[]
      aiJudgeSummary: {
        modelId: string
        overallCommentary: string | null
        tone: AiJudgeTone
        countedInResults: boolean
      } | null
    }
  | {
      kind: 'moments'
      moments: RevealMomentBeatEntry[]
    }
  | {
      kind: 'hallOfFame'
      beatKey: string
      sourceFingerprint: string
      defaultText: string
      champions: RevealHallOfFameChampion[]
    }
  | {
      kind: 'hallOfShame'
      beatKey: string
      sourceFingerprint: string
      defaultText: string
      disqualifiedPrawns: RevealDisqualifiedPrawn[]
    }
  | {
      kind: 'countdown'
      places: RevealPlaceEntry[]
    }
  | {
      kind: 'podium'
      places: RevealPlaceEntry[]
    }
  | {
      kind: 'finale'
      beatKey: string
      sourceFingerprint: string
      defaultText: string
      rankedPrawns: RankedPrawnRow[]
      winner: {
        prawnId: string
        prawnLabel: string
        peelerId: string
        peelerName: string
        peelerCartoonUrl: string | null
        finalScore: number | null
        pastWinFlair: RevealPastWinFlair
      } | null
    }

export interface RevealFlatBeat {
  index: number
  segmentKind: RevealSegment['kind']
  segmentLabel: string
  beatKey: string
  sourceFingerprint: string
  defaultText: string
  place?: number
  prawnId?: string
  segment: RevealSegment
  placeEntry?: RevealPlaceEntry
  placeBeat?: RevealPlaceBeat
  momentEntry?: RevealMomentBeatEntry
}

export interface RevealPlan {
  competitionId: string
  competitionYear: number
  competitionDisplayName: string
  podiumSize: number
  totalRankedPrawns: number
  segments: RevealSegment[]
  flatBeats: RevealFlatBeat[]
  planFingerprint: string
}

/**
 * Deterministic string hash (FNV-1a 64-bit formatted as 16-char hex) for Reveal fingerprints.
 */
/**
 * Fingerprint of everything the Location Briefing is generated from. When it is
 * unchanged since the stored briefing was written, regenerating (a grounded, billed
 * Gemini call) is skipped unless the Host explicitly asks for a fresh one.
 */
export function computeLocationBriefingFingerprint(params: {
  competitionDisplayName: string
  year: number
  nickname: string | null | undefined
  lat: number | null | undefined
  lng: number | null | undefined
}): string {
  const round = (n: number | null | undefined) =>
    typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 1e5) / 1e5 : null
  return computeDeterministicHash({
    kind: 'location-briefing',
    name: params.competitionDisplayName.trim(),
    year: params.year,
    nickname: params.nickname?.trim() || null,
    lat: round(params.lat),
    lng: round(params.lng),
  })
}

export function computeDeterministicHash(payload: unknown): string {
  const str = JSON.stringify(payload)
  let h1 = 0xdeadbeef ^ str.length
  let h2 = 0x41c6ce57 ^ str.length
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (
    (h2 >>> 0).toString(16).padStart(8, '0') +
    (h1 >>> 0).toString(16).padStart(8, '0')
  )
}

export function canCreateReveal(params: {
  stage: CompetitionStage
  hasUnsettledSharedPlace: boolean
  rankedPrawnCount: number
}): { allowed: boolean; reason?: string } {
  if (params.stage !== 'closed') {
    return {
      allowed: false,
      reason: 'Close the Competition first before creating the Reveal.',
    }
  }
  if (params.rankedPrawnCount < 1) {
    return {
      allowed: false,
      reason: 'At least one ranked prawn is needed to create the Reveal.',
    }
  }
  if (params.hasUnsettledSharedPlace) {
    return {
      allowed: false,
      reason:
        'Settle every Shared Place with a Host Tie-break before creating the Reveal.',
    }
  }
  return { allowed: true }
}

export function computePodiumSize(rankedPrawnCount: number): number {
  if (rankedPrawnCount >= 4) return 3
  if (rankedPrawnCount >= 2) return 2
  if (rankedPrawnCount === 1) return 1
  return 0
}

/** Every Reveal clip (Opening and 1st-place Podium Clip) is one 10 s generation (SPEC-v9). */
export const REVEAL_CLIP_SECONDS = 10
/** Clips are generated at 720p; the Reveal page itself is still designed for a 1080p TV. */
export const REVEAL_CLIP_RESOLUTION = '720p'

/**
 * Only 1st place gets a Podium Clip (SPEC-v9, ADR 0006). 2nd and 3rd place unmask with
 * the fanfare and a name card, so they have no target length.
 */
export function computeTargetClipSeconds(place: number): number | null {
  return place === 1 ? REVEAL_CLIP_SECONDS : null
}

/** The podium places of a plan that actually have a clip to generate. */
export function selectPodiumClipPlaces<
  T extends { targetClipSeconds: number | null },
>(places: readonly T[]): T[] {
  return places.filter((p) => p.targetClipSeconds !== null)
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Replaces mentions of any prawn's label in Judge or Robo-Prawn comments
 * (e.g. "Prawn C", "prawn c", "C's tail", standalone uppercase "C") with
 * "this prawn" / "this prawn's" so pre-unmask beats never spoil the letter. Peelers know
 * their own letter, so "Peeler C" and "the Prawn C peeler" are masked too. Past years'
 * Reference Prawns ("2020-C") are not spoilers and stay.
 *
 * Judges may type "prawn a" for Prawn A. Robo-Prawn always writes letters as capitals, so with
 * `aiWritten` a small "a" or "i" is left as English: "gave each prawn a 9".
 */
export function maskPrawnLabelsInComment(
  comment: string,
  labels: readonly string[],
  {
    replacement = 'this prawn',
    aiWritten = false,
  }: { replacement?: string; aiWritten?: boolean } = {}
): string {
  const isPlainEnglish = (match: string) => aiWritten && /\s[ai](?:\s+peeler)?$/.test(match)
  const cleanLabels = Array.from(
    new Set(
      labels
        .map((l) => l.trim())
        .filter((l) => l.length > 0)
    )
  ).sort((a, b) => b.length - a.length)

  if (!comment || cleanLabels.length === 0) return comment

  const allLabelAlternation = cleanLabels.map(escapeRegExp).join('|')
  let result = comment

  // 0. "the Prawn C peeler", "Prawn C's peeler", "Peeler C"
  result = result.replace(
    new RegExp(
      `\\b(?:the\\s+)?(?:prawn\\s*#?\\s*(?:${allLabelAlternation})(?:['’]s)?\\s+peeler|peeler\\s*#?\\s*(?:${allLabelAlternation}))\\b`,
      'gi'
    ),
    // "peeler a" is far more often "a peeler a week late" than a letter, so the letter
    // itself has to be a capital.
    (match, offset: number, whole: string) => {
      if (isPlainEnglish(match)) return match
      if (/^(?:the\s+)?peeler/i.test(match)) {
        if (!/[A-Z0-9]$/.test(match)) return match
        // "Worst peeler I have ever seen" is the pronoun. After a small "peeler", "I" is only a
        // letter when nothing follows it in the phrase.
        const endsPhrase = /^\s*(?:[.,!?;:)&]|and\b|or\b|$)/.test(whole.slice(offset + match.length))
        if (/[\s#]I$/.test(match) && !match.includes('Peeler') && !endsPhrase) return match
      }
      return `${replacement}'s peeler`
    }
  )

  // 1a. "Prawns A and B". "Prawns a week old" is plain English, so after the plural the letter
  // has to be a capital that ends a phrase or starts a list.
  result = result.replace(
    new RegExp(
      `\\b(?:[Tt]he\\s+)?[Pp]rawns\\s+(?:${allLabelAlternation})(?=\\s*(?:[.,!?;:)&]|and\\b|or\\b|$))`,
      'g'
    ),
    replacement
  )

  // 1b. "Prawn C", "prawn c", "Prawn #C", "Prawn C's", "the Prawn C"
  const prawnPrefixedRegex = new RegExp(
    `\\b(?:the\\s+)?prawn\\s*#?\\s*(?:${allLabelAlternation})(['’]s)?\\b`,
    'gi'
  )
  result = result.replace(prawnPrefixedRegex, (match, possessive) => {
    if (isPlainEnglish(match)) return match
    return possessive ? `${replacement}'s` : replacement
  })

  // 2. Possessive standalone label: "C's", "A's"
  const possessiveLabelRegex = new RegExp(
    `(?<!\\d{4}-)\\b(?:${allLabelAlternation})['’]s\\b`,
    'g'
  )
  result = result.replace(possessiveLabelRegex, `${replacement}'s`)

  // 3. Standalone uppercase label tokens (excluding 'A' and 'I' which are common English words)
  const standaloneTokens = cleanLabels
    .map((l) => l.toUpperCase())
    .filter((l) => l !== 'A' && l !== 'I')
  if (standaloneTokens.length > 0) {
    const standaloneRegex = new RegExp(
      // "C-curve" is a shape, not Prawn C.
      `(?<!\\d{4}-)\\b(?:${standaloneTokens.map(escapeRegExp).join('|')})\\b(?!-[a-z])`,
      'g'
    )
    result = result.replace(standaloneRegex, replacement)
  }

  // 4. "A" and "I" only where they cannot be English words: "better than A.", "B and A!"
  const wordLikeTokens = cleanLabels.filter((l) => l === 'A' || l === 'I')
  if (wordLikeTokens.length > 0) {
    result = result.replace(
      new RegExp(
        `\\b(than|unlike|versus|vs\\.?|and|or|to|over|beats?)(\\s+)(?:${wordLikeTokens.join('|')})(?=\\s*(?:[.,!?;:)]|$))`,
        'g'
      ),
      (_match, before, space) => `${before}${space}${replacement}`
    )
  }

  return result
}

/** A sentence shorter than this is an opener ("Bloody hell!"), so the next one comes with it. */
const MIN_SPOKEN_SENTENCE_WORDS = 3
/** The longest Adult Robo-Prawn comment the Announcer reads as written. */
const MAX_SPOKEN_COMMENT_WORDS = 25

function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length
}

/** The first sentence of `text`, so a long comment doesn't slow the Reveal down. */
export function limitToOneSentence(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  // The segmenter won't end a sentence before a small letter, which is what masking a prawn's
  // letter ("vein. this prawn") leaves behind. Capitals keep every index where it was.
  // A title's full stop is hidden from it too ("Mr. Prawn").
  const probe = clean.replace(/\b(Mr|Mrs|Ms|Dr|St)\./g, '$1 ').replace(
    /(?<!\b(?:e\.g|i\.e|vs)|\.\.)([.!?]["”]? )([a-z])/g,
    (_match, end: string, letter: string) => end + letter.toUpperCase()
  )
  let length = 0
  for (const { segment } of new Intl.Segmenter('en', { granularity: 'sentence' }).segment(probe)) {
    length += segment.length
    // "Dave says:" introduces the comment, so it isn't counted as part of it.
    const said = probe.slice(0, length).replace(/^[^.!?"“]*(?:[:,]|\bsays)\s*["“]/, '')
    if (countWords(said) >= MIN_SPOKEN_SENTENCE_WORDS) break
  }
  let kept = clean.slice(0, length).trim()
  const count = (mark: string) => kept.split(mark).length - 1
  if (count('"') % 2 === 1) kept += '"'
  if (count('“') > count('”')) kept += '”'
  return kept
}

function spokenRoboLine(comment: string): string {
  return `Judge Robo-Prawn chimes in: "${limitToOneSentence(comment)}"`
}

export function computePeelerPastWinFlair(params: {
  peelerId: string
  competitionYear: number
  pastWins: readonly { peeler_id: string; year: number }[]
}): RevealPastWinFlair {
  const priorWins = sortPastWinsAscending(
    params.pastWins.filter(
      (w) => w.peeler_id === params.peelerId && w.year < params.competitionYear
    )
  )
  const years = priorWins.map((w) => w.year)
  const winCount = years.length
  const isDefendingChampion = years.includes(params.competitionYear - 1)

  if (winCount === 0) {
    return {
      winCount: 0,
      years: [],
      isDefendingChampion: false,
      badgeText: null,
    }
  }

  const countLabel =
    winCount === 1
      ? `🏆 Past Champion (${years[0]})`
      : `🏆 ${winCount}× Champion (${years.join(', ')})`
  const badgeText = isDefendingChampion
    ? `${countLabel} · Defending Champion`
    : countLabel

  return {
    winCount,
    years,
    isDefendingChampion,
    badgeText,
  }
}

export function buildRevealPlan(params: {
  competition: {
    id: string
    name: string
    year: number
    welcomeBannerUrl: string | null
    aiJudgeCountInResults: boolean
    locationNickname?: string | null
    openingClipStatus?: RevealClipStatus | string | null
    openingClipUrl?: string | null
  }
  results: CompetitionResultsSummary
  prawns: readonly {
    id: string
    label: string | null
    peeler_id: string
    peeler_name?: string
    peeler_cartoon_url?: string | null
    peeler_cartoon_path?: string | null
    disqualified: boolean
    tiebreak_position?: number | null
    media?: PrawnMedia[]
  }[]
  judges: readonly {
    id: string
    name: string
    nominator_peeler_id: string | null
    nominator_name?: string | null
    submitted_at: string | null
    excluded: boolean
    entered_by_host: boolean
    top_pick_prawn_id: string | null
  }[]
  comments: readonly {
    judge_id?: string
    prawn_id: string
    comment: string
    hidden_in_reveal?: boolean
  }[]
  activeAiVerdict: {
    id: string
    model_id: string
    overall_commentary: string | null
    top_pick_prawn_id: string | null
    tone?: AiJudgeTone
    comments: readonly { prawn_id: string; comment: string }[]
  } | null
  pastWins: readonly {
    id?: string
    peeler_id: string
    peeler_name?: string
    year: number
  }[]
  referencePrawns: readonly DerivedReferencePrawn[]
  referenceBucketPublicUrlBase: string
  moments?: readonly RevealMomentItem[]
}): RevealPlan {
  const competitionDisplayName = formatCompetitionDisplayName({
    name: params.competition.name,
    year: params.competition.year,
  })

  const prawnById = new Map(params.prawns.map((p) => [p.id, p]))
  const peelerNameById = new Map<string, string>()
  for (const p of params.prawns) {
    if (p.peeler_name) peelerNameById.set(p.peeler_id, p.peeler_name)
  }
  for (const w of params.pastWins) {
    if (w.peeler_name) peelerNameById.set(w.peeler_id, w.peeler_name)
  }

  // Counted human judges in stable order
  const countedHumanJudges = params.judges.filter(
    (j) => Boolean(j.submitted_at) && !j.excluded
  )

  const judgesRollCall: RevealJudgeRollCallItem[] = countedHumanJudges.map(
    (j) => ({
      id: j.id,
      name: j.name,
      nominatorName:
        j.nominator_name ??
        (j.nominator_peeler_id
          ? (peelerNameById.get(j.nominator_peeler_id) ?? null)
          : null),
      isBonus: j.nominator_peeler_id === null,
    })
  )

  // Hall of Fame: Past Wins strictly before competition.year, sorted ascending
  const firstPlaceRefByYear = new Map<number, DerivedReferencePrawn>()
  for (const ref of params.referencePrawns) {
    if (ref.placing === 1 && !firstPlaceRefByYear.has(ref.year)) {
      firstPlaceRefByYear.set(ref.year, ref)
    }
  }

  const baseUrl = params.referenceBucketPublicUrlBase.replace(/\/+$/, '')
  const priorWins = sortPastWinsAscending(
    params.pastWins.filter((w) => w.year < params.competition.year)
  )
  const champions: RevealHallOfFameChampion[] = priorWins.map((w) => {
    const refWinner = firstPlaceRefByYear.get(w.year) ?? null
    return {
      year: w.year,
      peelerId: w.peeler_id,
      peelerName:
        w.peeler_name ?? peelerNameById.get(w.peeler_id) ?? 'Champion',
      referencePrawnLabel: refWinner ? refWinner.label : null,
      referenceImageUrl:
        refWinner && baseUrl ? `${baseUrl}/${refWinner.imageFilename}` : null,
    }
  })

  // Disqualified prawns for Hall of Shame
  const disqualifiedPrawns: RevealDisqualifiedPrawn[] =
    params.results.disqualifiedPrawns.map((row) => {
      const p = prawnById.get(row.prawnId)
      return {
        prawnId: row.prawnId,
        label: row.label,
        peelerId: row.peelerId,
        peelerName: row.peelerName,
        finalScore: row.finalScore,
        media: p?.media ?? [],
      }
    })

  // Ranked prawns ordered last-to-first (descending place number)
  const rankedRowsLastToFirst = [...params.results.rankedPrawns].sort(
    (a, b) => b.place - a.place
  )
  const totalRanked = params.results.rankedPrawns.length
  const podiumSize = computePodiumSize(totalRanked)
  const allPrawnLabels = params.prawns
    .map((p) => p.label ?? '')
    .filter((l) => l.trim().length > 0)

  const buildPlaceEntry = (row: RankedPrawnRow): RevealPlaceEntry => {
    const ordinalPlace = formatOrdinal(row.place)
    const isPodium = row.place <= podiumSize
    const targetClipSeconds = isPodium
      ? computeTargetClipSeconds(row.place)
      : null
    const prawnObj = prawnById.get(row.prawnId)
    const peelerCartoonUrl = prawnObj?.peeler_cartoon_url ?? null
    const peelerCartoonStoragePath = prawnObj?.peeler_cartoon_path ?? null
    const rawMedia = prawnObj?.media ?? []
    // Issue #67: Omit prawn videos from the Reveal; only keep photos (and pick first photo by sort_order as bestPhoto)
    const photos = rawMedia.filter((m) => m.kind === 'photo')
    const bestPhoto = photos[0] ?? null
    const media = photos
    // The champion is unmasked before anything is said about their Prawn (SPEC-v16): by then
    // everyone has worked out who won, so there is nothing left to hide from those beats.
    const isChampion = row.place === 1
    const maskComment = (
      comment: string,
      options?: Parameters<typeof maskPrawnLabelsInComment>[2]
    ) => (isChampion ? comment : maskPrawnLabelsInComment(comment, allPrawnLabels, options))
    // Lines for those beats name the champion, so a Peeler Swap has to make them out of date.
    const afterUnmask = isChampion
      ? { afterUnmask: { peelerId: row.peelerId, peelerName: row.peelerName, prawnLabel: row.label } }
      : {}
    const pastWinFlair = computePeelerPastWinFlair({
      peelerId: row.peelerId,
      competitionYear: params.competition.year,
      pastWins: params.pastWins,
    })

    // Visible comments from counted human judges in stable judge order (masked so prawn labels never leak before unmask)
    const visibleJudgeComments: {
      judgeId: string
      judgeName: string
      nominatorName: string | null
      isBonus: boolean
      comment: string
      isTopPick: boolean
    }[] = []

    for (const j of countedHumanJudges) {
      const c = params.comments.find(
        (item) =>
          item.judge_id === j.id &&
          item.prawn_id === row.prawnId &&
          !item.hidden_in_reveal &&
          item.comment.trim().length > 0
      )
      if (c) {
        visibleJudgeComments.push({
          judgeId: j.id,
          judgeName: j.name,
          nominatorName:
            j.nominator_name ??
            (j.nominator_peeler_id
              ? (peelerNameById.get(j.nominator_peeler_id) ?? null)
              : null),
          isBonus: j.nominator_peeler_id === null,
          comment: maskComment(c.comment.trim()),
          isTopPick: j.top_pick_prawn_id === row.prawnId,
        })
      }
    }

    const rawAiCommentText =
      params.activeAiVerdict?.comments
        .find((c) => c.prawn_id === row.prawnId)
        ?.comment?.trim() ?? ''
    const aiCommentText = maskComment(rawAiCommentText, { aiWritten: true })

    const placePrefix = `place-${row.place}`
    const beats: RevealPlaceBeat[] = []

    // 1. Teaser (Issue #67: letter, Peeler, and photos hidden before unmask)
    if (!isChampion) {
      const teaserBeatKey = `${placePrefix}/teaser`
      const teaserSourceFp = computeDeterministicHash({
        beatKey: teaserBeatKey,
        place: row.place,
        totalRanked,
        prawnId: row.prawnId,
        finalScore: row.finalScore,
        settledByTiebreak: row.settledByTiebreak,
        comments: visibleJudgeComments.map((c) => ({
          j: c.judgeName,
          t: c.comment,
        })),
        aiComment: aiCommentText,
      })
      beats.push({
        kind: 'teaser',
        beatKey: teaserBeatKey,
        sourceFingerprint: teaserSourceFp,
        defaultText:
          row.place === totalRanked
            ? `Starting our countdown in ${ordinalPlace} place (${totalRanked} of ${totalRanked})… step forward, our ${ordinalPlace}-place Mystery Prawn!`
            : `Next up, in ${ordinalPlace} place… let's hear what the judges thought of our ${ordinalPlace}-place Mystery Prawn!`,
        place: row.place,
        ordinalPlace,
      })
    }

    // 2. Judge comments one at a time
    for (const jc of visibleJudgeComments) {
      const commentBeatKey = `${placePrefix}/comment-${jc.judgeId}`
      beats.push({
        kind: 'judgeComment',
        beatKey: commentBeatKey,
        sourceFingerprint: computeDeterministicHash({
          beatKey: commentBeatKey,
          judgeId: jc.judgeId,
          judgeName: jc.judgeName,
          comment: jc.comment,
          isTopPick: jc.isTopPick,
          ...afterUnmask,
        }),
        defaultText: `${jc.judgeName} says: "${limitToOneSentence(jc.comment)}"`,
        judgeId: jc.judgeId,
        judgeName: jc.judgeName,
        nominatorName: jc.nominatorName,
        isBonus: jc.isBonus,
        comment: jc.comment,
        isTopPick: jc.isTopPick,
      })
    }

    // 3. Robo-Prawn comment (only when an active AI Verdict exists)
    if (params.activeAiVerdict && aiCommentText) {
      const roboBeatKey = `${placePrefix}/robo`
      beats.push({
        kind: 'roboComment',
        beatKey: roboBeatKey,
        sourceFingerprint: computeDeterministicHash({
          beatKey: roboBeatKey,
          verdictId: params.activeAiVerdict.id,
          modelId: params.activeAiVerdict.model_id,
          comment: aiCommentText,
          counted: params.competition.aiJudgeCountInResults,
          ...afterUnmask,
        }),
        defaultText: spokenRoboLine(aiCommentText),
        modelId: params.activeAiVerdict.model_id,
        comment: aiCommentText,
        countedInResults: params.competition.aiJudgeCountInResults,
        isTopPick: params.activeAiVerdict.top_pick_prawn_id === row.prawnId,
        tone: params.activeAiVerdict.tone ?? 'family',
      })
    }

    // 4. Scores (Olympic-style Judge Totals then Final Score — still Mystery Prawn before unmask)
    const scoresBeatKey = `${placePrefix}/scores`
    const scoresSubject = isChampion
      ? `Our champion ${row.peelerName}`
      : `Our ${ordinalPlace}-place Mystery Prawn`
    const judgeTotalsList = params.results.countedJudges.map((cj) => {
      const humanJudge = countedHumanJudges.find((hj) => hj.id === cj.id)
      const isTopPick = cj.isAiJudge
        ? params.activeAiVerdict?.top_pick_prawn_id === row.prawnId
        : humanJudge?.top_pick_prawn_id === row.prawnId
      return {
        judgeId: cj.id,
        judgeName: cj.name,
        total: row.judgeTotals[cj.id] ?? null,
        isTopPick,
        isAiJudge: Boolean(cj.isAiJudge),
      }
    })
    beats.push({
      kind: 'scores',
      beatKey: scoresBeatKey,
      sourceFingerprint: computeDeterministicHash({
        beatKey: scoresBeatKey,
        judgeTotals: judgeTotalsList,
        finalScore: row.finalScore,
        topPickCount: row.topPickCount,
        settledByTiebreak: row.settledByTiebreak,
        ...afterUnmask,
      }),
      defaultText:
        row.finalScore !== null
          ? `${scoresSubject} locks in a Final Score of ${row.finalScore.toFixed(0)}${row.settledByTiebreak ? ' — decided by a dramatic Host Tie-break!' : '!'}`
          : `Scores are in for ${isChampion ? row.peelerName : scoresSubject}!`,
      judgeTotals: judgeTotalsList,
      finalScore: row.finalScore,
      topPickCount: row.topPickCount,
      settledByTiebreak: row.settledByTiebreak,
    })

    // 5. Unmask (reveals letter, Peeler name, and best photo together!)
    const unmaskBeatKey = `${placePrefix}/unmask`
    const unmaskSourceFp = computeDeterministicHash({
      beatKey: unmaskBeatKey,
      place: row.place,
      prawnId: row.prawnId,
      prawnLabel: row.label,
      peelerId: row.peelerId,
      peelerName: row.peelerName,
      finalScore: row.finalScore,
      pastWinFlair,
      isPodium,
      targetClipSeconds,
      // The champion's line now opens their segment, so one written to follow their scores is old.
      ...(isChampion ? { championFirst: true } : {}),
    })
    beats.push({
      kind: 'unmask',
      beatKey: unmaskBeatKey,
      sourceFingerprint: unmaskSourceFp,
      defaultText:
        row.place === 1
          ? `And your ${params.competition.year} Prawn Peeling Champion — peeling Prawn ${row.label} — is ${row.peelerName}!`
          : `Prawn ${row.label} in ${ordinalPlace} place was peeled by… ${row.peelerName}!`,
      place: row.place,
      ordinalPlace,
      prawnId: row.prawnId,
      prawnLabel: row.label,
      peelerId: row.peelerId,
      peelerName: row.peelerName,
      peelerCartoonUrl,
      bestPhoto,
      finalScore: row.finalScore,
      pastWinFlair,
      isPodium,
      targetClipSeconds,
    })

    if (isChampion) beats.unshift(beats.pop()!)

    const clipSourceFingerprint =
      isPodium && targetClipSeconds !== null
      ? computeDeterministicHash({
          place: row.place,
          prawnId: row.prawnId,
          prawnLabel: row.label,
          peelerName: row.peelerName,
          targetClipSeconds,
          firstMediaPath: bestPhoto?.storage_path ?? null,
        })
      : null

    return {
      place: row.place,
      ordinalPlace,
      prawnId: row.prawnId,
      prawnLabel: row.label,
      peelerId: row.peelerId,
      peelerName: row.peelerName,
      peelerCartoonUrl,
      peelerCartoonStoragePath,
      finalScore: row.finalScore,
      topPickCount: row.topPickCount,
      settledByTiebreak: row.settledByTiebreak,
      isPodium,
      targetClipSeconds,
      clipSourceFingerprint,
      pastWinFlair,
      bestPhoto,
      media,
      beats,
    }
  }

  const allPlacesLastToFirst = rankedRowsLastToFirst.map(buildPlaceEntry)
  const countdownPlaces = allPlacesLastToFirst.filter((p) => !p.isPodium)
  const podiumPlaces = allPlacesLastToFirst.filter((p) => p.isPodium)

  const segments: RevealSegment[] = []

  // 1. Intro
  const introSourceFp = computeDeterministicHash({
    segment: 'intro',
    competitionDisplayName,
    year: params.competition.year,
    prawnCount: params.prawns.length,
    judgesRollCall,
    aiVerdictId: params.activeAiVerdict?.id ?? null,
    aiOverallCommentary: params.activeAiVerdict?.overall_commentary ?? null,
    aiCounted: params.competition.aiJudgeCountInResults,
  })
  const openingClipReadyUrl =
    params.competition.openingClipStatus === 'ready' &&
    params.competition.openingClipUrl?.trim()
      ? params.competition.openingClipUrl.trim()
      : null

  segments.push({
    kind: 'intro',
    beatKey: 'intro',
    sourceFingerprint: introSourceFp,
    defaultText: `Welcome to the official Reveal of the ${competitionDisplayName}! ${params.prawns.length} prawns entered, ${judgesRollCall.length} judges deliberated — let's find out who takes the crown!`,
    competitionName: params.competition.name,
    competitionDisplayName,
    year: params.competition.year,
    welcomeBannerUrl: params.competition.welcomeBannerUrl,
    locationNickname: params.competition.locationNickname?.trim() || null,
    openingClipUrl: openingClipReadyUrl,
    prawnCount: params.prawns.length,
    judgesRollCall,
    aiJudgeSummary: params.activeAiVerdict
      ? {
          modelId: params.activeAiVerdict.model_id,
          // Shown before the countdown, so no letter may get through.
          overallCommentary: params.activeAiVerdict.overall_commentary
            ? maskPrawnLabelsInComment(
                params.activeAiVerdict.overall_commentary,
                allPrawnLabels,
                { replacement: 'one prawn', aiWritten: true }
              )
            : null,
          countedInResults: params.competition.aiJudgeCountInResults,
          tone: params.activeAiVerdict.tone ?? 'family',
        }
      : null,
  })

  // 1b. Moments of the Day (Issue #75 — right after Intro, omitted when there are no Moments)
  const sortedMoments = [...(params.moments ?? [])].sort(
    (a, b) => a.sortOrder - b.sortOrder
  )
  if (sortedMoments.length > 0) {
    const momentEntries: RevealMomentBeatEntry[] = sortedMoments.map(
      (m, idx) => {
        const beatKey = `moment-${m.id}`
        const trimmedText = m.text?.trim() || null
        const sourceFingerprint = computeDeterministicHash({
          beatKey,
          text: trimmedText,
          mediaPath: m.mediaPath ?? null,
          mediaKind: m.mediaKind ?? null,
        })
        const defaultText = trimmedText
          ? `Moment of the Day #${idx + 1}: "${trimmedText}"`
          : `Check out Moment of the Day #${idx + 1} from today's competition!`
        return {
          id: m.id,
          sortOrder: m.sortOrder,
          beatKey,
          sourceFingerprint,
          defaultText,
          text: trimmedText,
          mediaPath: m.mediaPath ?? null,
          mediaKind: m.mediaKind ?? null,
          mimeType: m.mimeType ?? null,
          signedUrl: m.signedUrl ?? null,
        }
      }
    )
    segments.push({
      kind: 'moments',
      moments: momentEntries,
    })
  }

  // 2. Hall of Fame
  const hofSourceFp = computeDeterministicHash({
    segment: 'hallOfFame',
    champions: champions.map((c) => ({
      year: c.year,
      peelerId: c.peelerId,
      peelerName: c.peelerName,
      ref: c.referencePrawnLabel,
    })),
  })
  segments.push({
    kind: 'hallOfFame',
    beatKey: 'hallOfFame',
    sourceFingerprint: hofSourceFp,
    defaultText:
      champions.length > 0
        ? `First, let's salute the legends in our Prawn Peeling Hall of Fame!`
        : `Tonight we make history with a brand-new chapter in the Prawn Peeling Hall of Fame!`,
    champions,
  })

  // 3. Hall of Shame (omitted if no Disqualified prawns)
  if (disqualifiedPrawns.length > 0) {
    const hosSourceFp = computeDeterministicHash({
      segment: 'hallOfShame',
      dq: disqualifiedPrawns.map((d) => ({
        prawnId: d.prawnId,
        label: d.label,
        peelerName: d.peelerName,
      })),
    })
    segments.push({
      kind: 'hallOfShame',
      beatKey: 'hallOfShame',
      sourceFingerprint: hosSourceFp,
      defaultText: `Before the official countdown begins… a moment of silence for our Hall of Shame disqualifications!`,
      disqualifiedPrawns,
    })
  }

  // 4. Countdown (last place -> 4th place)
  segments.push({
    kind: 'countdown',
    places: countdownPlaces,
  })

  // 5. Podium (3rd -> 1st)
  segments.push({
    kind: 'podium',
    places: podiumPlaces,
  })

  // 6. Finale
  const firstPlaceEntry =
    podiumPlaces.find((p) => p.place === 1) ??
    allPlacesLastToFirst.find((p) => p.place === 1) ??
    null
  const finaleSourceFp = computeDeterministicHash({
    segment: 'finale',
    // Lines saved before the song don't lead into it.
    leadsIntoSong: true,
    ranking: params.results.rankedPrawns.map((r) => ({
      place: r.place,
      prawnId: r.prawnId,
      peelerId: r.peelerId,
      peelerName: r.peelerName,
      finalScore: r.finalScore,
      settledByTiebreak: r.settledByTiebreak,
    })),
  })
  segments.push({
    kind: 'finale',
    beatKey: 'finale',
    sourceFingerprint: finaleSourceFp,
    defaultText: firstPlaceEntry
      ? `All hail ${firstPlaceEntry.peelerName}, our ${params.competition.year} Prawn Peeling Champion! 🦐👑`
      : `That concludes the ${competitionDisplayName}!`,
    rankedPrawns: params.results.rankedPrawns,
    winner: firstPlaceEntry
      ? {
          prawnId: firstPlaceEntry.prawnId,
          prawnLabel: firstPlaceEntry.prawnLabel,
          peelerId: firstPlaceEntry.peelerId,
          peelerName: firstPlaceEntry.peelerName,
          peelerCartoonUrl: firstPlaceEntry.peelerCartoonUrl,
          finalScore: firstPlaceEntry.finalScore,
          pastWinFlair: firstPlaceEntry.pastWinFlair,
        }
      : null,
  })

  // Flatten all interactive beats for linear navigation & segment jumping
  const flatBeats: RevealFlatBeat[] = []
  for (const seg of segments) {
    if (seg.kind === 'intro') {
      flatBeats.push({
        index: flatBeats.length,
        segmentKind: 'intro',
        segmentLabel: 'Intro',
        beatKey: seg.beatKey,
        sourceFingerprint: seg.sourceFingerprint,
        defaultText: seg.defaultText,
        segment: seg,
      })
    } else if (seg.kind === 'moments') {
      for (const m of seg.moments) {
        flatBeats.push({
          index: flatBeats.length,
          segmentKind: 'moments',
          segmentLabel: 'Moments of the Day',
          beatKey: m.beatKey,
          sourceFingerprint: m.sourceFingerprint,
          defaultText: m.defaultText,
          segment: seg,
          momentEntry: m,
        })
      }
    } else if (seg.kind === 'hallOfFame') {
      flatBeats.push({
        index: flatBeats.length,
        segmentKind: 'hallOfFame',
        segmentLabel: 'Hall of Fame',
        beatKey: seg.beatKey,
        sourceFingerprint: seg.sourceFingerprint,
        defaultText: seg.defaultText,
        segment: seg,
      })
    } else if (seg.kind === 'hallOfShame') {
      flatBeats.push({
        index: flatBeats.length,
        segmentKind: 'hallOfShame',
        segmentLabel: 'Hall of Shame',
        beatKey: seg.beatKey,
        sourceFingerprint: seg.sourceFingerprint,
        defaultText: seg.defaultText,
        segment: seg,
      })
    } else if (seg.kind === 'countdown' || seg.kind === 'podium') {
      for (const placeEntry of seg.places) {
        const segLabel =
          seg.kind === 'podium'
            ? `Podium · ${placeEntry.ordinalPlace}`
            : `Countdown · ${placeEntry.ordinalPlace}`
        for (const pb of placeEntry.beats) {
          flatBeats.push({
            index: flatBeats.length,
            segmentKind: seg.kind,
            segmentLabel: segLabel,
            beatKey: pb.beatKey,
            sourceFingerprint: pb.sourceFingerprint,
            defaultText: pb.defaultText,
            place: placeEntry.place,
            prawnId: placeEntry.prawnId,
            segment: seg,
            placeEntry,
            placeBeat: pb,
          })
        }
      }
    } else if (seg.kind === 'finale') {
      flatBeats.push({
        index: flatBeats.length,
        segmentKind: 'finale',
        segmentLabel: 'Finale',
        beatKey: seg.beatKey,
        sourceFingerprint: seg.sourceFingerprint,
        defaultText: seg.defaultText,
        segment: seg,
      })
    }
  }

  const planFingerprint = computeDeterministicHash({
    beats: flatBeats
      .filter((b) => b.segmentKind !== 'moments')
      .map((b) => ({
        k: b.beatKey,
        fp: b.sourceFingerprint,
      })),
    clips: selectPodiumClipPlaces(podiumPlaces).map((p) => ({
      place: p.place,
      fp: p.clipSourceFingerprint,
    })),
  })

  return {
    competitionId: params.competition.id,
    competitionYear: params.competition.year,
    competitionDisplayName,
    podiumSize,
    totalRankedPrawns: rankedRowsLastToFirst.length,
    segments,
    flatBeats,
    planFingerprint,
  }
}

export const REVEAL_SCRIPT_SYSTEM_INSTRUCTION = `You are the theatrical, witty, PG family-roast Announcer for the annual Family Prawn Peeling Competition Reveal on the lounge-room TV!
Your job is to write a short, punchy, entertaining spoken announcer line (1–2 sentences per beat, one for comment beats) for every requested beat_key in the Reveal presentation.

STRICT TONE & CONTENT RULES:
1. PG Family-Roast Tone: Keep every line warm, funny, suspenseful, and suitable for children and grandparents in the lounge room.
2. Roast the Prawn, NEVER the Peeler: You may playfully roast the prawn's appearance, the peeling job, mangled heads, dangling vein/shell remnants, or judge score splits — but NEVER roast, insult, or demean the Peeler personally.
3. No Early Spoilers (Neither Letter Nor Peeler): Peelers know each other's prawn letters, so saying the prawn's letter gives away the Peeler! On "teaser", "judgeComment", "roboComment", and "scores" beats for a place below 1st, NEVER spoil or mention the prawn's letter (e.g. "Prawn A", "Prawn B", "Prawn C") or the Peeler's name! Refer to the entry only as "this prawn", "our mystery prawn", or by its place until the "unmask" beat. Only reveal the prawn's letter and the Peeler's name together on the "unmask" (and "nameCard" / "finale") beats, and never reveal higher-ranked places early. Nothing before 1st place's "unmask" beat may name or hint at the champion, including 2nd place's beats.
4. Use Only Supplied Facts: Draw directly from the supplied Judge comments, Judge Totals, Final Scores, Top Picks, Nominator relationships (e.g. "Did your own Nominated Judge betray you or back you?"), Judge Robo-Prawn commentary, Host Tie-breaks, and Past Wins (prior years only). Never invent scores, comments, or past championships.
5. Moments of the Day Spoiler Rule: You may comment on Moments of the Day on their own "moment-<id>" beats and call back to them elsewhere in the script, but NEVER tie or link a Moment to a specific prawn (or hint which prawn belongs to a person in a Moment) before that prawn's "unmask" beat!
6. Champion First: 1st place is unmasked FIRST, straight after 2nd place, so its "unmask" line crowns the champion and gives no score. Its "judgeComment", "roboComment" and "scores" beats come after the crowning: name the champion and speak about their winning prawn, not a mystery prawn. The "finale" line congratulates the champion one last time and leads into their song.
7. Keep Comments Short: Every "judgeComment" and "roboComment" beat is exactly one sentence of about 25 words at most. Condense a long comment to its best point instead of reading it all out.`

export function buildRevealScriptResponseSchema(
  beatKeys: readonly string[]
): Record<string, unknown> {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['lines'],
    properties: {
      lines: {
        type: 'array',
        description:
          'Spoken announcer script line (1-2 sentences, one for comment beats) for every requested beat_key.',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['beat_key', 'text'],
          properties: {
            beat_key: {
              type: 'string',
              enum: [...beatKeys],
            },
            text: {
              type: 'string',
              description:
                'Punchy announcer line for this beat: 1-2 sentences, one for comment beats.',
            },
          },
        },
      },
    },
  }
}

/** Adult Robo-Prawn beats: his own words, never shown to the PG script writer. */
function isVerbatimBeat(beat: RevealPlaceBeat): boolean {
  return beat.kind === 'roboComment' && beat.tone === 'adult'
}

/**
 * The lines `buildRevealScriptPrompt` leaves out, ready to save: his first sentence, which
 * `buildAdultCondensePrompt` then improves on for a long comment.
 */
export function getVerbatimRevealLines(
  plan: RevealPlan,
  onlyBeatKeys?: readonly string[]
): Map<string, string> {
  const requested = onlyBeatKeys ? new Set(onlyBeatKeys) : null
  const lines = new Map<string, string>()
  for (const segment of plan.segments) {
    if (segment.kind !== 'countdown' && segment.kind !== 'podium') continue
    for (const beat of segment.places.flatMap((p) => p.beats)) {
      if (isVerbatimBeat(beat) && (!requested || requested.has(beat.beatKey))) {
        lines.set(beat.beatKey, beat.defaultText)
      }
    }
  }
  return lines
}

export const ADULT_CONDENSE_SYSTEM_INSTRUCTION = `You shorten Judge Robo-Prawn's comments so they can be read out quickly at the adults-only (18+) Reveal of a family Prawn Peeling Competition.
For every requested beat_key, rewrite his comment as exactly one sentence of about ${MAX_SPOKEN_COMMENT_WORDS} words at most.
1. Keep his voice, his best joke and his swear words. Do not soften or censor them.
2. Add nothing: no new facts, scores, insults, swearing or names.
3. Keep "this prawn" as it is. Never write a prawn's letter or a Peeler's name that his comment does not already contain.
4. Return his words only, with no introduction and no surrounding quotes.`

function isShortSpokenComment(comment: string): boolean {
  const clean = comment.replace(/\s+/g, ' ').trim()
  return limitToOneSentence(clean) === clean && countWords(clean) <= MAX_SPOKEN_COMMENT_WORDS
}

/** Asks for one-sentence versions of the long Adult comments, or `null` when there are none. */
export function buildAdultCondensePrompt(params: {
  plan: RevealPlan
  onlyBeatKeys?: readonly string[]
}): {
  systemInstruction: string
  inputText: string
  beatKeys: string[]
  responseSchema: Record<string, unknown>
} | null {
  const requested = params.onlyBeatKeys ? new Set(params.onlyBeatKeys) : null
  const long = params.plan.flatBeats.flatMap(({ beatKey, placeBeat }) =>
    placeBeat?.kind === 'roboComment' &&
    isVerbatimBeat(placeBeat) &&
    (!requested || requested.has(beatKey)) &&
    !isShortSpokenComment(placeBeat.comment)
      ? [{ beatKey, comment: placeBeat.comment }]
      : []
  )
  if (long.length === 0) return null

  const beatKeys = long.map((l) => l.beatKey)
  return {
    systemInstruction: ADULT_CONDENSE_SYSTEM_INSTRUCTION,
    inputText: long.map((l) => `- beat_key="${l.beatKey}": ${l.comment}`).join('\n'),
    beatKeys,
    responseSchema: buildRevealScriptResponseSchema(beatKeys),
  }
}

/** The shortened lines, ready to save. A beat missing from the reply is left out. */
export function parseAdultCondenseResponse(params: {
  rawJson: string
  beatKeys: readonly string[]
}): Map<string, string> {
  const read = readScriptLines(params.rawJson)
  const lines = new Map<string, string>()
  if (!read.ok) return lines
  for (const beatKey of params.beatKeys) {
    const comment = read.byKey.get(beatKey)?.replace(/^["“]([\s\S]*)["”]$/, '$1')
    if (comment) lines.set(beatKey, spokenRoboLine(comment))
  }
  return lines
}

export function buildRevealScriptPrompt(params: {
  plan: RevealPlan
  onlyBeatKeys?: readonly string[]
  locationNickname?: string | null
  locationBriefing?: string | null
}): {
  systemInstruction: string
  inputText: string
  beatKeys: string[]
  responseSchema: Record<string, unknown>
} {
  const { plan, onlyBeatKeys } = params
  const locationNickname = params.locationNickname?.trim() || null
  const locationBriefing = params.locationBriefing?.trim() || null
  const requestedSet = onlyBeatKeys ? new Set(onlyBeatKeys) : null
  const verbatimLines = getVerbatimRevealLines(plan)
  const targetBeats = plan.flatBeats.filter(
    (b) =>
      !verbatimLines.has(b.beatKey) &&
      (!requestedSet || requestedSet.has(b.beatKey))
  )

  const beatKeys = targetBeats.map((b) => b.beatKey)
  const sections: string[] = []

  sections.push(
    `COMPETITION: ${plan.competitionDisplayName} (Year: ${plan.competitionYear})`
  )

  if (locationNickname || locationBriefing) {
    const locLines: string[] = ['\n=== LOCATION & COMPETITION-DAY BRIEFING ===']
    if (locationNickname) {
      locLines.push(
        `Venue Nickname (refer to the venue ONLY by this nickname; never mention a street address): "${locationNickname}"`
      )
    }
    if (locationBriefing) {
      locLines.push(`Competition-Day Briefing: ${locationBriefing}`)
    }
    sections.push(locLines.join('\n'))
  }

  for (const seg of plan.segments) {
    if (seg.kind === 'intro') {
      const judgeDescriptions = seg.judgesRollCall
        .map(
          (j) =>
            `${j.name} (${j.isBonus ? 'Bonus Judge' : `Nominated by ${j.nominatorName}`})`
        )
        .join('; ')
      sections.push(
        `\n=== INTRO ===\nPrawns entered: ${seg.prawnCount}\nCounted Judges: ${judgeDescriptions || 'None'}`
      )
      if (seg.aiJudgeSummary) {
        sections.push(
          `AI Judge (Judge Robo-Prawn, model ${seg.aiJudgeSummary.modelId}, ${seg.aiJudgeSummary.countedInResults ? 'Counted in Results' : 'Not Counted in Results'})${
            seg.aiJudgeSummary.tone === 'adult'
              ? ': speaks for itself in this Reveal. Do not quote or imitate it.'
              : `: "${seg.aiJudgeSummary.overallCommentary ?? ''}"`
          }`
        )
      }
    } else if (seg.kind === 'moments') {
      const momentLines = seg.moments.map((m, idx) => {
        const mediaTag =
          m.mediaKind === 'photo'
            ? ' [Photo attached]'
            : m.mediaKind === 'video'
              ? ' [Video attached]'
              : ''
        return `  - Moment #${idx + 1} [${m.beatKey}]${mediaTag}: ${m.text ? `"${m.text}"` : '(Visual Moment — react to the attached media)'}`
      })
      sections.push(
        `\n=== MOMENTS OF THE DAY ===\n(You may comment on these on their own beat_key and call back to them later, but NEVER tie or link a Moment to a specific prawn before that prawn's "unmask" beat!)\n${momentLines.join('\n')}`
      )
    } else if (seg.kind === 'hallOfFame') {
      const champLines = seg.champions
        .map(
          (c) =>
            `${c.year}: ${c.peelerName}${c.referencePrawnLabel ? ` (Reference Prawn ${c.year}-${c.referencePrawnLabel})` : ''}`
        )
        .join('; ')
      sections.push(
        `\n=== HALL OF FAME (Past Wins before ${plan.competitionYear}) ===\n${champLines || 'No prior recorded champions'}`
      )
    } else if (seg.kind === 'hallOfShame') {
      const dqLines = seg.disqualifiedPrawns
        .map(
          (d) =>
            `Prawn ${d.label} (Peeled by ${d.peelerName}, raw score ${d.finalScore !== null ? d.finalScore.toFixed(0) : 'N/A'} — DISQUALIFIED)`
        )
        .join('; ')
      sections.push(`\n=== HALL OF SHAME (Disqualified) ===\n${dqLines}`)
    } else if (seg.kind === 'countdown' || seg.kind === 'podium') {
      sections.push(
        `\n=== ${seg.kind === 'podium' ? 'PODIUM (Top Places)' : 'COUNTDOWN'} ===`
      )
      for (const pl of seg.places) {
        sections.push(
          pl.place === 1
            ? `\n--- ${pl.ordinalPlace} Place (UNMASK BEAT FIRST [place-1/unmask]: crown Prawn ${pl.prawnLabel} peeled by ${pl.peelerName}, with no score. ${pl.peelerName} is now unmasked: the beats after it name them) ---`
            : `\n--- ${pl.ordinalPlace} Place (PRE-UNMASK BEATS [teaser, judgeComment, roboComment, scores]: call it "this prawn" or "our ${pl.ordinalPlace}-place Mystery Prawn" — DO NOT mention letter or Peeler! UNMASK BEAT [place-${pl.place}/unmask]: reveal Prawn ${pl.prawnLabel} peeled by ${pl.peelerName}) ---`
        )
        sections.push(
          `Final Score: ${pl.finalScore !== null ? pl.finalScore.toFixed(0) : 'N/A'} | Top Picks: ${pl.topPickCount} | Decided by Host Tie-break: ${pl.settledByTiebreak ? 'YES' : 'NO'} | Past Win Flair: ${pl.pastWinFlair.badgeText ?? 'None'}`
        )
        for (const b of pl.beats) {
          if (b.kind === 'judgeComment') {
            sections.push(
              `  - Judge Comment [${b.beatKey}] from ${b.judgeName} (${b.isBonus ? 'Bonus Judge' : `Nominated by ${b.nominatorName}`}${b.isTopPick ? ', ★ Top Pick' : ''}): "${b.comment}"`
            )
          } else if (isVerbatimBeat(b)) {
            continue
          } else if (b.kind === 'roboComment') {
            sections.push(
              `  - Robo-Prawn Comment [${b.beatKey}] (${b.countedInResults ? 'Counted in Results' : 'Not Counted in Results'}${b.isTopPick ? ', ★ AI Top Pick' : ''}): "${b.comment}"`
            )
          } else if (b.kind === 'scores') {
            const totalsStr = b.judgeTotals
              .map(
                (jt) =>
                  `${jt.judgeName}: ${jt.total !== null ? jt.total.toFixed(0) : '—'}${jt.isTopPick ? ' (★ Top Pick)' : ''}`
              )
              .join(', ')
            sections.push(`  - Judge Totals [${b.beatKey}]: ${totalsStr}`)
          }
        }
      }
    } else if (seg.kind === 'finale') {
      if (seg.winner) {
        sections.push(
          `\n=== FINALE (congratulate the champion and lead into their song) ===\nChampion: ${seg.winner.peelerName} (Prawn ${seg.winner.prawnLabel}, Final Score ${seg.winner.finalScore !== null ? seg.winner.finalScore.toFixed(0) : 'N/A'}, Past Wins: ${seg.winner.pastWinFlair.badgeText ?? 'First-time Champion'})`
        )
      }
    }
  }

  sections.push(
    `\n=== BEATS TO WRITE (${beatKeys.length}) ===\nProduce a JSON object with a "lines" array containing an entry for EVERY beat_key below:`
  )
  for (const b of targetBeats) {
    sections.push(
      `- beat_key="${b.beatKey}" (${b.segmentLabel}) | Fallback/context: ${b.defaultText}`
    )
  }

  return {
    systemInstruction: REVEAL_SCRIPT_SYSTEM_INSTRUCTION,
    inputText: sections.join('\n'),
    beatKeys,
    responseSchema: buildRevealScriptResponseSchema(beatKeys),
  }
}

/** The non-empty `lines` in a script writer's JSON reply, by beat key. */
function readScriptLines(
  rawJson: string
): { ok: true; byKey: Map<string, string> } | { ok: false; error: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawJson)
  } catch {
    return {
      ok: false,
      error: 'Gemini returned invalid JSON for the Reveal Script.',
    }
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    !Array.isArray((parsed as { lines?: unknown }).lines)
  ) {
    return {
      ok: false,
      error: 'Reveal Script JSON is missing the "lines" array.',
    }
  }

  const byKey = new Map<string, string>()
  for (const item of (parsed as { lines: unknown[] }).lines) {
    if (!item || typeof item !== 'object') continue
    const beatKey = String(
      (item as { beat_key?: unknown }).beat_key ?? ''
    ).trim()
    const text = String((item as { text?: unknown }).text ?? '').trim()
    if (beatKey && text) {
      byKey.set(beatKey, text)
    }
  }
  return { ok: true, byKey }
}

export function parseRevealScriptResponse(params: {
  rawJson: string
  plan: RevealPlan
  requestedBeatKeys?: readonly string[]
}):
  | { ok: true; linesByBeatKey: Map<string, string> }
  | { ok: false; error: string } {
  const { rawJson, plan, requestedBeatKeys } = params
  const read = readScriptLines(rawJson)
  if (!read.ok) return read
  const { byKey } = read

  const keysToPopulate =
    requestedBeatKeys ?? plan.flatBeats.map((b) => b.beatKey)
  const defaultByBeat = new Map(
    plan.flatBeats.map((b) => [b.beatKey, b.defaultText])
  )

  const commentKeys = new Set(
    plan.flatBeats
      .filter((b) => b.placeBeat?.kind === 'judgeComment' || b.placeBeat?.kind === 'roboComment')
      .map((b) => b.beatKey)
  )

  const result = new Map<string, string>()
  for (const key of keysToPopulate) {
    const written = byKey.get(key)
    const generated = written && commentKeys.has(key) ? limitToOneSentence(written) : written
    const fallback = defaultByBeat.get(key) ?? ''
    if (generated) {
      result.set(key, generated)
    } else if (fallback) {
      result.set(key, fallback)
    }
  }

  if (result.size === 0) {
    return {
      ok: false,
      error: 'No valid script lines were returned by Gemini.',
    }
  }

  return { ok: true, linesByBeatKey: result }
}

// ============================================================================
// Issue #60: Announcer voices (Gemini TTS) & bundled sound effects
// ============================================================================

export type RevealSoundEffectKind =
  | 'drumroll'
  | 'fanfare'
  | 'sadTrombone'
  | 'applause'
  | null

export function buildRevealTtsRequest(params: {
  text: string
  modelId?: string
  voiceName?: string
  style?: string
}) {
  const model = normalizeModelId(params.modelId || GEMINI_MODELS.tts)
  const voice = params.voiceName?.trim() || 'Puck'
  const style =
    params.style?.trim() ||
    'theatrical, lively, witty TV game-show announcer'

  return {
    model,
    input: [
      {
        type: 'user_input' as const,
        content: [
          {
            type: 'text' as const,
            text: params.text.trim(),
            annotations: [
              {
                type: 'speech_metadata' as const,
                style,
              },
            ],
          },
        ],
      },
    ],
    response_format: {
      type: 'audio' as const,
      mime_type: 'audio/wav',
      sample_rate: 24000,
    },
    generation_config: {
      speech_config: [{ voice }],
    },
  }
}

export function generateRevealTtsStoragePath(params: {
  competitionId: string
  beatKey: string
  sourceFingerprint: string
}): string {
  const safeBeat = params.beatKey
    .replace(/\//g, '__')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
  const safeFp = (params.sourceFingerprint || 'default').replace(
    /[^a-zA-Z0-9_-]/g,
    ''
  )
  return `${params.competitionId}/tts/${safeBeat}-${safeFp}.wav`
}

export function resolveBeatSoundEffect(
  beat: RevealFlatBeat,
  totalRankedPrawns: number
): RevealSoundEffectKind {
  if (beat.segmentKind === 'hallOfShame') {
    return 'sadTrombone'
  }
  if (beat.segmentKind === 'finale') {
    return 'applause'
  }
  if (beat.placeBeat) {
    if (beat.placeBeat.kind === 'scores') {
      return 'drumroll'
    }
    if (beat.placeBeat.kind === 'unmask') {
      if (beat.placeBeat.isPodium) {
        return 'fanfare'
      }
      if (beat.placeBeat.place === totalRankedPrawns && totalRankedPrawns > 1) {
        return 'sadTrombone'
      }
    }
  }
  return null
}

// ============================================================================
// Podium Clips (Gemini Omni 1.1 Flash) Prompt Builder & Storage Path (Issue #61)
// ============================================================================

export const REVEAL_PODIUM_CLIP_MODEL_ID: string = GEMINI_MODELS.video

export interface PodiumClipTurn {
  turnIndex: number
  prompt: string
  durationSeconds: number
}

export interface PodiumClipPromptPlan {
  place: number
  ordinalPlace: string
  prawnId: string
  prawnLabel: string
  peelerName: string
  targetSeconds: number
  model: string
  aspectRatio: '16:9'
  resolution: typeof REVEAL_CLIP_RESOLUTION
  turns: PodiumClipTurn[]
}

export function buildPodiumClipPrompts(
  placeEntry: RevealPlaceEntry,
  competitionYear: number,
  options?: { hasCartoonPortrait?: boolean; hasPrawnPhoto?: boolean }
): PodiumClipPromptPlan {
  const flairSuffix = placeEntry.pastWinFlair.badgeText
    ? ` Include on-screen subtitle badge text "${placeEntry.pastWinFlair.badgeText}".`
    : ''
  const hasCartoonPortrait = Boolean(
    options?.hasCartoonPortrait ??
      (placeEntry.peelerCartoonStoragePath || placeEntry.peelerCartoonUrl)
  )
  const hasPrawnPhoto = options?.hasPrawnPhoto ?? true
  const titleText = `${competitionYear} CHAMPION — ${placeEntry.peelerName} (Prawn ${placeEntry.prawnLabel})`

  // Gemini Omni 1.2 deprecates control tags such as <IMAGE_REF_0>: describe each
  // attached reference image by its position and role instead. Images are attached in
  // the order prawn photo, then cartoon Peeler, and a missing one is simply left out.
  const prawnRef = hasPrawnPhoto
    ? hasCartoonPortrait
      ? 'the peeled prawn shown in the first reference image'
      : 'the peeled prawn shown in the reference image'
    : 'the peeled prawn'
  const cartoonRef = hasPrawnPhoto
    ? 'the stylized cartoon Peeler shown in the second reference image'
    : 'the stylized cartoon Peeler shown in the reference image'

  // One 10 s generation: the champion's entrance and the title card in a single shot.
  const prompt = hasCartoonPortrait
    ? `Epic grand-final stadium broadcast entrance starring ${prawnRef} as the supreme champion alongside ${cartoonRef} celebrating together on a glittering golden 1st-place throne under golden laser beams and theatrical smoke. A miniature jeweled golden crown descends onto the champion prawn as gold confetti cannons and pyrotechnics erupt, and bold, readable on-screen championship title text displays "${titleText}".${flairSuffix} Triumphant championship brass and orchestral anthem swells with stadium crowd excitement. No real people; only show the cartoon character and the prawn from the reference images. No spoken dialogue.`
    : `Epic grand-final stadium broadcast entrance starring ${prawnRef} as the supreme champion rising onto a glittering golden 1st-place throne under golden laser beams and theatrical smoke. A miniature jeweled golden crown descends onto the champion prawn as gold confetti cannons and pyrotechnics erupt, and bold, readable on-screen championship title text displays "${titleText}".${flairSuffix} Triumphant championship brass and orchestral anthem swells with stadium crowd excitement. Do not show any human faces or people; the prawn is the sole hero character. No spoken dialogue.`

  return {
    place: placeEntry.place,
    ordinalPlace: placeEntry.ordinalPlace,
    prawnId: placeEntry.prawnId,
    prawnLabel: placeEntry.prawnLabel,
    peelerName: placeEntry.peelerName,
    targetSeconds: REVEAL_CLIP_SECONDS,
    model: REVEAL_PODIUM_CLIP_MODEL_ID,
    aspectRatio: '16:9',
    resolution: REVEAL_CLIP_RESOLUTION,
    turns: [{ turnIndex: 0, durationSeconds: REVEAL_CLIP_SECONDS, prompt }],
  }
}

export function generateRevealClipStoragePath(params: {
  competitionId: string
  place: number
  sourceFingerprint: string
}): string {
  const safeFp = (params.sourceFingerprint || 'default').replace(
    /[^a-zA-Z0-9_-]/g,
    ''
  )
  return `${params.competitionId}/clips/place-${params.place}-${safeFp}.mp4`
}

// ============================================================================
// Issue #62: Out-of-date detection & partial regeneration
// ============================================================================

// ============================================================================
// SPEC-v16: the Champion's Song
// ============================================================================

export const CHAMPION_SONG_UPLOAD_MAX_BYTES = 20 * 1024 * 1024
/** A longer upload still plays, but the Host is told it may drag. */
export const CHAMPION_SONG_LONG_SECONDS = 40

const CHAMPION_SONG_UPLOAD_TYPES: Record<string, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
}

function findChampion(plan: RevealPlan) {
  const finale = plan.segments.find((segment) => segment.kind === 'finale')
  return finale?.kind === 'finale' ? finale.winner : null
}

/** Changes when somebody else becomes champion, so their song can be remade. */
export function computeChampionSongFingerprint(plan: RevealPlan): string | null {
  const champion = findChampion(plan)
  return champion
    ? computeDeterministicHash({
        kind: 'championSong',
        peelerId: champion.peelerId,
        peelerName: champion.peelerName,
      })
    : null
}

/** One verse and one chorus, short enough to sing in 30 seconds. */
export function buildChampionSongLyrics(championName: string): string {
  return `[Verse]
Heads came off and the shells went flying
Cold on your fingers, but you never stopped trying
Every vein gone and every tail so neat
Nobody here has seen a prawn so sweet

[Chorus]
${championName}, champion of the prawns
Raise a golden fork until the dawn
You peeled them all, now wear the crown
${championName}, champion of the prawns`
}

export function buildChampionSongPrompt(lyrics: string): string {
  return `A 30-second celebration anthem for the winner of a family Prawn Peeling Competition.
Style: slow-building stadium rock. It opens on solo piano with one warm lead vocal, then the full band crashes in for the chorus with big layered harmonies, soaring guitar and a cheering crowd, and ends on a held final chord.
Sing the lyrics below exactly as written, in English, starting straight away with no long introduction.

Lyrics:
${lyrics}`
}

/** An AI song made for somebody else: it sings their name, so it is not played. */
export function isChampionSongStale(
  reveal: Pick<RevealRecord, 'song_source' | 'song_path' | 'song_fingerprint'>,
  plan: RevealPlan
): boolean {
  return (
    reveal.song_source === 'ai' &&
    Boolean(reveal.song_path) &&
    reveal.song_fingerprint !== computeChampionSongFingerprint(plan)
  )
}

type ChampionSongState = Pick<
  RevealRecord,
  'song_status' | 'song_source' | 'song_path' | 'song_lyrics' | 'song_fingerprint'
>

/** Whether making or updating the Reveal should make a song too. An upload is never replaced. */
export function needsChampionSong(
  reveal: Omit<ChampionSongState, 'song_lyrics'> | null,
  fingerprint: string | null
): boolean {
  if (!fingerprint) return false
  if (reveal?.song_source === 'upload' && reveal.song_path) return false
  return (
    !reveal?.song_path ||
    reveal.song_status === 'failed' ||
    reveal.song_fingerprint !== fingerprint
  )
}

/** What a new AI song should sing, and whether the current one must go before it is ready. */
export function planChampionSongRun(params: {
  plan: RevealPlan
  reveal: ChampionSongState
  /** Lyrics the Host typed. Without them, this champion's saved lyrics are kept. */
  lyrics?: string | null
}): { fingerprint: string; lyrics: string; dropCurrentSong: boolean } | null {
  const champion = findChampion(params.plan)
  const fingerprint = computeChampionSongFingerprint(params.plan)
  if (!champion || !fingerprint) return null
  const sameChampion = params.reveal.song_fingerprint === fingerprint
  return {
    fingerprint,
    lyrics:
      params.lyrics?.trim() ||
      (sameChampion && params.reveal.song_lyrics) ||
      buildChampionSongLyrics(champion.peelerName),
    // It names the old champion, so it must not play even if the new one fails.
    dropCurrentSong: params.reveal.song_source === 'ai' && !sameChampion,
  }
}

export function checkChampionSongUpload(file: {
  name: string
  size: number
}): { ok: true; extension: string; contentType: string } | { ok: false; error: string } {
  const extension = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : ''
  const contentType = CHAMPION_SONG_UPLOAD_TYPES[extension]
  if (!contentType) return { ok: false, error: 'Choose an MP3, M4A or WAV file.' }
  if (file.size === 0) return { ok: false, error: 'That file is empty.' }
  if (file.size > CHAMPION_SONG_UPLOAD_MAX_BYTES) {
    return { ok: false, error: 'That file is over 20 MB. Choose a smaller one.' }
  }
  return { ok: true, extension, contentType }
}

export function generateChampionSongStoragePath(params: {
  competitionId: string
  name: string
  extension: string
}): string {
  return `${params.competitionId}/song/${params.name}.${params.extension}`
}

export function isChampionSongPath(competitionId: string, path: string): boolean {
  const folder = `${competitionId}/song/`
  return path.startsWith(folder) && /^[\w-]+\.\w+$/.test(path.slice(folder.length))
}

export interface RevealStalenessReport {
  hasReveal: boolean
  isOutOfDate: boolean
  planFingerprintChanged: boolean
  blockedByUnsettledSharedPlace: boolean
  staleBeatKeys: string[]
  staleHostEditedBeatKeys: string[]
  staleBeatLabels: string[]
  staleClipPlaces: number[]
  failedVoiceBeatKeys: string[]
  failedClipPlaces: number[]
  /** An AI Champion's Song that was made for somebody else. */
  isSongStale: boolean
  summaryText: string | null
}

/** The report for a competition with no Reveal (or when no plan was built for this view). */
export function emptyRevealStalenessReport(
  hasUnsettledSharedPlace = false
): RevealStalenessReport {
  return {
    hasReveal: false,
    isOutOfDate: false,
    planFingerprintChanged: false,
    blockedByUnsettledSharedPlace: Boolean(hasUnsettledSharedPlace),
    staleBeatKeys: [],
    staleHostEditedBeatKeys: [],
    staleBeatLabels: [],
    staleClipPlaces: [],
    failedVoiceBeatKeys: [],
    failedClipPlaces: [],
    isSongStale: false,
    summaryText: null,
  }
}

export function evaluateRevealStaleness(params: {
  plan: RevealPlan
  reveal: RevealRecord | null
  revealLines: readonly RevealLineRecord[]
  revealClips: readonly RevealClipRecord[]
  hasUnsettledSharedPlace?: boolean
}): RevealStalenessReport {
  const {
    plan,
    reveal,
    revealLines,
    revealClips,
    hasUnsettledSharedPlace = false,
  } = params

  if (!reveal) {
    return emptyRevealStalenessReport(hasUnsettledSharedPlace)
  }

  const lineByBeatKey = new Map(revealLines.map((l) => [l.beat_key, l]))
  const clipByPlace = new Map(revealClips.map((c) => [Number(c.place), c]))

  const staleBeatKeys: string[] = []
  const staleHostEditedBeatKeys: string[] = []
  const staleBeatLabels: string[] = []
  const failedVoiceBeatKeys: string[] = []

  for (const beat of plan.flatBeats) {
    const stored = lineByBeatKey.get(beat.beatKey)
    if (beat.segmentKind !== 'moments') {
      if (!stored || stored.source_fingerprint !== beat.sourceFingerprint) {
        staleBeatKeys.push(beat.beatKey)
        staleBeatLabels.push(
          `${beat.segmentLabel} (#${beat.index + 1} · ${beat.beatKey})`
        )
        if (stored?.edited_by_host) {
          staleHostEditedBeatKeys.push(beat.beatKey)
        }
      }
    }
    if (stored?.audio_status === 'failed') {
      failedVoiceBeatKeys.push(beat.beatKey)
    }
  }

  const staleClipPlaces: number[] = []
  const failedClipPlaces: number[] = []
  const podiumSeg = plan.segments.find((s) => s.kind === 'podium')
  if (podiumSeg && podiumSeg.kind === 'podium') {
    for (const p of selectPodiumClipPlaces(podiumSeg.places)) {
      const storedClip = clipByPlace.get(p.place)
      if (
        !storedClip ||
        storedClip.source_fingerprint !== (p.clipSourceFingerprint ?? '')
      ) {
        staleClipPlaces.push(p.place)
      }
      if (storedClip?.status === 'failed') {
        failedClipPlaces.push(p.place)
      }
    }
  }

  const isSongStale = isChampionSongStale(reveal, plan)

  const planFingerprintChanged =
    reveal.plan_fingerprint !== plan.planFingerprint
  const isOutOfDate =
    Boolean(hasUnsettledSharedPlace) ||
    planFingerprintChanged ||
    staleBeatKeys.length > 0 ||
    staleClipPlaces.length > 0 ||
    isSongStale

  let summaryText: string | null = null
  if (hasUnsettledSharedPlace) {
    summaryText =
      'An unsettled Shared Place has appeared in the Ranking — settle all ties before updating or presenting the Reveal.'
  } else if (isOutOfDate) {
    const parts: string[] = []
    if (staleBeatKeys.length > 0) {
      parts.push(
        `${staleBeatKeys.length} script beat${staleBeatKeys.length === 1 ? '' : 's'}`
      )
    }
    if (staleClipPlaces.length > 0) {
      parts.push(
        `${staleClipPlaces.length} Podium Clip${staleClipPlaces.length === 1 ? '' : 's'}`
      )
    }
    if (isSongStale) parts.push("the Champion's Song")
    if (parts.length > 0) {
      summaryText = `Out of date: ${parts.join(' and ')} affected by changes since the Reveal was generated.`
    } else {
      summaryText =
        'Out of date: competition results or comments changed since the Reveal was generated.'
    }
  }

  return {
    hasReveal: true,
    isOutOfDate,
    planFingerprintChanged,
    blockedByUnsettledSharedPlace: Boolean(hasUnsettledSharedPlace),
    staleBeatKeys,
    staleHostEditedBeatKeys,
    staleBeatLabels,
    staleClipPlaces,
    failedVoiceBeatKeys,
    failedClipPlaces,
    isSongStale,
    summaryText,
  }
}

/**
 * Saved as `model_id` on Adult Robo-Prawn lines: his words, or a shortening of them, that no PG
 * script writer touched. `mayRevealSwear` looks for it.
 */
export const VERBATIM_LINE_MODEL_ID = 'verbatim'

/**
 * Whether playing this Reveal could put Adult Robo-Prawn lines on screen or on the speakers.
 * The screen shows the Active AI Verdict, but the voice reads the saved lines. Those can still
 * come from an earlier Adult verdict until the out-of-date parts are regenerated.
 */
export function mayRevealSwear(params: {
  plan: RevealPlan
  activeTone: AiJudgeTone | null
  hasAdultVerdict: boolean
  revealLines: ReadonlyArray<
    Pick<RevealLineRecord, 'beat_key' | 'source_fingerprint' | 'model_id'>
  >
}): boolean {
  if (params.activeTone === 'adult') return true
  // A kept Host edit takes on the current fingerprint, so an old Adult line can look up to date.
  if (params.revealLines.some((line) => line.model_id === VERBATIM_LINE_MODEL_ID)) return true
  if (!params.hasAdultVerdict) return false
  const savedFingerprints = new Map(
    params.revealLines.map((line) => [line.beat_key, line.source_fingerprint])
  )
  return params.plan.flatBeats.some((beat) => {
    const saved = savedFingerprints.get(beat.beatKey)
    return (
      beat.placeBeat?.kind === 'roboComment' &&
      saved !== undefined &&
      saved !== beat.sourceFingerprint
    )
  })
}

export type PlaybackArrivalState = {
  hasBegun: boolean
  beatIndex: number
  arrivalSeq: number
}

export type PlaybackArrivalAction =
  | { type: 'BEGIN' }
  | { type: 'NEXT' }
  | { type: 'PREV' }
  | { type: 'JUMP'; beatIndex: number }
  | { type: 'REPLAY' }
  | { type: 'PROP_REFRESH' }

export function createInitialPlaybackArrivalState(
  initialHasBegun = false
): PlaybackArrivalState {
  return {
    hasBegun: initialHasBegun,
    beatIndex: 0,
    arrivalSeq: initialHasBegun ? 1 : 0,
  }
}

export function reducePlaybackArrival(
  state: PlaybackArrivalState,
  action: PlaybackArrivalAction,
  totalBeats: number
): PlaybackArrivalState {
  const maxIndex = Math.max(0, totalBeats - 1)

  switch (action.type) {
    case 'PROP_REFRESH':
      return state
    case 'BEGIN':
      if (state.hasBegun) return state
      return {
        hasBegun: true,
        beatIndex: 0,
        arrivalSeq: state.arrivalSeq + 1,
      }
    case 'NEXT': {
      if (!state.hasBegun) {
        return {
          hasBegun: true,
          beatIndex: 0,
          arrivalSeq: state.arrivalSeq + 1,
        }
      }
      if (state.beatIndex >= maxIndex) return state
      return {
        hasBegun: true,
        beatIndex: state.beatIndex + 1,
        arrivalSeq: state.arrivalSeq + 1,
      }
    }
    case 'PREV': {
      if (!state.hasBegun || state.beatIndex <= 0) return state
      return {
        hasBegun: true,
        beatIndex: state.beatIndex - 1,
        arrivalSeq: state.arrivalSeq + 1,
      }
    }
    case 'JUMP': {
      const clamped = Math.max(0, Math.min(action.beatIndex, maxIndex))
      return {
        hasBegun: true,
        beatIndex: clamped,
        arrivalSeq: state.arrivalSeq + 1,
      }
    }
    case 'REPLAY': {
      if (!state.hasBegun) return state
      return {
        ...state,
        arrivalSeq: state.arrivalSeq + 1,
      }
    }
    default:
      return state
  }
}

export type RevealGenerationInProgressReport = {
  inProgress: boolean
  scriptGenerating: boolean
  pendingVoicesCount: number
  pendingClipsCount: number
}

export function evaluateRevealGenerationInProgress(params: {
  reveal: RevealRecord | null
  revealLines: RevealLineRecord[]
  revealClips: RevealClipRecord[]
}): RevealGenerationInProgressReport {
  const { reveal, revealLines, revealClips } = params
  if (!reveal) {
    return {
      inProgress: false,
      scriptGenerating: false,
      pendingVoicesCount: 0,
      pendingClipsCount: 0,
    }
  }

  const scriptGenerating = reveal.status === 'generating'
  const songGenerating = reveal.song_status === 'generating'
  const pendingVoicesCount = revealLines.filter(
    (l) => !l.audio_status || l.audio_status === 'pending'
  ).length
  const pendingClipsCount = revealClips.filter(
    (c) => c.status === 'pending' || c.status === 'generating'
  ).length

  return {
    inProgress:
      scriptGenerating || songGenerating || pendingVoicesCount > 0 || pendingClipsCount > 0,
    scriptGenerating,
    pendingVoicesCount,
    pendingClipsCount,
  }
}

export type CompetitionLiveSubscriptionTable =
  | 'competitions'
  | 'prawns'
  | 'judges'
  | 'scores'
  | 'prawn_comments'
  | 'ai_verdicts'
  | 'ai_verdict_scores'
  | 'ai_verdict_comments'
  | 'reveals'
  | 'reveal_lines'
  | 'reveal_clips'

export type CompetitionLiveSubscriptionPolicy = {
  subscribeLiveResults: boolean
  enablePollingFallback: boolean
  subscribeRevealProgress: boolean
  tables: CompetitionLiveSubscriptionTable[]
}

/**
 * Which live tables each Host dashboard tab shows. An event on a table the active tab
 * does not render must not refresh it (a Judge's Scorecard should not reload Setup).
 * `competitions` is on every tab so a stage change is always picked up.
 */
const HOST_TAB_LIVE_TABLES: Record<
  'setup' | 'judges' | 'results' | 'reveal' | 'settings',
  readonly CompetitionLiveSubscriptionTable[]
> = {
  setup: ['competitions', 'prawns', 'judges', 'ai_verdicts'],
  judges: ['competitions', 'prawns', 'judges', 'scores'],
  results: [
    'competitions',
    'prawns',
    'judges',
    'scores',
    'prawn_comments',
    'ai_verdicts',
    'ai_verdict_scores',
    'ai_verdict_comments',
  ],
  reveal: ['competitions'],
  settings: ['competitions'],
}

/** Tabs that keep the 15 s polling fallback during Judging (the ones showing live results). */
const HOST_TABS_WITH_POLLING_FALLBACK: readonly string[] = ['judges', 'results']

export function resolveCompetitionLiveSubscriptionPolicy(params: {
  stage: 'setup' | 'judging' | 'closed' | string
  reveal: RevealRecord | null
  revealLines: RevealLineRecord[]
  revealClips: RevealClipRecord[]
  /** The Host dashboard tab being viewed. Omit to watch every table for the stage. */
  tab?: keyof typeof HOST_TAB_LIVE_TABLES
}): CompetitionLiveSubscriptionPolicy {
  const { stage, reveal, revealLines, revealClips, tab } = params

  if (stage === 'judging') {
    const tables = tab
      ? [...HOST_TAB_LIVE_TABLES[tab]]
      : [...HOST_TAB_LIVE_TABLES.results]
    return {
      subscribeLiveResults: true,
      enablePollingFallback:
        !tab || HOST_TABS_WITH_POLLING_FALLBACK.includes(tab),
      subscribeRevealProgress: false,
      tables,
    }
  }

  if (stage === 'closed' && (!tab || tab === 'reveal')) {
    const genReport = evaluateRevealGenerationInProgress({
      reveal,
      revealLines,
      revealClips,
    })
    if (genReport.inProgress) {
      return {
        subscribeLiveResults: false,
        enablePollingFallback: false,
        subscribeRevealProgress: true,
        tables: ['reveals', 'reveal_lines', 'reveal_clips'],
      }
    }
  }

  return {
    subscribeLiveResults: false,
    enablePollingFallback: false,
    subscribeRevealProgress: false,
    tables: [],
  }
}

/**
 * How often the host page asks the server to advance a running AI Verdict. The poll is
 * what finalizes a verdict that Gemini completed in the background, so it is never
 * removed; but when `ai_verdicts` is covered by realtime the UI already hears about the
 * result, and the poll only needs to be a slow fallback.
 */
export const AI_VERDICT_POLL_FALLBACK_MS = 15_000
export const AI_VERDICT_POLL_NO_REALTIME_MS = 5_000

export function resolveAiVerdictPollIntervalMs(
  subscribedTables: readonly string[]
): number {
  return subscribedTables.includes('ai_verdicts')
    ? AI_VERDICT_POLL_FALLBACK_MS
    : AI_VERDICT_POLL_NO_REALTIME_MS
}

/**
 * Which Gemini interaction a clip job should keep polling instead of starting a new one.
 * A clip is a single interaction, so this is the stored `gemini_interaction_id`. Rows
 * written by the old chained multi-turn jobs may only have `last_completed_interaction_id`,
 * which is itself a finished video and is reused. A changed fingerprint, or a request not
 * to resume, always starts fresh.
 */
export function resolveRevealClipResumeInteractionId(params: {
  resumeExisting: boolean
  existingRow:
    | {
        source_fingerprint?: string | null
        gemini_interaction_id?: string | null
        last_completed_interaction_id?: string | null
      }
    | null
    | undefined
  sourceFingerprint: string
}): string | null {
  const { existingRow } = params
  if (
    !params.resumeExisting ||
    !existingRow ||
    (existingRow.source_fingerprint ?? '') !== params.sourceFingerprint
  ) {
    return null
  }
  return (
    existingRow.gemini_interaction_id?.trim() ||
    existingRow.last_completed_interaction_id?.trim() ||
    null
  )
}

/**
 * Clip jobs write a liveness heartbeat (`updated_at`) at most this often while a
 * Gemini turn is polling. Kept coarse because `reveal_clips` is a realtime table.
 */
export const REVEAL_CLIP_HEARTBEAT_INTERVAL_MS = 30_000

/**
 * A `generating` clip with no state or heartbeat write for this long is treated as
 * interrupted and is resumed. Must stay comfortably above the heartbeat interval.
 */
export const REVEAL_CLIP_STUCK_THRESHOLD_MS = 90_000

/**
 * Decides which clips a "regenerate entire Reveal" must redo. A clip is kept (not
 * deleted, not regenerated, not re-billed) only when it is `ready`, has a stored
 * video, and its source fingerprint still matches the current plan. `force` redoes
 * everything. Existing rows for places no longer in the plan are always dropped.
 */
export function selectClipPlacesToRegenerate(params: {
  existingClips: ReadonlyArray<{
    place: number
    status: string | null
    storage_path: string | null
    source_fingerprint: string | null
  }>
  desiredClips: ReadonlyArray<{ place: number; sourceFingerprint: string }>
  force?: boolean
}): { keepPlaces: number[]; regeneratePlaces: number[]; dropPlaces: number[] } {
  const existingByPlace = new Map(
    params.existingClips.map((c) => [Number(c.place), c])
  )
  const desiredPlaces = new Set(params.desiredClips.map((c) => c.place))
  const keepPlaces: number[] = []
  const regeneratePlaces: number[] = []

  for (const desired of params.desiredClips) {
    const existing = existingByPlace.get(desired.place)
    const reusable =
      !params.force &&
      existing?.status === 'ready' &&
      Boolean(existing.storage_path) &&
      (existing.source_fingerprint ?? '') === desired.sourceFingerprint
    if (reusable) keepPlaces.push(desired.place)
    else regeneratePlaces.push(desired.place)
  }

  const dropPlaces = Array.from(existingByPlace.keys()).filter(
    (place) => !desiredPlaces.has(place)
  )
  return { keepPlaces, regeneratePlaces, dropPlaces }
}

const REVEAL_CLIP_PROGRESS_FIELDS = [
  'status',
  'completed_turns',
  'last_completed_interaction_id',
  'gemini_interaction_id',
  'storage_path',
  'error_message',
  'attempt_count',
  'source_fingerprint',
  'target_seconds',
] as const

/**
 * True when a realtime `reveal_clips` update only touched the liveness heartbeat
 * (`updated_at`), so the host UI has nothing new to show and can skip a refresh.
 * Returns false when the previous row is unknown.
 */
export function isRevealClipHeartbeatOnlyChange(
  previous: Record<string, unknown> | null | undefined,
  next: Record<string, unknown> | null | undefined
): boolean {
  if (!previous || !next) return false
  return REVEAL_CLIP_PROGRESS_FIELDS.every(
    (field) => (previous[field] ?? null) === (next[field] ?? null)
  )
}

export function isRevealClipStuckGenerating(params: {
  status: RevealClipStatus | string | null | undefined
  updatedAt: string | null | undefined
  nowMs?: number
  staleThresholdMs?: number
}): boolean {
  if (params.status !== 'generating') return false
  if (!params.updatedAt) return true
  const updatedMs = Date.parse(params.updatedAt)
  if (Number.isNaN(updatedMs)) return true
  const nowMs = params.nowMs ?? Date.now()
  const threshold = params.staleThresholdMs ?? REVEAL_CLIP_STUCK_THRESHOLD_MS
  return nowMs - updatedMs >= threshold
}

export interface PodiumUnmaskPlaybackPolicy {
  mode: 'video_then_overlay' | 'immediate_card'
  deferAnnouncerAudioUntilVideoEnded: boolean
  showNameCardImmediately: boolean
}

export function resolvePodiumUnmaskPlaybackMode(params: {
  isPodium: boolean
  clipStatus?: RevealClipStatus | string | null
  clipSignedUrl?: string | null
}): PodiumUnmaskPlaybackPolicy {
  if (
    params.isPodium &&
    params.clipStatus === 'ready' &&
    Boolean(params.clipSignedUrl?.trim())
  ) {
    return {
      mode: 'video_then_overlay',
      deferAnnouncerAudioUntilVideoEnded: true,
      showNameCardImmediately: false,
    }
  }
  return {
    mode: 'immediate_card',
    deferAnnouncerAudioUntilVideoEnded: false,
    showNameCardImmediately: true,
  }
}

// ============================================================================
// Issue #69: Peeler Portraits & Cartoon Portraits (Gemini Nano Banana)
// ============================================================================

export const PEELER_CARTOON_PORTRAIT_MODEL_ID: string = GEMINI_MODELS.cartoonPortrait

export function generatePeelerPortraitStoragePath(params: {
  peelerId: string
  mimeType?: string | null
}): string {
  const safeId = params.peelerId.trim().replace(/[^a-zA-Z0-9_-]/g, '_')
  const mime = (params.mimeType ?? '').toLowerCase()
  const ext = mime.includes('png')
    ? 'png'
    : mime.includes('webp')
      ? 'webp'
      : 'jpg'
  return `${safeId}/portrait.${ext}`
}

export function generatePeelerCartoonStoragePath(params: {
  peelerId: string
}): string {
  const safeId = params.peelerId.trim().replace(/[^a-zA-Z0-9_-]/g, '_')
  return `${safeId}/cartoon.png`
}

export function generateRevealCartoonSnapshotPath(params: {
  competitionId: string
  peelerId: string
}): string {
  const safeComp = params.competitionId.trim().replace(/[^a-zA-Z0-9_-]/g, '_')
  const safePeeler = params.peelerId.trim().replace(/[^a-zA-Z0-9_-]/g, '_')
  return `${safeComp}/cartoons/${safePeeler}.png`
}

export function buildPeelerCartoonPortraitPrompt(params: {
  peelerName: string
}): {
  model: string
  aspectRatio: '1:1'
  prompt: string
} {
  return {
    model: PEELER_CARTOON_PORTRAIT_MODEL_ID,
    aspectRatio: '1:1',
    prompt: `Transform the person in the reference photo into a joyful, family-friendly, stylized 3D animated cartoon character avatar for a championship sports broadcast (${params.peelerName.trim() || 'Peeler'}). Preserve their distinctive hairstyle, hair color, glasses, facial hair, and warm smiling expression while giving them a cohesive, expressive Pixar-inspired cartoon aesthetic wearing a festive gold-trimmed prawn-peeling championship jersey. Frame as a clean 1:1 chest-up portrait against a dark navy-and-gold stadium spotlight backdrop. Do not include any text, letters, numbers, or watermarks, and do not render a photorealistic face.`,
  }
}

// ============================================================================
// Issue #72: Location Briefing (Google Weather API + Gemini Grounding)
// ============================================================================

export function buildGoogleWeatherLookupUrls(params: {
  apiKey: string
  lat: number
  lng: number
}): {
  currentConditionsUrl: string
  hourlyHistoryUrl: string
} | null {
  const key = params.apiKey.trim()
  if (!key || !Number.isFinite(params.lat) || !Number.isFinite(params.lng)) {
    return null
  }
  const baseQuery = `key=${encodeURIComponent(key)}&location.latitude=${encodeURIComponent(String(params.lat))}&location.longitude=${encodeURIComponent(String(params.lng))}`
  return {
    currentConditionsUrl: `https://weather.googleapis.com/v1/currentConditions:lookup?${baseQuery}`,
    hourlyHistoryUrl: `https://weather.googleapis.com/v1/history/hours:lookup?${baseQuery}&hours=24`,
  }
}

export function formatGoogleWeatherSummary(params: {
  currentRaw?: unknown
  historyRaw?: unknown
}): string | null {
  const parts: string[] = []

  const cur = params.currentRaw as {
    weatherCondition?: { description?: { text?: unknown } }
    temperature?: { degrees?: unknown; unit?: unknown }
    relativeHumidity?: unknown
    wind?: { speed?: { value?: unknown; unit?: unknown } }
  } | null

  if (cur && typeof cur === 'object') {
    const cond = String(cur.weatherCondition?.description?.text ?? '').trim()
    const deg =
      typeof cur.temperature?.degrees === 'number'
        ? cur.temperature.degrees
        : null
    const humidity =
      typeof cur.relativeHumidity === 'number' ? cur.relativeHumidity : null
    const windVal =
      typeof cur.wind?.speed?.value === 'number' ? cur.wind.speed.value : null

    const curItems: string[] = []
    if (cond) curItems.push(cond)
    if (deg !== null) curItems.push(`${deg}°C`)
    if (humidity !== null) curItems.push(`${humidity}% humidity`)
    if (windVal !== null) curItems.push(`wind ${windVal} km/h`)
    if (curItems.length > 0) {
      parts.push(`Current conditions: ${curItems.join(', ')}.`)
    }
  }

  const hist = params.historyRaw as {
    historyHours?: Array<{
      temperature?: { degrees?: unknown }
      weatherCondition?: { description?: { text?: unknown } }
    }>
  } | null

  if (hist && Array.isArray(hist.historyHours) && hist.historyHours.length > 0) {
    const temps: number[] = []
    const conditions = new Set<string>()
    for (const h of hist.historyHours) {
      if (typeof h?.temperature?.degrees === 'number') {
        temps.push(h.temperature.degrees)
      }
      const c = String(h?.weatherCondition?.description?.text ?? '').trim()
      if (c) conditions.add(c)
    }
    if (temps.length > 0 || conditions.size > 0) {
      const minT = temps.length > 0 ? Math.min(...temps) : null
      const maxT = temps.length > 0 ? Math.max(...temps) : null
      const rangeStr =
        minT !== null && maxT !== null ? `${minT}°C to ${maxT}°C` : null
      const condStr =
        conditions.size > 0 ? Array.from(conditions).slice(0, 4).join(', ') : null
      parts.push(
        `Last 24h weather: ${[rangeStr, condStr].filter(Boolean).join(' — ')}.`
      )
    }
  }

  return parts.length > 0 ? parts.join(' ') : null
}

export const LOCATION_BRIEFING_SYSTEM_INSTRUCTION = `You are a sports-broadcast researcher preparing a concise, lively 2–4 sentence Competition-Day Location Briefing for the Announcer of a family Prawn Peeling Competition.
STRICT PRIVACY & NAMING RULES:
1. Always refer to the competition venue ONLY by its supplied Nickname (e.g. "Nan's backyard").
2. NEVER reveal, guess, or write any street address, house number, or formatted address, even if Google Maps or Search grounding surfaces a nearby street name.
3. Combine the supplied competition-day weather with 1–2 fun, family-friendly local or regional color notes (e.g. coastal breeze, local atmosphere, summer heat, or regional character) so the announcer can weave them into the Reveal commentary.`

export function buildLocationBriefingPrompt(params: {
  competitionDisplayName: string
  year: number
  locationNickname: string | null
  lat: number | null
  lng: number | null
  weatherSummary: string | null
}): {
  systemInstruction: string
  prompt: string
} {
  const nickname = params.locationNickname?.trim() || 'the competition venue'
  const lines: string[] = [
    `Competition: ${params.competitionDisplayName} (${params.year})`,
    `Venue Nickname (MUST use ONLY this name when referring to the venue): "${nickname}"`,
  ]
  if (
    params.lat !== null &&
    params.lng !== null &&
    Number.isFinite(params.lat) &&
    Number.isFinite(params.lng)
  ) {
    lines.push(
      `Approximate Coordinates (for regional/weather context only — NEVER output a street address): ${params.lat}, ${params.lng}`
    )
  }
  if (params.weatherSummary?.trim()) {
    lines.push(`Competition-Day Weather Data: ${params.weatherSummary.trim()}`)
  } else {
    lines.push(
      `Competition-Day Weather Data: Not directly available from Weather API; use local regional context if coordinates are provided.`
    )
  }
  lines.push(
    `Write a concise 2–4 sentence Competition-Day Location Briefing summarizing the weather on the day and a couple of fun local/regional facts for the announcer to reference during the Reveal. Refer to the venue ONLY as "${nickname}".`
  )

  return {
    systemInstruction: LOCATION_BRIEFING_SYSTEM_INSTRUCTION,
    prompt: lines.join('\n'),
  }
}

// ============================================================================
// Issue #73: Opening Clip (Omni Flash 10s sports-broadcast intro)
// ============================================================================

export const OPENING_CLIP_MAX_CARTOON_REFS = 4

export function generateRevealOpeningClipStoragePath(params: {
  competitionId: string
  sourceFingerprint: string
}): string {
  const safeFp = (params.sourceFingerprint || 'default').replace(
    /[^a-zA-Z0-9_-]/g,
    ''
  )
  return `${params.competitionId}/clips/opening-${safeFp}.mp4`
}

export function buildOpeningClipPrompts(params: {
  competitionDisplayName: string
  year: number
  locationNickname?: string | null
  locationBriefing?: string | null
  cartoonCount: number
}): PodiumClipPromptPlan {
  const nickname = params.locationNickname?.trim() || null
  const briefing = params.locationBriefing?.trim() || null
  const includeLineup =
    params.cartoonCount >= 1 &&
    params.cartoonCount <= OPENING_CLIP_MAX_CARTOON_REFS

  const bannerText = nickname
    ? `"${params.competitionDisplayName}" and "${nickname}"`
    : `"${params.competitionDisplayName}"`

  const weatherClause = briefing
    ? ` Match the competition-day atmosphere and weather: ${briefing}`
    : ''

  // Omni 1.2 deprecates <IMAGE_REF_n> control tags: describe the attached reference images.
  const lineupClause = includeLineup
    ? ` Feature a celebratory side-by-side contender line-up of the ${
        params.cartoonCount === 1
          ? 'stylized cartoon Peeler shown in the reference image'
          : `${params.cartoonCount} stylized cartoon Peelers, one for each of the ${params.cartoonCount} reference images`
      } standing on equal footing with no hint of placings, medals, or trophies.`
    : ` Do not show any human faces or people; focus on the grand championship arena, banners, and golden prawn emblem.`

  const turns: PodiumClipTurn[] = [
    {
      turnIndex: 0,
      durationSeconds: 10,
      prompt: `High-energy television sports-broadcast opening title sequence inside a packed championship arena with sweeping stadium spotlights, fireworks, and giant illuminated banners displaying ${bannerText}.${weatherClause}${lineupClause} Upbeat, triumphant sports-broadcast theme music and roaring crowd excitement. No real people and no spoken dialogue.`,
    },
  ]

  return {
    place: 0,
    ordinalPlace: 'Opening',
    prawnId: '',
    prawnLabel: '',
    peelerName: params.competitionDisplayName,
    targetSeconds: REVEAL_CLIP_SECONDS,
    model: REVEAL_PODIUM_CLIP_MODEL_ID,
    aspectRatio: '16:9',
    resolution: REVEAL_CLIP_RESOLUTION,
    turns,
  }
}
