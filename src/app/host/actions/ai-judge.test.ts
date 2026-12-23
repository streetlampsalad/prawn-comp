import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setAiJudgeToneAction, startAiVerdictAction } from '@/app/host/actions/ai-judge'
import { startJudgingAction } from '@/app/host/actions/judging'

const competition = {
  id: 'c1',
  stage: 'judging',
  rules: 'No forks.',
  ai_judge_enabled: true,
  ai_last_model_id: 'gemini-test',
}
const updates: Record<string, unknown>[] = []
const mockStart = vi.fn()
const mockRun = vi.fn()

const rowsByTable: Record<string, unknown[]> = {
  prawns: [
    { id: 'p1', peeler_id: 'a', label: 'A', peelers: { name: 'Ann' } },
    { id: 'p2', peeler_id: 'b', label: 'B', peelers: { name: 'Bob' } },
  ],
  judges: [
    { id: 'j1', name: 'Sue', nominator_peeler_id: 'a' },
    { id: 'j2', name: 'Kev', nominator_peeler_id: 'b' },
  ],
}

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/server', () => ({ after: (job: () => Promise<void>) => void job() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({}) }))
vi.mock('@/lib/gemini/adapter', () => ({
  hasAiJudgeKey: () => true,
  startVerdict: (params: unknown) => mockStart(params),
  runVerdictGenerationJob: (params: unknown) => mockRun(params),
}))
vi.mock('@/app/host/actions/_shared', () => ({
  requireHostClient: vi.fn(async () => ({
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          single: async () => ({ data: competition }),
          then: (resolve: (value: unknown) => void) =>
            resolve({ data: rowsByTable[table] ?? [], count: 1 }),
        }),
      }),
      update: (values: Record<string, unknown>) => ({
        eq: async () => {
          updates.push(values)
          return { error: null }
        },
      }),
    }),
  })),
}))

const form = (values: Record<string, string>) => {
  const fd = new FormData()
  for (const [key, value] of Object.entries({ competition_id: 'c1', ...values })) fd.set(key, value)
  return fd
}

beforeEach(() => {
  competition.stage = 'judging'
  updates.length = 0
  mockStart.mockReset().mockResolvedValue({
    ok: true,
    verdictId: 'v1',
    tone: 'adult',
    judgeContextText: 'three judges',
  })
  mockRun.mockReset().mockResolvedValue(undefined)
})

describe('startAiVerdictAction', () => {
  it('asks for the Judges only when the Host included them, and runs what was started', async () => {
    const res = await startAiVerdictAction(form({ model_id: 'gemini-test', include_judges: 'true' }))
    expect(res).toEqual({ ok: true, verdictId: 'v1' })
    expect(mockStart).toHaveBeenCalledWith(expect.objectContaining({ includeJudges: true }))
    await vi.waitFor(() =>
      expect(mockRun).toHaveBeenCalledWith(
        expect.objectContaining({ tone: 'adult', judgeContextText: 'three judges' })
      )
    )

    await startAiVerdictAction(form({ model_id: 'gemini-test' }))
    expect(mockStart).toHaveBeenLastCalledWith(expect.objectContaining({ includeJudges: false }))
  })
})

describe('startJudgingAction', () => {
  beforeEach(() => {
    competition.stage = 'setup'
  })

  it('starts no verdict when Robo-Prawn waits for the Judges', async () => {
    expect(await startJudgingAction(form({ ai_timing: 'wait' }))).toEqual({ ok: true })
    expect(updates[0]).toMatchObject({ stage: 'judging' })
    // No model was chosen, so the saved one stays.
    expect(updates[0]).toMatchObject({ ai_last_model_id: 'gemini-test' })
    expect(mockStart).not.toHaveBeenCalled()
  })

  it('starts a blind verdict for "Judge now"', async () => {
    expect(await startJudgingAction(form({ ai_timing: 'now' }))).toEqual({ ok: true })
    expect(mockStart).toHaveBeenCalledWith(expect.objectContaining({ includeJudges: false }))
  })
})

describe('setAiJudgeToneAction', () => {
  it('saves the tone', async () => {
    expect(await setAiJudgeToneAction(form({ tone: 'adult' }))).toEqual({ ok: true })
    expect(updates).toEqual([{ ai_judge_tone: 'adult' }])
  })

  it('is locked once the Competition is Closed', async () => {
    competition.stage = 'closed'
    expect(await setAiJudgeToneAction(form({ tone: 'adult' }))).toMatchObject({ ok: false })
    expect(updates).toEqual([])
  })
})
