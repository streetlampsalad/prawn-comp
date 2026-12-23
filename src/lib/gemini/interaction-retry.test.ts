import { describe, expect, it } from 'vitest'
import {
  runInteractionWithRetry,
  type InteractionLike,
} from './interaction-retry'

function harness(budgetMs = 60_000) {
  let clock = 0
  const sleeps: number[] = []
  return {
    sleeps,
    advance(ms: number) {
      clock += ms
    },
    base: {
      budgetMs,
      pollIntervalMs: 1_000,
      startedAt: 0,
      now: () => clock,
      sleep: async (ms: number) => {
        sleeps.push(ms)
        clock += ms
      },
    },
  }
}

const busyError = () => Object.assign(new Error('The model is overloaded.'), { status: 503 })
const authError = () => Object.assign(new Error('Bad key.'), { status: 401 })
const failedBusy = (id = 'i'): InteractionLike & { errors: unknown[] } => ({
  id,
  status: 'failed',
  errors: [{ code: 503, message: 'The model is overloaded.' }],
})

describe('runInteractionWithRetry', () => {
  it('returns a completed interaction after polling it', async () => {
    const h = harness()
    const statuses = ['queued', 'in_progress', 'completed']
    let polls = 0
    const polled: string[] = []
    const result = await runInteractionWithRetry({
      ...h.base,
      startAttempt: async () => ({ id: 'i1', status: statuses[0] }),
      poll: async () => ({ id: 'i1', status: statuses[++polls] }),
      onPoll: (i) => {
        polled.push(String(i.status))
      },
    })
    expect(result.kind).toBe('completed')
    expect(result.attempts).toBe(1)
    expect(polls).toBe(2)
    expect(polled).toEqual(['in_progress', 'completed'])
    expect(h.sleeps).toEqual([1000, 1000])
  })

  it('retries a busy failure with backoff, then succeeds', async () => {
    const h = harness()
    const attempts: number[] = []
    const retries: number[] = []
    const result = await runInteractionWithRetry({
      ...h.base,
      startAttempt: async (attempt) => {
        attempts.push(attempt)
        return attempt === 1 ? failedBusy() : { id: 'i2', status: 'completed' }
      },
      poll: async () => {
        throw new Error('not expected')
      },
      onRetry: ({ delayMs }) => {
        retries.push(delayMs)
      },
    })
    expect(result.kind).toBe('completed')
    expect(attempts).toEqual([1, 2])
    expect(retries).toHaveLength(1)
    // First busy retry waits roughly 5 s (4-6 s).
    expect(retries[0]).toBeGreaterThanOrEqual(4000)
    expect(retries[0]).toBeLessThanOrEqual(6000)
    expect(h.sleeps).toEqual([retries[0]])
  })

  it('retries a thrown busy error and rethrows a non-retryable one unchanged', async () => {
    const h = harness()
    let calls = 0
    const ok = await runInteractionWithRetry({
      ...h.base,
      startAttempt: async () => {
        calls++
        if (calls === 1) throw busyError()
        return { id: 'i', status: 'completed' }
      },
      poll: async () => ({ id: 'i', status: 'completed' }),
    })
    expect(ok.kind).toBe('completed')

    const err = authError()
    await expect(
      runInteractionWithRetry({
        ...harness().base,
        startAttempt: async () => {
          throw err
        },
        poll: async () => ({ id: 'i', status: 'completed' }),
      })
    ).rejects.toBe(err)
  })

  it('returns a non-retryable failed interaction with its classification', async () => {
    const h = harness()
    const failed = {
      id: 'i',
      status: 'failed',
      errors: [{ code: 400, status: 'INVALID_ARGUMENT', message: 'Rejected.' }],
    }
    const result = await runInteractionWithRetry({
      ...h.base,
      startAttempt: async () => failed,
      poll: async () => failed,
    })
    expect(result.kind).toBe('failed')
    if (result.kind === 'failed') {
      expect(result.interaction).toBe(failed)
      expect(result.classified.category).toBe('model_rejected')
    }
    expect(h.sleeps).toEqual([])
  })

  it('stops retrying after the policy limit', async () => {
    const h = harness(10 * 60_000)
    let attempts = 0
    const result = await runInteractionWithRetry({
      ...h.base,
      startAttempt: async () => {
        attempts++
        return failedBusy()
      },
      poll: async () => failedBusy(),
    })
    expect(result.kind).toBe('failed')
    expect(attempts).toBe(3) // busy: retry after attempts 1 and 2, stop on 3
  })

  it('does not retry when the backoff would exceed the budget', async () => {
    const h = harness(3_000)
    let attempts = 0
    const result = await runInteractionWithRetry({
      ...h.base,
      startAttempt: async () => {
        attempts++
        return failedBusy()
      },
      poll: async () => failedBusy(),
    })
    expect(result.kind).toBe('failed')
    expect(attempts).toBe(1)
  })

  it('reports running (without retrying) when the budget ends mid-poll', async () => {
    const h = harness(3_500)
    let polls = 0
    const result = await runInteractionWithRetry({
      ...h.base,
      startAttempt: async () => ({ id: 'i', status: 'in_progress' }),
      poll: async () => {
        polls++
        return { id: 'i', status: 'in_progress' }
      },
    })
    expect(result.kind).toBe('running')
    expect(polls).toBe(4) // polls at t=1,2,3,4 s; the 4 s poll lands past the 3.5 s budget
  })

  it('keeps polling the same background interaction through passing errors', async () => {
    const h = harness()
    const polls = [
      () => Promise.reject(busyError()),
      () => Promise.reject(new Error('fetch failed')),
      () => Promise.resolve({ id: 'i1', status: 'completed' }),
    ]
    let starts = 0
    const result = await runInteractionWithRetry({
      ...h.base,
      keepPollingOnPassingError: true,
      startAttempt: async () => ({ id: `i${++starts}`, status: 'in_progress' }),
      poll: () => polls.shift()!(),
    })
    expect(result).toMatchObject({ kind: 'completed', attempts: 1 })
    expect(starts).toBe(1)
  })

  it('hands a background interaction over as running when polls fail until the budget ends', async () => {
    const h = harness(3_000)
    const result = await runInteractionWithRetry({
      ...h.base,
      keepPollingOnPassingError: true,
      startAttempt: async () => ({ id: 'i1', status: 'in_progress' }),
      poll: () => Promise.reject(busyError()),
    })
    expect(result).toMatchObject({ kind: 'running', interaction: { id: 'i1' } })
  })

  it('still gives up at once when a poll fails for good', async () => {
    const h = harness()
    await expect(
      runInteractionWithRetry({
        ...h.base,
        keepPollingOnPassingError: true,
        startAttempt: async () => ({ id: 'i1', status: 'in_progress' }),
        poll: () => Promise.reject(authError()),
      })
    ).rejects.toThrow('Bad key.')
  })

  it('honours maxAttempts and a custom completion check', async () => {
    const h = harness()
    let attempts = 0
    const unusable = await runInteractionWithRetry({
      ...h.base,
      maxAttempts: 1,
      isCompleted: () => false,
      startAttempt: async () => {
        attempts++
        return { id: 'i', status: 'completed' }
      },
      poll: async () => ({ id: 'i', status: 'completed' }),
    })
    // Completed-but-unusable falls through to classification, as a failure.
    expect(unusable.kind).toBe('failed')
    expect(attempts).toBe(1)

    await expect(
      runInteractionWithRetry({
        ...harness().base,
        maxAttempts: 1,
        startAttempt: async () => {
          throw busyError()
        },
        poll: async () => ({ id: 'i', status: 'completed' }),
      })
    ).rejects.toThrow('overloaded')
  })
})
