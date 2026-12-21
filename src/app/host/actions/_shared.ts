import { randomBytes } from 'crypto'
import { createClient } from '@/lib/supabase/server'
import { isHostEmail } from '@/lib/auth/host'

export async function requireHostClient() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user || !isHostEmail(user.email)) {
    throw new Error('Unauthorized: Host sign-in required.')
  }

  return supabase
}

export function generateInviteToken(): string {
  return randomBytes(24).toString('hex')
}

// ============================================================================
// Issue #4: Criteria CRUD & reorder (locked outside Setup)
// ============================================================================

export async function assertCompetitionInSetup(
  supabase: Awaited<ReturnType<typeof requireHostClient>>,
  competitionId: string
) {
  const { data: comp } = await supabase
    .from('competitions')
    .select('stage')
    .eq('id', competitionId)
    .single()
  if (!comp) {
    throw new Error('Competition not found.')
  }
  if (comp.stage !== 'setup') {
    throw new Error(
      'Prawns, Media, Criteria, Weights, and Rules are locked once Judging starts.'
    )
  }
}
