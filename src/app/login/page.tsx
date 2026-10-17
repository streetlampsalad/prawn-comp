import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { isHostEmail } from '@/lib/auth/host'
import { LoginForm } from './login-form'

async function LoginContent({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>
}) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (user && isHostEmail(user.email)) {
    redirect('/host')
  }

  const resolvedParams = await searchParams

  return <LoginForm initialError={resolvedParams.error} />
}

export default function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>
}) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-start bg-amber-50/50 px-4 pt-8 pb-12 sm:justify-center sm:pt-4">
      <Suspense fallback={<LoginForm />}>
        <LoginContent searchParams={searchParams} />
      </Suspense>
    </main>
  )
}
