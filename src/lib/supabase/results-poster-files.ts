import type { SupabaseClient } from '@supabase/supabase-js'
import { listPosterPaths, resultsPosterFolder } from '@/lib/competition/poster'

/** Deletes a Competition's Results Posters, keeping the newest `keep`. */
export async function removeResultsPosterFiles(
  supabase: Pick<SupabaseClient, 'storage'>,
  competitionId: string,
  keep = 0,
): Promise<void> {
  const bucket = supabase.storage.from('reveal-media')
  const { data } = await bucket.list(resultsPosterFolder(competitionId))
  const unused = listPosterPaths(
    competitionId,
    (data ?? []).map((file) => file.name),
  ).slice(keep)
  if (unused.length > 0) await bucket.remove(unused)
}
