'use client'

import { useState } from 'react'
import { PendingButton } from '@/components/pending-button'
import { summarizeJudgeProgress } from '@/lib/competition/domain'
import { isClaudeModel, usageUrlFor } from '@/lib/claude/models'
import { GEMINI_MODELS } from '@/lib/gemini/models'
import { startJudgingAction } from '@/app/host/actions/judging'
import { startAiVerdictAction, saveAiJudgeModelSelectionAction } from '@/app/host/actions/ai-judge'
import { useHostCompetition } from './host-competition-context'
import { handleBackdropClose } from './host-competition-state'

export function AiModelPickerDialog() {
  const {
    competition,
    judges,
    isPending,
    aiModelDialogRef,
    aiPickerMode,
    aiModels,
    aiModelsLoading,
    aiModelsError,
    aiModelsNotices,
    selectedAiModelId,
    setSelectedAiModelId,
    aiModelFailureWarnings,
    loadLiveAiModels,
    isActionPending,
    runAction,
  } = useHostCompetition()
  // A Competition keeps its saved model, so a newer recommendation has to be pointed out.
  const recommendedModel = aiModels.find((m) => m.id === GEMINI_MODELS.judgeDefault)

  // Starting Judging: wait for the Judges, or judge blind straight away (SPEC-v13).
  const [timing, setTiming] = useState<'wait' | 'now'>('wait')
  // null until the Host touches the checkbox, so it follows new submissions.
  const [includeJudgesChoice, setIncludeJudgesChoice] = useState<boolean | null>(null)
  const { submitted, waiting, total } = summarizeJudgeProgress(judges)
  const includeJudges = submitted.length > 0 && (includeJudgesChoice ?? true)
  const isWaiting = aiPickerMode === 'start_judging' && timing === 'wait'
  const isAdult = competition.ai_judge_tone === 'adult'
  const runsNow = aiPickerMode !== 'save_only' && !isWaiting
  const judgesBlind = runsNow && (aiPickerMode === 'start_judging' || !includeJudges)

  return (
    <>
      {/* AI Judge live model picker: Gemini, then Claude as a backup (Issue #33, ADR 0013) */}
      <dialog
        ref={aiModelDialogRef}
        closedby="any"
        onClick={(e) => handleBackdropClose(e, aiModelDialogRef.current)}
        onClose={() => {
          setTiming('wait')
          setIncludeJudgesChoice(null)
        }}
        aria-labelledby="ai-model-dialog-title"
        className="m-auto w-full max-w-lg rounded-2xl border border-amber-200 bg-white p-5 shadow-xl backdrop:bg-slate-900/50"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3
              id="ai-model-dialog-title"
              className="text-base font-bold text-slate-900"
            >
              {aiPickerMode === 'start_judging'
                ? '🤖 When should Judge Robo-Prawn judge?'
                : aiPickerMode === 'start_verdict'
                  ? '🤖 Start Judge Robo-Prawn'
                  : '🤖 Choose Model for Judge Robo-Prawn'}
            </h3>
            {isWaiting ? null : (
              <p className="mt-0.5 text-xs text-slate-600">
                Newest Gemini models first.
                {aiModels.some((model) => isClaudeModel(model.id))
                  ? ' Claude, the backup, is at the end of the list.'
                  : null}
              </p>
            )}
          </div>
          {isWaiting ? null : (
            <a
              href={usageUrlFor(selectedAiModelId)}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
            >
              Check usage &amp; limits ↗
            </a>
          )}
        </div>

        {aiPickerMode === 'start_judging' ? (
          <fieldset className="mt-4 space-y-2">
            <legend className="sr-only">When Judge Robo-Prawn judges</legend>
            {(
              [
                [
                  'wait',
                  'Wait for the Judges',
                  'Start it from the Results tab whenever you like, even if only some Judges have submitted. It will use their scores and comments.',
                ],
                [
                  'now',
                  'Judge now, blind',
                  'It starts straight away and sees only the photos, videos, Criteria and Rules.',
                ],
              ] as const
            ).map(([value, label, detail]) => (
              <label
                key={value}
                className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-xs transition ${
                  timing === value
                    ? 'border-amber-500 bg-amber-50/70 ring-1 ring-amber-500'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <input
                  type="radio"
                  name="ai_timing"
                  value={value}
                  checked={timing === value}
                  onChange={() => setTiming(value)}
                  className="mt-0.5 h-4 w-4 text-amber-600 focus:ring-amber-500"
                />
                <span>
                  <span className="block font-bold text-slate-900">{label}</span>
                  <span className="mt-0.5 block text-slate-600">{detail}</span>
                </span>
              </label>
            ))}
          </fieldset>
        ) : null}

        {aiPickerMode === 'start_verdict' ? (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                checked={includeJudges}
                disabled={submitted.length === 0}
                onChange={(e) => setIncludeJudgesChoice(e.target.checked)}
                aria-describedby="ai-include-judges-detail"
                className="mt-0.5 h-4 w-4 rounded text-amber-600 focus:ring-amber-500"
              />
              <span className="font-bold text-slate-900">
                Include the Judges&apos; scores and comments
              </span>
            </label>
            <p id="ai-include-judges-detail" className="mt-1 pl-7">
              {submitted.length === 0
                ? 'No Judges have submitted yet, so this run is blind.'
                : includeJudges
                  ? `Using ${submitted.length} of ${total} Judges.`
                  : 'This run is blind.'}
              {submitted.length > 0 && waiting.length > 0
                ? ` Not submitted yet: ${waiting.map((j) => j.name).join(', ')}.`
                : null}
            </p>
          </div>
        ) : null}

        {runsNow ? (
          <p className="mt-3 text-xs text-slate-700">
            Tone: <strong>{isAdult ? 'Adult (18+)' : 'Family friendly'}</strong>.
            {isAdult && judgesBlind
              ? ' A blind run knows no Judge names, so it only roasts prawns and peelers.'
              : null}
          </p>
        ) : null}

        {aiModelsLoading && !isWaiting ? (
          <div
            role="status"
            aria-live="polite"
            className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs font-medium text-slate-600"
          >
            Loading models…
          </div>
        ) : aiModelsError && !isWaiting ? (
          <div className="mt-4 space-y-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900">
            <p className="font-semibold">
              Couldn&apos;t load any models: {aiModelsError}
            </p>
            <button
              type="button"
              onClick={() => void loadLiveAiModels()}
              className="rounded-lg bg-rose-700 px-3 py-1.5 font-semibold text-white hover:bg-rose-800"
            >
              Retry loading models
            </button>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!selectedAiModelId && !isWaiting) return
              const fd = new FormData()
              fd.set('competition_id', competition.id)
              // While waiting no model is shown, so none is chosen: the saved one is kept.
              if (!isWaiting) fd.set('model_id', selectedAiModelId)
              if (aiPickerMode === 'start_judging') {
                fd.set('ai_timing', timing)
                runAction(
                  'start-judging',
                  () => startJudgingAction(fd),
                  isWaiting
                    ? 'Judging started! 🤖 Judge Robo-Prawn is waiting. Start it from the Results tab when you are ready.'
                    : `Judging started! 🤖 Judge Robo-Prawn (${selectedAiModelId}) is now judging in the background.`,
                  () => aiModelDialogRef.current?.close(),
                )
              } else if (aiPickerMode === 'start_verdict') {
                fd.set('include_judges', String(includeJudges))
                runAction(
                  'start-ai-verdict',
                  () => startAiVerdictAction(fd),
                  `🤖 Judge Robo-Prawn (${selectedAiModelId}) is now judging in the background!`,
                  () => aiModelDialogRef.current?.close(),
                )
              } else {
                runAction(
                  'save-ai-model',
                  () => saveAiJudgeModelSelectionAction(fd),
                  `🤖 Selected model: ${selectedAiModelId}`,
                  () => aiModelDialogRef.current?.close(),
                )
              }
            }}
            className="mt-4 space-y-4"
          >
            {!isWaiting &&
            recommendedModel &&
            selectedAiModelId !== recommendedModel.id ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                <p>
                  <strong>{recommendedModel.displayName}</strong> agreed best
                  with your past results.
                </p>
                <button
                  type="button"
                  onClick={() => setSelectedAiModelId(recommendedModel.id)}
                  className="rounded-lg border border-emerald-300 bg-white px-3 py-1.5 font-semibold text-emerald-900 hover:bg-emerald-100"
                >
                  Use recommended
                </button>
              </div>
            ) : null}

            <div
              hidden={isWaiting}
              className="max-h-80 space-y-2 overflow-y-auto pr-1"
            >
              {aiModels.map((model) => {
                const isSelected = selectedAiModelId === model.id
                const failureWarning = aiModelFailureWarnings[model.id]
                return (
                  <label
                    key={model.id}
                    className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-xs transition ${
                      isSelected
                        ? 'border-amber-500 bg-amber-50/70 ring-1 ring-amber-500'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="radio"
                      name="model_id"
                      value={model.id}
                      checked={isSelected}
                      onChange={() => setSelectedAiModelId(model.id)}
                      className="mt-0.5 h-4 w-4 text-amber-600 focus:ring-amber-500"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="flex flex-wrap items-center gap-2 font-bold text-slate-900">
                          {model.displayName}
                          {model.id === recommendedModel?.id ? (
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-900">
                              Recommended
                            </span>
                          ) : null}
                          {isClaudeModel(model.id) ? (
                            <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-900">
                              Backup
                            </span>
                          ) : null}
                        </span>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                          {model.contextSizeLabel}
                        </span>
                      </div>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                        {model.id}
                      </p>
                      <p className="mt-1 text-slate-600">{model.description}</p>
                      {failureWarning ? (
                        <p
                          data-testid={`ai-model-warning-${model.id}`}
                          className="mt-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-900"
                        >
                          ⚠️ {failureWarning}
                        </p>
                      ) : null}
                    </div>
                  </label>
                )
              })}
            </div>

            {!isWaiting && aiModelsNotices.length > 0 ? (
              <ul className="space-y-1 text-xs text-slate-600">
                {aiModelsNotices.map((notice) => (
                  <li key={notice}>{notice}</li>
                ))}
              </ul>
            ) : null}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={
                  isActionPending('save-ai-model') ||
                  isActionPending('start-judging') ||
                  isActionPending('start-ai-verdict')
                }
                onClick={() => aiModelDialogRef.current?.close()}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 disabled:opacity-60"
              >
                Cancel
              </button>
              <PendingButton
                type="submit"
                pending={
                  isActionPending('save-ai-model') ||
                  isActionPending('start-judging') ||
                  isActionPending('start-ai-verdict')
                }
                disabled={(!selectedAiModelId && !isWaiting) || isPending}
                pendingLabel={
                  aiPickerMode === 'start_judging' ||
                  aiPickerMode === 'start_verdict'
                    ? 'Starting…'
                    : 'Saving…'
                }
                className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
              >
                {aiPickerMode === 'start_judging'
                  ? isWaiting
                    ? 'Start Judging'
                    : 'Start Judging & AI Verdict'
                  : aiPickerMode === 'start_verdict'
                    ? 'Start AI Verdict'
                    : 'Save Model Selection'}
              </PendingButton>
            </div>
          </form>
        )}
      </dialog>
    </>
  )
}
