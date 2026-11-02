import { beforeEach, describe, expect, it, vi } from 'vitest'
import { verifyHostOtp } from '@/app/login/actions'

const mockVerifyOtp = vi.fn()
const mockRedirect = vi.fn()

vi.mock('next/navigation', () => ({
  redirect: (path: string) => mockRedirect(path),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: {
      verifyOtp: mockVerifyOtp,
    },
  })),
}))

describe('verifyHostOtp server action', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.HOST_EMAIL = 'jackbares@gmail.com,jack.bares@bunnings.com.au'
  })

  it('rejects submission with missing email', async () => {
    const formData = new FormData()
    formData.set('token', '123456')

    const result = await verifyHostOtp({ status: 'idle' }, formData)
    expect(result).toEqual({
      status: 'error',
      message: 'Please enter your email address.',
    })
  })

  it('rejects unauthorized non-Host email', async () => {
    const formData = new FormData()
    formData.set('email', 'intruder@example.com')
    formData.set('token', '123456')

    const result = await verifyHostOtp({ status: 'idle' }, formData)
    expect(result.status).toBe('error')
    expect(result.message).toContain('Only registered Host emails can sign in')
  })

  it('rejects empty or missing token', async () => {
    const formData = new FormData()
    formData.set('email', 'jack.bares@bunnings.com.au')
    formData.set('token', '   ')

    const result = await verifyHostOtp({ status: 'idle' }, formData)
    expect(result).toEqual({
      status: 'error',
      message: 'Please enter the 6-digit sign-in code.',
      submittedEmail: 'jack.bares@bunnings.com.au',
    })
  })

  it('strips dashes and whitespace from token and calls Supabase verifyOtp', async () => {
    mockVerifyOtp.mockResolvedValueOnce({ error: null })

    const formData = new FormData()
    formData.set('email', 'jack.bares@bunnings.com.au')
    formData.set('token', '123-456')

    await verifyHostOtp({ status: 'idle' }, formData)

    expect(mockVerifyOtp).toHaveBeenCalledWith({
      email: 'jack.bares@bunnings.com.au',
      token: '123456',
      type: 'email',
    })
    expect(mockRedirect).toHaveBeenCalledWith('/host')
  })

  it('returns an error if Supabase verifyOtp fails', async () => {
    mockVerifyOtp.mockResolvedValueOnce({
      error: new Error('Token has expired or is invalid'),
    })

    const formData = new FormData()
    formData.set('email', 'jack.bares@bunnings.com.au')
    formData.set('token', '999999')

    const result = await verifyHostOtp({ status: 'idle' }, formData)
    expect(result).toEqual({
      status: 'error',
      message: 'Token has expired or is invalid',
      submittedEmail: 'jack.bares@bunnings.com.au',
    })
  })
})
