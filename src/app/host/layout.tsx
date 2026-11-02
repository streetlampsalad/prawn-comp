import { Suspense } from 'react'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { PendingButton } from '@/components/pending-button'
import { createClient } from '@/lib/supabase/server'
import { isHostEmail } from '@/lib/auth/host'
import { signOutHost } from '@/app/login/actions'

async function AuthenticatedHostShell({
  children,
}: {
  children: React.ReactNode
}) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  if (!isHostEmail(user.email)) {
    redirect('/login?error=unauthorized')
  }

  return (
    <div className="min-h-dvh bg-amber-50/40 text-slate-900">
      <header className="sticky top-0 z-10 border-b border-amber-200/80 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="text-xl" aria-hidden="true">
              🦐
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold tracking-tight text-slate-900">
                Prawn Peeling Judging
              </p>
              <p className="truncate text-xs text-slate-500">
                Host · {user.email}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/host/account"
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-600"
            >
              Account
            </Link>
            <form action={signOutHost}>
              <PendingButton
                type="submit"
                pendingLabel="Signing out…"
                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-600 disabled:opacity-60"
              >
                Sign out
              </PendingButton>
            </form>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 py-6">{children}</main>
    </div>
  )
}

export default function HostLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-amber-50/40 p-6 text-sm text-slate-500">
          Loading Host dashboard…
        </div>
      }
    >
      <AuthenticatedHostShell>{children}</AuthenticatedHostShell>
    </Suspense>
  )
}
