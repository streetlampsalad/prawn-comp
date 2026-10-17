import { Suspense } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { isHostEmail } from '@/lib/auth/host'

async function HostEntryAction() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  const isHost = Boolean(user && isHostEmail(user.email))

  return (
    <Link
      href={isHost ? '/host' : '/login'}
      className="flex w-full items-center justify-center rounded-xl bg-amber-600 px-4 py-3 text-base font-semibold text-white shadow-xs transition hover:bg-amber-700 focus:outline-none focus:ring-2 focus:ring-amber-600 focus:ring-offset-2"
    >
      {isHost ? 'Open Host Dashboard' : 'Host Sign In'}
    </Link>
  )
}

export default function HomePage() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-amber-50/50 px-4 py-12">
      <div className="w-full max-w-sm rounded-2xl border border-amber-200/80 bg-white p-6 text-center shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-2xl">
          🦐
        </div>
        <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900">
          Prawn Peeling Judging
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          Annual family prawn peeling competition. Judges score anonymised{' '}
          <strong>Prawns</strong> using their private <strong>Invite Link</strong>.
        </p>

        <div className="mt-6">
          <Suspense
            fallback={
              <Link
                href="/login"
                className="flex w-full items-center justify-center rounded-xl bg-amber-600 px-4 py-3 text-base font-semibold text-white shadow-xs transition hover:bg-amber-700"
              >
                Host Sign In
              </Link>
            }
          >
            <HostEntryAction />
          </Suspense>
        </div>
      </div>
    </main>
  )
}
