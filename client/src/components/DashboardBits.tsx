import type { ReactNode } from "react"
import { fmtChange } from "../lib/api"
import { PERIOD_OPTIONS } from "../lib/useApi"
import { Icon, type IconName } from "./icons"

export function PeriodSelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label="Date range"
      className="rounded-lg border border-black/15 bg-white px-3 py-2.5 text-xs font-semibold outline-none focus:border-[#272727]"
    >
      {PERIOD_OPTIONS.map((p) => (
        <option key={p.value} value={p.value}>
          {p.label}
        </option>
      ))}
    </select>
  )
}

export function ChangeBadge({ change }: { change: number | null | undefined }) {
  const down = typeof change === "number" && change < 0
  return (
    <span
      className={`rounded px-1.5 py-1 font-bold ${
        change === null || change === undefined
          ? "bg-black/[.06] text-black/45"
          : down
            ? "bg-[#f3d6cf] text-[#8a3b2a]"
            : "bg-[#d2d8b3]/60 text-[#3d5237]"
      }`}
    >
      {fmtChange(change)}
    </span>
  )
}

export function MetricCard({
  label,
  value,
  unit,
  change,
  detail,
  color,
  icon,
}: {
  label: string
  value: string
  unit?: string
  change?: number | null
  detail: ReactNode
  color: string
  icon: IconName
}) {
  return (
    <article className="rounded-xl border border-black/[.08] bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,.02)]">
      <div className="flex items-start justify-between">
        <p className="text-xs font-semibold text-black/48">{label}</p>
        <div className={`grid h-8 w-8 place-items-center rounded-lg ${color}`}>
          <Icon name={icon} size={16} />
        </div>
      </div>
      <div className="mt-5 flex items-baseline gap-1.5">
        <p className="text-[30px] font-bold tracking-[-.04em]">{value}</p>
        {unit && <span className="text-sm font-semibold text-black/35">{unit}</span>}
      </div>
      <div className="mt-3 flex items-center gap-2 text-[10px]">
        {change !== undefined && <ChangeBadge change={change} />}
        <span className="text-black/40">{detail}</span>
      </div>
    </article>
  )
}

export function LoadState({ loading, error, onRetry }: { loading: boolean; error: string; onRetry: () => void }) {
  if (error) {
    return (
      <div role="alert" className="mb-4 flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-5 py-4 text-xs text-red-700">
        <span className="font-semibold">Couldn't load dashboard data: {error}</span>
        <button onClick={onRetry} className="rounded-lg bg-white px-3 py-1.5 font-bold text-red-700 ring-1 ring-red-200">
          Retry
        </button>
      </div>
    )
  }
  if (loading) {
    return <p className="mb-4 text-[11px] font-semibold text-black/40">Loading latest data…</p>
  }
  return null
}

export function EmptyRow({ colSpan, text }: { colSpan: number; text: string }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-6 py-8 text-center text-xs text-black/40">
        {text}
      </td>
    </tr>
  )
}
