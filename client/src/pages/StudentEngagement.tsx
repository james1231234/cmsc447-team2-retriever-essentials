import { useState } from "react"
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import DashboardActions from "../components/DashboardActions"
import { LoadState, MetricCard, PeriodSelect } from "../components/DashboardBits"
import { fmt, fmtDate, type Breakdown, type DateRange } from "../lib/api"
import { useApi } from "../lib/useApi"

interface Requests {
  total: number
  change: number | null
  completed: number
  open: number
  completionRate: number
  needMetRate: number
  avgDaysToResolution: number | null
  followUpRequired: number
  repeatUsers: number
  uniqueStudents: number
  byCategory: Breakdown[]
  byUrgency: Breakdown[]
  byStatus: Breakdown[]
  byChannel: Breakdown[]
  byReferralSource: Breakdown[]
  trend: { granularity: "week" | "month"; points: { period: string; requests: number }[] }
}

interface OverviewData {
  range: DateRange
  enrollment: { term: string; total: number } | null
  basicNeeds: { pantryVisits: number; lbsDistributed: number; peopleImpacted: number }
  serviceRequests: Requests
}

interface PantryData {
  peopleByCategory: Breakdown[]
}

const BAR = ["#d4aa7d", "#272727", "#90a9b7", "#b9a48b", "#d2d8b3", "#efd09e"]

function BreakdownCard({ title, subtitle, items, empty }: { title: string; subtitle: string; items: Breakdown[]; empty: string }) {
  const max = Math.max(1, ...items.map((i) => i.value))
  return (
    <article className="rounded-xl border border-black/[.08] bg-white p-5 md:p-6">
      <h2 className="text-sm font-bold">{title}</h2>
      <p className="mt-1 text-[11px] text-black/42">{subtitle}</p>
      <div className="mt-5 space-y-3">
        {items.length === 0 && <p className="text-xs text-black/40">{empty}</p>}
        {items.map((item, i) => (
          <div key={item.name} className="text-xs">
            <div className="flex justify-between">
              <span className="text-black/65">{item.name}</span>
              <span>
                <span className="font-bold">{fmt(item.value)}</span>
                <span className="ml-2 inline-block w-10 text-right text-black/40">{item.percent}%</span>
              </span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-black/[.06]">
              <div className="h-full rounded-full" style={{ width: `${(item.value / max) * 100}%`, backgroundColor: BAR[i % BAR.length] }} />
            </div>
          </div>
        ))}
      </div>
    </article>
  )
}

export default function StudentEngagement() {
  const [period, setPeriod] = useState("semester")
  const { data, loading, error, reload } = useApi<OverviewData>(`/api/dashboard/overview?period=${period}`)
  const { data: pantry } = useApi<PantryData>(`/api/dashboard/retriever-essentials?period=${period}`)
  const r = data?.serviceRequests
  const reach =
    data?.enrollment && r ? Math.round((r.uniqueStudents / data.enrollment.total) * 1000) / 10 : null
  const repeatShare = r && r.total ? Math.round((r.repeatUsers / r.total) * 100) : null

  return (
    <div className="mx-auto max-w-[1500px] px-5 py-7 md:px-8 md:py-9">
      <section className="mb-8 flex flex-col justify-between gap-5 md:flex-row md:items-end">
        <div>
          <p className="mb-2 text-[11px] font-bold uppercase tracking-[.18em] text-[#8a6a3a]">{data?.range.label ?? "Loading…"}</p>
          <h1 className="text-[30px] font-bold tracking-[-.04em] md:text-[38px]">Student engagement</h1>
          <p className="mt-2 text-sm text-black/50">Who is reaching basic-needs services, how they find them, and what they ask for.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <PeriodSelect value={period} onChange={setPeriod} />
          <DashboardActions dashboard="overview" range={data?.range} defaultOffice="retriever_care" defaultDataset="service_requests" onUploaded={reload} />
        </div>
      </section>

      <LoadState loading={loading && !data} error={error} onRetry={reload} />

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Students who requested help"
          value={fmt(r?.uniqueStudents)}
          detail={reach != null ? `${reach}% of ${data?.enrollment?.term} enrollment` : "unique students"}
          color="bg-[#efd09e]/50"
          icon="students"
        />
        <MetricCard
          label="Service requests"
          value={fmt(r?.total)}
          change={r?.change ?? null}
          detail="vs. previous period"
          color="bg-[#d2d8b3]/50"
          icon="report"
        />
        <MetricCard
          label="Needs met or connected"
          value={r ? `${Math.round(r.needMetRate)}%` : "—"}
          detail={r ? `${fmt(r.completed)} completed · ${fmt(r.open)} open` : "—"}
          color="bg-[#90a9b7]/30"
          icon="check"
        />
        <MetricCard
          label="Pantry visitors"
          value={fmt(data?.basicNeeds.peopleImpacted)}
          detail={data ? `${fmt(data.basicNeeds.pantryVisits)} visits this period` : "—"}
          color="bg-[#d4aa7d]/25"
          icon="pantry"
        />
      </section>

      <section className="mt-3 grid gap-3 md:grid-cols-3">
        <article className="rounded-xl bg-[#272727] p-5 text-white md:px-6">
          <p className="text-xs font-semibold text-white/50">Returning students</p>
          <p className="mt-1 text-[28px] font-bold tracking-[-.04em]">{repeatShare != null ? `${repeatShare}%` : "—"}</p>
          <p className="mt-1 text-[10px] font-semibold text-[#d4aa7d]">{fmt(r?.repeatUsers)} requests came from repeat users</p>
        </article>
        <article className="rounded-xl bg-[#d4aa7d] p-5 md:px-6">
          <p className="text-xs font-semibold text-black/55">Avg. days to resolve</p>
          <p className="mt-1 text-[28px] font-bold tracking-[-.04em]">{r?.avgDaysToResolution != null ? fmt(r.avgDaysToResolution, 1) : "—"}</p>
          <p className="mt-1 text-[10px] font-semibold">from request to resolution</p>
        </article>
        <article className="rounded-xl border border-black/[.08] bg-white p-5 md:px-6">
          <p className="text-xs font-semibold text-black/50">Need a follow-up</p>
          <p className="mt-1 text-[28px] font-bold tracking-[-.04em]">{fmt(r?.followUpRequired)}</p>
          <p className="mt-1 text-[10px] font-semibold text-black/45">requests flagged for staff follow-up</p>
        </article>
      </section>

      <section className="mt-3 rounded-xl border border-black/[.08] bg-white p-5 md:p-6">
        <h2 className="text-sm font-bold">Requests over time</h2>
        <p className="mt-1 text-[11px] text-black/42">Service requests per {r?.trend.granularity ?? "week"} · {data?.range.label}</p>
        <div className="mt-6 h-[200px]">
          {r && r.trend.points.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={r.trend.points} margin={{ left: -20, right: 8, top: 8 }}>
                <defs>
                  <linearGradient id="engArea" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0" stopColor="#d4aa7d" stopOpacity={0.35} />
                    <stop offset="1" stopColor="#d4aa7d" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,0,0,.08)" vertical={false} />
                <XAxis
                  dataKey="period"
                  tickFormatter={(v: string) => fmtDate(v, r.trend.granularity === "month" ? { month: "short" } : undefined)}
                  tick={{ fontSize: 9, fill: "rgba(0,0,0,.4)" }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis allowDecimals={false} tick={{ fontSize: 9, fill: "rgba(0,0,0,.4)" }} axisLine={false} tickLine={false} />
                <Tooltip labelFormatter={(v) => `Starting ${fmtDate(String(v))}`} contentStyle={{ fontSize: 11, borderRadius: 8 }} />
                <Area type="monotone" dataKey="requests" name="Requests" stroke="#c49460" strokeWidth={3} fill="url(#engArea)" />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="grid h-full place-items-center text-xs text-black/40">No service requests in this period.</div>
          )}
        </div>
      </section>

      <section className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <BreakdownCard title="What students asked for" subtitle="Requests by service category" items={r?.byCategory ?? []} empty="No requests in this period." />
        <BreakdownCard title="How they found us" subtitle="Requests by referral source" items={r?.byReferralSource ?? []} empty="No requests in this period." />
        <BreakdownCard title="How they reached out" subtitle="Requests by channel" items={r?.byChannel ?? []} empty="No requests in this period." />
        <BreakdownCard title="Urgency" subtitle="How urgent each request was" items={r?.byUrgency ?? []} empty="No requests in this period." />
        <BreakdownCard title="Request status" subtitle="Where requests stand now" items={r?.byStatus ?? []} empty="No requests in this period." />
        <BreakdownCard
          title="Pantry visitors by group"
          subtitle="Unique people at Retriever Essentials"
          items={pantry?.peopleByCategory ?? []}
          empty="No pantry visits in this period."
        />
      </section>
      <p className="mt-6 text-center text-[10px] text-black/35">
        Synthetic data · {data?.range.start} to {data?.range.end}
      </p>
    </div>
  )
}
