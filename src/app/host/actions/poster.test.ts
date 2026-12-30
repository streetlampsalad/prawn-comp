import { beforeEach, describe, expect, it, vi } from 'vitest'
import { generateResultsPosterAction } from '@/app/host/actions/poster'
import { calculateCompetitionResults } from '@/lib/competition/domain'
import { buildPosterFacts, computePosterFingerprint } from '@/lib/competition/poster'

const files = new Map<string, Blob>()
const peelers = [
  { id: 'p1', name: 'Ann', cartoon_portrait_path: 'p1/cartoon.png', cartoon_status: 'ready' },
  { id: 'p2', name: 'Bob', cartoon_portrait_path: 'p2/cartoon.png', cartoon_status: 'ready' },
  { id: 'p3', name: 'Cat', cartoon_portrait_path: null, cartoon_status: 'failed' },
]
const comp = { name: 'Prawn Cup', year: 2026, stage: 'closed' }
let scores: number[] = []
const mockGenerate = vi.fn()
const mockHost = vi.fn()
let hasKey = true

const loadResults = () =>
  calculateCompetitionResults({
    prawns: peelers.map((p, i) => ({
      id: `r${i}`,
      label: String.fromCharCode(65 + i),
      peeler_id: p.id,
      peeler_name: p.name,
      disqualified: false,
    })),
    criteria: [{ id: 'c', weight: 1 }],
    judges: [
      {
        id: 'j',
        name: 'Judge',
        nominator_peeler_id: null,
        submitted_at: '2026-12-25T00:00:00Z',
        excluded: false,
        entered_by_host: false,
        top_pick_prawn_id: null,
      },
    ],
    scores: scores.map((value, i) => ({ judge_id: 'j', prawn_id: `r${i}`, criterion_id: 'c', value })),
  })

vi.mock('@/lib/gemini/adapter', () => ({ hasGeminiApiKey: () => hasKey }))
vi.mock('@/lib/gemini/poster', () => ({
  generateResultsPosterImage: (params: unknown) => mockGenerate(params),
}))
vi.mock('@/lib/media/shrink-image', () => ({ shrinkToJpeg: async (input: Buffer) => input }))
vi.mock('@/app/host/actions/_reveal-plan', () => ({
  loadCompetitionRevealPlanForHost: async () => ({ comp, results: loadResults() }),
}))
vi.mock('@/app/host/actions/_shared', () => ({ requireHostClient: () => mockHost() }))

const client = {
  from: () => ({
    select: () => ({
      in: async (_column: string, ids: string[]) => ({
        data: peelers.filter((p) => ids.includes(p.id)),
      }),
    }),
  }),
  storage: {
    from: () => ({
      download: async (path: string) => ({ data: files.get(path) ?? null }),
      upload: async (path: string) => {
        files.set(path, new Blob(['new']))
        return { error: null }
      },
      list: async (folder: string) => ({
        data: [...files.keys()]
          .filter((p) => p.startsWith(`${folder}/`))
          .map((p) => ({ name: p.slice(folder.length + 1) })),
      }),
      remove: async (paths: string[]) => {
        for (const path of paths) files.delete(path)
        return { error: null }
      },
    }),
  },
}

const request = { competitionId: 'c1', description: '' }
const posters = () => [...files.keys()].filter((p) => p.startsWith('c1/posters/'))
const sent = () => mockGenerate.mock.calls[0][0]
const attached = () =>
  sent().images.map((i: { data: string }) => Buffer.from(i.data, 'base64').toString())
const currentFingerprint = () =>
  computePosterFingerprint(buildPosterFacts({ competition: comp, results: loadResults() }))
const oldPoster = (n: number, fingerprint = '0123456789abcdef') =>
  `c1/posters/176500000000${n}-${fingerprint}.jpg`

beforeEach(() => {
  vi.clearAllMocks()
  mockHost.mockResolvedValue(client)
  hasKey = true
  comp.stage = 'closed'
  scores = [7, 9, 8]
  files.clear()
  files.set('p1/cartoon.png', new Blob(['ann']))
  files.set('p2/cartoon.png', new Blob(['bob']))
  mockGenerate.mockResolvedValue({ ok: true, buffer: Buffer.from('img') })
})

describe('generateResultsPosterAction', () => {
  it('draws with the cartoons in Ranking order and saves a poster tied to the results', async () => {
    const result = await generateResultsPosterAction(request)

    expect(result.ok).toBe(true)
    expect(posters()).toEqual([result.path])
    expect(result.path).toContain(currentFingerprint())
    expect(attached()).toEqual(['bob', 'ann'])
    expect(sent().prompt).toContain('No portrait is attached for Cat')
  })

  it('refuses anyone but the Host', async () => {
    mockHost.mockRejectedValue(new Error('Unauthorized'))

    await expect(generateResultsPosterAction(request)).rejects.toThrow('Unauthorized')
    expect(mockGenerate).not.toHaveBeenCalled()
  })

  it.each([
    ['before the Competition is Closed', () => (comp.stage = 'judging'), /close/i],
    ['with a Shared Place unsettled', () => (scores = [8, 8, 7]), /tie-break/i],
    ['with no Gemini key', () => (hasKey = false), /API key/],
    ['when a cartoon file is missing', () => files.delete('p1/cartoon.png'), /Ann's cartoon/],
  ])('refuses %s', async (_name, arrange, error) => {
    arrange()

    const result = await generateResultsPosterAction(request)

    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(error) })
    expect(mockGenerate).not.toHaveBeenCalled()
    expect(posters()).toEqual([])
  })

  it('keeps the old posters when the drawing fails', async () => {
    for (let n = 1; n <= 4; n++) files.set(oldPoster(n), new Blob(['old']))
    mockGenerate.mockResolvedValue({ ok: false, error: 'Nope.' })

    expect(await generateResultsPosterAction(request)).toEqual({ ok: false, error: 'Nope.' })
    expect(posters()).toHaveLength(4)
  })

  it('keeps only the newest four posters', async () => {
    for (let n = 1; n <= 4; n++) files.set(oldPoster(n), new Blob(['old']))

    const result = await generateResultsPosterAction(request)

    expect(posters().sort()).toEqual([oldPoster(2), oldPoster(3), oldPoster(4), result.path].sort())
  })

  it('changes a poster, sending it ahead of the cartoons', async () => {
    const path = oldPoster(1, currentFingerprint())
    files.set(path, new Blob(['poster']))

    const result = await generateResultsPosterAction({
      ...request,
      edit: { path, change: 'bigger title' },
    })

    expect(result.ok).toBe(true)
    expect(attached()).toEqual(['poster', 'bob', 'ann'])
    expect(sent().prompt).toContain('bigger title')
    expect(posters()).toHaveLength(2)
  })

  it('will not change a poster showing old results, or one that has gone', async () => {
    files.set(oldPoster(1), new Blob(['poster']))
    const stale = await generateResultsPosterAction({
      ...request,
      edit: { path: oldPoster(1), change: 'x' },
    })
    expect(stale.error).toMatch(/results have changed/i)

    const gone = await generateResultsPosterAction({
      ...request,
      edit: { path: oldPoster(2, currentFingerprint()), change: 'x' },
    })
    expect(gone.error).toMatch(/no longer available/i)
    expect(mockGenerate).not.toHaveBeenCalled()
  })
})
