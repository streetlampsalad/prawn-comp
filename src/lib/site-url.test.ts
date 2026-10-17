import { describe, expect, it } from 'vitest'
import { resolveSiteOrigin } from './site-url'

describe('resolveSiteOrigin', () => {
  it('prefers valid request origin header', () => {
    expect(
      resolveSiteOrigin({
        headerOrigin: 'https://prawn-comp.vercel.app/',
        envSiteUrl: 'http://localhost:3000',
      })
    ).toBe('https://prawn-comp.vercel.app')
  })

  it('falls back to forwarded host and proto headers', () => {
    expect(
      resolveSiteOrigin({
        headerOrigin: null,
        headerHost: 'prawn-comp.vercel.app',
        headerProto: 'https',
      })
    ).toBe('https://prawn-comp.vercel.app')
  })

  it('falls back to VERCEL_URL when envSiteUrl is absent', () => {
    expect(
      resolveSiteOrigin({
        headerOrigin: null,
        headerHost: null,
        envSiteUrl: '',
        envVercelUrl: 'prawn-comp-git-main.vercel.app',
      })
    ).toBe('https://prawn-comp-git-main.vercel.app')
  })
})
