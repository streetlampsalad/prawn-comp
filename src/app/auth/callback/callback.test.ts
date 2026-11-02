import { describe, expect, it } from 'vitest'
import { resolveCallbackPageParams } from '@/app/auth/callback/page'

describe('Auth callback GET page parameter resolution (#76)', () => {
  it('redirects to /login?error=invalid_link when neither code nor token_hash is provided', () => {
    expect(resolveCallbackPageParams({})).toEqual({
      valid: false,
      redirectDestination: '/login?error=invalid_link',
    })

    expect(resolveCallbackPageParams({ code: '   ' })).toEqual({
      valid: false,
      redirectDestination: '/login?error=invalid_link',
    })

    expect(resolveCallbackPageParams({ token_hash: 'abc' })).toEqual({
      valid: false,
      redirectDestination: '/login?error=invalid_link',
    })

    expect(
      resolveCallbackPageParams({
        token_hash: 'abc',
        type: 'unsupported_bogus_type',
      })
    ).toEqual({
      valid: false,
      redirectDestination: '/login?error=invalid_link',
    })
  })

  it('accepts a valid PKCE code and defaults next to /host', () => {
    expect(
      resolveCallbackPageParams({
        code: 'pkce-code-123',
      })
    ).toEqual({
      valid: true,
      code: 'pkce-code-123',
      token_hash: '',
      type: '',
      next: '/host',
    })
  })

  it('accepts a valid token_hash and type pair', () => {
    expect(
      resolveCallbackPageParams({
        token_hash: 'hash-456',
        type: 'magiclink',
        next: '/reveal/comp-1',
      })
    ).toEqual({
      valid: true,
      code: '',
      token_hash: 'hash-456',
      type: 'magiclink',
      next: '/reveal/comp-1',
    })
  })

  it('sanitizes unsafe next destinations to /host', () => {
    expect(
      resolveCallbackPageParams({
        code: 'pkce-code-123',
        next: 'https://malicious.example.com',
      })
    ).toEqual({
      valid: true,
      code: 'pkce-code-123',
      token_hash: '',
      type: '',
      next: '/host',
    })

    expect(
      resolveCallbackPageParams({
        code: 'pkce-code-123',
        next: '//malicious.example.com',
      })
    ).toEqual({
      valid: true,
      code: 'pkce-code-123',
      token_hash: '',
      type: '',
      next: '/host',
    })
  })
})
