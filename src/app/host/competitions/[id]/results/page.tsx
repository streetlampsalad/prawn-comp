import { CompetitionTabPage } from '../competition-detail-data'

// Results hosts the AI Judge panel, whose Server Actions start long Gemini jobs.
export const maxDuration = 300

export default function ResultsTab({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  return <CompetitionTabPage params={params} tab="results" />
}
