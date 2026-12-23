'use client'

import Link from 'next/link'
import { useState, type ReactNode } from 'react'

/**
 * Stands in front of a Reveal that may swear. It covers every way in (Play, Preview & Edit and
 * the address itself), because an Adult verdict can become active after the Reveal was made.
 */
export function AdultRevealGate({
  mayRevealSwear,
  competitionId,
  children,
}: {
  mayRevealSwear: boolean
  competitionId: string
  children: ReactNode
}) {
  const [isAccepted, setIsAccepted] = useState(false)
  if (!mayRevealSwear || isAccepted) return children

  return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-950 p-6">
      <div className="w-full max-w-lg space-y-4 rounded-2xl border border-amber-400/50 bg-slate-900 p-6 shadow-2xl">
        <h1 className="text-xl font-bold text-amber-300">🔞 This Reveal has swearing</h1>
        <p className="text-sm text-slate-200">
          Judge Robo-Prawn&rsquo;s comments are Adult, so expect swearing on screen and out loud.
          The other announcer lines stay family friendly.
        </p>
        <p className="text-sm text-slate-200">
          If children are watching, go back, make sure a Family verdict is the active one, and
          regenerate the out-of-date parts.
        </p>
        <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
          <Link
            href={`/host/competitions/${competitionId}/reveal`}
            className="rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-bold text-white hover:bg-white/20"
          >
            Go back
          </Link>
          <button
            type="button"
            onClick={() => setIsAccepted(true)}
            className="rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-300"
          >
            Everyone is 18+, continue
          </button>
        </div>
      </div>
    </main>
  )
}
