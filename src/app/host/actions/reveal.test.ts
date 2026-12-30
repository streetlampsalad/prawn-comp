import { beforeEach, describe, expect, it, vi } from 'vitest'
import { revalidatePath } from 'next/cache'
import {
  generateChampionSongAction,
  removeChampionSongAction,
  saveUploadedChampionSongAction,
} from '@/app/host/actions/reveal'

const mockFrom = vi.fn()
const mockGenerate = vi.fn()
const mockHasKey = vi.fn()
const mockList = vi.fn()
const mockRemoveFiles = vi.fn()

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/server', () => ({ after: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }))
vi.mock('@/lib/gemini/adapter', () => ({
  generateChampionSongJob: mockGenerate,
  hasGeminiApiKey: mockHasKey,
}))
vi.mock('@/app/host/actions/_shared', () => ({
  requireHostClient: vi.fn(async () => ({
    from: mockFrom,
    storage: { from: () => ({ list: mockList, remove: mockRemoveFiles }) },
  })),
}))

const PATH = 'comp-1/song/upload-1.mp3'

/** A query that records its update and resolves to `result`. */
function query(result: { data?: unknown; error?: { message: string } | null }) {
  const builder = {
    update: vi.fn(() => builder),
    select: vi.fn(() => builder),
    eq: vi.fn(() => builder),
    maybeSingle: vi.fn(() => builder),
    then: (resolve: (value: unknown) => unknown) =>
      Promise.resolve({ data: null, error: null, ...result }).then(resolve),
  }
  mockFrom.mockReturnValue(builder)
  return builder
}

beforeEach(() => {
  vi.clearAllMocks()
  mockHasKey.mockReturnValue(true)
  mockList.mockResolvedValue({ data: [{ name: 'ai-0.mp3' }, { name: 'upload-1.mp3' }] })
})

describe('saveUploadedChampionSongAction (SPEC-v16)', () => {
  it('plays the uploaded file from now on', async () => {
    const reveals = query({ data: [{ id: 'rev-1' }] })

    const result = await saveUploadedChampionSongAction({ competitionId: 'comp-1', path: PATH })

    expect(result).toEqual({ ok: true })
    expect(reveals.update).toHaveBeenCalledWith(
      expect.objectContaining({ song_source: 'upload', song_path: PATH, song_status: 'ready' })
    )
    expect(revalidatePath).toHaveBeenCalledWith('/reveal/comp-1')
  })

  it('deletes the song it replaces', async () => {
    query({ data: [{ id: 'rev-1' }] })

    await saveUploadedChampionSongAction({ competitionId: 'comp-1', path: PATH })

    expect(mockList).toHaveBeenCalledWith('comp-1/song')
    expect(mockRemoveFiles).toHaveBeenCalledWith(['comp-1/song/ai-0.mp3'])
  })

  it('refuses a file outside this Competition without touching the database', async () => {
    const result = await saveUploadedChampionSongAction({
      competitionId: 'comp-1',
      path: 'comp-2/song/upload-1.mp3',
    })

    expect(result.ok).toBe(false)
    expect(mockFrom).not.toHaveBeenCalled()
  })

  it('says so when there is no Reveal to put it on', async () => {
    query({ data: [] })

    const result = await saveUploadedChampionSongAction({ competitionId: 'comp-1', path: PATH })

    expect(result).toEqual({ ok: false, error: 'Create the Reveal first.' })
    expect(revalidatePath).not.toHaveBeenCalled()
  })
})

describe('removeChampionSongAction (SPEC-v16)', () => {
  it('clears the song', async () => {
    const reveals = query({})

    expect(await removeChampionSongAction({ competitionId: 'comp-1' })).toEqual({ ok: true })
    expect(reveals.update).toHaveBeenCalledWith(
      expect.objectContaining({ song_status: 'none', song_source: null, song_path: null })
    )
  })

  it('deletes the song file too', async () => {
    query({})

    await removeChampionSongAction({ competitionId: 'comp-1' })

    expect(mockRemoveFiles).toHaveBeenCalledWith([
      'comp-1/song/ai-0.mp3',
      'comp-1/song/upload-1.mp3',
    ])
  })

  it('passes a database refusal back to the Host', async () => {
    query({ error: { message: 'No.' } })

    expect(await removeChampionSongAction({ competitionId: 'comp-1' })).toEqual({
      ok: false,
      error: 'No.',
    })
    expect(mockRemoveFiles).not.toHaveBeenCalled()
    expect(revalidatePath).not.toHaveBeenCalled()
  })
})

describe('generateChampionSongAction (SPEC-v16)', () => {
  it('refuses without a Gemini key or with far too many words, before any work', async () => {
    mockHasKey.mockReturnValue(false)
    expect((await generateChampionSongAction({ competitionId: 'comp-1' })).ok).toBe(false)

    mockHasKey.mockReturnValue(true)
    const long = await generateChampionSongAction({
      competitionId: 'comp-1',
      lyrics: 'prawn '.repeat(300),
    })
    expect(long.ok).toBe(false)

    expect(mockFrom).not.toHaveBeenCalled()
    expect(mockGenerate).not.toHaveBeenCalled()
  })

  it('needs a Reveal to exist', async () => {
    query({ data: null })

    expect(await generateChampionSongAction({ competitionId: 'comp-1' })).toEqual({
      ok: false,
      error: 'Create the Reveal first.',
    })
    expect(mockGenerate).not.toHaveBeenCalled()
  })
})
