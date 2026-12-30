import type { SupabaseClient } from '@supabase/supabase-js'

/** The most entries asked for in one list, and the most paths sent in one remove. */
const BATCH_SIZE = 1000

/**
 * Deletes every file a Competition has in `reveal-media`. Everything there lives under
 * `{competitionId}/`, so the whole tree is walked and a new kind of file needs no change here.
 * Returns false if anything could not be listed or removed.
 */
export async function removeCompetitionRevealMedia(
  supabase: Pick<SupabaseClient, 'storage'>,
  competitionId: string
): Promise<boolean> {
  const bucket = supabase.storage.from('reveal-media')
  const folders = [competitionId]
  const paths: string[] = []

  // A list returns one page of one folder; a subfolder is an entry with no id.
  for (const folder of folders) {
    let offset = 0
    while (true) {
      const { data, error } = await bucket.list(folder, { limit: BATCH_SIZE, offset })
      if (error) return false
      // Read on to an empty page, in case the server caps a page below the size asked for.
      if (data.length === 0) break
      for (const entry of data) {
        const path = `${folder}/${entry.name}`
        if (entry.id === null) folders.push(path)
        else paths.push(path)
      }
      offset += data.length
    }
  }

  // Removed only after listing, so that removals do not shift the pages still to be read.
  for (let start = 0; start < paths.length; start += BATCH_SIZE) {
    const { error } = await bucket.remove(paths.slice(start, start + BATCH_SIZE))
    if (error) return false
  }
  return true
}
