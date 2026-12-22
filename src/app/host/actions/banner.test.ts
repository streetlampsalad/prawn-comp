import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  acceptWelcomeBannerDraftAction,
  discardWelcomeBannerDraftAction,
  generateWelcomeBannerDraftAction,
} from '@/app/host/actions/banner'
import { MAX_BANNER_IMAGE_BYTES } from '@/lib/competition/banner'

const files = new Map<string, Blob>()
const competition = {
  name: 'Prawn Cup',
  year: 2026,
  location_nickname: "Nan's backyard",
  rules: 'Leave the tail on.',
  welcome_banner_path: 'c1/banner/live.jpg' as string | null,
}
const peelers = [
  { id: 'p1', name: 'Ann', cartoon_portrait_path: 'p1/cartoon.png', cartoon_status: 'ready' },
  { id: 'p2', name: 'Bob', cartoon_portrait_path: 'p2/cartoon.png', cartoon_status: 'ready' },
  { id: 'p3', name: 'Cat', cartoon_portrait_path: null, cartoon_status: 'failed' },
]
const pastWins = [
  { peeler_id: 'p1', year: 2026 },
  { peeler_id: 'p2', year: 2025 },
]
const mockGenerate = vi.fn()
const mockRecord = vi.fn()

vi.mock('@/lib/gemini/adapter', () => ({ hasGeminiApiKey: () => true }))
vi.mock('@/lib/gemini/banner', () => ({
  generateWelcomeBannerImage: (params: unknown) => mockGenerate(params),
}))
vi.mock('@/app/host/actions/competition', () => ({
  recordWelcomeBannerAction: (params: unknown) => mockRecord(params),
}))

vi.mock('@/app/host/actions/_shared', () => ({
  requireHostClient: vi.fn(async () => ({
    from: (table: string) => ({
      select: () => {
        if (table === 'peelers') {
          return {
            in: async (_column: string, ids: string[]) => ({
              data: peelers.filter((p) => ids.includes(p.id)),
            }),
          }
        }
        if (table === 'peeler_past_wins') return Promise.resolve({ data: pastWins })
        return { eq: () => ({ maybeSingle: async () => ({ data: competition }) }) }
      },
    }),
    storage: {
      from: () => ({
        download: async (path: string) =>
          files.has(path)
            ? { data: files.get(path), error: null }
            : { data: null, error: { message: 'Object not found' } },
        upload: async (path: string) => {
          files.set(path, new Blob(['new']))
          return { error: null }
        },
        list: async (folder: string) => ({
          data: [...files.keys()]
            .filter((p) => p.startsWith(`${folder}/`))
            .map((p) => ({ name: p.slice(folder.length + 1) })),
          error: null,
        }),
        remove: async (paths: string[]) => {
          for (const path of paths) files.delete(path)
          return { error: null }
        },
        move: async (from: string, to: string) => {
          const blob = files.get(from)
          if (!blob) return { error: { message: 'Object not found' } }
          files.delete(from)
          files.set(to, blob)
          return { error: null }
        },
        createSignedUrl: async (path: string) => ({
          data: { signedUrl: `https://signed/${path}` },
          error: null,
        }),
      }),
    },
  })),
}))

const under = (folder: string) => [...files.keys()].filter((p) => p.startsWith(folder))

const nothingTicked = {
  peelerIds: [] as string[],
  includeLocation: false,
  includeRules: false,
  crownChampion: false,
}

const request = {
  competitionId: 'c1',
  hostPrompt: 'sunset',
  includeText: true,
  tagline: '',
  referencePaths: ['c1/banner-refs/a.jpg'],
  personalisation: nothingTicked,
}

beforeEach(() => {
  vi.clearAllMocks()
  files.clear()
  files.set('c1/banner/live.jpg', new Blob(['live']))
  files.set('c1/banner-refs/a.jpg', new Blob(['ref']))
  files.set('c1/banner-drafts/old.jpg', new Blob(['old']))
  files.set('p1/cartoon.png', new Blob(['ann'], { type: 'image/png' }))
  files.set('p2/cartoon.png', new Blob(['bob'], { type: 'image/jpeg' }))
  mockGenerate.mockResolvedValue({ ok: true, buffer: Buffer.from('img') })
  mockRecord.mockResolvedValue({ ok: true })
})

describe('generateWelcomeBannerDraftAction', () => {
  it('saves one draft, removes references and leaves the live banner alone', async () => {
    const result = await generateWelcomeBannerDraftAction(request)

    expect(result.ok).toBe(true)
    expect(under('c1/banner-drafts/')).toEqual([result.draftPath])
    expect(result.previewUrl).toBe(`https://signed/${result.draftPath}`)
    expect(under('c1/banner-refs/')).toEqual([])
    expect(under('c1/banner/')).toEqual(['c1/banner/live.jpg'])
    expect(mockRecord).not.toHaveBeenCalled()
    expect(mockGenerate.mock.calls[0][0].images).toHaveLength(1)
  })

  it('removes references and keeps the old draft when Gemini fails', async () => {
    mockGenerate.mockResolvedValue({ ok: false, error: 'Nope.' })

    const result = await generateWelcomeBannerDraftAction(request)

    expect(result).toEqual({ ok: false, error: 'Nope.' })
    expect(under('c1/banner-refs/')).toEqual([])
    expect(under('c1/banner-drafts/')).toEqual(['c1/banner-drafts/old.jpg'])
  })

  it('refuses a path from another Competition without calling Gemini', async () => {
    const result = await generateWelcomeBannerDraftAction({
      ...request,
      referencePaths: ['c2/banner-refs/a.jpg'],
    })

    expect(result.ok).toBe(false)
    expect(mockGenerate).not.toHaveBeenCalled()
  })
})

describe('personalising a Banner Draft', () => {
  const ticked = {
    peelerIds: ['p1', 'p2'],
    includeLocation: true,
    includeRules: true,
    crownChampion: true,
  }
  const sent = () => mockGenerate.mock.calls[0][0]
  const contents = () =>
    sent().images.map((i: { data: string }) => Buffer.from(i.data, 'base64').toString())

  it("sends the champion's cartoon first, then the others, then the references", async () => {
    const result = await generateWelcomeBannerDraftAction({
      ...request,
      personalisation: ticked,
    })

    expect(result.ok).toBe(true)
    expect(contents()).toEqual(['bob', 'ann', 'ref'])
    expect(sent().images.map((i: { mimeType: string }) => i.mimeType)).toEqual([
      'image/jpeg',
      'image/png',
      'image/jpeg',
    ])
    expect(sent().prompt).toContain('attached image 1 wears a golden crown')
    expect(sent().prompt).toContain('Attached image 3 is a reference image')
    expect(sent().prompt).toContain("Nan's backyard")
    expect(sent().prompt).toContain('Leave the tail on.')
    expect(sent().prompt).not.toMatch(/\bAnn\b|\bBob\b/)
    expect(files.has('p1/cartoon.png')).toBe(true)
  })

  it("passes the Host's tagline on to be lettered", async () => {
    await generateWelcomeBannerDraftAction({ ...request, tagline: 'No hands.' })

    expect(sent().prompt).toContain('tagline "No hands."')
  })

  it('leaves out whatever is not ticked', async () => {
    await generateWelcomeBannerDraftAction(request)

    expect(contents()).toEqual(['ref'])
    expect(sent().prompt).not.toMatch(/Nan's backyard|Leave the tail on|crown/)
  })

  it.each([
    ['an unknown Peeler', { peelerIds: ['gone'] }, /could not be found/],
    ['a Peeler with no cartoon', { peelerIds: ['p3'] }, /Cat's cartoon isn't ready/],
    ['a crown without the champion', { peelerIds: ['p1'], crownChampion: true }, /Tick the reigning champion/],
  ])('refuses %s without calling Gemini', async (_name, choice, error) => {
    const result = await generateWelcomeBannerDraftAction({
      ...request,
      personalisation: { ...nothingTicked, ...choice },
    })

    expect(result.error).toMatch(error)
    expect(mockGenerate).not.toHaveBeenCalled()
    expect(under('c1/banner-refs/')).toEqual([])
  })

  it('refuses when a cartoon file is missing', async () => {
    files.delete('p1/cartoon.png')

    const result = await generateWelcomeBannerDraftAction({
      ...request,
      personalisation: { ...nothingTicked, peelerIds: ['p1'] },
    })

    expect(result.error).toMatch(/Ann's cartoon could not be read/)
    expect(mockGenerate).not.toHaveBeenCalled()
  })

  it('refuses pictures too large to send together', async () => {
    files.set('p1/cartoon.png', new Blob([new Uint8Array(MAX_BANNER_IMAGE_BYTES)]))

    const result = await generateWelcomeBannerDraftAction({
      ...request,
      personalisation: { ...nothingTicked, peelerIds: ['p1'] },
    })

    expect(result.error).toMatch(/too large/)
    expect(mockGenerate).not.toHaveBeenCalled()
  })
})

describe('changing a Banner Draft', () => {
  const change = {
    ...request,
    referencePaths: [],
    edit: { draftPath: 'c1/banner-drafts/old.jpg', change: 'make it sunnier' },
  }

  it('sends the current draft and keeps only the new one', async () => {
    const result = await generateWelcomeBannerDraftAction(change)

    expect(result.ok).toBe(true)
    const [{ prompt, images }] = mockGenerate.mock.calls[0]
    expect(prompt).toContain('make it sunnier')
    expect(prompt).not.toContain('sunset')
    expect(Buffer.from(images[0].data, 'base64').toString()).toBe('old')
    expect(under('c1/banner-drafts/')).toEqual([result.draftPath])
  })

  it('keeps the current draft when the change fails', async () => {
    mockGenerate.mockResolvedValue({ ok: false, error: 'Nope.' })

    await generateWelcomeBannerDraftAction(change)

    expect(under('c1/banner-drafts/')).toEqual(['c1/banner-drafts/old.jpg'])
  })

  it('refuses an empty change or a path that is not a draft', async () => {
    for (const edit of [
      { draftPath: 'c1/banner-drafts/old.jpg', change: '   ' },
      { draftPath: 'c1/banner/live.jpg', change: 'x' },
    ]) {
      expect((await generateWelcomeBannerDraftAction({ ...change, edit })).ok).toBe(false)
    }
    expect(mockGenerate).not.toHaveBeenCalled()
  })
})

describe('acceptWelcomeBannerDraftAction', () => {
  it('moves the draft to the banner folder and records it', async () => {
    const result = await acceptWelcomeBannerDraftAction({
      competitionId: 'c1',
      draftPath: 'c1/banner-drafts/old.jpg',
    })

    expect(result).toEqual({ ok: true })
    const [{ storagePath }] = mockRecord.mock.calls[0]
    expect(storagePath).toMatch(/^c1\/banner\/[^/]+\.jpg$/)
    expect(files.has(storagePath)).toBe(true)
    expect(under('c1/banner-drafts/')).toEqual([])
  })

  it('puts the draft back if it cannot be recorded', async () => {
    mockRecord.mockResolvedValue({ ok: false, error: 'No row.' })

    const result = await acceptWelcomeBannerDraftAction({
      competitionId: 'c1',
      draftPath: 'c1/banner-drafts/old.jpg',
    })

    expect(result).toEqual({ ok: false, error: 'No row.' })
    expect(under('c1/banner-drafts/')).toEqual(['c1/banner-drafts/old.jpg'])
  })

  it('refuses to move anything that is not a draft', async () => {
    const result = await acceptWelcomeBannerDraftAction({
      competitionId: 'c1',
      draftPath: 'c1/banner/live.jpg',
    })

    expect(result.ok).toBe(false)
    expect(mockRecord).not.toHaveBeenCalled()
    expect(files.has('c1/banner/live.jpg')).toBe(true)
  })
})

describe('discardWelcomeBannerDraftAction', () => {
  it('removes only the draft', async () => {
    const result = await discardWelcomeBannerDraftAction({
      competitionId: 'c1',
      draftPath: 'c1/banner-drafts/old.jpg',
    })

    expect(result).toEqual({ ok: true })
    expect(under('c1/banner-drafts/')).toEqual([])
    expect(files.has('c1/banner/live.jpg')).toBe(true)
  })
})
