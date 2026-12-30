import { beforeEach, describe, expect, it, vi } from 'vitest'
import { generateChampionSongJob } from './adapter'

const mockCreate = vi.fn()
const mockList = vi.fn()
const mockRemove = vi.fn()
const mockUpload = vi.fn()

vi.mock('server-only', () => ({}))
vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    interactions = { create: mockCreate, get: vi.fn() }
  },
}))

let row: Record<string, unknown>

/** The one Reveal row, whose updates apply only when every filter still matches. */
const supabase = {
  from: () => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { ...row } }) }) }),
    update: (values: Record<string, unknown>) => {
      const filters: [string, unknown][] = []
      const run = () => {
        const matches = filters.every(([column, value]) => row[column] === value)
        if (matches) Object.assign(row, values)
        return { data: matches ? [{ id: row.id }] : [], error: null }
      }
      const builder = {
        eq: (column: string, value: unknown) => (filters.push([column, value]), builder),
        select: () => builder,
        then: (resolve: (result: unknown) => unknown) => Promise.resolve(run()).then(resolve),
      }
      return builder
    },
  }),
  storage: { from: () => ({ upload: mockUpload, list: mockList, remove: mockRemove }) },
}

const plan = {
  segments: [{ kind: 'finale', winner: { peelerId: 'peeler-1', peelerName: 'Dave' } }],
}

const makeSong = () =>
  generateChampionSongJob({
    supabase: supabase as never,
    revealId: 'rev-1',
    competitionId: 'comp-1',
    plan: plan as never,
  })

const song = { status: 'completed', output_audio: { data: Buffer.from('mp3').toString('base64') } }
const upload = { song_status: 'ready', song_source: 'upload', song_path: 'comp-1/song/upload-1.mp3' }

describe('generateChampionSongJob (SPEC-v16)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('GEMINI_API_KEY', 'test-key')
    row = { id: 'rev-1', song_status: 'none', song_path: null }
    mockCreate.mockResolvedValue(song)
    mockUpload.mockResolvedValue({ error: null })
    mockList.mockResolvedValue({ data: [{ name: 'ai-0.mp3' }] })
  })

  it('saves the song and deletes the one before it', async () => {
    expect(await makeSong()).toEqual({ ok: true })

    expect(row).toMatchObject({ song_status: 'ready', song_source: 'ai' })
    expect(mockRemove).toHaveBeenCalledWith(['comp-1/song/ai-0.mp3'])
  })

  it('leaves a file uploaded in the meantime, and throws its own away', async () => {
    mockCreate.mockImplementation(async () => (Object.assign(row, upload), song))

    expect((await makeSong()).ok).toBe(false)

    expect(row).toMatchObject(upload)
    expect(mockList).not.toHaveBeenCalled()
    expect(mockRemove).toHaveBeenCalledWith([mockUpload.mock.calls[0][0]])
  })

  it('gives way to a song asked for more recently, even with the same words', async () => {
    mockCreate.mockImplementation(async () => (Object.assign(row, { song_run_id: 'newer' }), song))

    await makeSong()

    expect(row).toMatchObject({ song_status: 'generating', song_path: null })
  })

  it('does not fail a newer request when an older one fails', async () => {
    mockCreate.mockImplementation(async () => {
      Object.assign(row, { song_run_id: 'newer' })
      throw Object.assign(new Error('Bad request'), { status: 400 })
    })

    await makeSong()

    expect(row).toMatchObject({ song_status: 'generating' })
  })

  it('asks for other words when Lyria ends the request by blocking them', async () => {
    mockCreate.mockResolvedValue({
      status: 'failed',
      errors: [{ code: 400, message: 'Prompt blocked by safety filters.' }],
    })

    await makeSong()

    expect(row).toMatchObject({ song_status: 'failed' })
    expect(row.song_error).toContain('Change the words')
  })

  it('does not mark an uploaded file as failed', async () => {
    mockCreate.mockImplementation(async () => {
      Object.assign(row, upload)
      throw Object.assign(new Error('Bad request'), { status: 400 })
    })

    await makeSong()

    expect(row).toMatchObject(upload)
  })
})
