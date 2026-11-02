'use client'

import { useActionState } from 'react'
import { PendingButton } from '@/components/pending-button'
import { setHostPassword, type AccountActionState } from './actions'

const initialState: AccountActionState = { status: 'idle' }

const inputClass =
  'mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base text-slate-900 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-600/20'

export function PasswordForm() {
  const [state, formAction, isPending] = useActionState(
    setHostPassword,
    initialState
  )

  return (
    <form action={formAction} className="space-y-4">
      <div>
        <label
          htmlFor="password"
          className="block text-sm font-medium text-slate-800"
        >
          New password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          required
          className={inputClass}
        />
      </div>

      <div>
        <label
          htmlFor="confirmPassword"
          className="block text-sm font-medium text-slate-800"
        >
          Confirm new password
        </label>
        <input
          id="confirmPassword"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          minLength={8}
          required
          className={inputClass}
        />
      </div>

      {state.status === 'error' ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800"
        >
          {state.message}
        </div>
      ) : null}

      {state.status === 'saved' ? (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-900"
        >
          {state.message}
        </div>
      ) : null}

      <PendingButton
        type="submit"
        pending={isPending}
        pendingLabel="Saving…"
        className="w-full rounded-xl bg-amber-600 px-4 py-3 text-base font-semibold text-white shadow-xs transition hover:bg-amber-700 focus:outline-none focus:ring-2 focus:ring-amber-600 focus:ring-offset-2 disabled:opacity-60"
      >
        Save password
      </PendingButton>
    </form>
  )
}
