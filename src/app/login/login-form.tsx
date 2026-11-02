'use client'

import { useActionState, useState } from 'react'
import { PendingButton } from '@/components/pending-button'
import {
  requestMagicLink,
  signInWithPassword,
  type LoginActionState,
} from './actions'

const initialState: LoginActionState = {
  status: 'idle',
}

type SignInMode = 'link' | 'password'

const inputClass =
  'mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-600/20'

const submitClass =
  'w-full rounded-xl bg-amber-600 px-4 py-3 text-base font-semibold text-white shadow-xs transition hover:bg-amber-700 focus:outline-none focus:ring-2 focus:ring-amber-600 focus:ring-offset-2 disabled:opacity-60'

export function LoginForm({ initialError }: { initialError?: string }) {
  const [linkState, linkAction, isLinkPending] = useActionState(
    requestMagicLink,
    initialState
  )
  const [passwordState, passwordAction, isPasswordPending] = useActionState(
    signInWithPassword,
    initialState
  )

  const [mode, setMode] = useState<SignInMode>('link')
  const [email, setEmail] = useState('')

  const state = mode === 'link' ? linkState : passwordState

  const errorBanner =
    state.status === 'error'
      ? state.message
      : initialError === 'unauthorized'
        ? 'Access denied. Only an authorized Host email can access the dashboard.'
        : initialError === 'invalid_link'
          ? 'That link has expired. Request a new one, or sign in with your password.'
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
          {mode === 'link'
            ? 'Step 1 of 2: Enter an authorized Host email address to receive a one-tap sign-in link.'
            : 'Enter your Host email address and password.'}
        </p>
      </div>

      <div
        role="group"
        aria-label="Sign-in method"
        className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 text-sm font-semibold"
      >
        {(
          [
            ['link', 'Email link'],
            ['password', 'Password'],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={mode === value}
            onClick={() => setMode(value)}
            className={
              mode === value
                ? 'rounded-lg bg-white px-3 py-1.5 text-slate-900 shadow-xs'
                : 'rounded-lg px-3 py-1.5 text-slate-500 hover:text-slate-800'
            }
          >
            {label}
          </button>
        ))}
      </div>

      {mode === 'link' && linkState.status === 'sent' ? (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"
        >
          <p className="font-semibold">Step 2 of 2: Check your email</p>
          <p className="mt-1 leading-relaxed">{linkState.message}</p>
        </div>
      ) : (
        <form
          action={mode === 'link' ? linkAction : passwordAction}
          className="space-y-4"
        >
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
              enterKeyHint={mode === 'link' ? 'done' : 'next'}
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              className={inputClass}
            />
          </div>

          {mode === 'password' ? (
            <div>
              <label
                htmlFor="password"
                className="block text-sm font-medium text-slate-800"
              >
                Password
              </label>
              <input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                enterKeyHint="done"
                required
                className={inputClass}
              />
            </div>
          ) : null}

          {errorBanner ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800"
            >
              {errorBanner}
            </div>
          ) : null}

          {mode === 'link' ? (
            <PendingButton
              type="submit"
              pending={isLinkPending}
              pendingLabel="Sending magic link…"
              className={submitClass}
            >
              Send Magic Link
            </PendingButton>
          ) : (
            <PendingButton
              type="submit"
              pending={isPasswordPending}
              pendingLabel="Signing in…"
              className={submitClass}
            >
              Sign in
            </PendingButton>
          )}
        </form>
      )}

      <p className="mt-5 border-t border-slate-100 pt-4 text-xs leading-relaxed text-slate-500">
        Are you a <strong>Judge</strong>? You don&apos;t need to sign in here—just open the unique <strong>Invite Link</strong> sent to you on WhatsApp.
      </p>
    </div>
  )
}
