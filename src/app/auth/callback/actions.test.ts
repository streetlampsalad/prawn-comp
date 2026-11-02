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

describe('completeHostAuthAction server action (#77, #78)', () => {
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

  it('redirects to /login?error=invalid_link when code exchange fails (expired or already used)', async () => {
    mockExchangeCodeForSession.mockResolvedValueOnce({
      error: new Error('Invalid grant: code already used'),
    })

    const formData = new FormData()
    formData.set('code', 'expired-code')

    await expect(completeHostAuthAction(formData)).rejects.toThrow(
      'NEXT_REDIRECT:/login?error=invalid_link'
    )

    expect(mockGetUser).not.toHaveBeenCalled()
  })

  it('redirects to /login?error=invalid_link when verifyOtp fails', async () => {
    mockVerifyOtp.mockResolvedValueOnce({
      error: new Error('Token has expired or is invalid'),
    })

    const formData = new FormData()
    formData.set('token_hash', 'expired-hash')
    formData.set('type', 'magiclink')

    await expect(completeHostAuthAction(formData)).rejects.toThrow(
      'NEXT_REDIRECT:/login?error=invalid_link'
    )

    expect(mockGetUser).not.toHaveBeenCalled()
  })

  it('signs out and redirects to /login?error=unauthorized when authenticated user is not a Host', async () => {
    mockExchangeCodeForSession.mockResolvedValueOnce({ error: null })
    mockGetUser.mockResolvedValueOnce({
      data: { user: { email: 'intruder@example.com' } },
    })

    const formData = new FormData()
    formData.set('code', 'valid-code-wrong-user')

    await expect(completeHostAuthAction(formData)).rejects.toThrow(
      'NEXT_REDIRECT:/login?error=unauthorized'
    )

    expect(mockSignOut).toHaveBeenCalledTimes(1)
  })

  it('signs out and redirects to /login?error=unauthorized when getUser returns null user', async () => {
    mockExchangeCodeForSession.mockResolvedValueOnce({ error: null })
    mockGetUser.mockResolvedValueOnce({
      data: { user: null },
    })

    const formData = new FormData()
    formData.set('code', 'valid-code-no-user')

    await expect(completeHostAuthAction(formData)).rejects.toThrow(
      'NEXT_REDIRECT:/login?error=unauthorized'
    )

    expect(mockSignOut).toHaveBeenCalledTimes(1)
  })

  it('redirects to /login?error=invalid_link when formData has no code or token_hash', async () => {
    const formData = new FormData()

    await expect(completeHostAuthAction(formData)).rejects.toThrow(
      'NEXT_REDIRECT:/login?error=invalid_link'
    )

    expect(mockExchangeCodeForSession).not.toHaveBeenCalled()
    expect(mockVerifyOtp).not.toHaveBeenCalled()
  })

  it('rejects unsupported OTP type values before calling Supabase verifyOtp', async () => {
    const formData = new FormData()
    formData.set('token_hash', 'some-hash')
    formData.set('type', 'unsupported_bogus_type')

    await expect(completeHostAuthAction(formData)).rejects.toThrow(
      'NEXT_REDIRECT:/login?error=invalid_link'
    )

    expect(mockVerifyOtp).not.toHaveBeenCalled()
  })

  it('blocks external or protocol-relative next URLs and falls back to /host', async () => {
    mockExchangeCodeForSession.mockResolvedValueOnce({ error: null })
    mockGetUser.mockResolvedValueOnce({
      data: { user: { email: 'jack.bares@bunnings.com.au' } },
    })

    const formData = new FormData()
    formData.set('code', 'pkce-code-123')
    formData.set('next', '//evil.example.com/phish')

    await expect(completeHostAuthAction(formData)).rejects.toThrow(
      'NEXT_REDIRECT:/host'
    )
  })
})
