import { useEffect, useState, type FormEvent } from "react"
import { Icon } from "../components/icons"
import { useAuth } from "../context/AuthContext"
import { ROLES, api, fmtDateTime, type User, type UserRole } from "../lib/api"
import { useApi } from "../lib/useApi"

interface UsersResponse {
  users: User[]
  total: number
  countsByRole: Record<UserRole, number>
}
interface Office {
  id: number
  name: string
}

const input = "rounded-lg border border-black/15 bg-white px-3 py-2.5 text-xs outline-none focus:border-[#272727]"

export default function AdminUsers() {
  const { user: me } = useAuth()
  const [query, setQuery] = useState("")
  const [search, setSearch] = useState("")
  const [createOpen, setCreateOpen] = useState(false)
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null)
  const [openMenu, setOpenMenu] = useState<number | null>(null)

  // Debounce the search box so we don't hit the API on every keystroke.
  useEffect(() => {
    const t = setTimeout(() => setSearch(query.trim()), 250)
    return () => clearTimeout(t)
  }, [query])

  const { data, loading, error, reload } = useApi<UsersResponse>(
    `/api/admin/users${search ? `?search=${encodeURIComponent(search)}` : ""}`,
  )
  const { data: officeData } = useApi<{ offices: Office[] }>("/api/offices")
  const offices = officeData?.offices ?? []

  const act = async (action: () => Promise<unknown>, ok: string) => {
    setNotice(null)
    setOpenMenu(null)
    try {
      await action()
      setNotice({ kind: "ok", text: ok })
      reload()
    } catch (err) {
      setNotice({ kind: "error", text: (err as Error).message })
    }
  }

  const update = (u: User, body: Record<string, unknown>, ok: string) =>
    act(() => api(`/api/admin/users/${u.id}`, { method: "PATCH", body }), ok)

  const createUser = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const officeId = data.get("officeId")
    void act(
      () =>
        api("/api/admin/users", {
          body: {
            name: data.get("name"),
            email: data.get("email"),
            password: data.get("password"),
            role: data.get("role"),
            officeId: officeId ? Number(officeId) : null,
          },
        }).then(() => {
          form.reset()
          setCreateOpen(false)
        }),
      `Created ${data.get("email")}. Share the temporary password with them.`,
    )
  }

  const resetPassword = (u: User) => {
    const password = window.prompt(`New temporary password for ${u.email} (at least 8 characters):`)
    if (!password) return
    void update(u, { password }, `Password reset for ${u.email}. Their other sessions were signed out.`)
  }

  const remove = (u: User) => {
    if (!window.confirm(`Delete ${u.name} (${u.email})? This permanently removes the account and cannot be undone.`)) return
    void act(() => api(`/api/admin/users/${u.id}`, { method: "DELETE" }), `Deleted ${u.email}.`)
  }

  const counts = data?.countsByRole
  const suspended = data?.users.filter((u) => u.status === "suspended").length ?? 0

  return (
    <div className="mx-auto max-w-[1300px] px-5 py-8 md:px-8 md:py-10">
      <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#8a6a3a]">Administration</p>
          <h1 className="mt-2 text-[30px] font-bold tracking-[-.04em] md:text-[38px]">User management</h1>
          <p className="mt-2 text-sm text-black/48">Manage access, roles, and office assignments for dashboard users.</p>
        </div>
        <button
          onClick={() => setCreateOpen((open) => !open)}
          className="flex items-center justify-center gap-2 rounded-lg bg-[#272727] px-4 py-2.5 text-xs font-bold text-white"
        >
          <Icon name="userPlus" size={16} /> Add user
        </button>
      </div>

      {createOpen && (
        <form onSubmit={createUser} className="mt-6 grid gap-3 rounded-xl bg-[#efd09e]/35 p-5 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_140px_170px_auto]">
          <input required name="name" placeholder="Full name" className={input} />
          <input required name="email" type="email" placeholder="UMBC email" className={input} />
          <input required name="password" type="text" minLength={8} placeholder="Temporary password" className={input} />
          <select name="role" defaultValue="Viewer" className={input}>
            {ROLES.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
          <select name="officeId" defaultValue="" className={input}>
            <option value="">No office</option>
            {offices.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          <button className="rounded-lg bg-[#272727] px-4 py-2.5 text-xs font-bold text-white">Create</button>
        </form>
      )}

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

      <section className="mt-7 grid gap-3 sm:grid-cols-4">
        {[
          { label: search ? "Matching users" : "Total users", value: data?.total, color: "bg-[#efd09e]/50" },
          { label: "Administrators", value: counts?.Administrator, color: "bg-[#d2d8b3]/50" },
          { label: "Leadership", value: counts?.Leadership, color: "bg-[#90a9b7]/30" },
          { label: "Suspended", value: suspended, color: "bg-black/[.06]" },
        ].map((item) => (
          <article key={item.label} className="rounded-xl border border-black/[.08] bg-white p-5">
            <div className={`grid h-9 w-9 place-items-center rounded-lg ${item.color}`}>
              <Icon name="students" size={17} />
            </div>
            <p className="mt-4 text-[28px] font-bold">{item.value ?? "—"}</p>
            <p className="text-xs text-black/45">{item.label}</p>
          </article>
        ))}
      </section>

      <section className="mt-4 overflow-hidden rounded-xl border border-black/[.08] bg-white">
        <div className="flex flex-col justify-between gap-3 border-b border-black/[.07] p-5 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-sm font-bold">All users</h2>
            <p className="mt-1 text-[11px] text-black/42">
              {loading ? "Loading…" : error ? error : `${data?.users.length ?? 0} users shown`}
            </p>
          </div>
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-black/35">
              <Icon name="search" size={15} />
            </span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search name or email..."
              className="w-full rounded-lg border border-black/15 py-2.5 pl-9 pr-3 text-xs outline-none focus:border-[#272727] sm:w-64"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] text-left">
            <thead className="bg-[#faf9f6] text-[9px] uppercase tracking-[.12em] text-black/38">
              <tr>
                <th className="px-6 py-3">User</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Office</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Last sign-in</th>
                <th className="px-6 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data?.users.map((u) => {
                const isMe = u.id === me?.id
                return (
                  <tr key={u.id} className="border-t border-black/[.06] text-xs">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <span className="grid h-9 w-9 place-items-center rounded-full bg-[#272727] text-[10px] font-bold text-white">
                          {u.initials}
                        </span>
                        <span>
                          <span className="block font-bold">
                            {u.name} {isMe && <span className="font-normal text-black/40">(you)</span>}
                          </span>
                          <span className="mt-0.5 block text-[10px] text-black/42">
                            {u.email}
                            {u.authProvider === "myumbc" && " · myUMBC"}
                          </span>
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <select
                        value={u.role}
                        aria-label={`Role for ${u.email}`}
                        onChange={(e) => void update(u, { role: e.target.value }, `${u.email} is now ${e.target.value}.`)}
                        className="rounded-md border border-black/10 bg-white px-2 py-1.5 text-[11px]"
                      >
                        {ROLES.map((r) => (
                          <option key={r}>{r}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-4">
                      <select
                        value={u.officeId ?? ""}
                        aria-label={`Office for ${u.email}`}
                        onChange={(e) =>
                          void update(u, { officeId: e.target.value ? Number(e.target.value) : null }, `Office updated for ${u.email}.`)
                        }
                        className="max-w-[170px] rounded-md border border-black/10 bg-white px-2 py-1.5 text-[11px] text-black/60"
                      >
                        <option value="">—</option>
                        {offices.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${
                          u.status === "active" ? "bg-[#d2d8b3]/55 text-[#3d5237]" : "bg-black/[.06] text-black/45"
                        }`}
                      >
                        {u.status === "active" ? "Active" : "Suspended"}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-black/45">{fmtDateTime(u.lastLoginAt)}</td>
                    <td className="relative px-6 py-4 text-right">
                      <button
                        onClick={() => setOpenMenu(openMenu === u.id ? null : u.id)}
                        aria-label={`Actions for ${u.email}`}
                        className="rounded-md px-2 py-1 text-lg leading-none text-black/35 hover:bg-black/[.05] hover:text-black"
                      >
                        ···
                      </button>
                      {openMenu === u.id && (
                        <div className="absolute right-6 top-12 z-20 w-48 overflow-hidden rounded-lg border border-black/10 bg-white py-1 text-left shadow-xl">
                          {!isMe && (
                            <button
                              onClick={() =>
                                void update(
                                  u,
                                  { status: u.status === "active" ? "suspended" : "active" },
                                  u.status === "active" ? `Suspended ${u.email} and signed them out.` : `Reactivated ${u.email}.`,
                                )
                              }
                              className="block w-full px-4 py-2 text-xs hover:bg-black/[.04]"
                            >
                              {u.status === "active" ? "Suspend account" : "Reactivate account"}
                            </button>
                          )}
                          <button onClick={() => resetPassword(u)} className="block w-full px-4 py-2 text-xs hover:bg-black/[.04]">
                            Set new password
                          </button>
                          {!isMe && (
                            <button onClick={() => remove(u)} className="block w-full px-4 py-2 text-xs text-red-600 hover:bg-red-50">
                              Delete user
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
