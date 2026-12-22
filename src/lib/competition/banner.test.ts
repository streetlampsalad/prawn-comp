import { describe, expect, it } from 'vitest'
import {
  MAX_BANNER_PEELERS,
  MAX_BANNER_PROMPT_CHARS,
  MAX_BANNER_REFERENCES,
  MAX_BANNER_RULES_CHARS,
  MAX_BANNER_TAGLINE_CHARS,
  findReigningChampion,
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
  tagline: '',
  referenceCount: 0,
  rules: null,
  cartoonCount: 0,
  championIndex: null,
}

describe('buildWelcomeBannerPrompt', () => {
  it('describes a prawn peeling scene when the Host gives nothing', () => {
    const prompt = buildWelcomeBannerPrompt(base)

    expect(prompt).toMatch(/prawn peeling competition/i)
    expect(prompt).toMatch(/battle/i)
    expect(prompt).toMatch(/fierce game faces/i)
    expect(prompt).toMatch(/family friendly/i)
    expect(prompt).not.toMatch(/reference image/i)
    expect(prompt).not.toMatch(/Host's description/i)
  })

  it('has Peelers peel with a knife and fork, never their hands', () => {
    const prompt = buildWelcomeBannerPrompt(base)

    expect(prompt).toMatch(/may not use their hands/i)
    expect(prompt).toMatch(/fork in one hand and a table knife in the other/i)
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

  it('letters the tagline beside the title, or on its own', () => {
    const both = buildWelcomeBannerPrompt({ ...base, tagline: '  No hands.\n Pure skill. ' })
    expect(both).toContain('title "2026 Prawn Cup"')
    expect(both).toContain('tagline "No hands. Pure skill."')

    const alone = buildWelcomeBannerPrompt({ ...base, includeText: false, tagline: 'No hands.' })
    expect(alone).toContain('tagline "No hands."')
    expect(alone).not.toContain('Prawn Cup')
    expect(alone).not.toMatch(/no text, letters or numbers/i)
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

describe('buildWelcomeBannerPrompt with competition details', () => {
  it('leaves out cartoons, champion and rules unless asked', () => {
    const prompt = buildWelcomeBannerPrompt(base)

    expect(prompt).not.toMatch(/cartoon|crown|rules/i)
  })

  it('says which images are cartoons and which are references', () => {
    const prompt = buildWelcomeBannerPrompt({ ...base, cartoonCount: 3, referenceCount: 2 })

    expect(prompt).toContain('Attached images 1 to 3 are cartoon portraits of 3 different family members')
    expect(prompt).toContain('each of these 3 people exactly once')
    expect(prompt).toContain('Attached images 4 to 5 are reference images')
    expect(prompt).toMatch(/every drawn prawn and plate looks alike and unmarked/i)
  })

  it('tells the cartoons to drop their friendly smiles', () => {
    const prompt = buildWelcomeBannerPrompt({ ...base, cartoonCount: 4 })

    expect(prompt).toContain('facing off as rivals')
    expect(prompt).toMatch(/in the default style, change the expressions and poses/i)
  })

  it('invents no rivals for a lone crowned cartoon', () => {
    const prompt = buildWelcomeBannerPrompt({ ...base, cartoonCount: 1, championIndex: 1 })

    expect(prompt).toContain('person in attached image 1 wears a golden crown')
    expect(prompt).not.toMatch(/rivals|every other competitor|nobody else/i)
  })

  it("keeps the whole look in the default style, which the Host's description replaces", () => {
    const lines = buildWelcomeBannerPrompt({ ...base, hostPrompt: 'a cosy lunch' }).split('\n')
    const look = /battle|fierce|friendly smiles|movie poster/i

    expect(lines.filter((line) => look.test(line))).toEqual([
      expect.stringMatching(/^Default style:/),
    ])
    expect(lines.join('\n')).toMatch(/follow it, even where it differs from the default style/)
  })

  it('words a single cartoon and a single reference correctly', () => {
    const prompt = buildWelcomeBannerPrompt({ ...base, cartoonCount: 1, referenceCount: 1 })

    expect(prompt).toContain('Attached image 1 is a cartoon portrait of a family member')
    expect(prompt).toContain('Attached image 2 is a reference image')
  })

  it('crowns the champion by image number, without naming anyone', () => {
    const prompt = buildWelcomeBannerPrompt({ ...base, cartoonCount: 2, championIndex: 2 })

    expect(prompt).toContain('person in attached image 2 wears a golden crown')
    expect(prompt).toMatch(/do not write a name or any title/i)
    expect(prompt).toMatch(/nobody else wears one/i)
  })

  it('uses the Rules for flavour only, and trims a long set', () => {
    const prompt = buildWelcomeBannerPrompt({
      ...base,
      rules: `  Leave the tail on. ${'x'.repeat(MAX_BANNER_RULES_CHARS)}END  `,
    })

    expect(prompt).toContain('Leave the tail on.')
    expect(prompt).not.toContain('END')
    expect(prompt).toMatch(/never write these words/i)
  })

  it('ignores blank Rules', () => {
    expect(buildWelcomeBannerPrompt({ ...base, rules: '   ' })).toBe(
      buildWelcomeBannerPrompt(base)
    )
  })
})

describe('findReigningChampion', () => {
  const wins = [
    { peeler_id: 'old', year: 2023 },
    { peeler_id: 'this-year', year: 2026 },
    { peeler_id: 'last', year: 2025 },
    { peeler_id: 'later', year: 2027 },
  ]

  it('is the latest Past Win before the Competition year, never its own', () => {
    expect(findReigningChampion(wins, 2026)).toEqual({ peeler_id: 'last', year: 2025 })
  })

  it('is nobody when there is no earlier Past Win', () => {
    expect(findReigningChampion(wins, 2023)).toBeNull()
    expect(findReigningChampion([], 2026)).toBeNull()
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
  const input = {
    competitionId: 'c1',
    hostPrompt: '',
    tagline: '',
    referencePaths: [] as string[],
    peelerIds: [] as string[],
  }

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

  it('limits the tagline', () => {
    const tagline = 'x'.repeat(MAX_BANNER_TAGLINE_CHARS)
    expect(validateBannerGenerationInput({ ...input, tagline }).ok).toBe(true)
    expect(validateBannerGenerationInput({ ...input, tagline: `${tagline}x` }).ok).toBe(false)
  })

  it('limits the Peelers and rejects odd or repeated ids', () => {
    const ids = (count: number) => Array.from({ length: count }, (_, i) => `p${i}`)
    expect(
      validateBannerGenerationInput({ ...input, peelerIds: ids(MAX_BANNER_PEELERS) }).ok
    ).toBe(true)
    for (const peelerIds of [ids(MAX_BANNER_PEELERS + 1), ['p1', 'p1'], ['../p1']]) {
      expect(validateBannerGenerationInput({ ...input, peelerIds }).ok, peelerIds[0]).toBe(false)
    }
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
