import { beforeEach, describe, expect, it, vi } from 'vitest'
import { completeHostAuthAction } from '@/app/auth/callback/actions'

const mockExchangeCodeForSession = vi.fn()
const mockVerifyOtp = vi.fn()
const mockGetUser = vi.fn()
const mockSignOut = vi.fn()
const mockRedirect = vi.fn((destination: string) => {
  throw new Error(`NEXT_REDIRECT:${destination}`)
})

vi.mock('next/navigation', () => ({
  redirect: (destination: string) => mockRedirect(destination),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: {
      exchangeCodeForSession: mockExchangeCodeForSession,
      verifyOtp: mockVerifyOtp,
      getUser: mockGetUser,
      signOut: mockSignOut,
    },
  })),
}))

describe('completeHostAuthAction server action (#77)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.HOST_EMAIL = 'jackbares@gmail.com,jack.bares@bunnings.com.au'
  })

  it('exchanges PKCE code and redirects an allowed Host to /host', async () => {
    mockExchangeCodeForSession.mockResolvedValueOnce({ error: null })
    mockGetUser.mockResolvedValueOnce({
      data: { user: { email: 'jack.bares@bunnings.com.au' } },
    })

    const formData = new FormData()
    formData.set('code', 'pkce-code-123')
    formData.set('next', '/host')

    await expect(completeHostAuthAction(formData)).rejects.toThrow(
      'NEXT_REDIRECT:/host'
    )

    expect(mockExchangeCodeForSession).toHaveBeenCalledWith('pkce-code-123')
    expect(mockVerifyOtp).not.toHaveBeenCalled()
    expect(mockSignOut).not.toHaveBeenCalled()
  })

  it('verifies OTP token_hash + type when code is absent and redirects to safe next URL', async () => {
    mockVerifyOtp.mockResolvedValueOnce({ error: null })
    mockGetUser.mockResolvedValueOnce({
      data: { user: { email: 'jackbares@gmail.com' } },
    })

    const formData = new FormData()
    formData.set('token_hash', 'token-hash-abc')
    formData.set('type', 'magiclink')
    formData.set('next', '/reveal/comp-2026')

    await expect(completeHostAuthAction(formData)).rejects.toThrow(
      'NEXT_REDIRECT:/reveal/comp-2026'
    )

    expect(mockVerifyOtp).toHaveBeenCalledWith({
      token_hash: 'token-hash-abc',
      type: 'magiclink',
    })
    expect(mockExchangeCodeForSession).not.toHaveBeenCalled()
  })
})
