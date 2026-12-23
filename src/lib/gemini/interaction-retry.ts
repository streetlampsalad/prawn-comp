import {
  classifyGeminiError,
  evaluateGeminiRetryPolicy,
  type ClassifiedGeminiError,
} from './errors'

/** The fields of a Gemini Interactions API response the retry loop looks at. */
export interface InteractionLike {
  id?: string | null
  status?: string | null
}

export type InteractionRetryResult<I extends InteractionLike> =
  /** The interaction reached a usable terminal state (see `isCompleted`). */
  | { kind: 'completed'; interaction: I; attempts: number }
  /** The time budget ran out while Gemini was still working; the caller may resume it later. */
  | { kind: 'running'; interaction: I; attempts: number }
  /** A terminal, non-retryable failure (failed, cancelled, incomplete, or unusable output). */
  | {
      kind: 'failed'
      interaction: I
      attempts: number
      classified: ClassifiedGeminiError
    }

export interface InteractionRetryParams<I extends InteractionLike> {
  /**
   * Creates (or resumes) the interaction for this attempt and persists whatever the caller
   * wants to remember about it (interaction id, attempt count). `attempt` starts at 1.
   */
  startAttempt: (attempt: number) => Promise<I>
  /** Fetches the latest state of a running interaction. */
  poll: (interactionId: string) => Promise<I>
  pollIntervalMs: number
  /**
   * How long, measured from `startedAt`, the loop may keep polling and retrying. A retry is
   * only scheduled when its backoff delay still fits inside the budget.
   */
  budgetMs: number
  startedAt?: number
  /** Defaults to `status === 'completed'`. Return false for a completed but unusable result. */
  isCompleted?: (interaction: I) => boolean
  /**
   * Keep polling the same interaction when a poll fails with a passing error. Use it for
   * background interactions, which carry on (and are billed) whether or not we can see them.
   */
  keepPollingOnPassingError?: boolean
  /** Called after every poll (for example to bump a heartbeat). */
  onPoll?: (interaction: I) => Promise<void> | void
  /** Called before the backoff wait of a retry (for example to clear a stored interaction id). */
  onRetry?: (info: { attempt: number; delayMs: number }) => Promise<void> | void
  /** Stop retrying after this many attempts regardless of the policy. Default: policy only. */
  maxAttempts?: number
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/**
 * True when failing to read an interaction says nothing about the interaction itself: Gemini
 * is busy, we asked too often, or the connection dropped. A bad key or an unknown id is final.
 */
export function isPassingPollError(err: unknown): boolean {
  const { category } = classifyGeminiError(err)
  return category !== 'auth' && category !== 'model_rejected'
}

function isStillRunning(interaction: InteractionLike): boolean {
  return interaction.status === 'in_progress' || interaction.status === 'queued'
}

/**
 * The one create / poll / classify / retry loop every Gemini Interactions job uses.
 *
 * - Errors thrown while starting or polling are classified with `classifyGeminiError`; a
 *   retryable one (per `evaluateGeminiRetryPolicy`) is retried within the budget, anything
 *   else is rethrown unchanged.
 * - A terminal failed interaction is retried the same way; when it is not retryable the
 *   result is `{ kind: 'failed' }` so the caller can record or throw it as it needs.
 * - If the budget runs out while the interaction is still running the result is
 *   `{ kind: 'running' }` and nothing is retried.
 */
export async function runInteractionWithRetry<I extends InteractionLike>(
  params: InteractionRetryParams<I>
): Promise<InteractionRetryResult<I>> {
  const {
    startAttempt,
    poll,
    pollIntervalMs,
    budgetMs,
    onPoll,
    onRetry,
    maxAttempts,
    keepPollingOnPassingError = false,
    now = Date.now,
    sleep = defaultSleep,
  } = params
  const startedAt = params.startedAt ?? now()
  const isCompleted =
    params.isCompleted ?? ((i: I) => i.status === 'completed')

  function retryDelay(
    category: ClassifiedGeminiError['category'],
    attempt: number
  ): number | null {
    if (maxAttempts !== undefined && attempt >= maxAttempts) return null
    const decision = evaluateGeminiRetryPolicy({
      category,
      attemptNumber: attempt,
    })
    if (
      decision.shouldRetry &&
      now() - startedAt + decision.delayMs < budgetMs
    ) {
      return decision.delayMs
    }
    return null
  }

  for (let attempt = 1; ; attempt++) {
    let interaction: I
    try {
      interaction = await startAttempt(attempt)
      while (
        interaction.id &&
        isStillRunning(interaction) &&
        now() - startedAt < budgetMs
      ) {
        await sleep(pollIntervalMs)
        try {
          interaction = await poll(interaction.id)
        } catch (pollErr) {
          if (keepPollingOnPassingError && isPassingPollError(pollErr)) continue
          throw pollErr
        }
        await onPoll?.(interaction)
      }
    } catch (attemptErr) {
      const delayMs = retryDelay(
        classifyGeminiError(attemptErr).category,
        attempt
      )
      if (delayMs === null) throw attemptErr
      await onRetry?.({ attempt, delayMs })
      await sleep(delayMs)
      continue
    }

    if (isCompleted(interaction)) {
      return { kind: 'completed', interaction, attempts: attempt }
    }
    if (isStillRunning(interaction)) {
      return { kind: 'running', interaction, attempts: attempt }
    }

    const classified = classifyGeminiError(interaction)
    const delayMs = retryDelay(classified.category, attempt)
    if (delayMs === null) {
      return { kind: 'failed', interaction, attempts: attempt, classified }
    }
    await onRetry?.({ attempt, delayMs })
    await sleep(delayMs)
  }
}
