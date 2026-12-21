import { afterEach, describe, expect, it, vi } from 'vitest'
import { isHostEmail, normalizeEmail, parseHostEmails } from '@/lib/auth/host'
import { resolveHostRouteDecision } from '@/proxy'

describe('Host email allowlist verification', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('normalizes whitespace and case', () => {
    expect(normalizeEmail('  JackBares@Gmail.com ')).toBe('jackbares@gmail.com')
  })

  it('parses multiple configured host emails from comma, semicolon, and whitespace lists', () => {
    expect(parseHostEmails('jackbares@gmail.com')).toEqual(['jackbares@gmail.com'])
    expect(
      parseHostEmails('jackbares@gmail.com, jack.bares@bunnings.com.au')
    ).toEqual(['jackbares@gmail.com', 'jack.bares@bunnings.com.au'])
    expect(
      parseHostEmails('  JackBares@gmail.com ; JACK.BARES@bunnings.com.au  ')
    ).toEqual(['jackbares@gmail.com', 'jack.bares@bunnings.com.au'])
    expect(parseHostEmails('')).toEqual([])
    // With no argument it reads the environment, so pin that: CI sets HOST_EMAIL for the build.
    vi.stubEnv('HOST_EMAILS', undefined)
    vi.stubEnv('HOST_EMAIL', undefined)
    expect(parseHostEmails(undefined)).toEqual([])
    vi.stubEnv('HOST_EMAIL', 'Env@Example.com')
    expect(parseHostEmails(undefined)).toEqual(['env@example.com'])
  })

  it('accepts only the configured Host email regardless of case', () => {
    expect(isHostEmail('jackbares@gmail.com', 'jackbares@gmail.com')).toBe(true)
    expect(isHostEmail('JackBares@gmail.com', 'jackbares@gmail.com')).toBe(true)
    expect(isHostEmail('other@example.com', 'jackbares@gmail.com')).toBe(false)
    expect(isHostEmail('', 'jackbares@gmail.com')).toBe(false)
    expect(isHostEmail('jackbares@gmail.com', '')).toBe(false)
  })

  it('accepts any valid email when multiple host emails are configured', () => {
    const multiple = 'jackbares@gmail.com, jack.bares@bunnings.com.au'
    expect(isHostEmail('jackbares@gmail.com', multiple)).toBe(true)
    expect(isHostEmail('jack.bares@bunnings.com.au', multiple)).toBe(true)
    expect(isHostEmail('Jack.Bares@Bunnings.com.au', multiple)).toBe(true)
    expect(isHostEmail('other@example.com', multiple)).toBe(false)
  })
})

describe('Host route protection decisions', () => {
  const configuredHostEmail = 'jackbares@gmail.com, jack.bares@bunnings.com.au'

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

  it('allows any configured authenticated Host into /host', () => {
    expect(
      resolveHostRouteDecision({
        pathname: '/host',
        userEmail: 'jackbares@gmail.com',
        configuredHostEmail,
      })
    ).toEqual({ action: 'allow' })

    expect(
      resolveHostRouteDecision({
        pathname: '/host',
        userEmail: 'jack.bares@bunnings.com.au',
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
        userEmail: 'jack.bares@bunnings.com.au',
        configuredHostEmail,
      })
    ).toEqual({ action: 'allow' })
  })

  it('redirects an authenticated Host from /login to /host', () => {
    expect(
      resolveHostRouteDecision({
        pathname: '/login',
        userEmail: 'jack.bares@bunnings.com.au',
        configuredHostEmail,
      })
    ).toEqual({ action: 'redirect', destination: '/host' })
  })
})
