'use client'

import { useActionState } from 'react'
import { PendingButton } from '@/components/pending-button'
import { requestMagicLink, type LoginActionState } from './actions'

const initialState: LoginActionState = {
  status: 'idle',
}

export function LoginForm({ initialError }: { initialError?: string }) {
  const [state, formAction, isPending] = useActionState(
    requestMagicLink,
    initialState
  )

  const errorBanner =
    state.status === 'error'
      ? state.message
      : initialError === 'unauthorized'
        ? 'Access denied. Only an authorized Host email can access the dashboard.'
        : initialError === 'invalid_link'
          ? 'That magic link is invalid or has expired. Please request a new one.'
          : null

  return (
    <div className="w-full max-w-sm rounded-2xl border border-amber-200/80 bg-white p-6 shadow-sm">
      <div className="mb-5">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">
          🦐 Prawn Peeling Competition
        </span>
        <h1 className="mt-3 text-2xl font-bold tracking-tight text-slate-900">
          Host Sign In
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Step 1 of 2: Enter an authorized Host email address to receive a one-tap sign-in link.
        </p>
      </div>

      {state.status === 'sent' ? (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"
        >
          <p className="font-semibold">Step 2 of 2: Check your email</p>
          <p className="mt-1 leading-relaxed">{state.message}</p>
        </div>
      ) : (
        <form action={formAction} className="space-y-4">
          <div>
            <label
              htmlFor="email"
              className="block text-sm font-medium text-slate-800"
            >
              Host email address
            </label>
            <input
              id="email"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="username"
              enterKeyHint="done"
              required
              defaultValue={state.submittedEmail ?? ''}
              placeholder="you@example.com"
              className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-600/20"
            />
          </div>

          {errorBanner ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800"
            >
              {errorBanner}
            </div>
          ) : null}

          <PendingButton
            type="submit"
            pending={isPending}
            pendingLabel="Sending magic link…"
            className="w-full rounded-xl bg-amber-600 px-4 py-3 text-base font-semibold text-white shadow-xs transition hover:bg-amber-700 focus:outline-none focus:ring-2 focus:ring-amber-600 focus:ring-offset-2 disabled:opacity-60"
          >
            Send Magic Link
          </PendingButton>
        </form>
      )}

      <p className="mt-5 border-t border-slate-100 pt-4 text-xs leading-relaxed text-slate-500">
        Are you a <strong>Judge</strong>? You don&apos;t need to sign in here—just open the unique <strong>Invite Link</strong> sent to you on WhatsApp.
      </p>
    </div>
  )
}
