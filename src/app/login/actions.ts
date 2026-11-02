'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { isHostEmail, normalizeEmail } from '@/lib/auth/host'
import { resolveSiteOrigin } from '@/lib/site-url'

export type LoginActionState = {
  status: 'idle' | 'sent' | 'error'
  message?: string
  submittedEmail?: string
}

export async function requestMagicLink(
  _prevState: LoginActionState,
  formData: FormData
): Promise<LoginActionState> {
  const rawEmail = formData.get('email')
  const email = normalizeEmail(typeof rawEmail === 'string' ? rawEmail : '')

  if (!email) {
    return {
      status: 'error',
      message: 'Please enter your email address.',
    }
  }

  if (!isHostEmail(email)) {
    return {
      status: 'error',
      message: 'Access denied. Only registered Host emails can sign in.',
      submittedEmail: email,
    }
  }

  const headerStore = await headers()
  const origin = resolveSiteOrigin({
    headerOrigin: headerStore.get('origin'),
    headerHost: headerStore.get('x-forwarded-host') ?? headerStore.get('host'),
    headerProto: headerStore.get('x-forwarded-proto'),
  })

  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: `${origin}/auth/callback`,
    },
  })

  if (error) {
    return {
      status: 'error',
      message: error.message,
      submittedEmail: email,
    }
  }

  return {
    status: 'sent',
    message: `We've sent a magic sign-in link to ${email}. Check your inbox and tap the link to enter the Host dashboard.`,
    submittedEmail: email,
  }
}

export async function signInWithPassword(
  _prevState: LoginActionState,
  formData: FormData
): Promise<LoginActionState> {
  const rawEmail = formData.get('email')
  const email = normalizeEmail(typeof rawEmail === 'string' ? rawEmail : '')
  const rawPassword = formData.get('password')
  const password = typeof rawPassword === 'string' ? rawPassword : ''

  if (!email) {
    return {
      status: 'error',
      message: 'Please enter your email address.',
    }
  }

  if (!isHostEmail(email)) {
    return {
      status: 'error',
      message: 'Access denied. Only registered Host emails can sign in.',
      submittedEmail: email,
    }
  }

  if (!password) {
    return {
      status: 'error',
      message: 'Please enter your password.',
      submittedEmail: email,
    }
  }

  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithPassword({ email, password })

  if (error) {
    return {
      status: 'error',
      message: 'Incorrect email or password.',
      submittedEmail: email,
    }
  }

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user || !isHostEmail(user.email)) {
    await supabase.auth.signOut()
    return {
      status: 'error',
      message: 'Access denied. Only registered Host emails can sign in.',
      submittedEmail: email,
    }
  }

  redirect('/host')
}

export async function signOutHost(): Promise<void> {
  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect('/login')
}
