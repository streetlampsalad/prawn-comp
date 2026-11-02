'use client'

import { useActionState, useEffect, useState } from 'react'
import { PendingButton } from '@/components/pending-button'
import {
  requestMagicLink,
  verifyHostOtp,
  type LoginActionState,
} from './actions'

const initialState: LoginActionState = {
  status: 'idle',
}

export function LoginForm({ initialError }: { initialError?: string }) {
  const [requestState, requestFormAction, isRequestPending] = useActionState(
    requestMagicLink,
    initialState
  )
  const [verifyState, verifyFormAction, isVerifyPending] = useActionState(
    verifyHostOtp,
    initialState
  )

  const [activeEmail, setActiveEmail] = useState<string>('')
  const [step, setStep] = useState<'email' | 'pin'>('email')

  useEffect(() => {
    if (requestState.status === 'sent' && requestState.submittedEmail) {
      setActiveEmail(requestState.submittedEmail)
      setStep('pin')
    }
  }, [requestState])

  const errorMessage =
    verifyState.status === 'error'
      ? verifyState.message
      : requestState.status === 'error'
        ? requestState.message
        : initialError === 'unauthorized'
          ? 'Access denied. Only an authorized Host email can access the dashboard.'
          : initialError === 'invalid_link'
            ? 'That magic link is invalid or has expired. Please enter the 6-digit code from your email or request a new one.'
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
          {step === 'email'
            ? 'Step 1 of 2: Enter an authorized Host email address to receive a 6-digit sign-in code.'
            : `Step 2 of 2: Enter the 6-digit code sent to ${activeEmail}.`}
        </p>
      </div>

      {step === 'pin' ? (
        <div className="space-y-4">
          <form action={verifyFormAction} className="space-y-4">
            <input type="hidden" name="email" value={activeEmail} />

            <div>
              <label
                htmlFor="token"
                className="block text-sm font-medium text-slate-800"
              >
                6-digit sign-in code
              </label>
              <input
                id="token"
                name="token"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                autoFocus
                placeholder="123456"
                className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-3 text-center font-mono text-2xl tracking-[0.3em] text-slate-900 placeholder:tracking-normal placeholder:font-sans placeholder:text-slate-300 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-600/20"
              />
            </div>

            {errorMessage ? (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800"
              >
                {errorMessage}
              </div>
            ) : null}

            <PendingButton
              type="submit"
              pending={isVerifyPending}
              pendingLabel="Verifying code…"
              className="w-full rounded-xl bg-amber-600 px-4 py-3 text-base font-semibold text-white shadow-xs transition hover:bg-amber-700 focus:outline-none focus:ring-2 focus:ring-amber-600 focus:ring-offset-2 disabled:opacity-60"
            >
              Verify & Sign In
            </PendingButton>
          </form>

          <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-600">
            <form action={requestFormAction}>
              <input type="hidden" name="email" value={activeEmail} />
              <button
                type="submit"
                disabled={isRequestPending}
                className="font-medium text-amber-700 hover:underline disabled:opacity-50"
              >
                {isRequestPending ? 'Resending…' : 'Resend code'}
              </button>
            </form>

            <button
              type="button"
              onClick={() => {
                setStep('email')
              }}
              className="font-medium text-slate-500 hover:underline"
            >
              Change email
            </button>
          </div>

          <p className="rounded-lg bg-amber-50/70 p-2.5 text-xs text-amber-900/80">
            💡 <strong>Tip:</strong> If your email provider allows it, you can also click the magic link in your email to sign in directly.
          </p>
        </div>
      ) : (
        <form action={requestFormAction} className="space-y-4">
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
              defaultValue={activeEmail || (requestState.submittedEmail ?? '')}
              placeholder="you@example.com"
              className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-600/20"
            />
          </div>

          {errorMessage ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800"
            >
              {errorMessage}
            </div>
          ) : null}

          <PendingButton
            type="submit"
            pending={isRequestPending}
            pendingLabel="Sending sign-in code…"
            className="w-full rounded-xl bg-amber-600 px-4 py-3 text-base font-semibold text-white shadow-xs transition hover:bg-amber-700 focus:outline-none focus:ring-2 focus:ring-amber-600 focus:ring-offset-2 disabled:opacity-60"
          >
            Send Sign-In Code
          </PendingButton>
        </form>
      )}

      <p className="mt-5 border-t border-slate-100 pt-4 text-xs leading-relaxed text-slate-500">
        Are you a <strong>Judge</strong>? You don&apos;t need to sign in here—just open the unique <strong>Invite Link</strong> sent to you on WhatsApp.
      </p>
    </div>
  )
}
