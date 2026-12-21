'use client'

import { createContext, useContext } from 'react'
import {
  useHostCompetitionState,
  type HostCompetitionProps,
  type HostCompetitionState,
} from './host-competition-state'

const HostCompetitionContext = createContext<HostCompetitionState | null>(null)

export function useHostCompetition(): HostCompetitionState {
  const value = useContext(HostCompetitionContext)
  if (!value) {
    throw new Error(
      'useHostCompetition must be used inside <HostCompetitionProvider>.',
    )
  }
  return value
}

/** The live-status pill and the success / error banners shown above every tab. */
function HostCompetitionFrame() {
  const {
    isClosed,
    bannerError,
    bannerSuccess,
    liveState,
    lastUpdatedLabel,
    subscriptionPolicy,
  } = useHostCompetition()
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            role="status"
            aria-live="polite"
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
              liveState === 'live'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : liveState === 'reconnecting'
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : 'border-slate-200 bg-slate-100 text-slate-600'
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-2 w-2 rounded-full ${
                liveState === 'live'
                  ? 'animate-pulse bg-emerald-500 motion-reduce:animate-none'
                  : liveState === 'reconnecting'
                    ? 'bg-amber-500'
                    : 'bg-slate-400'
              }`}
            />
            <span>
              {liveState === 'live'
                ? subscriptionPolicy.subscribeRevealProgress
                  ? 'Reveal Generating'
                  : 'Live'
                : liveState === 'idle'
                  ? isClosed
                    ? 'Final'
                    : 'Setup'
                  : liveState === 'reconnecting'
                    ? 'Reconnecting…'
                    : 'Offline'}
            </span>
            {lastUpdatedLabel ? (
              <span className="font-normal text-slate-500">
                · Updated {lastUpdatedLabel}
              </span>
            ) : null}
          </span>
        </div>
      </div>
      {bannerError ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800"
        >
          ❌ {bannerError}
        </div>
      ) : null}
      {bannerSuccess ? (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900"
        >
          ✓ {bannerSuccess}
        </div>
      ) : null}
    </>
  )
}

export function HostCompetitionProvider({
  children,
  ...props
}: HostCompetitionProps & { children: React.ReactNode }) {
  const state = useHostCompetitionState(props)
  return (
    <HostCompetitionContext value={state}>
      <div className="space-y-6">
        <HostCompetitionFrame />
        {children}
      </div>
    </HostCompetitionContext>
  )
}
