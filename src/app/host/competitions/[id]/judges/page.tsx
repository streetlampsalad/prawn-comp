import { CompetitionTabPage } from '../competition-detail-data'

export default function JudgesTab({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  return <CompetitionTabPage params={params} tab="judges" />
}
