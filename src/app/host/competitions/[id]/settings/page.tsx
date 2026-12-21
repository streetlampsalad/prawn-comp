import { CompetitionTabPage } from '../competition-detail-data'

export default function SettingsTab({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  return <CompetitionTabPage params={params} tab="settings" />
}
