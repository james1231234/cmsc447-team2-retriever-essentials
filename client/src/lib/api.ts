/**
 * Small client for the Express backend (server/).
 * In development Vite proxies /api to http://localhost:3001 (see vite.config.ts).
 * Set VITE_API_URL to call a backend on another origin instead.
 */
const BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") ?? ""
const TOKEN_KEY = "impact-dashboard-token"

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: any,
  ) {
    super(message)
  }
}

// ---------- token storage ----------
// "Remember me" keeps the token in localStorage; otherwise sessionStorage
// (cleared when the browser is closed).

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? sessionStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function setToken(token: string | null, remember = false) {
  try {
    localStorage.removeItem(TOKEN_KEY)
    sessionStorage.removeItem(TOKEN_KEY)
    if (token) (remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, token)
  } catch {
    // storage unavailable (private mode etc.) — session lasts until reload
  }
}

/** Fired when the backend says the session is no longer valid. */
export const UNAUTHORIZED_EVENT = "impact-dashboard:unauthorized"

async function request(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  const token = getToken()
  if (token) headers.set("Authorization", `Bearer ${token}`)

  let res: Response
  try {
    res = await fetch(BASE + path, { ...init, headers })
  } catch {
    throw new ApiError(0, "Can't reach the server. Is the backend running on port 3001?")
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`
    let details: unknown
    try {
      const body = await res.json()
      message = body.message ?? message
      details = body.details
    } catch {
      // non-JSON error body
    }
    if (res.status === 401 && token) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT))
    throw new ApiError(res.status, message, details)
  }
  return res
}

export async function api<T = any>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const init: RequestInit = { method: options.method ?? (options.body ? "POST" : "GET") }
  if (options.body instanceof FormData) {
    init.body = options.body
  } else if (options.body !== undefined) {
    init.headers = { "Content-Type": "application/json" }
    init.body = JSON.stringify(options.body)
  }
  const res = await request(path, init)
  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}

/** POST/GET something that comes back as a file and save it in the browser. */
export async function download(path: string, body?: unknown, fallbackName = "download") {
  const res = await request(path, {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const disposition = res.headers.get("Content-Disposition") ?? ""
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition)
  const filename = match ? decodeURIComponent(match[1]) : fallbackName
  const url = URL.createObjectURL(await res.blob())
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return filename
}

// ---------- shared types ----------

export type UserRole = "User" | "Viewer" | "Leadership" | "Administrator"
export const ROLES: UserRole[] = ["User", "Viewer", "Leadership", "Administrator"]
export type Permission =
  | "dashboard:read"
  | "report:create"
  | "data:upload"
  | "upload:read-all"
  | "users:manage"

export interface User {
  id: number
  name: string
  email: string
  initials: string
  role: UserRole
  status: "active" | "suspended"
  authProvider: "local" | "myumbc"
  officeId: number | null
  officeName: string | null
  lastLoginAt: string | null
  createdAt: string
  permissions: Permission[]
}

export interface AuthResponse {
  token: string
  expiresAt: string
  user: User
}

export type Period = "semester" | "30d" | "year"

export interface DateRange {
  start: string
  end: string
  label: string
}

export interface Breakdown {
  name: string
  value: number
  percent: number
}

// ---------- formatting helpers ----------

export const fmt = (n: number | null | undefined, digits = 0) =>
  n === null || n === undefined
    ? "—"
    : n.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits })

export function fmtChange(change: number | null | undefined) {
  if (change === null || change === undefined) return "—"
  return `${change >= 0 ? "↑" : "↓"} ${Math.abs(change).toFixed(1)}%`
}

export function fmtDate(iso: string, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }) {
  return new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString("en-US", opts)
}

export function fmtDateTime(iso: string | null) {
  if (!iso) return "never"
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  })
}
