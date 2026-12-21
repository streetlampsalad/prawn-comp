import { CompetitionTabPage } from '../competition-detail-data'

// The Competition page loads Gemini-backed work in the background (Reveal, AI Judge).
export const maxDuration = 300

export default function SettingsTab({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  return <CompetitionTabPage params={params} tab="settings" />
}
