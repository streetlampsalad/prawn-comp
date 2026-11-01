import { describe, expect, it } from 'vitest'
import { isHostEmail, normalizeEmail } from '@/lib/auth/host'
import { resolveHostRouteDecision } from '@/proxy'

describe('Host email allowlist verification', () => {
  it('normalizes whitespace and case', () => {
    expect(normalizeEmail('  JackBares@Gmail.com ')).toBe('jackbares@gmail.com')
  })

  it('accepts only the configured Host email regardless of case', () => {
    expect(isHostEmail('jackbares@gmail.com', 'jackbares@gmail.com')).toBe(true)
    expect(isHostEmail('JackBares@gmail.com', 'jackbares@gmail.com')).toBe(true)
    expect(isHostEmail('other@example.com', 'jackbares@gmail.com')).toBe(false)
    expect(isHostEmail('', 'jackbares@gmail.com')).toBe(false)
    expect(isHostEmail('jackbares@gmail.com', '')).toBe(false)
  })
})

describe('Host route protection decisions', () => {
  const configuredHostEmail = 'jackbares@gmail.com'

  it('redirects unauthenticated visitors away from /host to /login', () => {
    expect(
      resolveHostRouteDecision({
        pathname: '/host',
        userEmail: null,
        configuredHostEmail,
      })
    ).toEqual({ action: 'redirect', destination: '/login' })
  })

  it('redirects authenticated non-Host users away from /host with unauthorized error', () => {
    expect(
      resolveHostRouteDecision({
        pathname: '/host',
        userEmail: 'intruder@example.com',
        configuredHostEmail,
      })
    ).toEqual({ action: 'redirect', destination: '/login?error=unauthorized' })
  })

  it('allows the authenticated Host into /host', () => {
    expect(
      resolveHostRouteDecision({
        pathname: '/host',
        userEmail: 'jackbares@gmail.com',
        configuredHostEmail,
      })
    ).toEqual({ action: 'allow' })
  })

  it('protects /reveal routes with Host authentication', () => {
    expect(
      resolveHostRouteDecision({
        pathname: '/reveal/comp-2026',
        userEmail: null,
        configuredHostEmail,
      })
    ).toEqual({ action: 'redirect', destination: '/login' })

    expect(
      resolveHostRouteDecision({
        pathname: '/reveal/comp-2026',
        userEmail: 'intruder@example.com',
        configuredHostEmail,
      })
    ).toEqual({ action: 'redirect', destination: '/login?error=unauthorized' })

    expect(
      resolveHostRouteDecision({
        pathname: '/reveal/comp-2026',
        userEmail: 'jackbares@gmail.com',
        configuredHostEmail,
      })
    ).toEqual({ action: 'allow' })
  })

  it('redirects the authenticated Host from /login to /host', () => {
    expect(
      resolveHostRouteDecision({
        pathname: '/login',
        userEmail: 'jackbares@gmail.com',
        configuredHostEmail,
      })
    ).toEqual({ action: 'redirect', destination: '/host' })
  })
})
