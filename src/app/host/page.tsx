import { Suspense } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { CreateCompetitionCard, PeelersManager } from './dashboard-client'
import {
  formatCompetitionDisplayName,
  sortPastWinsAscending,
  type Competition,
} from '@/lib/competition/domain'
import { HOST_SIGNED_URL_SECONDS } from '@/lib/supabase/signed-urls'

// Portrait uploads and regenerations run Cartoon Portrait generation from this page.
export const maxDuration = 300

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 MB'
  const mb = bytes / (1024 * 1024)
  if (mb < 0.1) return '< 0.1 MB'
  return `${mb.toFixed(1)} MB`
}

function stageBadge(stage: Competition['stage']) {
  if (stage === 'setup') {
    return (
      <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
        Setup
      </span>
    )
  }
  if (stage === 'judging') {
    return (
      <span className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-900">
        Judging Live
      </span>
    )
  }
  return (
    <span className="inline-flex items-center rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-semibold text-slate-800">
      Closed
    </span>
  )
}

async function DashboardData() {
  const supabase = await createClient()

  const [
    { data: competitionsData },
    { data: peelersData },
    { data: pastWinsData },
    { data: storageBytesData },
  ] = await Promise.all([
    supabase
      .from('competitions')
      .select(
        'id, name, year, deadline, rules, stage, location_nickname, location_address, location_place_id, location_lat, location_lng, created_at'
      )
      .order('year', { ascending: false })
      .order('created_at', { ascending: false }),
    supabase
      .from('peelers')
      .select(
        'id, name, portrait_path, cartoon_portrait_path, cartoon_status, cartoon_error, cartoon_model_id, created_at'
      )
      .order('name', { ascending: true }),
    supabase
      .from('peeler_past_wins')
      .select('id, peeler_id, year, created_at')
      .order('year', { ascending: true }),
    supabase.rpc('host_storage_bytes_used'),
  ])

  const competitions = (competitionsData ?? [])
  const allPastWins = (pastWinsData ?? [])
  const rawPeelers = (peelersData ?? [])

  const portraitPathsToSign = rawPeelers
    .flatMap((p) => [p.portrait_path ?? '', p.cartoon_portrait_path ?? ''])
    .filter(Boolean)
  const signedPortraitUrls = new Map<string, string>()
  if (portraitPathsToSign.length > 0) {
    const { data: signedList } = await supabase.storage
      .from('peeler-portraits')
      .createSignedUrls(portraitPathsToSign, HOST_SIGNED_URL_SECONDS)
    for (const item of signedList ?? []) {
      if (item.path && item.signedUrl) {
        signedPortraitUrls.set(item.path, item.signedUrl)
      }
    }
  }

  const peelers = rawPeelers.map((peeler) => ({
    ...peeler,
    portrait_url: peeler.portrait_path
      ? (signedPortraitUrls.get(peeler.portrait_path) ?? null)
      : null,
    cartoon_portrait_url: peeler.cartoon_portrait_path
      ? (signedPortraitUrls.get(peeler.cartoon_portrait_path) ?? null)
      : null,
    past_wins: sortPastWinsAscending(
      allPastWins.filter((w) => w.peeler_id === peeler.id)
    ),
  }))
  const bytesUsed = Number(storageBytesData ?? 0)
  const oneGb = 1024 * 1024 * 1024
  const storagePercent = Math.min(100, Math.round((bytesUsed / oneGb) * 1000) / 10)

  return (
    <div className="space-y-6">
      {/* Storage usage meter (Issue #21) */}
      <section className="rounded-2xl border border-amber-200/80 bg-white p-4 shadow-xs">
        <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
          <span>Media Storage Used</span>
          <span>
            {formatBytes(bytesUsed)} / 1,024 MB (1 GB free tier)
          </span>
        </div>
        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full rounded-full bg-amber-500 transition-all"
            style={{ width: `${Math.max(storagePercent, bytesUsed > 0 ? 1 : 0)}%` }}
          />
        </div>
      </section>

      {/* Competitions list */}
      <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
        <h1 className="text-xl font-bold tracking-tight text-slate-900">
          Competitions ({competitions.length})
        </h1>
        <p className="mt-0.5 text-xs text-slate-600">
          Open a Competition to manage its <strong>Prawns</strong>,{' '}
          <strong>Media</strong>, <strong>Criteria</strong>,{' '}
          <strong>Judges</strong>, and <strong>Ranking</strong>.
        </p>

        {competitions.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center">
            <p className="text-sm font-semibold text-slate-800">
              No Competitions yet
            </p>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Create your first yearly Competition below.
            </p>
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200/80">
            {competitions.map((comp) => (
              <li key={comp.id}>
                <Link
                  href={`/host/competitions/${comp.id}`}
                  className="flex items-center justify-between gap-3 px-4 py-3.5 transition hover:bg-amber-50/50"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-bold text-slate-900">
                        {formatCompetitionDisplayName(comp)}
                      </span>
                    </div>
                    {comp.deadline ? (
                      <p className="mt-0.5 text-xs text-slate-500">
                        Advisory Deadline:{' '}
                        {new Date(comp.deadline).toLocaleString('en-AU', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {stageBadge(comp.stage)}
                    <span className="text-xs font-semibold text-amber-700">
                      Open →
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <CreateCompetitionCard existingCompetitions={competitions} />

      <PeelersManager peelers={peelers} />
    </div>
  )
}

export default function HostDashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-2xl border border-amber-200/80 bg-white p-6 text-sm text-slate-500">
          Loading competitions and peelers…
        </div>
      }
    >
      <DashboardData />
    </Suspense>
  )
}
