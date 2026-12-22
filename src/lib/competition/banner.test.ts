import { describe, expect, it } from 'vitest'
import {
  MAX_BANNER_PROMPT_CHARS,
  MAX_BANNER_REFERENCES,
  buildWelcomeBannerEditPrompt,
  buildWelcomeBannerPrompt,
  generateBannerDraftStoragePath,
  generateBannerReferenceStoragePath,
  isBannerDraftPath,
  validateBannerGenerationInput,
} from './banner'

const base = {
  competitionName: 'Prawn Cup',
  year: 2026,
  locationNickname: null,
  hostPrompt: '',
  includeText: true,
  referenceCount: 0,
}

describe('buildWelcomeBannerPrompt', () => {
  it('describes a prawn peeling scene when the Host gives nothing', () => {
    const prompt = buildWelcomeBannerPrompt(base)

    expect(prompt).toMatch(/prawn peeling competition/i)
    expect(prompt).toMatch(/festive/i)
    expect(prompt).not.toMatch(/reference image/i)
    expect(prompt).not.toMatch(/Host's description/i)
  })

  it('asks for exactly the display name when text is on', () => {
    expect(buildWelcomeBannerPrompt(base)).toContain('"2026 Prawn Cup"')
    expect(
      buildWelcomeBannerPrompt({ ...base, competitionName: 'Cup 2026' })
    ).toContain('"Cup 2026"')
  })

  it('forbids all lettering when text is off', () => {
    const prompt = buildWelcomeBannerPrompt({ ...base, includeText: false })

    expect(prompt).toMatch(/no text, letters or numbers/i)
    expect(prompt).not.toContain('Prawn Cup')
  })

  it("adds the Host's words, references and Location Nickname", () => {
    const prompt = buildWelcomeBannerPrompt({
      ...base,
      hostPrompt: '  beach at sunset  ',
      referenceCount: 2,
      locationNickname: "Nan's backyard",
    })

    expect(prompt).toContain('beach at sunset')
    expect(prompt).toMatch(/2 attached reference images/)
    expect(prompt).toContain("Nan's backyard")
  })
})

describe('buildWelcomeBannerEditPrompt', () => {
  it('asks for only that change and keeps the rest', () => {
    const prompt = buildWelcomeBannerEditPrompt({ change: '  make it sunnier  ' })

    expect(prompt).toContain('make it sunnier')
    expect(prompt).toMatch(/keep everything else/i)
    expect(prompt).toMatch(/lettering/i)
  })
})

describe('banner storage paths', () => {
  it('keeps references and drafts in their own folders', () => {
    expect(
      generateBannerReferenceStoragePath({ competitionId: 'c1', randomId: 'a' })
    ).toBe('c1/banner-refs/a.jpg')
    expect(
      generateBannerDraftStoragePath({ competitionId: 'c1', randomId: 'b' })
    ).toBe('c1/banner-drafts/b.jpg')
  })

  it('only accepts a file directly inside this Competition\'s drafts folder', () => {
    expect(isBannerDraftPath('c1', 'c1/banner-drafts/b.jpg')).toBe(true)
    for (const path of [
      'c2/banner-drafts/b.jpg',
      'c1/banner/b.jpg',
      'c1/banner-drafts/../banner/b.jpg',
      'c1/banner-drafts/sub/b.jpg',
      'c1/banner-drafts/',
    ]) {
      expect(isBannerDraftPath('c1', path), path).toBe(false)
    }
  })
})

describe('validateBannerGenerationInput', () => {
  const input = { competitionId: 'c1', hostPrompt: '', referencePaths: [] as string[] }

  it('accepts empty input', () => {
    expect(validateBannerGenerationInput(input)).toEqual({ ok: true })
  })

  it('limits the description and the number of references', () => {
    expect(
      validateBannerGenerationInput({
        ...input,
        hostPrompt: 'x'.repeat(MAX_BANNER_PROMPT_CHARS + 1),
      }).ok
    ).toBe(false)
    expect(
      validateBannerGenerationInput({
        ...input,
        referencePaths: Array.from(
          { length: MAX_BANNER_REFERENCES + 1 },
          (_, i) => `c1/banner-refs/${i}.jpg`
        ),
      }).ok
    ).toBe(false)
  })

  it('rejects references outside this Competition\'s references folder', () => {
    for (const path of ['c2/banner-refs/a.jpg', 'c1/prawn-1/a.jpg', 'c1/banner-refs/../x.jpg']) {
      expect(
        validateBannerGenerationInput({ ...input, referencePaths: [path] }).ok,
        path
      ).toBe(false)
    }
  })

  it('rejects a Competition id that is not a plain id', () => {
    expect(validateBannerGenerationInput({ ...input, competitionId: '../c1' }).ok).toBe(false)
  })
})
