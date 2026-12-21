'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  HOST_TABS,
  HOST_TAB_LABELS,
  hostTabHref,
  resolveActiveHostTab,
  type HostTabHint,
  type HostTab,
} from '@/lib/competition/host-tabs'

/** The tab bar: scrolls sideways on a phone, highlights the current tab, shows a hint dot or tick. */
export function CompetitionTabNav({
  competitionId,
  hints,
}: {
  competitionId: string
  hints: Record<HostTab, HostTabHint>
}) {
  const pathname = usePathname()
  const active = resolveActiveHostTab(pathname, competitionId)

  return (
    <nav aria-label="Competition sections" className="-mx-1 overflow-x-auto px-1">
      <ul className="flex min-w-max gap-1 border-b border-amber-200/80">
        {HOST_TABS.map((tab) => {
          const isActive = tab === active
          const hint = hints[tab]
          return (
            <li key={tab}>
              <Link
                href={hostTabHref(competitionId, tab)}
                aria-current={isActive ? 'page' : undefined}
                className={`-mb-px inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 ${
                  isActive
                    ? 'border-amber-600 text-amber-900'
                    : 'border-transparent text-slate-600 hover:border-amber-300 hover:text-slate-900'
                }`}
              >
                {HOST_TAB_LABELS[tab]}
                {hint === 'todo' ? (
                  <>
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 rounded-full bg-amber-500"
                    />
                    <span className="sr-only">needs attention</span>
                  </>
                ) : hint === 'done' ? (
                  <>
                    <span aria-hidden="true" className="text-xs text-emerald-600">
                      ✓
                    </span>
                    <span className="sr-only">complete</span>
                  </>
                ) : null}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
