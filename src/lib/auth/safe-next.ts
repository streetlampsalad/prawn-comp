const DEFAULT_NEXT = '/host'

export function safeNextPath(next: string | null | undefined): string {
  if (
    !next ||
    !next.startsWith('/') ||
    next.startsWith('//') ||
    next.startsWith('/\\')
  ) {
    return DEFAULT_NEXT
  }
  return next
}
