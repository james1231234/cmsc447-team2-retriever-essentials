import { useEffect, useState, type FormEvent, type ReactNode } from "react"
import { useParams, useSearchParams } from "react-router"
import { Icon, type IconName } from "../components/icons"
import Modal from "../components/Modal"
import { useAuth } from "../context/AuthContext"
import { api, fmtDateTime, type User } from "../lib/api"
import { useApi } from "../lib/useApi"

const sections: Record<string, {
  title: string
  eyebrow: string
  description: string
  icon: IconName
}> = {
  profile: {
    title: "Profile",
    eyebrow: "Your account",
    description: "Manage your name, contact details, and role information.",
    icon: "user",
  },
  settings: {
    title: "Settings",
    eyebrow: "Preferences",
    description: "Choose how the dashboard behaves and communicates with you.",
    icon: "settings",
  },
  privacy: {
    title: "Privacy & Security",
    eyebrow: "Account protection",
    description: "Review sign-in security and data privacy preferences.",
    icon: "shield",
  },
  appearance: {
    title: "Appearance",
    eyebrow: "Display",
    description: "Personalize the way your dashboard looks and feels.",
    icon: "moon",
  },
  help: {
    title: "Help & Support",
    eyebrow: "Support center",
    description: "Find answers, documentation, and ways to contact our team.",
    icon: "help",
  },
}

interface Preferences {
  defaultDashboard: string
  defaultPeriod: string
  emailNotifications: boolean
  uploadAlerts: boolean
  weeklyDigest: boolean
  theme: string
  showSensitiveCounts: boolean
}

const field = "mt-2 w-full rounded-lg border border-black/15 bg-white px-3 py-3 text-xs font-normal outline-none focus:border-[#272727]"

function Toggle({
  label,
  detail,
  checked,
  onChange,
}: {
  label: string
  detail: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-5 border-b border-black/[.07] py-4 last:border-0">
      <span>
        <span className="block text-xs font-bold">{label}</span>
        <span className="mt-1 block text-[11px] text-black/45">{detail}</span>
      </span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-[#272727]" />
    </label>
  )
}

function Notice({ notice }: { notice: { kind: "ok" | "error"; text: string } | null }) {
  if (!notice) return null
  return (
    <p
      role={notice.kind === "error" ? "alert" : "status"}
      className={`mt-4 rounded-lg px-3.5 py-3 text-xs font-semibold ${
        notice.kind === "error" ? "border border-red-200 bg-red-50 text-red-700" : "bg-[#d2d8b3]/50 text-[#3d5237]"
      }`}
    >
      {notice.text}
    </p>
  )
}

function useNotice() {
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null)
  const run = async (action: () => Promise<unknown>, ok: string) => {
    setNotice(null)
    try {
      await action()
      setNotice({ kind: "ok", text: ok })
      return true
    } catch (err) {
      setNotice({ kind: "error", text: (err as Error).message })
      return false
    }
  }
  return { notice, run }
}

/** Load preferences once; save() merges and persists a partial update. */
function usePreferences() {
  const { data, error } = useApi<{ preferences: Preferences }>("/api/users/me/preferences")
  const [prefs, setPrefs] = useState<Preferences | null>(null)
  const [saveError, setSaveError] = useState("")
  useEffect(() => {
    if (data) setPrefs(data.preferences)
  }, [data])
  const save = async (patch: Partial<Preferences>) => {
    if (!prefs) return
    const previous = prefs
    setPrefs({ ...prefs, ...patch })
    setSaveError("")
    try {
      const res = await api<{ preferences: Preferences }>("/api/users/me/preferences", { method: "PUT", body: patch })
      setPrefs(res.preferences)
    } catch (err) {
      setPrefs(previous)
      setSaveError((err as Error).message)
    }
  }
  return { prefs, save, error: error || saveError }
}

function ProfileSection({ user }: { user: User }) {
  const { setUser } = useAuth()
  const { notice, run } = useNotice()
  const { data: officeData } = useApi<{ offices: { id: number; name: string }[] }>("/api/offices")
  const [first, ...rest] = user.name.split(" ")

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const officeId = data.get("officeId")
    void run(async () => {
      const res = await api<{ user: User }>("/api/users/me", {
        method: "PATCH",
        body: {
          name: `${data.get("firstName")} ${data.get("lastName")}`.trim(),
          email: data.get("email"),
          officeId: officeId ? Number(officeId) : null,
        },
      })
      setUser(res.user)
    }, "Profile saved.")
  }

  return (
    <div className="mt-8 grid gap-4 lg:grid-cols-[1fr_2fr]">
      <aside className="rounded-xl bg-[#272727] p-6 text-white">
        <div className="grid h-16 w-16 place-items-center rounded-full bg-[#d4aa7d] text-lg font-extrabold text-[#272727]">{user.initials}</div>
        <p className="mt-4 text-base font-bold">{user.name}</p>
        <p className="mt-1 text-xs text-white/45">
          {user.role}
          {user.officeName && ` · ${user.officeName}`}
        </p>
        <span className="mt-4 inline-block rounded-full bg-white/10 px-3 py-1.5 text-[10px] font-bold text-[#efd09e]">
          {user.status === "active" ? "Active account" : "Suspended"}
        </span>
        <p className="mt-6 text-[10px] leading-relaxed text-white/40">
          Signed in with {user.authProvider === "myumbc" ? "myUMBC" : "email and password"}
          <br />
          Member since {new Date(user.createdAt).toLocaleDateString()}
        </p>
      </aside>
      <form onSubmit={submit} className="rounded-xl border border-black/[.08] bg-white p-6">
        <h2 className="text-sm font-bold">Personal information</h2>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="text-xs font-bold">
            First name
            <input required name="firstName" defaultValue={first} className={field} />
          </label>
          <label className="text-xs font-bold">
            Last name
            <input name="lastName" defaultValue={rest.join(" ")} className={field} />
          </label>
          <label className="text-xs font-bold sm:col-span-2">
            Email address
            <input
              required
              name="email"
              type="email"
              defaultValue={user.email}
              readOnly={user.authProvider === "myumbc"}
              className={`${field} read-only:bg-black/[.03] read-only:text-black/50`}
            />
          </label>
          <label className="text-xs font-bold">
            Role
            <input value={user.role} readOnly className={`${field} bg-black/[.03] text-black/50`} />
            <span className="mt-1 block text-[10px] font-normal text-black/40">Ask an administrator to change your role.</span>
          </label>
          <label className="text-xs font-bold">
            Office
            <select name="officeId" defaultValue={user.officeId ?? ""} key={officeData ? "loaded" : "loading"} className={field}>
              <option value="">No office</option>
              {officeData?.offices.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <Notice notice={notice} />
        <button className="mt-6 rounded-lg bg-[#272727] px-5 py-2.5 text-xs font-bold text-white">Save changes</button>
      </form>
    </div>
  )
}

function SettingsSection() {
  const { prefs, save, error } = usePreferences()
  if (!prefs) return <p className="mt-8 text-xs text-black/45">{error || "Loading preferences…"}</p>
  return (
    <>
      <div className="mt-8 grid gap-4 md:grid-cols-2">
        <section className="rounded-xl border border-black/[.08] bg-white p-6">
          <h2 className="text-sm font-bold">Notifications</h2>
          <div className="mt-2">
            <Toggle label="Upload updates" detail="Notify me when imports finish processing." checked={prefs.uploadAlerts} onChange={(v) => void save({ uploadAlerts: v })} />
            <Toggle label="Weekly digest" detail="Receive a weekly dashboard summary." checked={prefs.weeklyDigest} onChange={(v) => void save({ weeklyDigest: v })} />
            <Toggle label="Email notifications" detail="Send account and report notices to my email." checked={prefs.emailNotifications} onChange={(v) => void save({ emailNotifications: v })} />
          </div>
        </section>
        <section className="rounded-xl border border-black/[.08] bg-white p-6">
          <h2 className="text-sm font-bold">Dashboard defaults</h2>
          <label className="mt-5 block text-xs font-bold">
            Default landing page
            <select value={prefs.defaultDashboard} onChange={(e) => void save({ defaultDashboard: e.target.value })} className={field}>
              <option value="overview">Overview</option>
              <option value="retriever-essentials">Retriever Essentials</option>
            </select>
          </label>
          <label className="mt-5 block text-xs font-bold">
            Default reporting period
            <select value={prefs.defaultPeriod} onChange={(e) => void save({ defaultPeriod: e.target.value })} className={field}>
              <option value="semester">Current semester</option>
              <option value="30d">Past 30 days</option>
              <option value="year">Academic year</option>
            </select>
          </label>
        </section>
      </div>
      <p className="mt-3 text-[10px] text-black/40">{error ? <span className="text-red-600">{error}</span> : "Changes save automatically."}</p>
    </>
  )
}

function PrivacySection({ user }: { user: User }) {
  const { notice, run } = useNotice()
  const changePassword = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    if (data.get("newPassword") !== data.get("confirmPassword")) {
      void run(() => Promise.reject(new Error("New passwords don't match.")), "")
      return
    }
    void run(
      () =>
        api("/api/users/me/password", {
          body: { currentPassword: data.get("currentPassword"), newPassword: data.get("newPassword") },
        }).then(() => form.reset()),
      "Password updated. Your other sessions were signed out.",
    )
  }

  return (
    <div className="mt-8 grid gap-4 md:grid-cols-[1.35fr_1fr]">
      <section className="rounded-xl border border-black/[.08] bg-white p-6">
        <h2 className="text-sm font-bold">{user.authProvider === "myumbc" ? "Set a password" : "Change password"}</h2>
        <form onSubmit={changePassword} className="mt-4 grid gap-3">
          {user.authProvider !== "myumbc" && (
            <label className="text-xs font-bold">
              Current password
              <input required name="currentPassword" type="password" autoComplete="current-password" className={field} />
            </label>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-bold">
              New password
              <input required name="newPassword" type="password" minLength={8} autoComplete="new-password" className={field} />
            </label>
            <label className="text-xs font-bold">
              Confirm new password
              <input required name="confirmPassword" type="password" minLength={8} autoComplete="new-password" className={field} />
            </label>
          </div>
          <button className="justify-self-start rounded-lg bg-[#272727] px-4 py-2.5 text-[11px] font-bold text-white">Update password</button>
        </form>
        <div className="mt-6 flex items-center justify-between rounded-lg bg-[#d2d8b3]/35 p-4">
          <div>
            <p className="text-xs font-bold">Active sessions</p>
            <p className="mt-1 text-[11px] text-black/45">Last sign-in {fmtDateTime(user.lastLoginAt)}. Sign out every other browser or device.</p>
          </div>
          <button
            onClick={() => void run(() => api("/api/users/me/sign-out-everywhere", { method: "POST" }), "Signed out of all other sessions.")}
            className="shrink-0 rounded-lg bg-[#272727] px-4 py-2 text-[11px] font-bold text-white"
          >
            Sign out others
          </button>
        </div>
        <Notice notice={notice} />
      </section>
      <section className="rounded-xl border border-black/[.08] bg-white p-6">
        <h2 className="text-sm font-bold">Data privacy</h2>
        <ul className="mt-4 space-y-3 text-[11px] leading-relaxed text-black/55">
          <li>All dashboard data in this demo is synthetic. No real student names, IDs or emails are stored.</li>
          <li>Passwords are stored as salted scrypt hashes, never in plain text.</li>
          <li>Sessions expire after 12 hours, or 30 days with “Remember me”.</li>
          <li>Your role controls what you can see and do: {user.permissions.length} permission(s) for {user.role}.</li>
        </ul>
      </section>
    </div>
  )
}

function AppearanceSection() {
  const { prefs, save, error } = usePreferences()
  return (
    <section className="mt-8 rounded-xl border border-black/[.08] bg-white p-6">
      <h2 className="text-sm font-bold">Theme</h2>
      <p className="mt-1 text-[11px] text-black/45">Your choice is saved to your account. Dark mode styling is still in progress.</p>
      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        {["light", "system", "dark"].map((theme) => (
          <button
            key={theme}
            disabled={!prefs}
            onClick={() => void save({ theme })}
            className={`rounded-xl border p-3 text-left ${prefs?.theme === theme ? "border-[#272727] ring-1 ring-[#272727]" : "border-black/10"}`}
          >
            <span
              className={`block h-24 rounded-lg border border-black/10 ${
                theme === "dark" ? "bg-[#272727]" : theme === "system" ? "bg-gradient-to-r from-[#f8f6f2] to-[#272727]" : "bg-[#f8f6f2]"
              }`}
            />
            <span className="mt-3 block text-xs font-bold capitalize">{theme}</span>
          </button>
        ))}
      </div>
      {error && <p className="mt-3 text-[11px] text-red-600">{error}</p>}
    </section>
  )
}

function ContactModal({ onClose }: { onClose: () => void }) {
  const { notice, run } = useNotice()
  const [sent, setSent] = useState(false)
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    void run(() => api("/api/contact", { body: { topic: data.get("topic"), message: data.get("message") } }), "Sent").then((ok) => ok && setSent(true))
  }
  return (
    <Modal open onClose={onClose} title="Contact support" description="Send a question to the dashboard team.">
      {sent ? (
        <div className="px-6 py-10 text-center">
          <h3 className="text-base font-bold">Message sent</h3>
          <p className="mt-2 text-xs text-black/50">Thanks. The dashboard team will get back to you.</p>
          <button onClick={onClose} className="mt-6 rounded-lg bg-[#272727] px-5 py-2.5 text-xs font-bold text-white">
            Done
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4 p-6">
          <label className="block text-xs font-bold">
            Topic
            <select name="topic" className={field}>
              <option>Data question</option>
              <option>Upload problem</option>
              <option>Report problem</option>
              <option>Account access</option>
              <option>Other</option>
            </select>
          </label>
          <label className="block text-xs font-bold">
            Message
            <textarea required name="message" rows={5} maxLength={2000} className={`${field} resize-none`} />
          </label>
          <Notice notice={notice?.kind === "error" ? notice : null} />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="rounded-lg px-4 py-2.5 text-xs font-bold text-black/55 hover:bg-black/[.05]">
              Cancel
            </button>
            <button className="rounded-lg bg-[#272727] px-5 py-2.5 text-xs font-bold text-white">Send message</button>
          </div>
        </form>
      )}
    </Modal>
  )
}

const HELP: Record<string, { title: string; detail: string; icon: IconName; body?: ReactNode }> = {
  upload: {
    title: "Data upload guide",
    detail: "Formatting, file types, and validation requirements.",
    icon: "upload",
    body: (
      <ul className="list-disc space-y-1.5 pl-4">
        <li>Upload .csv or .xlsx files up to 5 MB and 5,000 rows.</li>
        <li>Pick the office and data type. The upload window lists the required columns and has a blank template.</li>
        <li>Dates can be YYYY-MM-DD, MM/DD/YYYY or Excel dates. Yes/No columns accept Yes, No, 1 or 0.</li>
        <li>If any row has a problem, nothing is imported and you'll see the row numbers to fix.</li>
        <li>Service requests that already exist (same request ID) are skipped.</li>
      </ul>
    ),
  },
  reports: {
    title: "Reporting help",
    detail: "Learn how to build and export useful reports.",
    icon: "report",
    body: (
      <ul className="list-disc space-y-1.5 pl-4">
        <li>Use Generate report on either dashboard and choose any start and end date.</li>
        <li>PDF opens a print view. Choose “Save as PDF” in the print dialog.</li>
        <li>Excel and CSV include the summary, breakdowns, trends and every service request in the range.</li>
        <li>Each metric is compared with the period of equal length just before your range.</li>
      </ul>
    ),
  },
  contact: { title: "Contact support", detail: "Reach the dashboard support team for assistance.", icon: "mail" },
}

function HelpSection() {
  const [params, setParams] = useSearchParams()
  const topic = params.get("topic")
  const [open, setOpenState] = useState<string | null>(topic && topic in HELP ? topic : null)
  useEffect(() => {
    if (topic && topic in HELP) setOpenState(topic)
  }, [topic])
  const setOpen = (next: string | null) => {
    setOpenState(next)
    setParams(next ? { topic: next } : {}, { replace: true })
  }
  return (
    <>
      <div className="mt-8 grid gap-4 md:grid-cols-3">
        {Object.entries(HELP).map(([key, card]) => (
          <button
            key={key}
            onClick={() => setOpen(open === key ? null : key)}
            className={`rounded-xl border bg-white p-6 text-left transition hover:-translate-y-0.5 hover:shadow-lg ${
              open === key ? "border-[#272727]" : "border-black/[.08]"
            }`}
          >
            <span className="grid h-10 w-10 place-items-center rounded-lg bg-[#efd09e]/55">
              <Icon name={card.icon} />
            </span>
            <span className="mt-5 block text-sm font-bold">{card.title}</span>
            <span className="mt-2 block text-[11px] leading-relaxed text-black/45">{card.detail}</span>
            <span className="mt-5 block text-[11px] font-bold">{key === "contact" ? "Send a message →" : "Learn more →"}</span>
          </button>
        ))}
      </div>
      {open && HELP[open].body && (
        <section className="mt-4 rounded-xl border border-black/[.08] bg-white p-6 text-xs leading-relaxed text-black/65">
          <h2 className="mb-3 text-sm font-bold text-[#272727]">{HELP[open].title}</h2>
          {HELP[open].body}
        </section>
      )}
      {open === "contact" && <ContactModal onClose={() => setOpen(null)} />}
    </>
  )
}

export default function AccountPage() {
  const { section = "profile" } = useParams()
  const page = sections[section] || sections.profile
  const { user } = useAuth()
  if (!user) return null

  return (
    <div className="mx-auto max-w-5xl px-5 py-8 md:px-8 md:py-10">
      <div className="flex items-center gap-4">
        <div className="grid h-12 w-12 place-items-center rounded-xl bg-[#efd09e]/60">
          <Icon name={page.icon} size={21} />
        </div>
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#8a6a3a]">{page.eyebrow}</p>
          <h1 className="mt-1 text-[30px] font-bold tracking-[-.04em]">{page.title}</h1>
          <p className="mt-1 text-xs text-black/48">{page.description}</p>
        </div>
      </div>
      {section === "profile" && <ProfileSection key={user.id} user={user} />}
      {section === "settings" && <SettingsSection />}
      {section === "privacy" && <PrivacySection user={user} />}
      {section === "appearance" && <AppearanceSection />}
      {section === "help" && <HelpSection />}
    </div>
  )
}
