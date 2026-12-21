/**
 * Pure helpers for reusing Gemini Files API uploads and other expensive-to-build
 * inputs across AI Verdict runs. (Files API uploads are kept for 48 hours.)
 */

/** Reuse an upload only while it is comfortably inside the 48h Files API retention. */
export const GEMINI_FILE_REUSE_MAX_AGE_MS = 46 * 60 * 60 * 1000

export interface GeminiFileHandle {
  name: string
  uri: string
  uploadedAt: string
}

/**
 * Returns the stored handle when it can still be reused, or null when it is missing,
 * incomplete, unparseable, from the future, or old enough that Gemini may have expired it.
 */
export function pickReusableGeminiFileHandle(params: {
  name: string | null | undefined
  uri: string | null | undefined
  uploadedAt: string | null | undefined
  nowMs?: number
  maxAgeMs?: number
}): GeminiFileHandle | null {
  const name = params.name?.trim()
  const uri = params.uri?.trim()
  const uploadedAt = params.uploadedAt
  if (!name || !uri || !uploadedAt) return null

  const uploadedMs = Date.parse(uploadedAt)
  if (Number.isNaN(uploadedMs)) return null

  const nowMs = params.nowMs ?? Date.now()
  const age = nowMs - uploadedMs
  if (age < 0 || age >= (params.maxAgeMs ?? GEMINI_FILE_REUSE_MAX_AGE_MS)) {
    return null
  }
  return { name, uri, uploadedAt }
}

/**
 * Memoizes an async loader per key for the lifetime of the cache (one server
 * instance). Failed loads are not cached, and concurrent callers share one load.
 * Pass `shouldCache` to also skip caching degraded results (e.g. a partial image set).
 */
export function createKeyedAsyncCache<K, V>(): {
  getOrLoad: (
    key: K,
    load: () => Promise<V>,
    options?: { shouldCache?: (value: V) => boolean }
  ) => Promise<V>
  clear: () => void
} {
  const values = new Map<K, Promise<V>>()
  return {
    getOrLoad(key, load, options) {
      const existing = values.get(key)
      if (existing) return existing
      const promise = load().then(
        (value) => {
          if (options?.shouldCache && !options.shouldCache(value)) {
            values.delete(key)
          }
          return value
        },
        (err) => {
          values.delete(key)
          throw err
        }
      )
      values.set(key, promise)
      return promise
    },
    clear() {
      values.clear()
    },
  }
}
