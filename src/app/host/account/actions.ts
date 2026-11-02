'use server'

import { createClient } from '@/lib/supabase/server'
import { isHostEmail } from '@/lib/auth/host'

export type AccountActionState = {
  status: 'idle' | 'saved' | 'error'
  message?: string
}

const MIN_PASSWORD_LENGTH = 8

export async function setHostPassword(
  _prevState: AccountActionState,
  formData: FormData
): Promise<AccountActionState> {
  const rawPassword = formData.get('password')
  const rawConfirm = formData.get('confirmPassword')
  const password = typeof rawPassword === 'string' ? rawPassword : ''
  const confirmPassword = typeof rawConfirm === 'string' ? rawConfirm : ''

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return { status: 'error', message: 'Please sign in again to set a password.' }
  }

  if (!isHostEmail(user.email)) {
    return {
      status: 'error',
      message: 'Access denied. Only registered Host emails can set a password.',
    }
  }

  if (password.length < MIN_PASSWORD_LENGTH) {
    return {
      status: 'error',
      message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
    }
  }

  if (password !== confirmPassword) {
    return { status: 'error', message: 'Passwords do not match.' }
  }

  const { error } = await supabase.auth.updateUser({ password })

  if (error) {
    return { status: 'error', message: error.message }
  }

  return {
    status: 'saved',
    message: 'Password saved. Use it with your email on /login → Password.',
  }
}
