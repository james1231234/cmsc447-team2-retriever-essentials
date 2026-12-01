import { useState } from "react"
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import DashboardActions from "../components/DashboardActions"
import { ChangeBadge, EmptyRow, LoadState, MetricCard, PeriodSelect } from "../components/DashboardBits"
import { fmt, fmtDate, fmtDateTime, type Breakdown, type DateRange } from "../lib/api"
import { useApi } from "../lib/useApi"

interface OverviewData {
  range: DateRange
  enrollment: {
    term: string
    total: number
    undergraduate: number
    graduate: number
    change: number | null
    undergraduateChange: number | null
    graduateChange: number | null
    comparedTo: string | null
    classYears: Breakdown[]
  } | null
  events: {
    total: number
    change: number | null
    totalAttendance: number
    attendanceChange: number | null
    avgAttendanceRate: number | null
    thisWeek: number
    thisWeekChange: number
    top: { id: number; name: string; department: string; date: string; attendance: number; capacity: number | null; percentage: number | null }[]
    attendanceByOffice: (Breakdown & { events: number })[]
  }
  basicNeeds: { pantryVisits: number; lbsDistributed: number; peopleImpacted: number }
  serviceRequests: {
    total: number
    change: number | null
    completionRate: number
    avgDaysToResolution: number | null
    uniqueStudents: number
    byCategory: Breakdown[]
    trend: { granularity: "week" | "month"; points: { period: string; requests: number }[] }
  }
  lastUpdated: string | null
}

const YEAR_COLORS = ["bg-[#d4aa7d]", "bg-[#272727]", "bg-[#90a9b7]", "bg-[#d2d8b3]", "bg-[#efd09e]", "bg-[#b9a48b]"]

export default function Overview() {
  const [period, setPeriod] = useState("semester")
  const { data, loading, error, reload } = useApi<OverviewData>(`/api/dashboard/overview?period=${period}`)
  const enrollment = data?.enrollment
  const events = data?.events
  const requests = data?.serviceRequests
  const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0)
  const maxOffice = Math.max(1, ...(events?.attendanceByOffice.map((o) => o.value) ?? [1]))

  return (
    <div className="mx-auto max-w-[1500px] px-5 py-7 md:px-8 md:py-9">
      <section className="mb-8 flex flex-col justify-between gap-5 md:flex-row md:items-end">
        <div>
          <p className="mb-2 text-[11px] font-bold uppercase tracking-[.18em] text-[#8a6a3a]">
            {data?.range.label ?? "Loading…"}
          </p>
          <h1 className="text-[30px] font-bold tracking-[-.04em] md:text-[38px]">Division impact overview</h1>
          <p className="mt-2 text-sm text-black/50">
            A current view of student reach, participation, and campus engagement.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <PeriodSelect value={period} onChange={setPeriod} />
          <DashboardActions dashboard="overview" range={data?.range} defaultOffice="dean_of_students" defaultDataset="events" onUploaded={reload} />
        </div>
      </section>

      <LoadState loading={loading && !data} error={error} onRetry={reload} />

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Total students"
          value={fmt(enrollment?.total)}
          change={enrollment?.change ?? null}
          detail={enrollment ? `${enrollment.term}${enrollment.comparedTo ? ` vs. ${enrollment.comparedTo}` : ""}` : "no enrollment data"}
          color="bg-[#efd09e]/50"
          icon="students"
        />
        <MetricCard
          label="Undergraduate"
          value={fmt(enrollment?.undergraduate)}
          change={enrollment?.undergraduateChange ?? null}
          detail={enrollment ? `${pct(enrollment.undergraduate, enrollment.total)}% of enrollment` : "—"}
          color="bg-[#d2d8b3]/50"
          icon="students"
        />
        <MetricCard
          label="Graduate"
          value={fmt(enrollment?.graduate)}
          change={enrollment?.graduateChange ?? null}
          detail={enrollment ? `${pct(enrollment.graduate, enrollment.total)}% of enrollment` : "—"}
          color="bg-[#90a9b7]/30"
          icon="students"
        />
        <MetricCard
          label="Events this week"
          value={fmt(events?.thisWeek)}
          detail={
            events
              ? `${Math.abs(events.thisWeekChange)} ${events.thisWeekChange >= 0 ? "more" : "fewer"} than last week · ${fmt(events.total)} in period`
              : "—"
          }
          color="bg-[#d4aa7d]/25"
          icon="calendar"
        />
      </section>

      <section className="mt-3 grid gap-3 md:grid-cols-2">
        <article className="flex items-center justify-between rounded-xl bg-[#d4aa7d] p-5 md:px-6">
          <div>
            <p className="text-xs font-semibold text-black/55">Total event attendance</p>
            <p className="mt-1 text-[28px] font-bold tracking-[-.04em]">{fmt(events?.totalAttendance)}</p>
            <p className="mt-1 flex items-center gap-2 text-[10px] font-semibold">
              <ChangeBadge change={events?.attendanceChange} /> vs. previous period
              {events?.avgAttendanceRate != null && ` · ${events.avgAttendanceRate}% avg. capacity`}
            </p>
          </div>
          <div className="hidden h-14 items-end gap-1.5 sm:flex" aria-hidden>
            {(events?.attendanceByOffice ?? []).map((o) => (
              <span key={o.name} title={o.name} className="w-2 rounded-sm bg-[#272727]/70" style={{ height: `${Math.max(8, (o.value / maxOffice) * 100)}%` }} />
            ))}
          </div>
        </article>
        <article className="flex items-center justify-between rounded-xl bg-[#272727] p-5 text-white md:px-6">
          <div>
            <p className="text-xs font-semibold text-white/50">Basic-needs service requests</p>
            <p className="mt-1 text-[28px] font-bold tracking-[-.04em]">{fmt(requests?.total)}</p>
            <p className="mt-1 text-[10px] font-semibold text-[#d4aa7d]">
              {fmt(requests?.uniqueStudents)} students ·{" "}
              {requests?.avgDaysToResolution != null ? `avg. ${requests.avgDaysToResolution} days to resolve` : "no resolution data"}
            </p>
          </div>
          <div
            className="relative grid h-16 w-16 place-items-center rounded-full"
            title="Completion rate"
            style={{
              background: `conic-gradient(#d4aa7d 0 ${requests?.completionRate ?? 0}%, #404040 ${requests?.completionRate ?? 0}% 100%)`,
            }}
          >
            <div className="grid h-11 w-11 place-items-center rounded-full bg-[#272727] text-[10px] font-bold">
              {requests ? `${Math.round(requests.completionRate)}%` : "—"}
            </div>
          </div>
        </article>
      </section>

      <section className="mt-3 grid gap-3 xl:grid-cols-[1.55fr_1fr]">
        <article className="rounded-xl border border-black/[.08] bg-white p-5 md:p-6">
          <div className="flex items-start justify-between">
            <div>
              <h2 className="text-sm font-bold">Service request trend</h2>
              <p className="mt-1 text-[11px] text-black/42">
                Basic-needs requests per {requests?.trend.granularity ?? "week"} · {data?.range.label}
              </p>
            </div>
            <div className="flex items-center gap-2 text-[10px] text-black/50">
              <span className="h-2 w-2 rounded-full bg-[#d4aa7d]" /> Requests
            </div>
          </div>
          <div className="mt-6 h-[205px]">
            {requests && requests.trend.points.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={requests.trend.points} margin={{ left: -20, right: 8, top: 8 }}>
                  <defs>
                    <linearGradient id="area" x1="0" x2="0" y1="0" y2="1">
                      <stop offset="0" stopColor="#d4aa7d" stopOpacity={0.35} />
                      <stop offset="1" stopColor="#d4aa7d" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,0,0,.08)" vertical={false} />
                  <XAxis
                    dataKey="period"
                    tickFormatter={(v: string) => fmtDate(v, requests.trend.granularity === "month" ? { month: "short" } : undefined)}
                    tick={{ fontSize: 9, fill: "rgba(0,0,0,.4)" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis allowDecimals={false} tick={{ fontSize: 9, fill: "rgba(0,0,0,.4)" }} axisLine={false} tickLine={false} />
                  <Tooltip labelFormatter={(v) => `Starting ${fmtDate(String(v))}`} contentStyle={{ fontSize: 11, borderRadius: 8 }} />
                  <Area type="monotone" dataKey="requests" name="Requests" stroke="#c49460" strokeWidth={3} fill="url(#area)" />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="grid h-full place-items-center text-xs text-black/40">No service requests in this period.</div>
            )}
          </div>
        </article>

        <article className="rounded-xl border border-black/[.08] bg-white p-5 md:p-6">
          <h2 className="text-sm font-bold">Enrollment by class year</h2>
          <p className="mt-1 text-[11px] text-black/42">{enrollment ? `${enrollment.term} headcount` : "No enrollment data uploaded"}</p>
          <div className="mt-8 flex h-3 overflow-hidden rounded-full bg-black/[.06]">
            {enrollment?.classYears.map((x, i) => (
              <div key={x.name} className={YEAR_COLORS[i % YEAR_COLORS.length]} style={{ width: `${x.percent}%` }} />
            ))}
          </div>
          <div className="mt-7 space-y-3.5">
            {enrollment?.classYears.map((item, i) => (
              <div key={item.name} className="flex items-center text-xs">
                <span className={`mr-3 h-2.5 w-2.5 rounded-full ${YEAR_COLORS[i % YEAR_COLORS.length]}`} />
                <span className="flex-1 text-black/60">{item.name}</span>
                <span className="mr-3 text-black/40">{fmt(item.value)}</span>
                <span className="w-10 text-right font-bold">{item.percent}%</span>
              </div>
            ))}
          </div>
          {requests && requests.byCategory[0] && (
            <div className="mt-6 rounded-lg bg-[#f8f6f2] p-3 text-[10px] leading-relaxed text-black/48">
              <strong className="text-[#272727]">{requests.byCategory[0].name}</strong> is the most requested basic-needs
              service this period ({requests.byCategory[0].percent}% of requests).
            </div>
          )}
        </article>
      </section>

      <section className="mt-3 overflow-hidden rounded-xl border border-black/[.08] bg-white">
        <div className="flex items-center justify-between border-b border-black/[.07] px-5 py-4 md:px-6">
          <div>
            <h2 className="text-sm font-bold">Top events</h2>
            <p className="mt-1 text-[11px] text-black/42">Ranked by total attendance · {data?.range.label}</p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left">
            <thead className="bg-[#faf9f6] text-[9px] uppercase tracking-[.12em] text-black/38">
              <tr>
                <th className="px-6 py-3 font-bold">Event</th>
                <th className="px-4 py-3 font-bold">Department</th>
                <th className="px-4 py-3 font-bold">Date</th>
                <th className="px-4 py-3 text-right font-bold">Attendance</th>
                <th className="px-6 py-3 text-right font-bold">Capacity filled</th>
              </tr>
            </thead>
            <tbody>
              {events && events.top.length === 0 && <EmptyRow colSpan={5} text="No events recorded in this period." />}
              {events?.top.map((event, i) => (
                <tr key={event.id} className="border-t border-black/[.06] text-xs">
                  <td className="px-6 py-4">
                    <span className="mr-3 inline-grid h-6 w-6 place-items-center rounded-md bg-[#efd09e]/40 text-[9px] font-bold">{i + 1}</span>
                    <span className="font-semibold">{event.name}</span>
                  </td>
                  <td className="px-4 py-4 text-black/48">{event.department}</td>
                  <td className="px-4 py-4 text-black/48">{fmtDate(event.date, { month: "short", day: "numeric", year: "numeric" })}</td>
                  <td className="px-4 py-4 text-right font-bold">{fmt(event.attendance)}</td>
                  <td className="px-6 py-4 text-right">
                    <span className="rounded-full bg-[#d2d8b3]/60 px-2 py-1 text-[10px] font-bold text-[#3d5237]">
                      {event.percentage != null ? `${event.percentage}%` : "—"}
                    </span>
                  </td>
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
