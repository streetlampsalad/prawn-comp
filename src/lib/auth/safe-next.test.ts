import { describe, expect, it } from 'vitest'
import { safeNextPath } from '@/lib/auth/safe-next'

describe('safeNextPath', () => {
  it('defaults to /host when missing or empty', () => {
    expect(safeNextPath(null)).toBe('/host')
    expect(safeNextPath(undefined)).toBe('/host')
    expect(safeNextPath('')).toBe('/host')
  })

  it('keeps same-site relative paths', () => {
    expect(safeNextPath('/host')).toBe('/host')
    expect(safeNextPath('/host/competitions/abc?tab=1')).toBe('/host/competitions/abc?tab=1')
  })

  it('rejects protocol-relative and absolute URLs', () => {
    expect(safeNextPath('//evil.example.com')).toBe('/host')
    expect(safeNextPath('/\\evil.example.com')).toBe('/host')
    expect(safeNextPath('https://evil.example.com')).toBe('/host')
    expect(safeNextPath('evil.example.com')).toBe('/host')
  })
})
