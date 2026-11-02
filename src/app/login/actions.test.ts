import { beforeEach, describe, expect, it, vi } from 'vitest'
import { signInWithPassword } from '@/app/login/actions'

const mockSignInWithPassword = vi.fn()
const mockGetUser = vi.fn()
const mockSignOut = vi.fn()
const mockRedirect = vi.fn((destination: string) => {
  throw new Error(`NEXT_REDIRECT:${destination}`)
})

vi.mock('next/navigation', () => ({
  redirect: (destination: string) => mockRedirect(destination),
}))

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => new Headers()),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: {
      signInWithPassword: mockSignInWithPassword,
      getUser: mockGetUser,
      signOut: mockSignOut,
    },
  })),
}))

const idle = { status: 'idle' as const }

function form(fields: Record<string, string>) {
  const formData = new FormData()
  for (const [key, value] of Object.entries(fields)) formData.set(key, value)
  return formData
}

describe('signInWithPassword server action (#81)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.HOST_EMAIL = 'jackbares@gmail.com,jack.bares@bunnings.com.au'
  })

  it('signs in an allowed Host with the normalized email and redirects to /host', async () => {
    mockSignInWithPassword.mockResolvedValueOnce({ error: null })
    mockGetUser.mockResolvedValueOnce({
      data: { user: { email: 'jackbares@gmail.com' } },
    })

    await expect(
      signInWithPassword(
        idle,
        form({ email: '  JackBares@Gmail.com ', password: 'correct-horse' })
      )
    ).rejects.toThrow('NEXT_REDIRECT:/host')

    expect(mockSignInWithPassword).toHaveBeenCalledWith({
      email: 'jackbares@gmail.com',
      password: 'correct-horse',
    })
    expect(mockSignOut).not.toHaveBeenCalled()
  })

  it('rejects a non-host email without calling Supabase', async () => {
    const result = await signInWithPassword(
      idle,
      form({ email: 'stranger@example.com', password: 'whatever1' })
    )

    expect(result.status).toBe('error')
    expect(result.message).toMatch(/access denied/i)
    expect(result.submittedEmail).toBe('stranger@example.com')
    expect(mockSignInWithPassword).not.toHaveBeenCalled()
  })

  it('asks for an email when it is empty', async () => {
    const result = await signInWithPassword(idle, form({ email: '', password: 'x' }))

    expect(result.status).toBe('error')
    expect(result.message).toMatch(/email/i)
    expect(mockSignInWithPassword).not.toHaveBeenCalled()
  })

  it('rejects an empty password without calling Supabase', async () => {
    const result = await signInWithPassword(
      idle,
      form({ email: 'jackbares@gmail.com', password: '' })
    )

    expect(result.status).toBe('error')
    expect(result.message).toMatch(/password/i)
    expect(result.submittedEmail).toBe('jackbares@gmail.com')
    expect(mockSignInWithPassword).not.toHaveBeenCalled()
  })

  it('returns a generic message when Supabase rejects the credentials', async () => {
    mockSignInWithPassword.mockResolvedValueOnce({
      error: { message: 'Invalid login credentials' },
    })

    const result = await signInWithPassword(
      idle,
      form({ email: 'jackbares@gmail.com', password: 'wrong-password' })
    )

    expect(result).toEqual({
      status: 'error',
      message: 'Incorrect email or password.',
      submittedEmail: 'jackbares@gmail.com',
    })
    expect(mockRedirect).not.toHaveBeenCalled()
  })

  it('signs out and denies access if the signed-in user fails the host check', async () => {
    mockSignInWithPassword.mockResolvedValueOnce({ error: null })
    mockGetUser.mockResolvedValueOnce({
      data: { user: { email: 'someone-else@example.com' } },
    })

    const result = await signInWithPassword(
      idle,
      form({ email: 'jackbares@gmail.com', password: 'correct-horse' })
    )

    expect(mockSignOut).toHaveBeenCalledTimes(1)
    expect(result.status).toBe('error')
    expect(result.message).toMatch(/access denied/i)
    expect(mockRedirect).not.toHaveBeenCalled()
  })
})
