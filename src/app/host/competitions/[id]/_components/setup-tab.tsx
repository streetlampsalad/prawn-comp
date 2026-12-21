'use client'

import { PendingButton } from '@/components/pending-button'
import {
  updateCompetitionDetailsAction,
  updateCompetitionLocationAction,
  removeWelcomeBannerAction,
  updateCompetitionRulesAction,
} from '@/app/host/actions/competition'
import { startJudgingAction, toggleDisqualifyPrawnAction } from '@/app/host/actions/judging'
import {
  addPrawnAction,
  updatePrawnLabelAction,
  deletePrawnAction,
  deletePrawnMediaAction,
  addCriterionAction,
  updateCriterionAction,
  moveCriterionAction,
  deleteCriterionAction,
} from '@/app/host/actions/setup'
import { getAvailablePrawnLabels } from '@/lib/competition/domain'
import { useHostCompetition } from './host-competition-context'
import { AiJudgePanel } from './ai-judge-panel'
import { AiModelPickerDialog } from './ai-model-picker-dialog'

export function SetupTab() {
  const {
    competition,
    peelers,
    criteria,
    prawns,
    geminiApiKeyConfigured,
    isSetup,
    isPending,
    openAiModelPicker,
    editingCriterionId,
    setEditingCriterionId,
    editCritName,
    setEditCritName,
    editCritDesc,
    setEditCritDesc,
    editCritWeight,
    setEditCritWeight,
    uploadingPrawnId,
    uploadingBanner,
    locationNickname,
    setLocationNickname,
    locationAddress,
    locationPlaceId,
    locationLat,
    locationLng,
    addressQuery,
    addressSuggestions,
    addressSearchLoading,
    addressSearchError,
    handleAddressQueryChange,
    handleSelectAddressSuggestion,
    handleClearLocationAddress,
    checklist,
    isActionPending,
    runAction,
    handleMediaUpload,
    handleWelcomeBannerUpload,
    availablePeelersForPrawns,
    usedPrawnLabels,
    nextFreePrawnLabel,
    availableAddPrawnLabels,
  } = useHostCompetition()
  return (
    <>
      {/* 1. Competition Header & Stage Controls (Issues #4, #8, #15) */}
      <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const fd = new FormData(e.currentTarget)
            fd.set('competition_id', competition.id)
            runAction(
              'save-details',
              () => updateCompetitionDetailsAction(fd),
              'Competition details saved.',
            )
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label
                htmlFor="edit-comp-name"
                className="block text-xs font-semibold text-slate-700"
              >
                Competition Name *
              </label>
              <input
                id="edit-comp-name"
                name="name"
                type="text"
                required
                defaultValue={competition.name}
                className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold text-slate-900 focus:border-amber-600 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="edit-comp-year"
                className="block text-xs font-semibold text-slate-700"
              >
                Year *
              </label>
              <input
                id="edit-comp-year"
                name="year"
                type="number"
                required
                defaultValue={competition.year}
                className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-amber-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex-1">
              <label
                htmlFor="edit-comp-deadline"
                className="block text-xs font-semibold text-slate-700"
              >
                Advisory Deadline (shown to Judges, never auto-closes)
              </label>
              <input
                id="edit-comp-deadline"
                name="deadline"
                type="datetime-local"
                defaultValue={
                  competition.deadline
                    ? new Date(
                        new Date(competition.deadline).getTime() -
                          new Date(competition.deadline).getTimezoneOffset() *
                            60000,
                      )
                        .toISOString()
                        .slice(0, 16)
                    : ''
                }
                className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-amber-600 focus:outline-none"
              />
            </div>
            <PendingButton
              type="submit"
              pending={isActionPending('save-details')}
              disabled={isPending}
              pendingLabel="Saving…"
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
            >
              Save Details
            </PendingButton>
          </div>
        </form>

        {/* Optional Location (Issue #71 — editable in any stage; never flags Reveal out of date) */}
        <div className="mt-5 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                📍 Location (optional)
              </h2>
              <p className="text-xs text-slate-600">
                Only the <strong>Nickname</strong> is ever shown on screen or
                spoken by the announcer. The address and coordinates are kept
                private to look up competition-day weather and local context for
                the Reveal.
              </p>
            </div>
            {locationNickname || locationAddress || locationPlaceId ? (
              <PendingButton
                type="button"
                pending={isActionPending('clear-location')}
                disabled={isPending}
                pendingLabel="Clearing…"
                onClick={() => {
                  runAction(
                    'clear-location',
                    async () => {
                      const res = await updateCompetitionLocationAction({
                        competitionId: competition.id,
                        nickname: null,
                        address: null,
                        placeId: null,
                        lat: null,
                        lng: null,
                      })
                      if ('ok' in res && res.ok) {
                        setLocationNickname('')
                        handleClearLocationAddress()
                      }
                      return res
                    },
                    'Competition Location cleared.',
                  )
                }}
                className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60"
              >
                Clear Location
              </PendingButton>
            ) : null}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              runAction(
                'save-location',
                () =>
                  updateCompetitionLocationAction({
                    competitionId: competition.id,
                    nickname: locationNickname,
                    address: locationAddress,
                    placeId: locationPlaceId,
                    lat: locationLat,
                    lng: locationLng,
                  }),
                'Competition Location saved.',
              )
            }}
            className="mt-3 space-y-3"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="edit-comp-location-nickname"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Location Nickname (spoken &amp; shown in Reveal)
                </label>
                <input
                  id="edit-comp-location-nickname"
                  type="text"
                  value={locationNickname}
                  onChange={(e) => setLocationNickname(e.target.value)}
                  placeholder="e.g. Nan's backyard"
                  className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-amber-600 focus:outline-none"
                />
              </div>

              <div className="relative">
                <label
                  htmlFor="edit-comp-location-search"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Search Address (Google Places — private, never spoken)
                </label>
                <input
                  id="edit-comp-location-search"
                  type="text"
                  value={addressQuery}
                  onChange={(e) => handleAddressQueryChange(e.target.value)}
                  placeholder="Type an address or suburb to search…"
                  autoComplete="off"
                  className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-amber-600 focus:outline-none"
                />
                {addressSearchLoading ? (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Searching Google Places…
                  </p>
                ) : null}
                {addressSearchError ? (
                  <p className="mt-1 text-[11px] text-rose-700">
                    {addressSearchError}
                  </p>
                ) : null}
                {addressSuggestions.length > 0 ? (
                  <ul
                    role="listbox"
                    aria-label="Address suggestions"
                    className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg"
                  >
                    {addressSuggestions.map((s) => (
                      <li key={s.placeId}>
                        <button
                          type="button"
                          onClick={() => void handleSelectAddressSuggestion(s)}
                          className="block w-full px-3 py-2 text-left text-xs hover:bg-amber-50"
                        >
                          <span className="block font-semibold text-slate-900">
                            {s.primaryText}
                          </span>
                          {s.secondaryText ? (
                            <span className="block text-[11px] text-slate-500">
                              {s.secondaryText}
                            </span>
                          ) : null}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-xs text-slate-600">
                {locationAddress ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-slate-800">
                      <span className="font-semibold">Selected Address:</span>{' '}
                      {locationAddress}
                      {locationLat !== null && locationLng !== null ? (
                        <span className="ml-1.5 text-[11px] text-slate-500">
                          ({locationLat.toFixed(4)}, {locationLng.toFixed(4)})
                        </span>
                      ) : null}
                    </span>
                    <button
                      type="button"
                      onClick={handleClearLocationAddress}
                      className="text-xs font-medium text-rose-700 hover:underline"
                    >
                      Remove address
                    </button>
                  </div>
                ) : (
                  <span className="text-slate-500">
                    No street address selected (you can still save a nickname on
                    its own).
                  </span>
                )}
              </div>

              <PendingButton
                type="submit"
                pending={isActionPending('save-location')}
                disabled={isPending}
                pendingLabel="Saving…"
                className="shrink-0 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
              >
                Save Location
              </PendingButton>
            </div>
          </form>
        </div>

        {/* Optional Welcome Banner (Issue #27 — editable in every stage) */}
        <div className="mt-5 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Welcome Banner (optional)
              </h2>
              <p className="text-xs text-slate-600">
                Shown at the top of the Judge welcome screen. Automatically
                shrunk, stripped of metadata, and served via a private expiring
                link. Editable in any stage.
              </p>
            </div>
            {competition.welcome_banner_path ? (
              <PendingButton
                type="button"
                pending={isActionPending('remove-banner')}
                disabled={isPending || uploadingBanner}
                pendingLabel="Removing…"
                onClick={() => {
                  const fd = new FormData()
                  fd.set('competition_id', competition.id)
                  runAction(
                    'remove-banner',
                    () => removeWelcomeBannerAction(fd),
                    'Welcome Banner removed.',
                  )
                }}
                className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60"
              >
                Remove Banner
              </PendingButton>
            ) : null}
          </div>

          {competition.welcome_banner_url ? (
            <div className="mt-3 overflow-hidden rounded-xl border border-amber-200/80 bg-slate-950">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={competition.welcome_banner_url}
                alt={`${competition.name} Welcome Banner`}
                className="mx-auto block h-auto max-h-96 w-full object-contain"
              />
            </div>
          ) : null}

          <form
            onSubmit={handleWelcomeBannerUpload}
            className="mt-3 flex flex-col gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-3 sm:flex-row sm:items-center"
          >
            <input
              type="file"
              name="banner_file"
              accept="image/*"
              required
              aria-label="Upload Welcome Banner image"
              className="min-w-0 flex-1 text-xs text-slate-700 file:mr-2 file:rounded-lg file:border-0 file:bg-amber-100 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-amber-900"
            />
            <PendingButton
              type="submit"
              pending={uploadingBanner}
              disabled={uploadingBanner || isPending}
              pendingLabel="Uploading…"
              className="shrink-0 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {competition.welcome_banner_path
                ? 'Replace Banner'
                : 'Upload Banner'}
            </PendingButton>
          </form>
        </div>
      </section>

      {isSetup ? (
        <>
          <AiJudgePanel />
          <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
            <div>
              <div className="space-y-3">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      Ready to Start Judging?
                    </h2>
                    <p className="text-xs text-slate-600">
                      Starting locks Prawns, Prawn Labels, Media, Criteria,
                      Weights, and Rules, and activates Judge Invite Links.
                    </p>
                  </div>
                  <PendingButton
                    type="button"
                    pending={isActionPending('start-judging')}
                    disabled={!checklist.ready || isPending}
                    pendingLabel="Starting…"
                    onClick={() => {
                      if (
                        competition.ai_judge_enabled &&
                        geminiApiKeyConfigured
                      ) {
                        openAiModelPicker('start_judging')
                        return
                      }
                      const fd = new FormData()
                      fd.set('competition_id', competition.id)
                      runAction(
                        'start-judging',
                        () => startJudgingAction(fd),
                        'Judging started! Judge Invite Links are now active.',
                      )
                    }}
                    className="shrink-0 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Start Judging
                  </PendingButton>
                </div>

                {!checklist.ready ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-amber-950">
                    <p className="font-semibold">
                      Complete these items before starting Judging:
                    </p>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4">
                      {checklist.unmetReasons.map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p className="text-xs font-medium text-emerald-700">
                    ✓ All preconditions met. Every Prawn has a unique Label and
                    every Peeler has a Nominated Judge.
                  </p>
                )}
              </div>
            </div>
          </section>
        </>
      ) : null}

      {/* 4. Prawns & Media Section (Issues #5, #17, #26) */}
      <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold tracking-tight text-slate-900">
              Prawns &amp; Media ({prawns.length})
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              One Prawn per Peeler, each with a unique Prawn Label (A–Z)
              matching the plate. Photos are automatically shrunk and stripped
              of metadata; videos are capped at 50 MB.
            </p>
          </div>
        </div>

        {isSetup ? (
          availablePeelersForPrawns.length > 0 &&
          availableAddPrawnLabels.length > 0 ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const fd = new FormData(e.currentTarget)
                fd.set('competition_id', competition.id)
                runAction(
                  'add-prawn',
                  () => addPrawnAction(fd),
                  'Prawn added for Peeler.',
                )
              }}
              className="mt-4 flex flex-wrap items-end gap-2"
            >
              <div className="min-w-[160px] flex-1">
                <label
                  htmlFor="add-prawn-peeler"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Peeler *
                </label>
                <select
                  id="add-prawn-peeler"
                  name="peeler_id"
                  required
                  key={availablePeelersForPrawns[0]?.id ?? 'none'}
                  defaultValue={availablePeelersForPrawns[0]?.id ?? ''}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  {availablePeelersForPrawns.map((pe) => (
                    <option key={pe.id} value={pe.id}>
                      {pe.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="w-32">
                <label
                  htmlFor="add-prawn-label"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Plate Letter *
                </label>
                <select
                  id="add-prawn-label"
                  name="label"
                  required
                  key={nextFreePrawnLabel ?? 'none'}
                  defaultValue={nextFreePrawnLabel ?? ''}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-900"
                >
                  {availableAddPrawnLabels.map((letter) => (
                    <option key={letter} value={letter}>
                      Prawn {letter}
                    </option>
                  ))}
                </select>
              </div>

              <PendingButton
                type="submit"
                pending={isActionPending('add-prawn')}
                disabled={isPending}
                pendingLabel="Adding…"
                className="rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
              >
                Add Peeler&apos;s Prawn
              </PendingButton>
            </form>
          ) : (
            <p className="mt-3 text-xs text-slate-500">
              {peelers.length === 0
                ? 'Add family Peelers on the main Host Dashboard first.'
                : availableAddPrawnLabels.length === 0
                  ? 'All 26 Prawn Labels (A–Z) are in use for this Competition.'
                  : 'Every Peeler in your family list has a Prawn in this Competition.'}
            </p>
          )
        ) : null}

        {prawns.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
            No Prawns entered yet.
          </p>
        ) : (
          <div className="mt-4 space-y-4">
            {prawns.map((prawn) => {
              const availableForThisPrawn = getAvailablePrawnLabels(
                usedPrawnLabels,
                prawn.label,
              )
              return (
                <div
                  key={prawn.id}
                  className="rounded-xl border border-slate-200 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {prawn.label ? (
                        <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-amber-100 text-xs font-bold text-amber-900">
                          {prawn.label}
                        </span>
                      ) : (
                        <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-rose-100 text-xs font-bold text-rose-800">
                          ?
                        </span>
                      )}
                      <div>
                        <p className="text-sm font-bold text-slate-900">
                          {prawn.peeler_name}&apos;s Prawn
                          {prawn.label
                            ? ` (Prawn ${prawn.label})`
                            : ' (No label yet)'}
                        </p>
                        <p className="text-xs text-slate-500">
                          {prawn.media.length} media item
                          {prawn.media.length === 1 ? '' : 's'}
                        </p>
                      </div>
                      {prawn.disqualified ? (
                        <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-800">
                          Disqualified (DQ)
                        </span>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {isSetup ? (
                        <div className="flex items-center gap-1.5">
                          <label
                            htmlFor={`prawn-label-${prawn.id}`}
                            className="text-xs font-medium text-slate-600"
                          >
                            Label:
                          </label>
                          <select
                            id={`prawn-label-${prawn.id}`}
                            aria-label={`Prawn Label for ${prawn.peeler_name}'s Prawn`}
                            value={prawn.label ?? ''}
                            disabled={isPending}
                            onChange={(e) => {
                              const nextLabel = e.target.value
                              if (!nextLabel || nextLabel === prawn.label)
                                return
                              const fd = new FormData()
                              fd.set('competition_id', competition.id)
                              fd.set('prawn_id', prawn.id)
                              fd.set('label', nextLabel)
                              runAction(
                                `label-prawn:${prawn.id}`,
                                () => updatePrawnLabelAction(fd),
                                `Updated ${prawn.peeler_name}'s Prawn to Prawn ${nextLabel}.`,
                                undefined,
                                {
                                  type: 'prawn-label',
                                  prawnId: prawn.id,
                                  label: nextLabel,
                                },
                              )
                            }}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-900 focus:border-amber-600 focus:outline-none disabled:opacity-60"
                          >
                            {!prawn.label ? (
                              <option value="">Choose…</option>
                            ) : null}
                            {availableForThisPrawn.map((letter) => (
                              <option key={letter} value={letter}>
                                Prawn {letter}
                              </option>
                            ))}
                          </select>
                          {isActionPending(`label-prawn:${prawn.id}`) ? (
                            <span className="text-xs font-medium text-amber-800">
                              Saving…
                            </span>
                          ) : null}
                        </div>
                      ) : null}

                      {!isSetup ? (
                        <PendingButton
                          type="button"
                          disabled={isPending}
                          onClick={() => {
                            const fd = new FormData()
                            fd.set('competition_id', competition.id)
                            fd.set('prawn_id', prawn.id)
                            fd.set('disqualified', String(!prawn.disqualified))
                            runAction(
                              `dq-prawn:${prawn.id}`,
                              () => toggleDisqualifyPrawnAction(fd),
                              prawn.disqualified
                                ? `Reinstated Prawn ${prawn.label ?? ''}.`
                                : `Disqualified Prawn ${prawn.label ?? ''}.`,
                              undefined,
                              {
                                type: 'prawn-disqualified',
                                prawnId: prawn.id,
                                disqualified: !prawn.disqualified,
                              },
                            )
                          }}
                          className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                        >
                          {prawn.disqualified
                            ? 'Undo Disqualify'
                            : 'Disqualify Prawn'}
                        </PendingButton>
                      ) : (
                        <PendingButton
                          type="button"
                          pending={isActionPending(`delete-prawn:${prawn.id}`)}
                          disabled={isPending}
                          pendingLabel="Removing…"
                          onClick={() => {
                            const fd = new FormData()
                            fd.set('competition_id', competition.id)
                            fd.set('prawn_id', prawn.id)
                            runAction(
                              `delete-prawn:${prawn.id}`,
                              () => deletePrawnAction(fd),
                              'Prawn removed.',
                            )
                          }}
                          className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                        >
                          Remove Prawn
                        </PendingButton>
                      )}
                    </div>
                  </div>

                  {/* Media Gallery */}
                  {prawn.media.length > 0 ? (
                    <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                      {prawn.media.map((m) => (
                        <div
                          key={m.id}
                          className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50"
                        >
                          {m.signed_url ? (
                            m.kind === 'video' ? (
                              <video
                                src={m.signed_url}
                                controls
                                playsInline
                                className="h-36 w-full bg-black object-cover"
                              />
                            ) : (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={m.signed_url}
                                alt={m.caption || 'Prawn photo'}
                                className="h-36 w-full object-cover"
                              />
                            )
                          ) : (
                            <div className="flex h-36 items-center justify-center text-xs text-slate-400">
                              Private media
                            </div>
                          )}
                          <div className="flex items-center justify-between gap-1 p-2">
                            <span className="truncate text-xs text-slate-600">
                              {m.caption ||
                                (m.kind === 'video' ? 'Video' : 'Photo')}
                            </span>
                            {isSetup ? (
                              <PendingButton
                                type="button"
                                pending={isActionPending(
                                  `delete-media:${m.id}`,
                                )}
                                disabled={isPending}
                                pendingLabel="Deleting…"
                                onClick={() => {
                                  const fd = new FormData()
                                  fd.set('competition_id', competition.id)
                                  fd.set('media_id', m.id)
                                  runAction(
                                    `delete-media:${m.id}`,
                                    () => deletePrawnMediaAction(fd),
                                    'Media removed.',
                                  )
                                }}
                                className="shrink-0 text-xs font-semibold text-rose-700 hover:underline disabled:opacity-60"
                              >
                                Delete
                              </PendingButton>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {/* Upload Media Form (only in Setup) */}
                  {isSetup ? (
                    <form
                      onSubmit={(e) => handleMediaUpload(e, prawn.id)}
                      className="mt-3 flex flex-col gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-3 sm:flex-row sm:items-center"
                    >
                      <input
                        type="file"
                        name="files"
                        accept="image/*,video/*"
                        multiple
                        required
                        aria-label={`Upload photos or videos for ${prawn.peeler_name}'s Prawn`}
                        className="text-xs text-slate-700 file:mr-2 file:rounded-lg file:border-0 file:bg-amber-100 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-amber-900"
                      />
                      <input
                        type="text"
                        name="caption"
                        placeholder="Optional caption…"
                        className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                      />
                      <PendingButton
                        type="submit"
                        pending={uploadingPrawnId === prawn.id}
                        disabled={uploadingPrawnId !== null}
                        pendingLabel="Uploading…"
                        className="shrink-0 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                      >
                        Upload Media
                      </PendingButton>
                    </form>
                  ) : null}
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* 5. Criteria & Weights Section (Issue #4) */}
      <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
        <h2 className="text-lg font-bold tracking-tight text-slate-900">
          Criteria &amp; Weights ({criteria.length})
        </h2>
        <p className="mt-0.5 text-xs text-slate-600">
          Judges score each Criterion from 1 to 10. Weight defaults to 1.{' '}
          {!isSetup ? 'Locked while Judging or Closed.' : ''}
        </p>

        {isSetup ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const form = e.currentTarget
              const fd = new FormData(form)
              fd.set('competition_id', competition.id)
              runAction(
                'add-criterion',
                async () => {
                  const res = await addCriterionAction(fd)
                  if (res.ok) form.reset()
                  return res
                },
                'Criterion added.',
              )
            }}
            className="mt-4 grid grid-cols-1 gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5 sm:grid-cols-4"
          >
            <div>
              <label
                htmlFor="crit-name"
                className="block text-xs font-semibold text-slate-700"
              >
                Criterion Name *
              </label>
              <input
                id="crit-name"
                name="name"
                type="text"
                required
                placeholder="e.g. Cleanliness"
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
              />
            </div>
            <div>
              <label
                htmlFor="crit-desc"
                className="block text-xs font-semibold text-slate-700"
              >
                Description (optional)
              </label>
              <input
                id="crit-desc"
                name="description"
                type="text"
                placeholder="No shell or vein left"
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
              />
            </div>
            <div>
              <label
                htmlFor="crit-weight"
                className="block text-xs font-semibold text-slate-700"
              >
                Weight *
              </label>
              <input
                id="crit-weight"
                name="weight"
                type="number"
                step="0.1"
                min="0.1"
                defaultValue="1"
                required
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
              />
            </div>
            <div className="flex items-end">
              <PendingButton
                type="submit"
                pending={isActionPending('add-criterion')}
                disabled={isPending}
                pendingLabel="Adding…"
                className="w-full rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
              >
                Add Criterion
              </PendingButton>
            </div>
          </form>
        ) : null}

        {criteria.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
            No Criteria added yet.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200">
            {criteria.map((c, idx) => (
              <li
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
              >
                {editingCriterionId === c.id && isSetup ? (
                  <div className="flex flex-1 flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={editCritName}
                      onChange={(e) => setEditCritName(e.target.value)}
                      className="rounded-lg border border-slate-300 px-2.5 py-1 text-sm"
                    />
                    <input
                      type="text"
                      value={editCritDesc}
                      onChange={(e) => setEditCritDesc(e.target.value)}
                      placeholder="Description"
                      className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1 text-sm"
                    />
                    <input
                      type="number"
                      step="0.1"
                      min="0.1"
                      value={editCritWeight}
                      onChange={(e) => setEditCritWeight(e.target.value)}
                      className="w-20 rounded-lg border border-slate-300 px-2.5 py-1 text-sm"
                    />
                    <PendingButton
                      type="button"
                      pending={isActionPending(`save-crit:${c.id}`)}
                      disabled={isPending}
                      pendingLabel="Saving…"
                      onClick={() => {
                        const fd = new FormData()
                        fd.set('competition_id', competition.id)
                        fd.set('criterion_id', c.id)
                        fd.set('name', editCritName)
                        fd.set('description', editCritDesc)
                        fd.set('weight', editCritWeight)
                        runAction(
                          `save-crit:${c.id}`,
                          async () => {
                            const res = await updateCriterionAction(fd)
                            if (res.ok) setEditingCriterionId(null)
                            return res
                          },
                          'Criterion updated.',
                        )
                      }}
                      className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-60"
                    >
                      Save
                    </PendingButton>
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => setEditingCriterionId(null)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs disabled:opacity-60"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">
                          {c.name}
                        </span>
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                          Weight ×{c.weight}
                        </span>
                      </div>
                      {c.description ? (
                        <p className="text-xs text-slate-500">
                          {c.description}
                        </p>
                      ) : null}
                    </div>

                    {isSetup ? (
                      <div className="flex items-center gap-1.5">
                        <PendingButton
                          type="button"
                          disabled={idx === 0 || isPending}
                          onClick={() => {
                            const fd = new FormData()
                            fd.set('competition_id', competition.id)
                            fd.set('criterion_id', c.id)
                            fd.set('direction', 'up')
                            runAction(
                              `move-crit:${c.id}:up`,
                              () => moveCriterionAction(fd),
                              undefined,
                              undefined,
                              {
                                type: 'criterion-moved',
                                criterionId: c.id,
                                direction: 'up',
                              },
                            )
                          }}
                          className="rounded-lg border border-slate-200 px-2 py-1 text-xs disabled:opacity-40"
                          aria-label="Move criterion up"
                        >
                          ↑
                        </PendingButton>
                        <PendingButton
                          type="button"
                          disabled={idx === criteria.length - 1 || isPending}
                          onClick={() => {
                            const fd = new FormData()
                            fd.set('competition_id', competition.id)
                            fd.set('criterion_id', c.id)
                            fd.set('direction', 'down')
                            runAction(
                              `move-crit:${c.id}:down`,
                              () => moveCriterionAction(fd),
                              undefined,
                              undefined,
                              {
                                type: 'criterion-moved',
                                criterionId: c.id,
                                direction: 'down',
                              },
                            )
                          }}
                          className="rounded-lg border border-slate-200 px-2 py-1 text-xs disabled:opacity-40"
                          aria-label="Move criterion down"
                        >
                          ↓
                        </PendingButton>
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => {
                            setEditingCriterionId(c.id)
                            setEditCritName(c.name)
                            setEditCritDesc(c.description ?? '')
                            setEditCritWeight(String(c.weight))
                          }}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 disabled:opacity-60"
                        >
                          Edit
                        </button>
                        <PendingButton
                          type="button"
                          pending={isActionPending(`delete-crit:${c.id}`)}
                          disabled={isPending}
                          pendingLabel="Removing…"
                          onClick={() => {
                            const fd = new FormData()
                            fd.set('competition_id', competition.id)
                            fd.set('criterion_id', c.id)
                            runAction(
                              `delete-crit:${c.id}`,
                              () => deleteCriterionAction(fd),
                              'Criterion removed.',
                            )
                          }}
                          className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 disabled:opacity-60"
                        >
                          Remove
                        </PendingButton>
                      </div>
                    ) : null}
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 6. Competition Rules Section (Issue #4) */}
      <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
        <h2 className="text-lg font-bold tracking-tight text-slate-900">
          Competition Rules
        </h2>
        <p className="mt-0.5 text-xs text-slate-600">
          Every Judge must read and confirm these Rules before scoring.
        </p>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            const fd = new FormData(e.currentTarget)
            fd.set('competition_id', competition.id)
            runAction(
              'save-rules',
              () => updateCompetitionRulesAction(fd),
              'Rules saved.',
            )
          }}
          className="mt-3 space-y-3"
        >
          <textarea
            name="rules"
            rows={5}
            readOnly={!isSetup}
            defaultValue={competition.rules}
            placeholder="Write the judging rules here (e.g. tail must stay intact, vein removed, no knives allowed)…"
            className="block w-full rounded-xl border border-slate-300 bg-white p-3 text-sm text-slate-900 read-only:bg-slate-50 focus:border-amber-600 focus:outline-none"
          />
          {isSetup ? (
            <PendingButton
              type="submit"
              pending={isActionPending('save-rules')}
              disabled={isPending}
              pendingLabel="Saving…"
              className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
            >
              Save Rules
            </PendingButton>
          ) : null}
        </form>
      </section>

      <AiModelPickerDialog />
    </>
  )
}
