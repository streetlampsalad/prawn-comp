import { beforeEach, describe, expect, it, vi } from 'vitest'
import { revalidatePath } from 'next/cache'
import { swapPrawnPeelersAction } from '@/app/host/actions/judging'

const mockRpc = vi.fn()
const mockFrom = vi.fn()

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/server', () => ({ after: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }))

vi.mock('@/app/host/actions/_shared', () => ({
  generateInviteToken: () => 'token',
  requireHostClient: vi.fn(async () => ({ rpc: mockRpc, from: mockFrom })),
}))

const SWAP = {
  competitionId: 'comp-1',
  prawnA: { prawnId: 'prawn-a', peelerId: 'kendall' },
  prawnB: { prawnId: 'prawn-c', peelerId: 'scott' },
}

describe('swapPrawnPeelersAction', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRpc.mockResolvedValue({ error: null })
  })

  it('swaps through the database function and touches no table itself', async () => {
    const result = await swapPrawnPeelersAction(SWAP)

    expect(result).toEqual({ ok: true })
    expect(mockRpc).toHaveBeenCalledExactlyOnceWith('host_swap_prawn_peelers', {
      p_competition_id: 'comp-1',
      p_prawn_a: 'prawn-a',
      p_peeler_a: 'kendall',
      p_prawn_b: 'prawn-c',
      p_peeler_b: 'scott',
    })
    // Scores, comments and verdicts are never written, so nothing is re-judged.
    expect(mockFrom).not.toHaveBeenCalled()
    expect(revalidatePath).toHaveBeenCalledWith('/host/competitions/comp-1', 'layout')
    expect(revalidatePath).toHaveBeenCalledWith('/reveal/comp-1')
  })

  it('refuses a missing id without calling the database', async () => {
    const result = await swapPrawnPeelersAction({
      ...SWAP,
      prawnB: { prawnId: ' ', peelerId: 'scott' },
    })

    expect(result).toEqual({ ok: false, error: 'Choose the two Prawns to swap.' })
    expect(mockRpc).not.toHaveBeenCalled()
  })

  it('refuses to swap a Prawn with itself', async () => {
    const result = await swapPrawnPeelersAction({ ...SWAP, prawnB: SWAP.prawnA })

    expect(result).toEqual({ ok: false, error: 'Choose the two Prawns to swap.' })
    expect(mockRpc).not.toHaveBeenCalled()
  })

  it('passes a database refusal back to the Host', async () => {
    mockRpc.mockResolvedValue({
      error: { message: 'Peelers can only be swapped when the Competition is Closed.' },
    })

    const result = await swapPrawnPeelersAction(SWAP)

    expect(result).toEqual({
      ok: false,
      error: 'Peelers can only be swapped when the Competition is Closed.',
    })
    expect(revalidatePath).not.toHaveBeenCalled()
  })
})
