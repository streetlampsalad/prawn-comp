export default function HostDashboardPage() {
  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-amber-200/80 bg-white p-5 shadow-xs">
        <h1 className="text-xl font-bold tracking-tight text-slate-900">
          Host Dashboard
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Manage your family&apos;s annual <strong>Competitions</strong>, <strong>Peelers</strong>, <strong>Prawns</strong>, and <strong>Judges</strong>.
        </p>

        <div className="mt-6 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center">
          <p className="text-sm font-semibold text-slate-800">
            No Competitions yet
          </p>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            Once created, each yearly Competition and its Judge progress will appear here.
          </p>
        </div>
      </section>
    </div>
  )
}
