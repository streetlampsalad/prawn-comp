export function resolveSiteOrigin(params?: {
  headerOrigin?: string | null
  headerHost?: string | null
  headerProto?: string | null
  envSiteUrl?: string | null
  envVercelUrl?: string | null
}): string {
  const headerOrigin = params?.headerOrigin?.trim()
  if (headerOrigin && headerOrigin !== 'null') {
    return headerOrigin.replace(/\/+$/, '')
  }

  const headerHost = params?.headerHost?.trim()
  if (headerHost) {
    const proto = params?.headerProto?.trim() || (headerHost.startsWith('localhost') ? 'http' : 'https')
    return `${proto}://${headerHost}`.replace(/\/+$/, '')
  }

  const envSiteUrl = params?.envSiteUrl?.trim() ?? process.env.NEXT_PUBLIC_SITE_URL?.trim()
  if (envSiteUrl) {
    return envSiteUrl.replace(/\/+$/, '')
  }

  const envVercelUrl =
    params?.envVercelUrl?.trim() ??
    process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() ??
    process.env.VERCEL_URL?.trim()
  if (envVercelUrl) {
    const normalized = envVercelUrl.replace(/^https?:\/\//, '').replace(/\/+$/, '')
    return `https://${normalized}`
  }

  return 'http://localhost:3000'
}
