import { Suspense } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { PasswordForm } from './password-form'

async function AccountContent() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  return (
    <div className="space-y-5">
      <div>
        <Link
          href="/host"
          className="text-sm font-medium text-amber-700 hover:underline"
        >
          ← Back to dashboard
        </Link>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
          Account
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Signed in as <strong>{user?.email}</strong>
        </p>
      </div>

      <section className="rounded-2xl border border-amber-200/80 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-900">Set password</h2>
        <p className="mt-1 mb-4 text-sm text-slate-600">
          Use this password with your email on /login → Password. It signs in to
          the same account as the email link.
        </p>
        <PasswordForm />
      </section>
    </div>
  )
}

export default function AccountPage() {
  return (
    <Suspense
      fallback={<p className="text-sm text-slate-500">Loading account…</p>}
    >
      <AccountContent />
    </Suspense>
  )
}
