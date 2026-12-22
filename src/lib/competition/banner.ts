/**
 * Pure rules for AI-generated Welcome Banners (SPEC-v11, ADR 0008): prompt wording,
 * temporary Storage paths and input limits.
 */
import { formatCompetitionDisplayName } from './domain'

export const MAX_BANNER_REFERENCES = 5
export const MAX_BANNER_PROMPT_CHARS = 1000

const REFERENCES_FOLDER = 'banner-refs'
const DRAFTS_FOLDER = 'banner-drafts'

export function bannerReferencesFolder(competitionId: string): string {
  return `${competitionId}/${REFERENCES_FOLDER}`
}

export function bannerDraftsFolder(competitionId: string): string {
  return `${competitionId}/${DRAFTS_FOLDER}`
}

export function generateBannerReferenceStoragePath(params: {
  competitionId: string
  randomId: string
}): string {
  return `${bannerReferencesFolder(params.competitionId)}/${params.randomId}.jpg`
}

export function generateBannerDraftStoragePath(params: {
  competitionId: string
  randomId: string
}): string {
  return `${bannerDraftsFolder(params.competitionId)}/${params.randomId}.jpg`
}

/** Paths arrive from the browser, so only a plain file directly inside `folder` passes. */
function isFileInFolder(folder: string, path: string): boolean {
  return (
    path.startsWith(`${folder}/`) &&
    /^[A-Za-z0-9_-]+\.jpg$/.test(path.slice(folder.length + 1))
  )
}

export function isBannerCompetitionId(competitionId: string): boolean {
  return /^[A-Za-z0-9-]+$/.test(competitionId)
}

export function isBannerDraftPath(competitionId: string, path: string): boolean {
  return (
    isBannerCompetitionId(competitionId) &&
    isFileInFolder(bannerDraftsFolder(competitionId), path)
  )
}

export function validateBannerGenerationInput(params: {
  competitionId: string
  hostPrompt: string
  referencePaths: readonly string[]
}): { ok: true } | { ok: false; error: string } {
  const { competitionId, hostPrompt, referencePaths } = params
  if (!isBannerCompetitionId(competitionId)) {
    return { ok: false, error: 'Competition not found.' }
  }
  if (hostPrompt.trim().length > MAX_BANNER_PROMPT_CHARS) {
    return {
      ok: false,
      error: `Keep the description under ${MAX_BANNER_PROMPT_CHARS} characters.`,
    }
  }
  if (referencePaths.length > MAX_BANNER_REFERENCES) {
    return {
      ok: false,
      error: `Attach no more than ${MAX_BANNER_REFERENCES} reference images.`,
    }
  }
  const folder = bannerReferencesFolder(competitionId)
  if (!referencePaths.every((path) => isFileInFolder(folder, path))) {
    return { ok: false, error: 'A reference image could not be used. Attach it again.' }
  }
  return { ok: true }
}

export function validateBannerChange(params: {
  competitionId: string
  draftPath: string
  change: string
}): { ok: true } | { ok: false; error: string } {
  if (!isBannerDraftPath(params.competitionId, params.draftPath)) {
    return { ok: false, error: 'That banner draft could not be found.' }
  }
  const change = params.change.trim()
  if (!change || change.length > MAX_BANNER_PROMPT_CHARS) {
    return {
      ok: false,
      error: `Describe the change in up to ${MAX_BANNER_PROMPT_CHARS} characters.`,
    }
  }
  return { ok: true }
}

/** Edits an existing Banner Draft, which is attached as the only image. */
export function buildWelcomeBannerEditPrompt(params: { change: string }): string {
  return [
    'Edit the attached welcome banner image. Make only this change:',
    params.change.trim(),
    'Keep everything else as it is, including the composition, style and any lettering, unless the change asks otherwise. It stays a wide 16:9 banner.',
    'Do not add name tags, plate letters, scores or placings.',
  ].join('\n')
}

export function buildWelcomeBannerPrompt(params: {
  competitionName: string
  year: number
  locationNickname: string | null
  hostPrompt: string
  includeText: boolean
  referenceCount: number
}): string {
  const hostPrompt = params.hostPrompt.trim()
  const nickname = params.locationNickname?.trim()
  const lines = [
    'Create a wide 16:9 welcome banner image for a family prawn peeling competition. It greets the judges, so it should be warm and inviting.',
    'Default style: a festive, cheerful championship illustration featuring prawns. Keep the important content away from the edges.',
  ]

  if (nickname) {
    lines.push(
      `The competition is held at a place the family calls "${nickname}". Use it only as inspiration for the setting.`
    )
  }
  if (params.referenceCount > 0) {
    const images =
      params.referenceCount === 1
        ? 'the attached reference image'
        : `the ${params.referenceCount} attached reference images`
    lines.push(`Use ${images} as guidance for the subject, setting, colours or logo.`)
  }
  if (hostPrompt) {
    lines.push(
      `Host's description (follow it, even where it differs from the default style): ${hostPrompt}`
    )
  }

  if (params.includeText) {
    const title = formatCompetitionDisplayName({
      name: params.competitionName,
      year: params.year,
    })
    lines.push(
      `Include the title "${title}", spelled exactly like that, large and easy to read. Do not add any other words, letters or numbers.`
    )
  } else {
    lines.push('The image must contain no text, letters or numbers of any kind.')
  }

  // Judges see the banner and score blind.
  lines.push('Do not show name tags, plate letters, scores or placings.')

  return lines.join('\n')
}
