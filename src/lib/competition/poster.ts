/**
 * Pure rules for the Results Poster (SPEC-v17, ADR 0016): what it says, when it may be drawn,
 * the prompt wording and the Storage paths.
 */
import { formatOrdinal } from '@/lib/gemini/calibration'
import { CUTLERY_RULE, isBannerCompetitionId } from './banner'
import {
  formatCompetitionDisplayName,
  type CompetitionResultsSummary,
  type CompetitionStage,
} from './domain'
import { computeDeterministicHash } from './reveal'

export const MAX_POSTER_PROMPT_CHARS = 1000
/** The most pictures the image model takes in one request. */
export const MAX_POSTER_IMAGES = 14
export const MAX_KEPT_POSTERS = 4

export interface PosterRow {
  place: number
  ordinal: string
  peelerId: string
  name: string
  prawnLabel: string
  /** Rounded to a whole number, as the Reveal shows it. */
  score: string | null
  topPicks: number
}

/** A saved poster and the expiring link that shows it. */
export interface ResultsPosterFile {
  path: string
  url: string
}

/** Everything the poster says. The prompt, the Host's checklist and the fingerprint share it. */
export interface PosterFacts {
  title: string
  rows: PosterRow[]
  disqualified: string[]
}

/** Text is quoted in the prompt, so it stays on one line with no double quotes. */
function tidy(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/"/g, "'").trim()
}

export function buildPosterFacts(params: {
  competition: { name: string; year: number }
  results: Pick<CompetitionResultsSummary, 'rankedPrawns' | 'disqualifiedPrawns'>
}): PosterFacts {
  return {
    title: tidy(formatCompetitionDisplayName(params.competition)),
    rows: params.results.rankedPrawns.map((row) => ({
      place: row.place,
      ordinal: formatOrdinal(row.place),
      peelerId: row.peelerId,
      name: tidy(row.peelerName),
      prawnLabel: row.label,
      score: row.finalScore === null ? null : row.finalScore.toFixed(0),
      topPicks: row.topPickCount,
    })),
    disqualified: params.results.disqualifiedPrawns.map((row) => tidy(row.peelerName)),
  }
}

function detailLine(row: PosterRow): string {
  return [
    row.score === null ? null : `Score ${row.score}`,
    `Prawn ${row.prawnLabel}`,
    row.topPicks > 0 ? `${row.topPicks} Top Pick${row.topPicks === 1 ? '' : 's'}` : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** The poster's words, top to bottom, one block for each thing on it. */
export function posterTextBlocks(facts: PosterFacts): string[][] {
  const blocks = [
    [facts.title],
    ...facts.rows.map((row) => [
      row.place === 1 ? 'CHAMPION' : row.ordinal,
      row.name,
      detailLine(row),
    ]),
  ]
  if (facts.disqualified.length > 0) {
    blocks.push([`Hall of Shame: ${facts.disqualified.join(', ')}`])
  }
  return blocks
}

export function canCreatePoster(params: {
  stage: CompetitionStage
  results: Pick<CompetitionResultsSummary, 'rankedPrawns' | 'hasUnsettledSharedPlace'>
}): { allowed: true } | { allowed: false; reason: string } {
  if (params.stage !== 'closed') {
    return { allowed: false, reason: 'Close the Competition first.' }
  }
  if (!params.results.rankedPrawns.some((row) => row.finalScore !== null)) {
    return { allowed: false, reason: 'At least one ranked Prawn needs a Final Score.' }
  }
  if (params.results.hasUnsettledSharedPlace) {
    return { allowed: false, reason: 'Settle every Shared Place with a Host Tie-break first.' }
  }
  return { allowed: true }
}

/**
 * Which Peelers' cartoons to attach, in ranking order. `reserved` keeps room for other
 * pictures, such as the poster being changed.
 */
export function selectPosterPortraitIds(params: {
  facts: PosterFacts
  readyPeelerIds: ReadonlySet<string>
  reserved?: number
}): string[] {
  return params.facts.rows
    .map((row) => row.peelerId)
    .filter((id) => params.readyPeelerIds.has(id))
    .slice(0, MAX_POSTER_IMAGES - (params.reserved ?? 0))
}

/** Which attached picture is who, numbered from `firstImage`. */
function portraitLines(
  facts: PosterFacts,
  portraitPeelerIds: readonly string[],
  firstImage: number,
  withoutPortrait: string,
): string[] {
  const role = (row: PosterRow) =>
    row.place === 1 ? 'the champion' : `in ${row.ordinal} place`
  const lines = portraitPeelerIds.flatMap((id, index) => {
    const row = facts.rows.find((r) => r.peelerId === id)
    return row
      ? [`Attached image ${firstImage + index} is the cartoon portrait of ${row.name}, ${role(row)}.`]
      : []
  })
  if (lines.length > 0) {
    lines.push(
      'Keep each likeness (face, hair, glasses and facial hair), draw each person exactly once beside their own words, and add no other competitors. Use the portraits for the people only, not their backdrop.',
    )
  }
  for (const row of facts.rows) {
    if (!portraitPeelerIds.includes(row.peelerId)) {
      lines.push(`No portrait is attached for ${row.name}, ${role(row)}: ${withoutPortrait}`)
    }
  }
  return lines
}

/** The only words the poster may carry. */
function letteringLines(facts: PosterFacts): string[] {
  const blocks = posterTextBlocks(facts).map(
    (block, index) => `${index + 1}. ${block.map((line) => `"${line}"`).join(' / ')}`,
  )
  return [
    'Letter exactly the text below, from top to bottom. Each numbered block belongs together, and a slash starts a new line. Spell every name and copy every number exactly. Add no other words, letters or numbers anywhere, including on clothing, signs, trophies and plates. Do not letter the block numbers, quote marks or slashes.',
    ...blocks,
  ]
}

export function buildPosterPrompt(params: {
  facts: PosterFacts
  portraitPeelerIds: readonly string[]
  hostPrompt: string
}): string {
  const { facts, portraitPeelerIds } = params
  const hostPrompt = params.hostPrompt.trim()
  const others = facts.rows.length - 1
  const lines = [
    'Create a tall 9:16 movie poster announcing the final results of a family prawn peeling competition. It will be read on a phone.',
    // Everything about the look sits in this one line, so the Host's description can replace it.
    'Default style: an epic painted movie poster about a battle for glory that has just been won. Blazing gold and deep blue light, dramatic and high contrast, prawns and shells flying, crashing water, a towering golden prawn trophy and a few Christmas touches. The champion is triumphant and everyone else is a rival from the same film, proud or comically dramatic, never mocked.',
    'Whatever the style, keep it family friendly, with nobody hurt and no gore.',
    CUTLERY_RULE,
    `Layout: the title across the top, then the champion, huge and wearing a golden crown, filling the top 40 percent.${
      others > 0
        ? ' Below, everyone else cascades down the poster in place order, each smaller than the one above, with 2nd and 3rd place larger than the rest. Nobody but the champion wears a crown.'
        : ''
    }${others > 6 ? ' There are many, so below 3rd place use two columns, read left to right then downwards.' : ''}${
      facts.disqualified.length > 0
        ? ' The Hall of Shame is one small line at the very bottom, with no portraits.'
        : ''
    }`,
    'Make every word large, clear and sharp enough to read on a phone without zooming, on a plain dark backing where the picture is busy. Keep all text and faces away from the edges. Each name, place and detail sits right beside its own portrait.',
    ...portraitLines(
      facts,
      portraitPeelerIds,
      1,
      'draw a funny cartoon prawn character in their spot, never a human face.',
    ),
  ]
  if (hostPrompt) {
    lines.push(
      `Host's description (follow it, even where it differs from the default style, but never change the words): ${hostPrompt}`,
    )
  }
  lines.push(...letteringLines(facts))
  return lines.join('\n')
}

/** Edits an existing poster, attached first, with the cartoons after it. */
export function buildPosterEditPrompt(params: {
  facts: PosterFacts
  portraitPeelerIds: readonly string[]
  change: string
}): string {
  return [
    'Attached image 1 is the current results poster. Edit it, making only this change:',
    params.change.trim(),
    'Keep everything else as it is, including the layout, style and every other person and word. It stays a tall 9:16 poster.',
    // A cartoon can be left out only to make room for the poster, so its face must stay.
    ...portraitLines(
      params.facts,
      params.portraitPeelerIds,
      2,
      'keep them exactly as they are drawn on image 1.',
    ),
    ...letteringLines(params.facts),
  ].join('\n')
}

export function validatePosterRequest(params: {
  competitionId: string
  description: string
  edit?: { path: string; change: string }
}): { ok: true } | { ok: false; error: string } {
  if (!isBannerCompetitionId(params.competitionId)) {
    return { ok: false, error: 'Competition not found.' }
  }
  if (params.description.trim().length > MAX_POSTER_PROMPT_CHARS) {
    return { ok: false, error: `Keep the description under ${MAX_POSTER_PROMPT_CHARS} characters.` }
  }
  if (params.edit) {
    if (!parsePosterPath(params.competitionId, params.edit.path)) {
      return { ok: false, error: 'That poster could not be found.' }
    }
    const change = params.edit.change.trim()
    if (!change || change.length > MAX_POSTER_PROMPT_CHARS) {
      return {
        ok: false,
        error: `Describe the change in up to ${MAX_POSTER_PROMPT_CHARS} characters.`,
      }
    }
  }
  return { ok: true }
}

export function computePosterFingerprint(facts: PosterFacts): string {
  return computeDeterministicHash(facts)
}

export function resultsPosterFolder(competitionId: string): string {
  return `${competitionId}/posters`
}

/** The name records when it was drawn and which results it shows, so no table is needed. */
export function generatePosterStoragePath(params: {
  competitionId: string
  createdAt: number
  fingerprint: string
}): string {
  return `${resultsPosterFolder(params.competitionId)}/${params.createdAt}-${params.fingerprint}.jpg`
}

const POSTER_FILE = /^(\d{13})-([0-9a-f]{16})\.jpg$/

/** Paths arrive from the browser, so only a poster of this Competition passes. */
export function parsePosterPath(
  competitionId: string,
  path: string,
): { createdAt: number; fingerprint: string } | null {
  const folder = `${resultsPosterFolder(competitionId)}/`
  if (!isBannerCompetitionId(competitionId) || !path.startsWith(folder)) return null
  const match = POSTER_FILE.exec(path.slice(folder.length))
  return match ? { createdAt: Number(match[1]), fingerprint: match[2] } : null
}

/** The posters among a folder's file names, newest first. */
export function listPosterPaths(competitionId: string, fileNames: readonly string[]): string[] {
  return fileNames
    .filter((name) => POSTER_FILE.test(name))
    .sort()
    .reverse()
    .map((name) => `${resultsPosterFolder(competitionId)}/${name}`)
}
