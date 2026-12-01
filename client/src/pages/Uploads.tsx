import { useState } from "react"
import { Icon } from "../components/icons"
import { EmptyRow } from "../components/DashboardBits"
import { useAuth } from "../context/AuthContext"
import { api, fmt, fmtDateTime } from "../lib/api"
import { useApi } from "../lib/useApi"

interface UploadRow {
  id: number
  datasetType: string
  filename: string
  fileSize: number
  periodStart: string | null
  periodEnd: string | null
  notes: string | null
  status: "processed" | "failed"
  rowsAdded: number
  rowsSkipped: number
  errorMessage: string | null
  createdAt: string
  officeName: string
  userId: number | null
  userName: string | null
}

const LABELS: Record<string, string> = {
  service_requests: "Service requests",
  pantry_visits: "Pantry visits",
  food_donations: "Food collected",
  events: "Events",
  enrollment: "Enrollment",
}

export default function Uploads() {
  const { user, can } = useAuth()
  const { data, loading, error, reload } = useApi<{ uploads: UploadRow[] }>("/api/uploads?limit=100")
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null)

  const undo = async (row: UploadRow) => {
    if (!window.confirm(`Remove “${row.filename}” and the ${row.rowsAdded} row(s) it added? This cannot be undone.`)) return
    setNotice(null)
    try {
      const res = await api<{ message: string }>(`/api/uploads/${row.id}`, { method: "DELETE" })
      setNotice({ kind: "ok", text: res.message })
      reload()
    } catch (err) {
      setNotice({ kind: "error", text: (err as Error).message })
    }
  }

  const canUndo = (row: UploadRow) =>
    row.status === "processed" && (can("users:manage") || (row.userId === user?.id && can("data:upload")))

  return (
    <div className="mx-auto max-w-[1300px] px-5 py-8 md:px-8 md:py-10">
      <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#8a6a3a]">Manage</p>
      <h1 className="mt-2 text-[30px] font-bold tracking-[-.04em] md:text-[38px]">Data uploads</h1>
      <p className="mt-2 text-sm text-black/48">
        {can("upload:read-all") ? "Every file imported into the dashboard." : "Files you have imported into the dashboard."} Use
        Upload data on a dashboard to add more.
      </p>

      {notice && (
        <p
          role={notice.kind === "error" ? "alert" : "status"}
          className={`mt-5 rounded-lg px-4 py-3 text-xs font-semibold ${
            notice.kind === "error" ? "border border-red-200 bg-red-50 text-red-700" : "bg-[#d2d8b3]/50 text-[#3d5237]"
          }`}
        >
          {notice.text}
        </p>
      )}

      <section className="mt-7 overflow-hidden rounded-xl border border-black/[.08] bg-white">
        <div className="border-b border-black/[.07] p-5">
          <h2 className="text-sm font-bold">Upload history</h2>
          <p className="mt-1 text-[11px] text-black/42">{loading ? "Loading…" : error || `${data?.uploads.length ?? 0} uploads`}</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] text-left">
            <thead className="bg-[#faf9f6] text-[9px] uppercase tracking-[.12em] text-black/38">
              <tr>
                <th className="px-6 py-3">File</th>
                <th className="px-4 py-3">Data type</th>
                <th className="px-4 py-3">Office</th>
                <th className="px-4 py-3">Uploaded</th>
                <th className="px-4 py-3">Result</th>
                <th className="px-6 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data && data.uploads.length === 0 && <EmptyRow colSpan={6} text="No uploads yet. The dashboards are showing the seeded demo data." />}
              {data?.uploads.map((row) => (
                <tr key={row.id} className="border-t border-black/[.06] align-top text-xs">
                  <td className="px-6 py-4">
                    <span className="flex items-center gap-2 font-bold">
                      <Icon name="upload" size={14} /> {row.filename}
                    </span>
                    <span className="mt-1 block text-[10px] text-black/40">
                      {fmt(row.fileSize / 1024, 1)} KB
                      {row.periodStart && ` · period ${row.periodStart} to ${row.periodEnd ?? "…"}`}
                    </span>
                    {row.notes && <span className="mt-1 block text-[10px] italic text-black/45">{row.notes}</span>}
                  </td>
                  <td className="px-4 py-4 text-black/60">{LABELS[row.datasetType] ?? row.datasetType}</td>
                  <td className="px-4 py-4 text-black/60">{row.officeName}</td>
                  <td className="px-4 py-4 text-black/50">
                    {fmtDateTime(row.createdAt)}
                    <span className="block text-[10px] text-black/40">{row.userName ?? "deleted user"}</span>
                  </td>
                  <td className="px-4 py-4">
                    {row.status === "processed" ? (
                      <span className="rounded-full bg-[#d2d8b3]/55 px-2.5 py-1 text-[10px] font-bold text-[#3d5237]">
                        {row.rowsAdded} added{row.rowsSkipped ? `, ${row.rowsSkipped} skipped` : ""}
                      </span>
                    ) : (
                      <>
                        <span className="rounded-full bg-red-50 px-2.5 py-1 text-[10px] font-bold text-red-700">Failed</span>
                        <span className="mt-1.5 block max-w-[260px] text-[10px] text-black/45">{row.errorMessage}</span>
                      </>
                    )}
                  </td>
                  <td className="px-6 py-4 text-right">
                    {canUndo(row) && (
                      <button onClick={() => void undo(row)} className="rounded-md border border-black/15 px-2.5 py-1.5 text-[11px] font-bold hover:bg-black/[.04]">
                        Undo upload
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
