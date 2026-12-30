import type { SupabaseClient } from '@supabase/supabase-js'

/** Deletes a Competition's song files other than `keepPath`, so replaced songs don't pile up. */
export async function removeChampionSongFiles(
  supabase: Pick<SupabaseClient, 'storage'>,
  competitionId: string,
  keepPath?: string
): Promise<void> {
  const folder = `${competitionId}/song`
  const bucket = supabase.storage.from('reveal-media')
  const { data } = await bucket.list(folder)
  const unused = (data ?? [])
    .map((file) => `${folder}/${file.name}`)
    .filter((path) => path !== keepPath)
  if (unused.length > 0) await bucket.remove(unused)
}
