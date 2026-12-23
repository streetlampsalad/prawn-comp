'use client'

import { PendingButton } from '@/components/pending-button'
import { GEMINI_MODELS } from '@/lib/gemini/models'
import { startJudgingAction } from '@/app/host/actions/judging'
import { startAiVerdictAction, saveAiJudgeModelSelectionAction } from '@/app/host/actions/ai-judge'
import { useHostCompetition } from './host-competition-context'
import { handleBackdropClose } from './host-competition-state'

export function AiModelPickerDialog() {
  const {
    competition,
    isPending,
    aiModelDialogRef,
    aiPickerMode,
    aiModels,
    aiModelsLoading,
    aiModelsError,
    selectedAiModelId,
    setSelectedAiModelId,
    aiModelFailureWarnings,
    loadLiveAiModels,
    isActionPending,
    runAction,
  } = useHostCompetition()
  // A Competition keeps its saved model, so a newer recommendation has to be pointed out.
  const recommendedModel = aiModels.find((m) => m.id === GEMINI_MODELS.judgeDefault)
  return (
    <>
      {/* AI Judge Live Gemini Model Picker Dialog (Issue #33) */}
      <dialog
        ref={aiModelDialogRef}
        closedby="any"
        onClick={(e) => handleBackdropClose(e, aiModelDialogRef.current)}
        className="m-auto w-full max-w-lg rounded-2xl border border-amber-200 bg-white p-5 shadow-xl backdrop:bg-slate-900/50"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              🤖 Choose Gemini Model for Judge Robo-Prawn
            </h3>
            <p className="mt-0.5 text-xs text-slate-600">
              Fetched live from Gemini. Showing multimodal models capable of
              judging photos and videos, newest first.
            </p>
          </div>
          <a
            href="https://aistudio.google.com/usage"
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            Check usage &amp; limits ↗
          </a>
        </div>

        {aiModelsLoading ? (
          <div
            role="status"
            aria-live="polite"
            className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs font-medium text-slate-600"
          >
            Loading live Gemini models…
          </div>
        ) : aiModelsError ? (
          <div className="mt-4 space-y-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900">
            <p className="font-semibold">
              Couldn&apos;t load Gemini models: {aiModelsError}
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
              if (!selectedAiModelId) return
              const fd = new FormData()
              fd.set('competition_id', competition.id)
              fd.set('model_id', selectedAiModelId)
              if (aiPickerMode === 'start_judging') {
                runAction(
                  'start-judging',
                  () => startJudgingAction(fd),
                  `Judging started! 🤖 Judge Robo-Prawn (${selectedAiModelId}) is now judging in the background.`,
                  () => aiModelDialogRef.current?.close(),
                )
              } else if (aiPickerMode === 'start_verdict') {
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
                  `🤖 Selected Gemini model: ${selectedAiModelId}`,
                  () => aiModelDialogRef.current?.close(),
                )
              }
            }}
            className="mt-4 space-y-4"
          >
            {recommendedModel && selectedAiModelId !== recommendedModel.id ? (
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

            <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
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
                disabled={!selectedAiModelId || isPending}
                pendingLabel={
                  aiPickerMode === 'start_judging' ||
                  aiPickerMode === 'start_verdict'
                    ? 'Starting…'
                    : 'Saving…'
                }
                className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
              >
                {aiPickerMode === 'start_judging'
                  ? 'Start Judging & AI Verdict'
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
