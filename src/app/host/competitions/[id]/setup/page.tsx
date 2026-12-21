import { CompetitionTabPage } from '../competition-detail-data'

// Setup hosts the AI Judge panel, whose Server Actions start long Gemini jobs.
export const maxDuration = 300

export default function SetupTab({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  return <CompetitionTabPage params={params} tab="setup" />
}
