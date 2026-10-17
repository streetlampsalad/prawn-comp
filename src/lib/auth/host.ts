export function normalizeEmail(email: string | null | undefined): string {
  return (email ?? '').trim().toLowerCase()
}

export function isHostEmail(
  candidateEmail: string | null | undefined,
  configuredHostEmail: string | null | undefined = process.env.HOST_EMAIL
): boolean {
  const candidate = normalizeEmail(candidateEmail)
  const allowed = normalizeEmail(configuredHostEmail)
  if (!candidate || !allowed) {
    return false
  }
  return candidate === allowed
}
