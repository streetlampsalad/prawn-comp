import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recordPeelerPortraitAction } from '@/app/host/actions/peelers'

const mockMaybeSingle = vi.fn()
const mockUpdate = vi.fn()
const mockUpdateEq = vi.fn()
const mockRemove = vi.fn()

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))

vi.mock('@/lib/gemini/adapter', () => ({
  hasGeminiApiKey: () => false,
  generatePeelerCartoonPortraitJob: vi.fn(),
}))

vi.mock('@/app/host/actions/_shared', () => ({
  requireHostClient: vi.fn(async () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: mockMaybeSingle }) }),
      update: (values: unknown) => {
        mockUpdate(values)
        return { eq: mockUpdateEq }
      },
    }),
    storage: { from: () => ({ remove: mockRemove }) },
  })),
}))

function existing(portraitPath: string | null) {
  mockMaybeSingle.mockResolvedValueOnce({
    data: { id: 'peeler-1', portrait_path: portraitPath },
  })
}

describe('recordPeelerPortraitAction', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUpdateEq.mockResolvedValue({ error: null })
  })

  it('records a path derived on the server', async () => {
    existing(null)

    const result = await recordPeelerPortraitAction({ peelerId: 'peeler-1' })

    expect(result).toEqual({ ok: true })
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ portrait_path: 'peeler-1/portrait.jpg' })
    )
    expect(mockRemove).not.toHaveBeenCalled()
  })

  it('removes an old Portrait stored at a different path', async () => {
    existing('peeler-1/portrait.png')

    await recordPeelerPortraitAction({ peelerId: 'peeler-1' })

    expect(mockRemove).toHaveBeenCalledWith(['peeler-1/portrait.png'])
  })

  it('returns an error for an unknown Peeler', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: null })

    const result = await recordPeelerPortraitAction({ peelerId: 'nobody' })

    expect(result).toEqual({ ok: false, error: 'Peeler not found.' })
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('keeps the old photo if the row update fails', async () => {
    existing('peeler-1/portrait.png')
    mockUpdateEq.mockResolvedValueOnce({ error: { message: 'update failed' } })

    const result = await recordPeelerPortraitAction({ peelerId: 'peeler-1' })

    expect(result).toEqual({ ok: false, error: 'update failed' })
    expect(mockRemove).not.toHaveBeenCalled()
  })
})
