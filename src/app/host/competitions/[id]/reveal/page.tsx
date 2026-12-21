import { CompetitionTabPage } from '../competition-detail-data'

// Reveal generation (script, voices, clips, briefing) runs as long background jobs.
export const maxDuration = 300

export default function RevealTab({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  return <CompetitionTabPage params={params} tab="reveal" />
}
