import { useEffect, useRef, useState, type FormEvent } from "react"
import { useAuth } from "../context/AuthContext"
import { ApiError, api, download, type DateRange } from "../lib/api"
import { Icon } from "./icons"
import Modal from "./Modal"

interface DatasetInfo {
  type: string
  label: string
  description: string
  requiredColumns: string[]
  optionalColumns: string[]
}
interface Office {
  id: number
  code: string
  name: string
}
interface UploadMeta {
  datasets: DatasetInfo[]
  offices: Office[]
  maxFileSizeMb: number
}
interface UploadResult {
  message: string
  rowsAdded: number
  rowsSkipped: number
  sheet?: string
}

type Dashboard = "overview" | "retriever-essentials"

const inputClass =
  "w-full rounded-lg border border-black/15 bg-white px-3 py-3 text-xs outline-none focus:border-[#272727]"

export default function DashboardActions({
  dashboard,
  range,
  defaultOffice = "dean_of_students",
  defaultDataset = "service_requests",
  onUploaded,
}: {
  dashboard: Dashboard
  range?: DateRange
  defaultOffice?: string
  defaultDataset?: string
  onUploaded?: () => void
}) {
  const { can } = useAuth()
  const [uploadOpen, setUploadOpen] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {can("data:upload") && (
          <button
            onClick={() => setUploadOpen(true)}
            className="flex items-center gap-2 rounded-lg border border-black/15 bg-white px-4 py-2.5 text-xs font-bold transition hover:border-black/30 hover:bg-black/[.02]"
          >
            <Icon name="upload" size={16} /> Upload data
          </button>
        )}
        {can("report:create") && (
          <button
            onClick={() => setReportOpen(true)}
            className="flex items-center gap-2 rounded-lg bg-[#272727] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-black/80"
          >
            <Icon name="report" size={16} /> Generate report
          </button>
        )}
      </div>

      {uploadOpen && (
        <UploadModal
          onClose={() => setUploadOpen(false)}
          defaultOffice={defaultOffice}
          defaultDataset={defaultDataset}
          onUploaded={onUploaded}
        />
      )}
      {reportOpen && (
        <ReportModal onClose={() => setReportOpen(false)} dashboard={dashboard} range={range} />
      )}
    </>
  )
}

function UploadModal({
  onClose,
  defaultOffice,
  defaultDataset,
  onUploaded,
}: {
  onClose: () => void
  defaultOffice: string
  defaultDataset: string
  onUploaded?: () => void
}) {
  const [meta, setMeta] = useState<UploadMeta | null>(null)
  const [officeId, setOfficeId] = useState("")
  const [datasetType, setDatasetType] = useState(defaultDataset)
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const [result, setResult] = useState<UploadResult | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    api<UploadMeta>("/api/uploads/datasets")
      .then((m) => {
        setMeta(m)
        const office = m.offices.find((o) => o.code === defaultOffice) ?? m.offices[0]
        if (office) setOfficeId(String(office.id))
      })
      .catch((err) => setError(err))
  }, [defaultOffice])

  const dataset = meta?.datasets.find((d) => d.type === datasetType)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!file) return
    const form = new FormData(event.currentTarget)
    form.set("file", file)
    form.set("officeId", officeId)
    form.set("datasetType", datasetType)
    setBusy(true)
    setError(null)
    try {
      setResult(await api<UploadResult>("/api/uploads", { body: form }))
      onUploaded?.()
    } catch (err) {
      setError(err as ApiError)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Upload dashboard data"
      description="Add a CSV or Excel export for a Dean of Students office. Every row is checked before anything is imported."
    >
      {result ? (
        <div className="px-6 py-10 text-center">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-[#d2d8b3]">
            <Icon name="check" size={22} />
          </div>
          <h3 className="mt-4 text-base font-bold">Upload complete</h3>
          <p className="mx-auto mt-2 max-w-sm text-xs leading-relaxed text-black/50">
            {result.message}
            {result.rowsSkipped > 0 && ` ${result.rowsSkipped} duplicate row(s) were skipped.`}
            {result.sheet && ` Read from sheet “${result.sheet}”.`} The dashboard has been refreshed.
          </p>
          <button onClick={onClose} className="mt-6 rounded-lg bg-[#272727] px-5 py-2.5 text-xs font-bold text-white">
            Done
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-5 p-6">
          <label className="block">
            <span className="mb-2 block text-xs font-bold">DoS office</span>
            <select value={officeId} onChange={(e) => setOfficeId(e.target.value)} className={inputClass} required>
              {meta?.offices.map((office) => (
                <option key={office.id} value={office.id}>
                  {office.name}
                </option>
              ))}
            </select>
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-2 block text-xs font-bold">Data type</span>
              <select value={datasetType} onChange={(e) => setDatasetType(e.target.value)} className={inputClass}>
                {meta?.datasets.map((d) => (
                  <option key={d.type} value={d.type}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="mb-2 block text-xs font-bold">Period start</span>
                <input name="periodStart" type="date" className={inputClass} />
              </label>
              <label className="block">
                <span className="mb-2 block text-xs font-bold">Period end</span>
                <input name="periodEnd" type="date" className={inputClass} />
              </label>
            </div>
          </div>
          {dataset && (
            <div className="rounded-lg bg-[#efd09e]/30 px-3 py-3 text-[10px] leading-relaxed text-black/60">
              <p>{dataset.description}</p>
              <p className="mt-1">
                <strong>Required columns:</strong> {dataset.requiredColumns.join(", ")}
                {dataset.optionalColumns.length > 0 && (
                  <>
                    {" "}
                    · <strong>Optional:</strong> {dataset.optionalColumns.join(", ")}
                  </>
                )}
              </p>
              <button
                type="button"
                onClick={() => void download(`/api/uploads/templates/${dataset.type}`, undefined, `${dataset.type}_template.csv`)}
                className="mt-1 font-bold underline"
              >
                Download a blank template
              </button>
            </div>
          )}
          <div>
            <span className="mb-2 block text-xs font-bold">Data file</span>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.xlsx"
              className="hidden"
              onChange={(event) => {
                setFile(event.target.files?.[0] ?? null)
                setError(null)
              }}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex w-full flex-col items-center rounded-xl border border-dashed border-black/20 bg-white px-5 py-7 text-center transition hover:border-[#d4aa7d] hover:bg-[#efd09e]/10"
            >
              <span className="grid h-10 w-10 place-items-center rounded-full bg-[#efd09e]/60">
                <Icon name={file ? "check" : "upload"} />
              </span>
              <span className="mt-3 text-xs font-bold">{file?.name || "Choose a CSV or Excel (.xlsx) file"}</span>
              <span className="mt-1 text-[10px] text-black/40">
                Maximum file size: {meta?.maxFileSizeMb ?? 5} MB
              </span>
            </button>
          </div>
          <label className="block">
            <span className="mb-2 block text-xs font-bold">
              Import notes <span className="font-normal text-black/35">(optional)</span>
            </span>
            <textarea
              name="notes"
              rows={2}
              maxLength={500}
              placeholder="Add context for this dataset..."
              className="w-full resize-none rounded-lg border border-black/15 bg-white px-3 py-3 text-xs outline-none placeholder:text-black/30 focus:border-[#272727]"
            />
          </label>
          {error && <UploadError error={error} />}
          <div className="flex justify-end gap-2 border-t border-black/[.07] pt-5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg px-4 py-2.5 text-xs font-bold text-black/55 hover:bg-black/[.05]"
            >
              Cancel
            </button>
            <button
              disabled={!file || !officeId || busy}
              className="rounded-lg bg-[#272727] px-5 py-2.5 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-35"
            >
              {busy ? "Importing…" : "Import data"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  )
}

function UploadError({ error }: { error: ApiError }) {
  const rowErrors = error.details?.errors as { row: number; message: string }[] | undefined
  const required = error.details?.requiredColumns as string[] | undefined
  return (
    <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-xs text-red-700">
      <p className="font-bold">{error.message}</p>
      {required && <p className="mt-1">Required columns: {required.join(", ")}</p>}
      {rowErrors && (
        <ul className="mt-2 max-h-32 list-disc overflow-y-auto pl-4 text-[11px]">
          {rowErrors.map((e, i) => (
            <li key={i}>
              Row {e.row}: {e.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ---------- reports ----------

interface ReportJson {
  title: string
  range: DateRange
  generatedAt: string
  generatedBy: string
  sections: { title: string; columns: string[]; rows: unknown[][] }[]
}

const escapeHtml = (value: unknown) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)

/** Open a print-friendly page so the user can "Save as PDF". */
function openPrintable(report: ReportJson, win: Window) {
  const sections = report.sections
    .filter((s) => s.title !== "Service request detail")
    .map(
      (s) => `<h2>${escapeHtml(s.title)}</h2><table><thead><tr>${s.columns
        .map((c) => `<th>${escapeHtml(c)}</th>`)
        .join("")}</tr></thead><tbody>${s.rows
        .map((r) => `<tr>${r.map((v) => `<td>${escapeHtml(v)}</td>`).join("")}</tr>`)
        .join("")}</tbody></table>`,
    )
    .join("")
  win.document.write(`<!doctype html><html><head><title>${escapeHtml(report.title)} report</title>
<style>body{font:13px system-ui,sans-serif;color:#272727;margin:32px}h1{margin:0 0 4px}p{color:#666;margin:0 0 24px}
h2{font-size:15px;margin:28px 0 8px}table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #ddd;padding:6px 8px;text-align:left}
th{background:#f6f3ee;font-size:11px;text-transform:uppercase;letter-spacing:.05em}</style></head><body>
<h1>${escapeHtml(report.title)} report</h1>
<p>${escapeHtml(report.range.start)} to ${escapeHtml(report.range.end)} · generated ${escapeHtml(
    new Date(report.generatedAt).toLocaleString(),
  )} by ${escapeHtml(report.generatedBy)} · synthetic demo data</p>${sections}
<script>window.onload=()=>window.print()</script></body></html>`)
  win.document.close()
}

function ReportModal({ onClose, dashboard, range }: { onClose: () => void; dashboard: Dashboard; range?: DateRange }) {
  const today = new Date().toISOString().slice(0, 10)
  const [start, setStart] = useState(range?.start ?? today)
  const [end, setEnd] = useState(range && range.end < today ? range.end : today)
  const [format, setFormat] = useState<"pdf" | "xlsx" | "csv">("pdf")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [done, setDone] = useState("")

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError("")
    // Open the print window synchronously so pop-up blockers allow it.
    const win = format === "pdf" ? window.open("", "_blank") : null
    try {
      if (format === "pdf") {
        const report = await api<ReportJson>("/api/reports", { body: { dashboard, start, end, format: "json" } })
        if (!win) throw new Error("Allow pop-ups for this site to open the printable report.")
        openPrintable(report, win)
        setDone("The printable report opened in a new tab. Choose “Save as PDF” in the print dialog.")
      } else {
        const name = await download("/api/reports", { dashboard, start, end, format }, `report.${format}`)
        setDone(`${name} has been downloaded and saved to your report history.`)
      }
    } catch (err) {
      win?.close()
      setError(err instanceof Error ? err.message : "Could not generate the report.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Generate a report"
      description="Choose a date range and format for a downloadable dashboard summary."
    >
      {done ? (
        <div className="px-6 py-10 text-center">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-[#d2d8b3]">
            <Icon name="report" size={22} />
          </div>
          <h3 className="mt-4 text-base font-bold">Report ready</h3>
          <p className="mx-auto mt-2 max-w-sm text-xs leading-relaxed text-black/50">{done}</p>
          <button onClick={onClose} className="mt-6 rounded-lg bg-[#272727] px-5 py-2.5 text-xs font-bold text-white">
            Done
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-5 p-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-2 block text-xs font-bold">Start date</span>
              <input required type="date" value={start} max={end} onChange={(e) => setStart(e.target.value)} className={inputClass} />
            </label>
            <label className="block">
              <span className="mb-2 block text-xs font-bold">End date</span>
              <input required type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} className={inputClass} />
            </label>
          </div>
          <label className="block">
            <span className="mb-2 block text-xs font-bold">Report format</span>
            <select value={format} onChange={(e) => setFormat(e.target.value as typeof format)} className={inputClass}>
              <option value="pdf">PDF summary (print view)</option>
              <option value="xlsx">Excel workbook</option>
              <option value="csv">CSV data export</option>
            </select>
          </label>
          <div className="rounded-lg bg-[#efd09e]/30 p-3 text-[10px] leading-relaxed text-black/55">
            Includes key metrics with change vs. the previous period, breakdowns and trends
            {format === "pdf" ? "" : ", plus every service request in the range"}.
          </div>
          {error && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-xs font-semibold text-red-700">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2 border-t border-black/[.07] pt-5">
            <button type="button" onClick={onClose} className="rounded-lg px-4 py-2.5 text-xs font-bold text-black/55 hover:bg-black/[.05]">
              Cancel
            </button>
            <button disabled={busy} className="flex items-center gap-2 rounded-lg bg-[#272727] px-5 py-2.5 text-xs font-bold text-white disabled:opacity-50">
              <Icon name="report" size={15} /> {busy ? "Generating…" : "Generate report"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  )
}
