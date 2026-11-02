'use server'

import { redirect } from 'next/navigation'
import { type EmailOtpType } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'
import { isHostEmail } from '@/lib/auth/host'

const VALID_EMAIL_OTP_TYPES = new Set<EmailOtpType>([
  'signup',
  'invite',
  'magiclink',
  'recovery',
  'email_change',
  'email',
])

export async function completeHostAuthAction(formData: FormData): Promise<void> {
  const rawCode = formData.get('code')
  const rawTokenHash = formData.get('token_hash')
  const rawType = formData.get('type')
  const rawNext = formData.get('next')

  const code = typeof rawCode === 'string' ? rawCode.trim() : ''
  const token_hash = typeof rawTokenHash === 'string' ? rawTokenHash.trim() : ''
  const type = (typeof rawType === 'string' ? rawType.trim() : '') as EmailOtpType
  const nextCandidate = typeof rawNext === 'string' ? rawNext.trim() : ''
  const safeNext =
    nextCandidate.startsWith('/') && !nextCandidate.startsWith('//')
      ? nextCandidate
      : '/host'

  const hasValidTokenPair =
    token_hash.length > 0 && VALID_EMAIL_OTP_TYPES.has(type)

  if (!code && !hasValidTokenPair) {
    redirect('/login?error=invalid_link')
  }

  const supabase = await createClient()
  let authError: Error | null = null

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    authError = error
  } else {
    const { error } = await supabase.auth.verifyOtp({
      type,
      token_hash,
    })
    authError = error
  }

  if (authError) {
    redirect('/login?error=invalid_link')
  }

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user || !isHostEmail(user.email)) {
    await supabase.auth.signOut()
    redirect('/login?error=unauthorized')
  }

  redirect(safeNext)
}
