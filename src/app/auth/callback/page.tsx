import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { PendingButton } from '@/components/pending-button'
import { completeHostAuthAction } from './actions'

export type CallbackSearchParams = {
  code?: string
  token_hash?: string
  type?: string
  next?: string
}

export type ResolvedCallbackParams =
  | {
      valid: true
      code: string
      token_hash: string
      type: string
      next: string
    }
  | {
      valid: false
      redirectDestination: string
    }

const VALID_EMAIL_OTP_TYPES = new Set([
  'signup',
  'invite',
  'magiclink',
  'recovery',
  'email_change',
  'email',
])

export function resolveCallbackPageParams(
  raw: CallbackSearchParams
): ResolvedCallbackParams {
  const code = (raw.code ?? '').trim()
  const token_hash = (raw.token_hash ?? '').trim()
  const type = (raw.type ?? '').trim()
  const nextRaw = (raw.next ?? '').trim()

  const hasCode = code.length > 0
  const hasTokenPair = token_hash.length > 0 && VALID_EMAIL_OTP_TYPES.has(type)

  if (!hasCode && !hasTokenPair) {
    return {
      valid: false,
      redirectDestination: '/login?error=invalid_link',
    }
  }

  const next =
    nextRaw.startsWith('/') && !nextRaw.startsWith('//') ? nextRaw : '/host'

  return {
    valid: true,
    code,
    token_hash,
    type,
    next,
  }
}

function CallbackConfirmCard({
  code,
  token_hash,
  type,
  next,
}: {
  code?: string
  token_hash?: string
  type?: string
  next?: string
}) {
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
          Click below to confirm your sign-in and open your Host dashboard.
        </p>
      </div>

      <form action={completeHostAuthAction} className="space-y-4">
        <input type="hidden" name="code" value={code ?? ''} />
        <input type="hidden" name="token_hash" value={token_hash ?? ''} />
        <input type="hidden" name="type" value={type ?? ''} />
        <input type="hidden" name="next" value={next ?? '/host'} />

        <PendingButton
          type="submit"
          pendingLabel="Opening dashboard…"
          className="w-full rounded-xl bg-amber-600 px-4 py-3 text-base font-semibold text-white shadow-xs transition hover:bg-amber-700 focus:outline-none focus:ring-2 focus:ring-amber-600 focus:ring-offset-2 disabled:opacity-60"
        >
          Enter Host Dashboard →
        </PendingButton>
      </form>
    </div>
  )
}

async function CallbackContent({
  searchParams,
}: {
  searchParams: Promise<CallbackSearchParams>
}) {
  const resolvedSearchParams = await searchParams
  const decision = resolveCallbackPageParams(resolvedSearchParams)

  if (!decision.valid) {
    redirect(decision.redirectDestination)
  }

  return (
    <CallbackConfirmCard
      code={decision.code}
      token_hash={decision.token_hash}
      type={decision.type}
      next={decision.next}
    />
  )
}

export default function AuthCallbackPage({
  searchParams,
}: {
  searchParams: Promise<CallbackSearchParams>
}) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-start bg-amber-50/50 px-4 pt-8 pb-12 sm:justify-center sm:pt-4">
      <Suspense fallback={<CallbackConfirmCard />}>
        <CallbackContent searchParams={searchParams} />
      </Suspense>
    </main>
  )
}
