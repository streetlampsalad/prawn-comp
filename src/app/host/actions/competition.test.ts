import { beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteCompetitionAction } from '@/app/host/actions/competition'
import { generatePosterStoragePath } from '@/lib/competition/poster'
import {
  generateChampionSongStoragePath,
  generateRevealCartoonSnapshotPath,
  generateRevealClipStoragePath,
  generateRevealOpeningClipStoragePath,
  generateRevealTtsStoragePath,
} from '@/lib/competition/reveal'

/** What a hosted server might return at most, below what the action asks for. */
const SERVER_PAGE_CAP = 100

const files = new Set<string>()
const deletedCompetitions: string[] = []
let listFails = false
let removeFails = false

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({ redirect: vi.fn() }))
vi.mock('@/app/host/actions/_shared', () => ({ requireHostClient: async () => client }))

// Like Supabase Storage: a list shows one folder's direct children a page at a time,
// and gives a subfolder no id.
const bucket = {
  list: async (folder: string, options?: { limit?: number; offset?: number }) => {
    if (listFails) return { data: null, error: { message: 'list failed' } }
    const entries = new Map<string, { name: string; id: string | null }>()
    for (const path of files) {
      if (!path.startsWith(`${folder}/`)) continue
      const [name, ...rest] = path.slice(folder.length + 1).split('/')
      entries.set(name, { name, id: rest.length > 0 ? null : path })
    }
    const sorted = [...entries.values()].sort((a, b) => a.name.localeCompare(b.name))
    const offset = options?.offset ?? 0
    const limit = Math.min(options?.limit ?? 100, SERVER_PAGE_CAP)
    return { data: sorted.slice(offset, offset + limit), error: null }
  },
  remove: async (paths: string[]) => {
    if (removeFails || paths.length > 1000) return { error: { message: 'remove failed' } }
    for (const path of paths) files.delete(path)
    return { error: null }
  },
}

/** Every query finds nothing; only a delete of a Competition is recorded. */
function query() {
  const result = { data: null, error: null }
  const builder = {
    select: () => builder,
    single: async () => result,
    eq: (_column: string, value: string) => {
      if (builder.deleting) deletedCompetitions.push(value)
      return builder
    },
    delete: () => {
      builder.deleting = true
      return builder
    },
    deleting: false,
    then: (resolve: (value: typeof result) => unknown) => resolve(result),
  }
  return builder
}

const client = {
  from: () => query(),
  storage: {
    from: (name: string) =>
      name === 'reveal-media'
        ? bucket
        : { list: async () => ({ data: [], error: null }), remove: async () => ({ error: null }) },
  },
}

/** One file of every kind a Competition keeps in reveal-media. */
function revealMediaOf(competitionId: string): string[] {
  return [
    generateRevealTtsStoragePath({ competitionId, beatKey: 'place-1/unmask', sourceFingerprint: 'a' }),
    generateRevealClipStoragePath({ competitionId, place: 1, sourceFingerprint: 'a' }),
    generateRevealOpeningClipStoragePath({ competitionId, sourceFingerprint: 'a' }),
    generateRevealCartoonSnapshotPath({ competitionId, peelerId: 'p1' }),
    generateChampionSongStoragePath({ competitionId, name: 'ai-1', extension: 'mp3' }),
    generateChampionSongStoragePath({ competitionId, name: 'upload-2', extension: 'm4a' }),
    generatePosterStoragePath({ competitionId, createdAt: 1, fingerprint: 'a' }),
    `${competitionId}/some/deeper/folder.bin`,
  ]
}

function deleteCompetition(competitionId: string) {
  const formData = new FormData()
  formData.set('competition_id', competitionId)
  return deleteCompetitionAction(formData)
}

// 'c10' starts with the deleted Competition's id, so a prefix match would take it too.
const otherFiles = [...revealMediaOf('c2'), ...revealMediaOf('c10')]

beforeEach(() => {
  files.clear()
  for (const path of [...revealMediaOf('c1'), ...otherFiles]) files.add(path)
  deletedCompetitions.length = 0
  listFails = false
  removeFails = false
})

describe('deleteCompetitionAction', () => {
  it('removes every kind of reveal-media file, and only that Competition’s', async () => {
    await deleteCompetition('c1')

    expect([...files].sort()).toEqual([...otherFiles].sort())
    expect(deletedCompetitions).toEqual(['c1'])
  })

  it('removes more files than fit in one list page or one remove', async () => {
    for (let i = 0; i < 1200; i++) files.add(`c1/tts/line-${i}.wav`)
    for (let i = 0; i < 150; i++) files.add(`c1/folder-${i}/file.bin`)

    await deleteCompetition('c1')

    expect([...files].sort()).toEqual([...otherFiles].sort())
  })

  it.each([
    ['listed', () => (listFails = true)],
    ['removed', () => (removeFails = true)],
  ])('keeps the Competition when its files cannot be %s', async (_case, breakStorage) => {
    breakStorage()

    const result = await deleteCompetition('c1')

    expect(result).toEqual({ ok: false, error: expect.any(String) })
    expect(deletedCompetitions).toEqual([])
  })
})
