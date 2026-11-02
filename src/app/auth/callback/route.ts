import { type EmailOtpType } from '@supabase/supabase-js'
import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { isHostEmail } from '@/lib/auth/host'
import { safeNextPath } from '@/lib/auth/safe-next'

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const token_hash = searchParams.get('token_hash')
  const type = searchParams.get('type') as EmailOtpType | null
  const code = searchParams.get('code')
  const next = safeNextPath(searchParams.get('next'))

  const supabase = await createClient()

  let authError: Error | null = null

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    authError = error
  } else if (token_hash && type) {
    const { error } = await supabase.auth.verifyOtp({
      type,
      token_hash,
    })
    authError = error
  } else {
    return NextResponse.redirect(new URL('/login?error=invalid_link', request.url))
  }

  if (authError) {
    return NextResponse.redirect(new URL('/login?error=invalid_link', request.url))
  }

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user || !isHostEmail(user.email)) {
    await supabase.auth.signOut()
    return NextResponse.redirect(new URL('/login?error=unauthorized', request.url))
  }

  return NextResponse.redirect(new URL(next, request.url))
}
