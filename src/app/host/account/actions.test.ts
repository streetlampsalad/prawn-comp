import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setHostPassword } from '@/app/host/account/actions'

const mockGetUser = vi.fn()
const mockUpdateUser = vi.fn()

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: {
      getUser: mockGetUser,
      updateUser: mockUpdateUser,
    },
  })),
}))

const idle = { status: 'idle' as const }

function form(password: string, confirmPassword: string) {
  const formData = new FormData()
  formData.set('password', password)
  formData.set('confirmPassword', confirmPassword)
  return formData
}

describe('setHostPassword server action (#82)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.HOST_EMAIL = 'jackbares@gmail.com,jack.bares@bunnings.com.au'
  })

  it('errors when nobody is signed in', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } })

    const result = await setHostPassword(idle, form('long-enough-1', 'long-enough-1'))

    expect(result.status).toBe('error')
    expect(result.message).toMatch(/sign in/i)
    expect(mockUpdateUser).not.toHaveBeenCalled()
  })

  it('errors when the signed-in user is not a host', async () => {
    mockGetUser.mockResolvedValueOnce({
      data: { user: { email: 'stranger@example.com' } },
    })

    const result = await setHostPassword(idle, form('long-enough-1', 'long-enough-1'))

    expect(result.status).toBe('error')
    expect(result.message).toMatch(/access denied/i)
    expect(mockUpdateUser).not.toHaveBeenCalled()
  })

  it('rejects a password shorter than 8 characters', async () => {
    mockGetUser.mockResolvedValueOnce({
      data: { user: { email: 'jackbares@gmail.com' } },
    })

    const result = await setHostPassword(idle, form('short7!', 'short7!'))

    expect(result.status).toBe('error')
    expect(result.message).toMatch(/at least 8/i)
    expect(mockUpdateUser).not.toHaveBeenCalled()
  })

  it('rejects mismatched passwords', async () => {
    mockGetUser.mockResolvedValueOnce({
      data: { user: { email: 'jackbares@gmail.com' } },
    })

    const result = await setHostPassword(idle, form('long-enough-1', 'long-enough-2'))

    expect(result.status).toBe('error')
    expect(result.message).toMatch(/do not match|don't match/i)
    expect(mockUpdateUser).not.toHaveBeenCalled()
  })

  it('passes a Supabase error message through', async () => {
    mockGetUser.mockResolvedValueOnce({
      data: { user: { email: 'jackbares@gmail.com' } },
    })
    mockUpdateUser.mockResolvedValueOnce({
      error: { message: 'Password is too weak' },
    })

    const result = await setHostPassword(idle, form('long-enough-1', 'long-enough-1'))

    expect(result).toEqual({ status: 'error', message: 'Password is too weak' })
  })

  it('saves a valid password for a host', async () => {
    mockGetUser.mockResolvedValueOnce({
      data: { user: { email: 'jack.bares@bunnings.com.au' } },
    })
    mockUpdateUser.mockResolvedValueOnce({ error: null })

    const result = await setHostPassword(idle, form('long-enough-1', 'long-enough-1'))

    expect(mockUpdateUser).toHaveBeenCalledWith({ password: 'long-enough-1' })
    expect(result.status).toBe('saved')
    expect(result.message).toMatch(/\/login/)
  })
})
