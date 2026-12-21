'use client'

import Link from 'next/link'
import { PendingButton } from '@/components/pending-button'
import {
  addJudgeAction,
  regenerateJudgeLinkAction,
  reopenJudgeScorecardAction,
  toggleExcludeScorecardAction,
  deleteJudgeAction,
  replaceJudgeAction,
} from '@/app/host/actions/judging'
import {
  computeJudgeProgress,
  buildWhatsAppInviteUrl,
} from '@/lib/competition/domain'
import { useHostCompetition } from './host-competition-context'
import { handleBackdropClose } from './host-competition-state'

export function JudgesTab() {
  const {
    competition,
    peelers,
    judges,
    scores,
    isJudging,
    isClosed,
    isPending,
    whatsAppDialogRef,
    whatsAppJudgeName,
    whatsAppPhone,
    setWhatsAppPhone,
    whatsAppMessage,
    setWhatsAppMessage,
    replaceJudgeDialogRef,
    replacingJudge,
    replaceName,
    setReplaceName,
    replacePhone,
    setReplacePhone,
    replaceNominatorId,
    setReplaceNominatorId,
    copiedJudgeId,
    prawnIds,
    criterionIds,
    isActionPending,
    runAction,
    handleCopyInviteLink,
    openWhatsAppModal,
    openReplaceJudgeModal,
    nominatedPeelerIds,
  } = useHostCompetition()
  return (
    <>
      {/* 3. Judges & Progress Dashboard (Issues #6, #7, #14, #17, #18, #19) */}
      <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
        <h2 className="text-lg font-bold tracking-tight text-slate-900">
          Judges ({judges.length})
        </h2>
        <p className="mt-0.5 text-xs text-slate-600">
          Each Peeler nominates one <strong>Nominated Judge</strong>. You can
          also add <strong>Bonus Judges</strong> (no Nominator). All Scorecards
          count equally.
        </p>

        {!isClosed ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const form = e.currentTarget
              const fd = new FormData(form)
              fd.set('competition_id', competition.id)
              runAction(
                'add-judge',
                async () => {
                  const res = await addJudgeAction(fd)
                  if (res.ok) form.reset()
                  return res
                },
                'Judge added with a unique Invite Link.',
              )
            }}
            className="mt-4 grid grid-cols-1 gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5 sm:grid-cols-4"
          >
            <div>
              <label
                htmlFor="judge-name"
                className="block text-xs font-semibold text-slate-700"
              >
                Judge Name *
              </label>
              <input
                id="judge-name"
                name="name"
                type="text"
                required
                placeholder="e.g. Uncle Bob"
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
              />
            </div>

            <div>
              <label
                htmlFor="judge-phone"
                className="block text-xs font-semibold text-slate-700"
              >
                Phone (optional, for WhatsApp)
              </label>
              <input
                id="judge-phone"
                name="phone"
                type="tel"
                placeholder="+61 4..."
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
              />
            </div>

            <div>
              <label
                htmlFor="judge-nominator"
                className="block text-xs font-semibold text-slate-700"
              >
                Nominator (or Bonus Judge)
              </label>
              <select
                id="judge-nominator"
                name="nominator_peeler_id"
                defaultValue=""
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
              >
                <option value="">Bonus Judge (no Nominator)</option>
                {peelers.map((pe) => {
                  const alreadyNominated = nominatedPeelerIds.has(pe.id)
                  return (
                    <option
                      key={pe.id}
                      value={pe.id}
                      disabled={alreadyNominated}
                    >
                      Nominated by {pe.name}
                      {alreadyNominated ? ' (already nominated a judge)' : ''}
                    </option>
                  )
                })}
              </select>
            </div>

            <div className="flex items-end">
              <PendingButton
                type="submit"
                pending={isActionPending('add-judge')}
                disabled={isPending}
                pendingLabel="Adding…"
                className="w-full rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
              >
                Add Judge
              </PendingButton>
            </div>
          </form>
        ) : null}

        {judges.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
            No Judges added yet.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200">
            {judges.map((judge) => {
              const judgeScores = scores.filter((s) => s.judge_id === judge.id)
              const progress = computeJudgeProgress({
                openedAt: judge.opened_at,
                submittedAt: judge.submitted_at,
                prawnIds,
                criterionIds,
                judgeScores,
              })

              return (
                <li key={judge.id} className="space-y-2.5 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">
                          {judge.name}
                        </span>
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                          {judge.nominator_name
                            ? `Nominated by ${judge.nominator_name}`
                            : 'Bonus Judge'}
                        </span>
                        {judge.entered_by_host ? (
                          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                            Entered by Host
                          </span>
                        ) : null}
                        {judge.excluded ? (
                          <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-800">
                            Excluded Scorecard
                          </span>
                        ) : null}
                      </div>
                      {judge.phone ? (
                        <p className="mt-0.5 text-xs text-slate-500">
                          Phone: {judge.phone}
                        </p>
                      ) : null}
                    </div>

                    {/* Judge Status Badge (Issue #14) */}
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${
                        progress.kind === 'submitted'
                          ? 'bg-emerald-100 text-emerald-900'
                          : progress.kind === 'in_progress'
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {progress.label}
                    </span>
                  </div>

                  {/* Per-judge Action Bar */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <PendingButton
                      type="button"
                      pendingLabel="Copying…"
                      onClick={() => handleCopyInviteLink(judge)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      {copiedJudgeId === judge.id
                        ? '✓ Link Copied'
                        : 'Copy Invite Link'}
                    </PendingButton>

                    <button
                      type="button"
                      onClick={() => openWhatsAppModal(judge)}
                      className="rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      Send on WhatsApp
                    </button>

                    <PendingButton
                      type="button"
                      pending={isActionPending(`regen-judge:${judge.id}`)}
                      disabled={isPending}
                      pendingLabel="Revoking…"
                      onClick={() => {
                        const fd = new FormData()
                        fd.set('competition_id', competition.id)
                        fd.set('judge_id', judge.id)
                        runAction(
                          `regen-judge:${judge.id}`,
                          () => regenerateJudgeLinkAction(fd),
                          `Revoked old link and generated a new Invite Link for ${judge.name}.`,
                        )
                      }}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                    >
                      Revoke &amp; New Link
                    </PendingButton>

                    {!judge.submitted_at && !isClosed ? (
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => openReplaceJudgeModal(judge)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                      >
                        Replace Judge…
                      </button>
                    ) : null}

                    {isJudging ? (
                      <Link
                        href={`/host/competitions/${competition.id}/judges/${judge.id}/scorecard`}
                        className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                      >
                        Enter Scorecard for Judge
                      </Link>
                    ) : null}

                    {judge.submitted_at && isJudging ? (
                      <PendingButton
                        type="button"
                        pending={isActionPending(`reopen-judge:${judge.id}`)}
                        disabled={isPending}
                        pendingLabel="Reopening…"
                        onClick={() => {
                          const fd = new FormData()
                          fd.set('competition_id', competition.id)
                          fd.set('judge_id', judge.id)
                          runAction(
                            `reopen-judge:${judge.id}`,
                            () => reopenJudgeScorecardAction(fd),
                            `Reopened ${judge.name}'s Scorecard for editing.`,
                          )
                        }}
                        className="rounded-lg border border-amber-300 px-2.5 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-50 disabled:opacity-60"
                      >
                        Reopen Scorecard
                      </PendingButton>
                    ) : null}

                    {judge.submitted_at ? (
                      <PendingButton
                        type="button"
                        disabled={isPending}
                        onClick={() => {
                          const fd = new FormData()
                          fd.set('competition_id', competition.id)
                          fd.set('judge_id', judge.id)
                          fd.set('excluded', String(!judge.excluded))
                          runAction(
                            `exclude-judge:${judge.id}`,
                            () => toggleExcludeScorecardAction(fd),
                            judge.excluded
                              ? `Restored ${judge.name}'s Scorecard.`
                              : `Excluded ${judge.name}'s Scorecard from results.`,
                            undefined,
                            {
                              type: 'judge-excluded',
                              judgeId: judge.id,
                              excluded: !judge.excluded,
                            },
                          )
                        }}
                        className="rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                      >
                        {judge.excluded
                          ? 'Include Scorecard'
                          : 'Exclude Scorecard'}
                      </PendingButton>
                    ) : (
                      <PendingButton
                        type="button"
                        pending={isActionPending(`delete-judge:${judge.id}`)}
                        disabled={isPending}
                        pendingLabel="Removing…"
                        onClick={() => {
                          const fd = new FormData()
                          fd.set('competition_id', competition.id)
                          fd.set('judge_id', judge.id)
                          runAction(
                            `delete-judge:${judge.id}`,
                            () => deleteJudgeAction(fd),
                            `Removed Judge ${judge.name}.`,
                          )
                        }}
                        className="rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                      >
                        Remove
                      </PendingButton>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {/* WhatsApp Invite Modal (Issue #7) */}
      <dialog
        ref={whatsAppDialogRef}
        closedby="any"
        onClick={(e) => handleBackdropClose(e, whatsAppDialogRef.current)}
        className="m-auto w-full max-w-md rounded-2xl border border-amber-200 bg-white p-5 shadow-xl backdrop:bg-slate-900/50"
      >
        <h3 className="text-base font-bold text-slate-900">
          Send Invite Link on WhatsApp
          {whatsAppJudgeName ? ` to ${whatsAppJudgeName}` : ''}
        </h3>
        <p className="mt-1 text-xs text-slate-600">
          Edit the message below if you like, then tap Open WhatsApp.
        </p>

        <div className="mt-3 space-y-3">
          <div>
            <label
              htmlFor="wa-phone"
              className="block text-xs font-semibold text-slate-700"
            >
              Phone Number (optional — leave blank to pick chat in WhatsApp)
            </label>
            <input
              id="wa-phone"
              type="tel"
              value={whatsAppPhone}
              onChange={(e) => setWhatsAppPhone(e.target.value)}
              placeholder="+61 4..."
              className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="wa-msg"
              className="block text-xs font-semibold text-slate-700"
            >
              Message
            </label>
            <textarea
              id="wa-msg"
              rows={5}
              value={whatsAppMessage}
              onChange={(e) => setWhatsAppMessage(e.target.value)}
              className="mt-1 block w-full rounded-xl border border-slate-300 p-3 text-xs leading-relaxed"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => whatsAppDialogRef.current?.close()}
              className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <a
              href={buildWhatsAppInviteUrl({
                phone: whatsAppPhone,
                message: whatsAppMessage,
              })}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => whatsAppDialogRef.current?.close()}
              className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Open WhatsApp →
            </a>
          </div>
        </div>
      </dialog>

      {/* Replace Judge Modal (Issue #19) */}
      <dialog
        ref={replaceJudgeDialogRef}
        closedby="any"
        onClick={(e) => handleBackdropClose(e, replaceJudgeDialogRef.current)}
        className="m-auto w-full max-w-md rounded-2xl border border-amber-200 bg-white p-5 shadow-xl backdrop:bg-slate-900/50"
      >
        <h3 className="text-base font-bold text-slate-900">
          Replace Judge {replacingJudge ? `(${replacingJudge.name})` : ''}
        </h3>
        <p className="mt-1 text-xs text-slate-600">
          Transfers their nomination to the replacement and issues a brand-new
          Invite Link. The old link stops working immediately.
        </p>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!replacingJudge) return
            const fd = new FormData()
            fd.set('competition_id', competition.id)
            fd.set('judge_id', replacingJudge.id)
            fd.set('name', replaceName)
            fd.set('phone', replacePhone)
            fd.set('nominator_peeler_id', replaceNominatorId)
            runAction(
              'replace-judge',
              () => replaceJudgeAction(fd),
              'Judge replaced and new Invite Link issued.',
              () => replaceJudgeDialogRef.current?.close(),
            )
          }}
          className="mt-3 space-y-3"
        >
          <div>
            <label
              htmlFor="rep-name"
              className="block text-xs font-semibold text-slate-700"
            >
              Replacement Judge Name *
            </label>
            <input
              id="rep-name"
              type="text"
              required
              value={replaceName}
              onChange={(e) => setReplaceName(e.target.value)}
              className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="rep-phone"
              className="block text-xs font-semibold text-slate-700"
            >
              Phone Number (optional)
            </label>
            <input
              id="rep-phone"
              type="tel"
              value={replacePhone}
              onChange={(e) => setReplacePhone(e.target.value)}
              className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="rep-nom"
              className="block text-xs font-semibold text-slate-700"
            >
              Nominator
            </label>
            <select
              id="rep-nom"
              value={replaceNominatorId}
              onChange={(e) => setReplaceNominatorId(e.target.value)}
              className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">Bonus Judge (no Nominator)</option>
              {peelers.map((pe) => {
                const usedByOther =
                  nominatedPeelerIds.has(pe.id) &&
                  replacingJudge?.nominator_peeler_id !== pe.id
                return (
                  <option key={pe.id} value={pe.id} disabled={usedByOther}>
                    Nominated by {pe.name}
                  </option>
                )
              })}
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={isActionPending('replace-judge')}
              onClick={() => replaceJudgeDialogRef.current?.close()}
              className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 disabled:opacity-60"
            >
              Cancel
            </button>
            <PendingButton
              type="submit"
              pending={isActionPending('replace-judge')}
              disabled={isPending}
              pendingLabel="Replacing…"
              className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
            >
              Replace &amp; Issue New Link
            </PendingButton>
          </div>
        </form>
      </dialog>
    </>
  )
}
