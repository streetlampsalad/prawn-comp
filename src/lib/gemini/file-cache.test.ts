import { describe, expect, it, vi } from 'vitest'
import {
  GEMINI_FILE_REUSE_MAX_AGE_MS,
  createKeyedAsyncCache,
  pickReusableGeminiFileHandle,
} from './file-cache'

describe('pickReusableGeminiFileHandle', () => {
  const nowMs = Date.parse('2026-12-21T12:00:00Z')
  const base = {
    name: 'files/abc',
    uri: 'https://generativelanguage.googleapis.com/v1beta/files/abc',
  }

  it('reuses a recent upload', () => {
    const handle = pickReusableGeminiFileHandle({
      ...base,
      uploadedAt: '2026-12-21T10:00:00Z',
      nowMs,
    })
    expect(handle).toEqual({ ...base, uploadedAt: '2026-12-21T10:00:00Z' })
  })

  it('does not reuse an upload at or past the max age (Gemini keeps files 48h)', () => {
    const justUnder = new Date(nowMs - GEMINI_FILE_REUSE_MAX_AGE_MS + 1000).toISOString()
    const exactly = new Date(nowMs - GEMINI_FILE_REUSE_MAX_AGE_MS).toISOString()
    expect(
      pickReusableGeminiFileHandle({ ...base, uploadedAt: justUnder, nowMs })
    ).not.toBeNull()
    expect(
      pickReusableGeminiFileHandle({ ...base, uploadedAt: exactly, nowMs })
    ).toBeNull()
    expect(
      pickReusableGeminiFileHandle({
        ...base,
        uploadedAt: '2026-12-18T00:00:00Z',
        nowMs,
      })
    ).toBeNull()
  })

  it('rejects missing, blank, unparseable or future values', () => {
    const uploadedAt = '2026-12-21T10:00:00Z'
    expect(pickReusableGeminiFileHandle({ name: null, uri: base.uri, uploadedAt, nowMs })).toBeNull()
    expect(pickReusableGeminiFileHandle({ name: base.name, uri: ' ', uploadedAt, nowMs })).toBeNull()
    expect(pickReusableGeminiFileHandle({ ...base, uploadedAt: null, nowMs })).toBeNull()
    expect(pickReusableGeminiFileHandle({ ...base, uploadedAt: 'nope', nowMs })).toBeNull()
    expect(
      pickReusableGeminiFileHandle({ ...base, uploadedAt: '2026-12-22T00:00:00Z', nowMs })
    ).toBeNull()
  })
})

describe('createKeyedAsyncCache', () => {
  it('loads once per key and shares concurrent loads', async () => {
    const cache = createKeyedAsyncCache<string, number>()
    const load = vi.fn(async () => 42)
    const [a, b] = await Promise.all([
      cache.getOrLoad('k', load),
      cache.getOrLoad('k', load),
    ])
    expect(a).toBe(42)
    expect(b).toBe(42)
    await cache.getOrLoad('k', load)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('keeps different keys separate and does not cache failures', async () => {
    const cache = createKeyedAsyncCache<string, string>()
    const failing = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce('ok')
    await expect(cache.getOrLoad('a', failing)).rejects.toThrow('boom')
    await expect(cache.getOrLoad('a', failing)).resolves.toBe('ok')
    expect(failing).toHaveBeenCalledTimes(2)
    await expect(cache.getOrLoad('b', async () => 'other')).resolves.toBe('other')
  })

  it('does not keep results that shouldCache rejects (degraded loads are retried)', async () => {
    const cache = createKeyedAsyncCache<string, string[]>()
    const load = vi
      .fn<() => Promise<string[]>>()
      .mockResolvedValueOnce(['a', ''])
      .mockResolvedValueOnce(['a', 'b'])
    const complete = (v: string[]) => v.every(Boolean)
    await expect(cache.getOrLoad('k', load, { shouldCache: complete })).resolves.toEqual(['a', ''])
    await expect(cache.getOrLoad('k', load, { shouldCache: complete })).resolves.toEqual(['a', 'b'])
    await cache.getOrLoad('k', load, { shouldCache: complete })
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('clear() forces a reload', async () => {
    const cache = createKeyedAsyncCache<string, number>()
    const load = vi.fn(async () => 1)
    await cache.getOrLoad('k', load)
    cache.clear()
    await cache.getOrLoad('k', load)
    expect(load).toHaveBeenCalledTimes(2)
  })
})
