'use client'

import { PendingButton } from '@/components/pending-button'
import {
  toggleAiJudgeEnabledAction,
  startAiVerdictAction,
  toggleAiJudgeCountInResultsAction,
  setAiJudgeToneAction,
  setActiveAiVerdictAction,
} from '@/app/host/actions/ai-judge'
import {
  calculateJudgeTotal,
  canActivateAiVerdict,
  countJudgesSubmittedSince,
  formatAiVerdictDuration,
  summarizeJudgeProgress,
  type AiVerdict,
} from '@/lib/competition/domain'
import { usageUrlFor } from '@/lib/claude/models'
import { useHostCompetition } from './host-competition-context'

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

/** What tone a verdict was written in, and whether it saw the Judges. */
function VerdictBadges({ verdict }: { verdict: AiVerdict }) {
  const seen = verdict.judges_seen_count ?? 0
  const isAdult = verdict.tone === 'adult'
  return (
    <>
      <span
        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
          isAdult ? 'bg-rose-100 text-rose-900' : 'bg-sky-100 text-sky-900'
        }`}
      >
        {isAdult ? 'Adult' : 'Family'}
      </span>
      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
        {seen > 0 ? `Saw ${plural(seen, 'Judge')}` : 'Blind'}
      </span>
    </>
  )
}

export function AiJudgePanel() {
  const {
    competition,
    judges,
    criteria,
    prawns,
    aiVerdicts,
    aiVerdictScores,
    aiVerdictComments,
    aiJudgeKeyConfigured,
    isSetup,
    isJudging,
    isClosed,
    isPending,
    openAiModelPicker,
    runningAiVerdict,
    latestAiVerdict,
    activeAiVerdict,
    activeAiScores,
    activeAiComments,
    isActionPending,
    runAction,
    inspectedVerdictId,
    setInspectedVerdictId,
  } = useHostCompetition()
  const isAdult = competition.ai_judge_tone === 'adult'
  const judgeProgress = summarizeJudgeProgress(judges)
  const submittedSinceActive =
    isJudging && activeAiVerdict && !runningAiVerdict
      ? countJudgesSubmittedSince(judges, activeAiVerdict.started_at)
      : 0
  return (
    <>
      <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
        <div>
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900">
                  🤖 AI Judge (&ldquo;Judge Robo-Prawn&rdquo;)
                </h2>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    competition.ai_judge_enabled
                      ? 'bg-emerald-100 text-emerald-900'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {competition.ai_judge_enabled ? 'Enabled' : 'Off'}
                </span>
                {runningAiVerdict ? (
                  <span
                    role="status"
                    aria-live="polite"
                    className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900"
                  >
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 animate-pulse rounded-full bg-amber-500 motion-reduce:animate-none"
                    />
                    Judging…
                  </span>
                ) : activeAiVerdict ? (
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-900">
                    Done ✓
                  </span>
                ) : latestAiVerdict?.status === 'failed' ? (
                  <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800">
                    Failed
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 text-xs text-slate-600">
                Judge Robo-Prawn scores every Prawn from its photos and videos.
                It can judge blind, or also use the scores and comments of the
                Judges who have submitted.
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs">
                {competition.ai_last_model_id ? (
                  <span className="rounded-md bg-amber-50 px-2 py-0.5 font-medium text-amber-900">
                    Model: <code>{competition.ai_last_model_id}</code>
                  </span>
                ) : null}
                <a
                  href={usageUrlFor(competition.ai_last_model_id)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-amber-800 hover:underline"
                >
                  Check usage &amp; limits ↗
                </a>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isJudging && aiVerdicts.length > 0 ? (
                <button
                  type="button"
                  disabled={
                    !aiJudgeKeyConfigured ||
                    isClosed ||
                    isPending ||
                    Boolean(runningAiVerdict)
                  }
                  onClick={() => openAiModelPicker('start_verdict')}
                  className="rounded-xl border border-amber-400 bg-amber-100/80 px-3.5 py-2 text-xs font-semibold text-amber-950 hover:bg-amber-200/80 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Re-judge…
                </button>
              ) : null}

              <button
                type="button"
                disabled={
                  !aiJudgeKeyConfigured ||
                  isClosed ||
                  isPending ||
                  Boolean(runningAiVerdict)
                }
                onClick={() => openAiModelPicker('save_only')}
                className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Choose Model…
              </button>

              <PendingButton
                type="button"
                role="switch"
                aria-checked={Boolean(competition.ai_judge_enabled)}
                pending={
                  isActionPending('toggle-ai-judge') ||
                  isActionPending('start-ai-verdict')
                }
                disabled={
                  !aiJudgeKeyConfigured ||
                  isClosed ||
                  isPending ||
                  Boolean(runningAiVerdict)
                }
                pendingLabel={
                  competition.ai_judge_enabled ? 'Turning off…' : 'Turning on…'
                }
                onClick={() => {
                  // Issue #34: If turning AI Judge ON during Judging, open the live model picker to start the AI Verdict immediately.
                  if (!competition.ai_judge_enabled && isJudging) {
                    openAiModelPicker('start_verdict')
                    return
                  }
                  const fd = new FormData()
                  fd.set('competition_id', competition.id)
                  fd.set(
                    'enabled',
                    competition.ai_judge_enabled ? 'false' : 'true',
                  )
                  runAction(
                    'toggle-ai-judge',
                    () => toggleAiJudgeEnabledAction(fd),
                    competition.ai_judge_enabled
                      ? '🤖 AI Judge turned off.'
                      : '🤖 AI Judge enabled!',
                  )
                }}
                className={`shrink-0 rounded-xl px-4 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                  competition.ai_judge_enabled
                    ? 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                    : 'bg-amber-600 text-white hover:bg-amber-700'
                }`}
              >
                {competition.ai_judge_enabled
                  ? 'Turn Off AI Judge'
                  : 'Turn On AI Judge'}
              </PendingButton>
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
            <div className="min-w-0 text-xs">
              <p id="ai-tone-label" className="font-semibold text-slate-900">
                Adult comments (18+)
              </p>
              <p id="ai-tone-detail" className="mt-0.5 text-slate-600">
                {isAdult
                  ? 'Swears and roasts the prawns, the peelers and any Judges it has seen.'
                  : 'Family friendly: cheeky but always kind.'}{' '}
                Applies to the next verdict and never changes a score.
              </p>
            </div>
            <PendingButton
              type="button"
              role="switch"
              aria-checked={isAdult}
              aria-labelledby="ai-tone-label"
              aria-describedby="ai-tone-detail"
              pending={isActionPending('set-ai-judge-tone')}
              disabled={isClosed || isPending}
              pendingLabel="Saving…"
              onClick={() => {
                const next = isAdult ? 'family' : 'adult'
                const fd = new FormData()
                fd.set('competition_id', competition.id)
                fd.set('tone', next)
                runAction(
                  'set-ai-judge-tone',
                  () => setAiJudgeToneAction(fd),
                  next === 'adult'
                    ? '🤖 Adult comments are on for the next AI Verdict.'
                    : '🤖 The next AI Verdict will be family friendly.',
                  undefined,
                  { type: 'ai-judge-tone', value: next },
                )
              }}
              className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                isAdult
                  ? 'bg-rose-700 text-white hover:bg-rose-800'
                  : 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
              }`}
            >
              {isAdult ? 'ON' : 'OFF'}
            </PendingButton>
          </div>

          {!aiJudgeKeyConfigured ? (
            <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-950">
              ⚠️ <strong>No Gemini API key configured:</strong> Add{' '}
              <code>GEMINI_API_KEY</code> to <code>.env.local</code> or your
              Vercel project environment variables to enable Judge Robo-Prawn.
              Claude can stand in with an <code>ANTHROPIC_API_KEY</code>.
            </p>
          ) : null}

          {/* Dedicated 🤖 AI Judge ("Judge Robo-Prawn") Panel (Issues #34, #35) */}
          {(competition.ai_judge_enabled || aiVerdicts.length > 0) &&
          !isSetup ? (
            <div className="mt-3 space-y-4 rounded-xl border border-amber-200/80 bg-amber-50/40 p-4">
              {runningAiVerdict ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex flex-col gap-1.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950"
                >
                  <div className="flex items-center gap-2 font-bold">
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 animate-pulse rounded-full bg-amber-600 motion-reduce:animate-none"
                    />
                    <span>
                      🤖 Judge Robo-Prawn is Judging… (
                      <code>{runningAiVerdict.model_id}</code>)
                    </span>
                  </div>
                  <p className="text-slate-600">
                    Studying the photos and videos
                    {(runningAiVerdict.judges_seen_count ?? 0) > 0
                      ? `, plus the scorecards of ${plural(runningAiVerdict.judges_seen_count ?? 0, 'Judge')},`
                      : ' blind'}{' '}
                    in the background. You can safely close this tab and come
                    back anytime.
                  </p>
                </div>
              ) : null}

              {latestAiVerdict?.status === 'failed' && !runningAiVerdict ? (
                <div
                  role="alert"
                  className="space-y-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-900"
                >
                  <div>
                    <p className="font-bold">
                      ❌ AI Verdict failed ({latestAiVerdict.model_id})
                    </p>
                    <p className="mt-0.5 text-rose-800">
                      {latestAiVerdict.error_message ||
                        'Judge Robo-Prawn could not complete this verdict.'}
                    </p>
                    {activeAiVerdict ? (
                      <p className="mt-1 font-medium text-emerald-900">
                        ✓ Your earlier Active AI Verdict (
                        <code>{activeAiVerdict.model_id}</code>) is still intact
                        below.
                      </p>
                    ) : null}
                  </div>
                  {isJudging ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <PendingButton
                        type="button"
                        pending={isActionPending('retry-ai-verdict')}
                        disabled={isPending}
                        pendingLabel="Retrying…"
                        onClick={() => {
                          const fd = new FormData()
                          fd.set('competition_id', competition.id)
                          fd.set('model_id', latestAiVerdict.model_id)
                          fd.set(
                            'include_judges',
                            String((latestAiVerdict.judges_seen_count ?? 0) > 0),
                          )
                          runAction(
                            'retry-ai-verdict',
                            () => startAiVerdictAction(fd),
                            `🤖 Retrying AI Verdict with ${latestAiVerdict.model_id}…`,
                          )
                        }}
                        className="rounded-lg bg-rose-700 px-3 py-1.5 font-semibold text-white hover:bg-rose-800 disabled:opacity-60"
                      >
                        Retry ({latestAiVerdict.model_id})
                      </PendingButton>
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => openAiModelPicker('start_verdict')}
                        className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 font-semibold text-rose-900 hover:bg-rose-100 disabled:opacity-60"
                      >
                        Pick another model…
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {activeAiVerdict ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-slate-900">
                        Active AI Verdict (Read-Only)
                      </span>
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-900">
                        Done ✓
                      </span>
                      <span className="rounded-md bg-white px-2 py-0.5 font-mono text-[11px] text-slate-700">
                        {activeAiVerdict.model_id}
                      </span>
                      <VerdictBadges verdict={activeAiVerdict} />
                      {activeAiVerdict.top_pick_prawn_id ? (
                        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900">
                          ★ AI Top Pick: Prawn{' '}
                          {prawns.find(
                            (p) => p.id === activeAiVerdict.top_pick_prawn_id,
                          )?.label ?? '?'}
                        </span>
                      ) : null}
                    </div>

                    {/* Issue #36: "Count in results" switch (off by default, changeable only during Judging) */}
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-medium text-slate-600">
                        {competition.ai_judge_count_in_results
                          ? 'Counted in results ✓'
                          : 'Not counted in results'}
                      </span>
                      <PendingButton
                        type="button"
                        role="switch"
                        aria-checked={Boolean(
                          competition.ai_judge_count_in_results,
                        )}
                        disabled={!isJudging || isPending}
                        onClick={() => {
                          const fd = new FormData()
                          fd.set('competition_id', competition.id)
                          fd.set(
                            'count_in_results',
                            competition.ai_judge_count_in_results
                              ? 'false'
                              : 'true',
                          )
                          runAction(
                            'toggle-ai-count-in-results',
                            () => toggleAiJudgeCountInResultsAction(fd),
                            competition.ai_judge_count_in_results
                              ? '🤖 AI Judge removed from counted results.'
                              : '🤖 AI Judge is now counted in results!',
                            undefined,
                            {
                              type: 'ai-count-in-results',
                              value: !competition.ai_judge_count_in_results,
                            },
                          )
                        }}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                          competition.ai_judge_count_in_results
                            ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                            : 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                        }`}
                      >
                        Count in results:{' '}
                        {competition.ai_judge_count_in_results ? 'ON' : 'OFF'}
                      </PendingButton>
                    </div>
                  </div>

                  {(activeAiVerdict.judges_seen_count ?? 0) > 0 ? (
                    <p className="text-[11px] text-slate-600">
                      This verdict saw the Judges&apos; scores, so counting it in
                      results partly counts those Judges twice.
                    </p>
                  ) : null}

                  {submittedSinceActive > 0 ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-950">
                      <p>
                        {plural(submittedSinceActive, 'more Judge')}{' '}
                        {submittedSinceActive === 1 ? 'has' : 'have'} submitted
                        since this verdict.
                      </p>
                      <button
                        type="button"
                        disabled={!aiJudgeKeyConfigured || isPending}
                        onClick={() => openAiModelPicker('start_verdict')}
                        className="rounded-lg border border-sky-300 bg-white px-3 py-1.5 font-semibold text-sky-950 hover:bg-sky-100 disabled:opacity-50"
                      >
                        Re-judge…
                      </button>
                    </div>
                  ) : null}

                  {activeAiVerdict.overall_commentary ? (
                    <p className="rounded-xl border border-amber-200/70 bg-white p-3 text-xs italic text-slate-700">
                      &ldquo;{activeAiVerdict.overall_commentary}&rdquo;
                    </p>
                  ) : null}

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {prawns.map((prawn) => {
                      const prawnAiScores = activeAiScores.filter(
                        (s) => s.prawn_id === prawn.id,
                      )
                      const prawnAiComment =
                        activeAiComments.find((c) => c.prawn_id === prawn.id)
                          ?.comment ?? ''
                      const aiJudgeTotal = calculateJudgeTotal(
                        prawnAiScores.map((s) => ({
                          criterion_id: s.criterion_id,
                          value: s.value,
                        })),
                        criteria.map((c) => ({
                          id: c.id,
                          weight: Number(c.weight),
                        })),
                      )
                      const isAiTopPick =
                        activeAiVerdict.top_pick_prawn_id === prawn.id

                      return (
                        <div
                          key={prawn.id}
                          className="rounded-xl border border-slate-200 bg-white p-3 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-slate-900">
                                Prawn {prawn.label}
                              </span>
                              {isAiTopPick ? (
                                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-900">
                                  ★ Top Pick
                                </span>
                              ) : null}
                            </div>
                            <span className="rounded-md bg-amber-50 px-2 py-0.5 font-bold text-amber-900">
                              AI Total:{' '}
                              {aiJudgeTotal !== null
                                ? aiJudgeTotal.toFixed(0)
                                : '—'}
                            </span>
                          </div>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {criteria.map((crit) => {
                              const sc = prawnAiScores.find(
                                (s) => s.criterion_id === crit.id,
                              )
                              return (
                                <span
                                  key={crit.id}
                                  className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-800"
                                >
                                  {crit.name}:{' '}
                                  <strong>{sc ? sc.value : '—'}</strong>/10
                                </span>
                              )
                            })}
                          </div>
                          {prawnAiComment ? (
                            <p className="mt-2 italic text-slate-600">
                              &ldquo;{prawnAiComment}&rdquo;
                            </p>
                          ) : null}
                        </div>
                      )
                    })}
                  </div>
                </div>
              ) : !runningAiVerdict && latestAiVerdict?.status !== 'failed' ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span>
                    {isJudging
                      ? `${judgeProgress.submitted.length} of ${plural(judgeProgress.total, 'Judge')} submitted. You can start Judge Robo-Prawn at any time.`
                      : 'No AI Verdict has been generated yet.'}
                  </span>
                  {isJudging && aiJudgeKeyConfigured ? (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => openAiModelPicker('start_verdict')}
                      className="rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
                    >
                      Start AI Verdict…
                    </button>
                  ) : null}
                </div>
              ) : null}

              {/* Issue #35: AI Verdict History (read-only list of every verdict with model, start time, tokens, duration, status, inspect toggle, and Use this verdict) */}
              {aiVerdicts.length > 0 ? (
                <div className="border-t border-amber-200/80 pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-slate-900">
                      AI Verdict History ({aiVerdicts.length})
                    </h3>
                    <span className="text-[11px] text-slate-500">
                      Every AI Verdict is preserved read-only.
                    </span>
                  </div>

                  <ul className="mt-2 space-y-2">
                    {aiVerdicts.map((verdict) => {
                      const isThisActive = activeAiVerdict?.id === verdict.id
                      const isInspected = inspectedVerdictId === verdict.id
                      const canActivate = canActivateAiVerdict({
                        stage: competition.stage,
                        verdictStatus: verdict.status,
                        isAlreadyActive: isThisActive,
                      }).allowed
                      const durationLabel = formatAiVerdictDuration(
                        verdict.started_at,
                        verdict.finished_at,
                      )
                      const verdictScoresList = aiVerdictScores.filter(
                        (s) => s.verdict_id === verdict.id,
                      )
                      const verdictCommentsList = aiVerdictComments.filter(
                        (c) => c.verdict_id === verdict.id,
                      )

                      return (
                        <li
                          key={verdict.id}
                          className={`rounded-xl border p-3 text-xs ${
                            isThisActive
                              ? 'border-emerald-300 bg-white ring-1 ring-emerald-200'
                              : 'border-slate-200 bg-white/90'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-bold text-slate-900">
                                {verdict.model_id}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  verdict.status === 'succeeded'
                                    ? 'bg-emerald-100 text-emerald-900'
                                    : verdict.status === 'running'
                                      ? 'bg-amber-100 text-amber-900'
                                      : 'bg-rose-100 text-rose-800'
                                }`}
                              >
                                {verdict.status === 'succeeded'
                                  ? 'Succeeded'
                                  : verdict.status === 'running'
                                    ? 'Running…'
                                    : 'Failed'}
                              </span>
                              <VerdictBadges verdict={verdict} />
                              {isThisActive ? (
                                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-950">
                                  Active Verdict
                                </span>
                              ) : null}
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              {canActivate ? (
                                <PendingButton
                                  type="button"
                                  disabled={
                                    isPending || Boolean(runningAiVerdict)
                                  }
                                  onClick={() => {
                                    const fd = new FormData()
                                    fd.set('competition_id', competition.id)
                                    fd.set('verdict_id', verdict.id)
                                    runAction(
                                      `use-ai-verdict:${verdict.id}`,
                                      () => setActiveAiVerdictAction(fd),
                                      `🤖 Switched Active AI Verdict to ${verdict.model_id}.`,
                                      undefined,
                                      {
                                        type: 'active-ai-verdict',
                                        verdictId: verdict.id,
                                      },
                                    )
                                  }}
                                  className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50"
                                >
                                  Use this verdict
                                </PendingButton>
                              ) : null}

                              <button
                                type="button"
                                onClick={() =>
                                  setInspectedVerdictId((prev) =>
                                    prev === verdict.id ? null : verdict.id,
                                  )
                                }
                                className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                {isInspected ? 'Hide ▴' : 'Open ▾'}
                              </button>
                            </div>
                          </div>

                          <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                            <span>
                              Started:{' '}
                              {new Date(verdict.started_at).toLocaleString([], {
                                dateStyle: 'short',
                                timeStyle: 'short',
                              })}
                            </span>
                            <span>Duration: {durationLabel}</span>
                            <span>
                              Tokens:{' '}
                              {verdict.tokens_used !== null
                                ? verdict.tokens_used.toLocaleString()
                                : '—'}
                            </span>
                          </div>

                          {isInspected ? (
                            <div className="mt-3 space-y-2 border-t border-slate-100 pt-2.5">
                              {verdict.status === 'failed' ? (
                                <p className="rounded-lg bg-rose-50 p-2 text-rose-800">
                                  {verdict.error_message ||
                                    'Judge Robo-Prawn could not complete this verdict.'}
                                </p>
                              ) : verdict.status === 'running' ? (
                                <p className="text-slate-600">
                                  Still running in the background…
                                </p>
                              ) : (
                                <>
                                  {verdict.top_pick_prawn_id ? (
                                    <p className="font-semibold text-amber-900">
                                      ★ Top Pick: Prawn{' '}
                                      {prawns.find(
                                        (p) =>
                                          p.id === verdict.top_pick_prawn_id,
                                      )?.label ?? '?'}
                                    </p>
                                  ) : null}
                                  {verdict.overall_commentary ? (
                                    <p className="italic text-slate-700">
                                      &ldquo;{verdict.overall_commentary}&rdquo;
                                    </p>
                                  ) : null}
                                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                    {prawns.map((prawn) => {
                                      const pScores = verdictScoresList.filter(
                                        (s) => s.prawn_id === prawn.id,
                                      )
                                      const pComment =
                                        verdictCommentsList.find(
                                          (c) => c.prawn_id === prawn.id,
                                        )?.comment ?? ''
                                      const pTotal = calculateJudgeTotal(
                                        pScores.map((s) => ({
                                          criterion_id: s.criterion_id,
                                          value: s.value,
                                        })),
                                        criteria.map((c) => ({
                                          id: c.id,
                                          weight: Number(c.weight),
                                        })),
                                      )
                                      return (
                                        <div
                                          key={prawn.id}
                                          className="rounded-lg border border-slate-100 bg-slate-50/70 p-2.5"
                                        >
                                          <div className="flex items-center justify-between">
                                            <span className="font-bold text-slate-900">
                                              Prawn {prawn.label}
                                            </span>
                                            <span className="font-bold text-amber-900">
                                              Total:{' '}
                                              {pTotal !== null
                                                ? pTotal.toFixed(0)
                                                : '—'}
                                            </span>
                                          </div>
                                          <div className="mt-1 flex flex-wrap gap-1">
                                            {criteria.map((crit) => {
                                              const sc = pScores.find(
                                                (s) =>
                                                  s.criterion_id === crit.id,
                                              )
                                              return (
                                                <span
                                                  key={crit.id}
                                                  className="rounded bg-white px-1.5 py-0.5 text-[10px] text-slate-700"
                                                >
                                                  {crit.name}:{' '}
                                                  <strong>
                                                    {sc ? sc.value : '—'}
                                                  </strong>
                                                  /10
                                                </span>
                                              )
                                            })}
                                          </div>
                                          {pComment ? (
                                            <p className="mt-1 italic text-slate-600">
                                              &ldquo;{pComment}&rdquo;
                                            </p>
                                          ) : null}
                                        </div>
                                      )
                                    })}
                                  </div>
                                </>
                              )}
                            </div>
                          ) : null}
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>
    </>
  )
}
