export function normalizeEmail(email: string | null | undefined): string {
  return (email ?? '').trim().toLowerCase()
}

/**
 * Parses configured host emails from a single email, comma-separated,
 * semicolon-separated, or whitespace-separated list.
 */
export function parseHostEmails(
  configured: string | null | undefined = process.env.HOST_EMAILS ?? process.env.HOST_EMAIL
): string[] {
  if (!configured) {
    return []
  }
  return configured
    .split(/[\s,;]+/)
    .map((e) => normalizeEmail(e))
    .filter(Boolean)
}

export function isHostEmail(
  candidateEmail: string | null | undefined,
  configuredHostEmail: string | null | undefined = process.env.HOST_EMAILS ?? process.env.HOST_EMAIL
): boolean {
  const candidate = normalizeEmail(candidateEmail)
  if (!candidate) {
    return false
  }
  const allowedList = parseHostEmails(configuredHostEmail)
  if (allowedList.length === 0) {
    return false
  }
  return allowedList.includes(candidate)
}
