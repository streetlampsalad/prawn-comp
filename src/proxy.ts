import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { isHostEmail } from '@/lib/auth/host'

export function resolveHostRouteDecision(params: {
  pathname: string
  userEmail: string | null | undefined
  configuredHostEmail: string | null | undefined
}): { action: 'allow' } | { action: 'redirect'; destination: string } {
  const { pathname, userEmail, configuredHostEmail } = params

  const isHostArea =
    pathname === '/host' ||
    pathname.startsWith('/host/') ||
    pathname === '/reveal' ||
    pathname.startsWith('/reveal/')
  const isLoginRoute = pathname === '/login'

  const authenticatedAsHost = isHostEmail(userEmail, configuredHostEmail)

  if (isHostArea) {
    if (!userEmail) {
      return { action: 'redirect', destination: '/login' }
    }
    if (!authenticatedAsHost) {
      return { action: 'redirect', destination: '/login?error=unauthorized' }
    }
    return { action: 'allow' }
  }

  if (isLoginRoute && authenticatedAsHost) {
    return { action: 'redirect', destination: '/host' }
  }

  return { action: 'allow' }
}

export async function proxy(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  })

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY

  if (!supabaseUrl || !supabaseKey) {
    return supabaseResponse
  }

  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll()
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
        supabaseResponse = NextResponse.next({
          request,
        })
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        )
      },
    },
  })

  const {
    data: { user },
  } = await supabase.auth.getUser()

  const decision = resolveHostRouteDecision({
    pathname: request.nextUrl.pathname,
    userEmail: user?.email,
    configuredHostEmail: process.env.HOST_EMAILS ?? process.env.HOST_EMAIL,
  })

  if (decision.action === 'redirect') {
    const redirectUrl = new URL(decision.destination, request.url)
    return NextResponse.redirect(redirectUrl)
  }

  return supabaseResponse
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
