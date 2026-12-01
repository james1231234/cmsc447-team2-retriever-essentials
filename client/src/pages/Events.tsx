import { useEffect, useState } from "react"
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import DashboardActions from "../components/DashboardActions"
import { EmptyRow, LoadState, MetricCard, PeriodSelect } from "../components/DashboardBits"
import { fmt, fmtDate, type Breakdown, type DateRange } from "../lib/api"
import { useApi } from "../lib/useApi"

interface EventsData {
  range: DateRange
  totals: { events: number; attendance: number; avgAttendance: number | null; avgCapacityRate: number | null }
  byOffice: (Breakdown & { events: number })[]
  trend: { granularity: "week" | "month"; points: { period: string; events: number; attendance: number }[] }
  events: {
    id: number
    name: string
    department: string
    officeCode: string
    date: string
    attendance: number
    capacity: number | null
    percentage: number | null
  }[]
  truncated: boolean
}

interface Office {
  id: number
  code: string
  name: string
}

export default function Events() {
  const [period, setPeriod] = useState("semester")
  const [office, setOffice] = useState("")
  const [query, setQuery] = useState("")
  const [search, setSearch] = useState("")
  const [page, setPage] = useState(0)
  const PAGE = 15

  useEffect(() => {
    const t = setTimeout(() => setSearch(query.trim()), 250)
    return () => clearTimeout(t)
  }, [query])
  useEffect(() => setPage(0), [period, office, search])

  const params = new URLSearchParams({ period })
  if (office) params.set("office", office)
  if (search) params.set("search", search)
  const { data, loading, error, reload } = useApi<EventsData>(`/api/dashboard/events?${params}`)
  const { data: officeData } = useApi<{ offices: Office[] }>("/api/offices")

  const events = data?.events ?? []
  const pages = Math.max(1, Math.ceil(events.length / PAGE))
  const shown = events.slice(page * PAGE, page * PAGE + PAGE)
  const maxOffice = Math.max(1, ...(data?.byOffice.map((o) => o.value) ?? [1]))
  const unit = data?.trend.granularity ?? "week"

  return (
    <div className="mx-auto max-w-[1500px] px-5 py-7 md:px-8 md:py-9">
      <section className="mb-8 flex flex-col justify-between gap-5 md:flex-row md:items-end">
        <div>
          <p className="mb-2 text-[11px] font-bold uppercase tracking-[.18em] text-[#8a6a3a]">{data?.range.label ?? "Loading…"}</p>
          <h1 className="text-[30px] font-bold tracking-[-.04em] md:text-[38px]">Events</h1>
          <p className="mt-2 text-sm text-black/50">Every division event, its attendance and how full it was.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <PeriodSelect value={period} onChange={setPeriod} />
          <DashboardActions dashboard="overview" range={data?.range} defaultOffice="campus_life" defaultDataset="events" onUploaded={reload} />
        </div>
      </section>

      <LoadState loading={loading && !data} error={error} onRetry={reload} />

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="Events" value={fmt(data?.totals.events)} detail={office || search ? "matching your filters" : "in this period"} color="bg-[#efd09e]/50" icon="calendar" />
        <MetricCard label="Total attendance" value={fmt(data?.totals.attendance)} detail="people across all events" color="bg-[#d2d8b3]/50" icon="students" />
        <MetricCard label="Avg. attendance" value={fmt(data?.totals.avgAttendance)} unit="per event" detail="mean attendees per event" color="bg-[#90a9b7]/30" icon="students" />
        <MetricCard
          label="Avg. capacity filled"
          value={data?.totals.avgCapacityRate != null ? `${data.totals.avgCapacityRate}%` : "—"}
          detail="of planned capacity"
          color="bg-[#d4aa7d]/25"
          icon="report"
        />
      </section>

      <section className="mt-3 grid gap-3 xl:grid-cols-[1.55fr_1fr]">
        <article className="rounded-xl border border-black/[.08] bg-white p-5 md:p-6">
          <h2 className="text-sm font-bold">Attendance by {unit}</h2>
          <p className="mt-1 text-[11px] text-black/42">Total attendees per {unit} · {data?.range.label}</p>
          <div className="mt-6 h-[230px]">
            {data && data.trend.points.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.trend.points} margin={{ left: -10, right: 8, top: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,0,0,.08)" vertical={false} />
                  <XAxis
                    dataKey="period"
                    tickFormatter={(v: string) => fmtDate(v, unit === "month" ? { month: "short" } : undefined)}
                    tick={{ fontSize: 9, fill: "rgba(0,0,0,.4)" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis tick={{ fontSize: 9, fill: "rgba(0,0,0,.4)" }} axisLine={false} tickLine={false} />
                  <Tooltip
                    labelFormatter={(v) => `${unit === "month" ? "Month of" : "Week of"} ${fmtDate(String(v))}`}
                    contentStyle={{ fontSize: 11, borderRadius: 8 }}
                  />
                  <Bar dataKey="attendance" name="Attendance" fill="#d4aa7d" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="grid h-full place-items-center text-xs text-black/40">No events in this period.</div>
            )}
          </div>
        </article>

        <article className="rounded-xl border border-black/[.08] bg-white p-5 md:p-6">
          <h2 className="text-sm font-bold">Attendance by office</h2>
          <p className="mt-1 text-[11px] text-black/42">Click an office to filter the list</p>
          <div className="mt-6 space-y-3">
            {data?.byOffice.map((o) => {
              const code = officeData?.offices.find((x) => x.name === o.name)?.code ?? ""
              const active = office === code
              return (
                <button
                  key={o.name}
                  onClick={() => setOffice(active ? "" : code)}
                  className={`block w-full rounded-lg px-2 py-1.5 text-left text-xs transition ${active ? "bg-[#efd09e]/45" : "hover:bg-black/[.03]"}`}
                >
                  <span className="flex justify-between">
                    <span className="font-semibold">{o.name}</span>
                    <span className="text-black/45">
                      {fmt(o.value)} · {o.events} events
                    </span>
                  </span>
                  <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-black/[.06]">
                    <span className="block h-full rounded-full bg-[#272727]" style={{ width: `${(o.value / maxOffice) * 100}%` }} />
                  </span>
                </button>
              )
            })}
            {data && data.byOffice.length === 0 && <p className="text-xs text-black/40">No events in this period.</p>}
          </div>
        </article>
      </section>

      <section className="mt-3 overflow-hidden rounded-xl border border-black/[.08] bg-white">
        <div className="flex flex-col justify-between gap-3 border-b border-black/[.07] px-5 py-4 md:flex-row md:items-center md:px-6">
          <div>
            <h2 className="text-sm font-bold">All events</h2>
            <p className="mt-1 text-[11px] text-black/42">
              {fmt(events.length)} events{data?.truncated ? " (showing the latest 500)" : ""} · newest first
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              value={office}
              onChange={(e) => setOffice(e.target.value)}
              aria-label="Filter by office"
              className="rounded-lg border border-black/15 bg-white px-3 py-2.5 text-xs outline-none focus:border-[#272727]"
            >
              <option value="">All offices</option>
              {officeData?.offices.map((o) => (
                <option key={o.code} value={o.code}>
                  {o.name}
                </option>
              ))}
            </select>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search event name..."
              aria-label="Search events"
              className="w-full rounded-lg border border-black/15 px-3 py-2.5 text-xs outline-none focus:border-[#272727] sm:w-56"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left">
            <thead className="bg-[#faf9f6] text-[9px] uppercase tracking-[.12em] text-black/38">
              <tr>
                <th className="px-6 py-3 font-bold">Event</th>
                <th className="px-4 py-3 font-bold">Department</th>
                <th className="px-4 py-3 font-bold">Date</th>
                <th className="px-4 py-3 text-right font-bold">Attendance</th>
                <th className="px-4 py-3 text-right font-bold">Capacity</th>
                <th className="px-6 py-3 text-right font-bold">Filled</th>
              </tr>
            </thead>
            <tbody>
              {data && events.length === 0 && <EmptyRow colSpan={6} text="No events match these filters." />}
              {shown.map((e) => (
                <tr key={e.id} className="border-t border-black/[.06] text-xs">
                  <td className="px-6 py-3.5 font-semibold">{e.name}</td>
                  <td className="px-4 py-3.5 text-black/48">{e.department}</td>
                  <td className="px-4 py-3.5 text-black/48">{fmtDate(e.date, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}</td>
                  <td className="px-4 py-3.5 text-right font-bold">{fmt(e.attendance)}</td>
                  <td className="px-4 py-3.5 text-right text-black/48">{fmt(e.capacity)}</td>
                  <td className="px-6 py-3.5 text-right">
                    <span
                      className={`rounded-full px-2 py-1 text-[10px] font-bold ${
                        (e.percentage ?? 0) >= 75 ? "bg-[#d2d8b3]/60 text-[#3d5237]" : "bg-black/[.06] text-black/55"
                      }`}
                    >
                      {e.percentage != null ? `${e.percentage}%` : "—"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {pages > 1 && (
          <div className="flex items-center justify-between border-t border-black/[.07] px-6 py-3 text-xs">
            <span className="text-black/45">
              Page {page + 1} of {pages}
            </span>
            <div className="flex gap-2">
              <button disabled={page === 0} onClick={() => setPage(page - 1)} className="rounded-md border border-black/15 px-3 py-1.5 font-bold disabled:opacity-35">
                Previous
              </button>
              <button disabled={page >= pages - 1} onClick={() => setPage(page + 1)} className="rounded-md border border-black/15 px-3 py-1.5 font-bold disabled:opacity-35">
                Next
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
