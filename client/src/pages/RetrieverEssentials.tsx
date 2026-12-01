import { useState } from "react"
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts"
import DashboardActions from "../components/DashboardActions"
import { EmptyRow, LoadState, MetricCard, PeriodSelect } from "../components/DashboardBits"
import { fmt, fmtDate, fmtDateTime, type Breakdown, type DateRange } from "../lib/api"
import { useApi } from "../lib/useApi"

interface Metric {
  value: number | null
  previous: number | null
  change: number | null
}

interface REData {
  range: DateRange
  metrics: {
    lbsCollected: Metric
    lbsDistributed: Metric
    peopleImpacted: Metric
    avgWeightPerVisit: Metric
    totalVisits: Metric
    itemsDistributed: Metric
    utilizationRate: Metric
  }
  peopleByCategory: Breakdown[]
  collectedBySource: Breakdown[]
  trend: {
    granularity: "week" | "month"
    points: { period: string; visits: number; lbsDistributed: number; lbsCollected: number }[]
  }
  recentTransactions: { id: number; date: string; category: string; items: number; lbs: number }[]
  lastUpdated: string | null
}

const COLORS = ["#d4aa7d", "#272727", "#90a9b7", "#d2d8b3", "#efd09e", "#b9a48b"]

interface TooltipPayload {
  name: string
  value: number
  payload: { percent: number }
}

function CustomTooltip({ active, payload }: { active?: boolean; payload?: TooltipPayload[] }) {
  if (!active || !payload?.length) return null
  const d = payload[0]
  return (
    <div className="rounded-lg border border-black/10 bg-white px-3 py-2 text-xs shadow-lg">
      <p className="font-semibold text-[#272727]">{d.name}</p>
      <p className="mt-0.5 text-black/50">
        {d.value.toLocaleString()} people · {d.payload.percent}%
      </p>
    </div>
  )
}

export default function RetrieverEssentials() {
  const [period, setPeriod] = useState("semester")
  const { data, loading, error, reload } = useApi<REData>(`/api/dashboard/retriever-essentials?period=${period}`)
  const m = data?.metrics
  const utilization = m?.utilizationRate.value ?? null
  // Show the most recent 8 buckets in the bar chart so labels stay readable.
  const points = data?.trend.points.slice(-8) ?? []
  const maxVisits = Math.max(1, ...points.map((p) => p.visits))
  const maxLbs = Math.max(1, ...points.map((p) => p.lbsDistributed))
  const unit = data?.trend.granularity ?? "week"
  const label = (iso: string) => fmtDate(iso, unit === "month" ? { month: "short", year: "2-digit" } : undefined)
  const top = data?.peopleByCategory[0]
  const second = data?.peopleByCategory[1]

  return (
    <div className="mx-auto max-w-[1500px] px-5 py-7 md:px-8 md:py-9">
      <section className="mb-8 flex flex-col justify-between gap-5 md:flex-row md:items-end">
        <div>
          <div className="mb-2 flex items-center gap-2">
            <span className="rounded-full bg-[#d4aa7d]/20 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[.16em] text-[#8a6a3a]">
              {data?.range.label ?? "PantrySoft Integration"}
            </span>
          </div>
          <h1 className="text-[30px] font-bold tracking-[-.04em] md:text-[38px]">Retriever Essentials</h1>
          <p className="mt-2 text-sm text-black/50">
            Food pantry logistics, distribution weight, and community impact — from uploaded PantrySoft exports.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <PeriodSelect value={period} onChange={setPeriod} />
          <DashboardActions
            dashboard="retriever-essentials"
            range={data?.range}
            defaultOffice="retriever_essentials"
            defaultDataset="pantry_visits"
            onUploaded={reload}
          />
        </div>
      </section>

      <LoadState loading={loading && !data} error={error} onRetry={reload} />

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Pounds of food collected"
          value={fmt(m?.lbsCollected.value)}
          unit="lbs"
          change={m?.lbsCollected.change ?? null}
          detail="vs. previous period"
          color="bg-[#efd09e]/50"
          icon="upload"
        />
        <MetricCard
          label="Pounds of food distributed"
          value={fmt(m?.lbsDistributed.value)}
          unit="lbs"
          change={m?.lbsDistributed.change ?? null}
          detail={utilization != null ? `${utilization}% distribution rate` : "vs. previous period"}
          color="bg-[#d2d8b3]/50"
          icon="pantry"
        />
        <MetricCard
          label="People impacted"
          value={fmt(m?.peopleImpacted.value)}
          unit="people"
          change={m?.peopleImpacted.change ?? null}
          detail="unique community members"
          color="bg-[#90a9b7]/30"
          icon="students"
        />
        <MetricCard
          label="Avg. weight per visit"
          value={fmt(m?.avgWeightPerVisit.value, 1)}
          unit="lbs"
          change={m?.avgWeightPerVisit.change ?? null}
          detail="per pantry transaction"
          color="bg-[#d4aa7d]/25"
          icon="scale"
        />
      </section>

      <section className="mt-3 grid gap-3 md:grid-cols-2">
        <article className="flex items-center justify-between rounded-xl bg-[#d4aa7d] p-5 md:px-6">
          <div>
            <p className="text-xs font-semibold text-black/55">Food utilization rate</p>
            <p className="mt-1 text-[28px] font-bold tracking-[-.04em]">{utilization != null ? `${utilization}%` : "—"}</p>
            <p className="mt-1 text-[10px] font-semibold">of collected food distributed this period</p>
          </div>
          <div className="hidden h-14 items-end gap-1.5 sm:flex" aria-hidden>
            {points.map((p) => (
              <span
                key={p.period}
                className="w-2 rounded-sm bg-[#272727]/70"
                title={p.lbsCollected ? `${Math.round((p.lbsDistributed / p.lbsCollected) * 100)}% utilization` : undefined}
                style={{ height: `${Math.max(8, (p.lbsDistributed / maxLbs) * 100)}%` }}
              />
            ))}
          </div>
        </article>
        <article className="flex items-center justify-between rounded-xl bg-[#272727] p-5 text-white md:px-6">
          <div>
            <p className="text-xs font-semibold text-white/50">Total pantry visits</p>
            <p className="mt-1 text-[28px] font-bold tracking-[-.04em]">{fmt(m?.totalVisits.value)}</p>
            <p className="mt-1 text-[10px] font-semibold text-[#d4aa7d]">
              {fmt(m?.itemsDistributed.value)} items · avg. {fmt(m?.avgWeightPerVisit.value, 1)} lbs per visit
            </p>
          </div>
          <div
            className="relative grid h-16 w-16 place-items-center rounded-full"
            style={{
              background: `conic-gradient(#d4aa7d 0 ${Math.min(utilization ?? 0, 100)}%, #404040 ${Math.min(utilization ?? 0, 100)}% 100%)`,
            }}
          >
            <div className="grid h-11 w-11 place-items-center rounded-full bg-[#272727] text-[10px] font-bold">
              {utilization != null ? `${Math.round(utilization)}%` : "—"}
            </div>
          </div>
        </article>
      </section>

      <section className="mt-3 grid gap-3 xl:grid-cols-[1fr_1.1fr]">
        <article className="rounded-xl border border-black/[.08] bg-white p-5 md:p-6">
          <h2 className="text-sm font-bold">People impacted by category</h2>
          <p className="mt-1 text-[11px] text-black/42">
            Breakdown of {fmt(m?.peopleImpacted.value)} unique community members served · {data?.range.label}
          </p>
          {data && data.peopleByCategory.length === 0 ? (
            <p className="mt-10 text-center text-xs text-black/40">No pantry visits in this period.</p>
          ) : (
            <div className="mt-4 flex flex-col gap-6 sm:flex-row sm:items-center">
              <div className="h-[220px] w-full shrink-0 sm:w-[220px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={data?.peopleByCategory ?? []} cx="50%" cy="50%" innerRadius={58} outerRadius={96} paddingAngle={2} dataKey="value" strokeWidth={0}>
                      {(data?.peopleByCategory ?? []).map((_, index) => (
                        <Cell key={index} fill={COLORS[index % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip content={<CustomTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex-1 space-y-3">
                {data?.peopleByCategory.map((item, i) => (
                  <div key={item.name} className="flex items-center gap-3">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
                    <span className="flex-1 text-[12px] text-black/60">{item.name}</span>
                    <span className="text-[12px] font-bold">{item.value.toLocaleString()}</span>
                    <span className="w-10 text-right text-[10px] text-black/40">{item.percent}%</span>
                  </div>
                ))}
                {top && (
                  <div className="mt-4 rounded-lg bg-[#f8f6f2] p-3 text-[10px] leading-relaxed text-black/48">
                    <strong className="text-[#272727]">{top.name}</strong> is the largest group at {top.percent}%
                    {second ? `, followed by ${second.name} at ${second.percent}%.` : "."}
                  </div>
                )}
              </div>
            </div>
          )}
        </article>

        <article className="rounded-xl border border-black/[.08] bg-white p-5 md:p-6">
          <div className="flex items-start justify-between">
            <div>
              <h2 className="text-sm font-bold">{unit === "month" ? "Monthly" : "Weekly"} pantry visits</h2>
              <p className="mt-1 text-[11px] text-black/42">Visits and total pounds distributed by {unit} (latest {points.length})</p>
            </div>
            <div className="flex items-center gap-2 text-[10px] text-black/50">
              <span className="h-2 w-2 rounded-full bg-[#d4aa7d]" /> Visits
            </div>
          </div>
          <div className="mt-8 flex h-[200px] items-end gap-3">
            {points.map((w) => (
              <div key={w.period} className="flex flex-1 flex-col items-center gap-2">
                <div className="flex w-full flex-col items-center gap-1">
                  <span className="text-[9px] font-bold text-black/50">{w.visits}</span>
                  <div className="w-full rounded-t-md bg-[#d4aa7d] transition-all" style={{ height: `${(w.visits / maxVisits) * 160}px` }} />
                </div>
              </div>
            ))}
            {points.length === 0 && <p className="w-full self-center text-center text-xs text-black/40">No visits in this period.</p>}
          </div>
          <div className="mt-2 flex gap-3">
            {points.map((w) => (
              <div key={w.period} className="flex-1 text-center text-[9px] text-black/35">
                {label(w.period)}
              </div>
            ))}
          </div>
          <div className="mt-5 border-t border-black/[.07] pt-4">
            <p className="mb-3 text-[10px] font-bold uppercase tracking-[.12em] text-black/38">Pounds distributed by {unit}</p>
            <div className="space-y-2">
              {points.map((w) => (
                <div key={w.period} className="flex items-center gap-3 text-xs">
                  <span className="w-14 text-black/45">{label(w.period)}</span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/[.06]">
                    <div className="h-full rounded-full bg-[#272727]" style={{ width: `${(w.lbsDistributed / maxLbs) * 100}%` }} />
                  </div>
                  <span className="w-20 text-right font-semibold">{fmt(w.lbsDistributed)} lbs</span>
                </div>
              ))}
            </div>
          </div>
        </article>
      </section>

      <section className="mt-3 overflow-hidden rounded-xl border border-black/[.08] bg-white">
        <div className="flex items-center justify-between border-b border-black/[.07] px-5 py-4 md:px-6">
          <div>
            <h2 className="text-sm font-bold">Recent pantry transactions</h2>
            <p className="mt-1 text-[11px] text-black/42">Latest check-ins in the selected period · {data?.range.label}</p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left">
            <thead className="bg-[#faf9f6] text-[9px] uppercase tracking-[.12em] text-black/38">
              <tr>
                <th className="px-6 py-3 font-bold">Date</th>
                <th className="px-4 py-3 font-bold">Category</th>
                <th className="px-4 py-3 text-right font-bold">Items taken</th>
                <th className="px-6 py-3 text-right font-bold">Weight (lbs)</th>
              </tr>
            </thead>
            <tbody>
              {data && data.recentTransactions.length === 0 && <EmptyRow colSpan={4} text="No pantry transactions in this period." />}
              {data?.recentTransactions.map((row) => (
                <tr key={row.id} className="border-t border-black/[.06] text-xs">
                  <td className="px-6 py-4 text-black/50">{fmtDate(row.date, { month: "short", day: "numeric", year: "numeric" })}</td>
                  <td className="px-4 py-4">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#d4aa7d]" />
                      <span className="font-semibold">{row.category}</span>
                    </span>
                  </td>
                  <td className="px-4 py-4 text-right text-black/60">{row.items}</td>
                  <td className="px-6 py-4 text-right font-bold">{fmt(row.lbs, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <p className="mt-6 text-center text-[10px] text-black/35">
        {data?.lastUpdated ? `Last upload ${fmtDateTime(data.lastUpdated)}` : "Seeded demo data, no uploads yet"} · Synthetic data · {data?.range.start} to {data?.range.end}
      </p>
    </div>
  )
}
