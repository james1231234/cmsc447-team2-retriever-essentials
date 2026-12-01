/**
 * Integration tests against a real MySQL/MariaDB database.
 * Uses a separate database (TEST_DB_NAME, default impact_dashboard_test) that is
 * dropped and re-seeded on every run, so it never touches your dev data.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import type { AddressInfo } from "node:net";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

process.env.DB_NAME = process.env.TEST_DB_NAME || "impact_dashboard_test";
process.env.DEMO_ROLE_SELECTION = "true";
process.env.DEMO_MYUMBC_LOGIN = "true";

const serverDir = fileURLToPath(new URL("..", import.meta.url));
execFileSync(process.execPath, ["--import", "tsx", "src/scripts/setup-db.ts", "--reset"], {
  cwd: serverDir,
  env: process.env,
  stdio: "pipe",
});

const { createApp } = await import("../src/app.js");
const { pool } = await import("../src/db.js");
const { resolvePeriod, previousRange } = await import("../src/lib/dates.js");
const { DEMO_PASSWORD } = { DEMO_PASSWORD: "Retriever2026!" };

let base = "";
let server: ReturnType<ReturnType<typeof createApp>["listen"]>;

before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => {
  server.close();
  await pool.end();
});

async function api(path: string, init: RequestInit & { token?: string; json?: unknown } = {}) {
  const headers = new Headers(init.headers);
  if (init.token) headers.set("authorization", `Bearer ${init.token}`);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set("content-type", "application/json");
    body = JSON.stringify(init.json);
  }
  const res = await fetch(base + path, { ...init, headers, body });
  const type = res.headers.get("content-type") ?? "";
  const data = type.includes("json") ? await res.json() : await res.text();
  return { status: res.status, data: data as any, headers: res.headers };
}

async function login(email: string, password = DEMO_PASSWORD) {
  const res = await api("/api/auth/login", { method: "POST", json: { email, password } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  return res.data.token as string;
}

function upload(token: string, fields: Record<string, string>, file?: { name: string; content: string | Buffer }) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  if (file) form.set("file", new Blob([file.content]), file.name);
  return api("/api/uploads", { method: "POST", body: form, token });
}

describe("date periods", () => {
  test("resolves semesters, 30 days and academic year", () => {
    assert.deepEqual(resolvePeriod("semester", "2026-10-05"), { start: "2026-08-15", end: "2026-12-31", label: "Fall semester 2026" });
    assert.equal(resolvePeriod("semester", "2026-03-01").label, "Spring semester 2026");
    assert.deepEqual(resolvePeriod("year", "2026-03-01"), { start: "2025-08-01", end: "2026-07-31", label: "Academic year 2025–26" });
    assert.deepEqual(resolvePeriod("30d", "2026-12-01"), { start: "2026-11-02", end: "2026-12-01", label: "Past 30 days" });
  });
  test("previous range has equal length", () => {
    assert.deepEqual(previousRange({ start: "2026-11-02", end: "2026-12-01", label: "" }), {
      start: "2026-10-03", end: "2026-11-01", label: "previous period",
    });
  });
});

describe("health", () => {
  test("API and DB health", async () => {
    assert.equal((await api("/api/health")).status, 200);
    assert.equal((await api("/api/db-health")).data.status, "ok");
  });
});

describe("auth", () => {
  test("login with demo admin returns token and user without password hash", async () => {
    const res = await api("/api/auth/login", { method: "POST", json: { email: "ADMIN@umbc.edu", password: DEMO_PASSWORD, remember: true } });
    assert.equal(res.status, 200);
    assert.ok(res.data.token);
    assert.equal(res.data.user.role, "Administrator");
    assert.equal(res.data.user.initials, "AA");
    assert.ok(!("password_hash" in res.data.user));
    // remember me ≈ 30 days
    assert.ok(Date.parse(res.data.expiresAt) - Date.now() > 29 * 86_400_000);
  });

  test("wrong password is rejected", async () => {
    const res = await api("/api/auth/login", { method: "POST", json: { email: "admin@umbc.edu", password: "nope-nope" } });
    assert.equal(res.status, 401);
  });

  test("register picks role (demo), rejects duplicates and weak passwords", async () => {
    const ok = await api("/api/auth/register", { method: "POST", json: { name: "Test Leader", email: "leader1@umbc.edu", password: "longenough1", role: "Leadership" } });
    assert.equal(ok.status, 201);
    assert.equal(ok.data.user.role, "Leadership");
    const dup = await api("/api/auth/register", { method: "POST", json: { name: "X", email: "leader1@umbc.edu", password: "longenough1" } });
    assert.equal(dup.status, 409);
    const weak = await api("/api/auth/register", { method: "POST", json: { name: "X", email: "x@umbc.edu", password: "short" } });
    assert.equal(weak.status, 400);
    const badRole = await api("/api/auth/register", { method: "POST", json: { name: "X", email: "y@umbc.edu", password: "longenough1", role: "Root" } });
    assert.equal(badRole.status, 400);
  });

  test("myUMBC demo login creates a User account for @umbc.edu only", async () => {
    const ok = await api("/api/auth/myumbc", { method: "POST", json: { email: "retriever@umbc.edu" } });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.user.authProvider, "myumbc");
    assert.equal(ok.data.user.role, "User");
    const bad = await api("/api/auth/myumbc", { method: "POST", json: { email: "someone@gmail.com" } });
    assert.equal(bad.status, 400);
  });

  test("me and logout", async () => {
    const token = await login("viewer@umbc.edu");
    assert.equal((await api("/api/auth/me", { token })).data.user.email, "viewer@umbc.edu");
    assert.equal((await api("/api/auth/logout", { method: "POST", token })).status, 204);
    assert.equal((await api("/api/auth/me", { token })).status, 401);
  });

  test("protected routes need a token", async () => {
    assert.equal((await api("/api/dashboard/overview")).status, 401);
    assert.equal((await api("/api/dashboard/overview", { token: "garbage" })).status, 401);
  });
});

describe("profile & settings", () => {
  test("update profile, preferences and password", async () => {
    await api("/api/auth/register", { method: "POST", json: { name: "Pat Profile", email: "pat@umbc.edu", password: "password-one", role: "User" } });
    const token = await login("pat@umbc.edu", "password-one");

    const patched = await api("/api/users/me", { method: "PATCH", token, json: { name: "Pat Updated" } });
    assert.equal(patched.data.user.name, "Pat Updated");

    const prefs = await api("/api/users/me/preferences", { method: "PUT", token, json: { defaultPeriod: "year", weeklyDigest: true } });
    assert.equal(prefs.data.preferences.defaultPeriod, "year");
    assert.equal(prefs.data.preferences.emailNotifications, true);
    assert.equal((await api("/api/users/me/preferences", { method: "PUT", token, json: { weeklyDigest: "yes" } })).status, 400);

    const otherSession = await login("pat@umbc.edu", "password-one");
    const wrong = await api("/api/users/me/password", { method: "POST", token, json: { currentPassword: "bad", newPassword: "password-two" } });
    assert.equal(wrong.status, 400);
    const changed = await api("/api/users/me/password", { method: "POST", token, json: { currentPassword: "password-one", newPassword: "password-two" } });
    assert.equal(changed.status, 200);
    assert.equal((await api("/api/auth/me", { token })).status, 200, "current session kept");
    assert.equal((await api("/api/auth/me", { token: otherSession })).status, 401, "other sessions revoked");
    await login("pat@umbc.edu", "password-two");
  });
});

describe("dashboards", () => {
  test("Retriever Essentials returns metrics for a date range", async () => {
    const token = await login("viewer@umbc.edu");
    const res = await api("/api/dashboard/retriever-essentials?start=2026-01-01&end=2026-05-31", { token });
    assert.equal(res.status, 200);
    const m = res.data.metrics;
    assert.ok(m.lbsDistributed.value > 0);
    assert.ok(m.lbsCollected.value > 0);
    assert.ok(m.peopleImpacted.value > 0);
    assert.equal(m.avgWeightPerVisit.value, Math.round((m.lbsDistributed.value / m.totalVisits.value) * 10) / 10);
    const pct = res.data.peopleByCategory.reduce((s: number, c: any) => s + c.percent, 0);
    assert.ok(Math.abs(pct - 100) < 0.6);
    assert.equal(res.data.trend.granularity, "month");
    assert.ok(res.data.recentTransactions.length <= 10);
    assert.ok(res.data.serviceRequests.total > 0);
  });

  test("short ranges use weekly buckets; presets work", async () => {
    const token = await login("viewer@umbc.edu");
    const res = await api("/api/dashboard/retriever-essentials?period=30d", { token });
    assert.equal(res.status, 200);
    assert.equal(res.data.trend.granularity, "week");
    assert.equal(res.data.range.label, "Past 30 days");
    assert.equal((await api("/api/dashboard/periods", { token })).data.periods.length, 3);
  });

  test("overview returns enrollment, events and requests", async () => {
    const token = await login("leadership@umbc.edu");
    const res = await api("/api/dashboard/overview?start=2026-08-15&end=2026-12-31", { token });
    assert.equal(res.status, 200);
    assert.equal(res.data.enrollment.term, "Fall 2026");
    assert.equal(res.data.enrollment.total, res.data.enrollment.undergraduate + res.data.enrollment.graduate);
    assert.equal(res.data.enrollment.comparedTo, "Fall 2025");
    assert.ok(res.data.events.total > 0);
    assert.ok(res.data.events.top.length > 0 && res.data.events.top.length <= 5);
    assert.ok(res.data.events.top[0].attendance >= res.data.events.top.at(-1).attendance);
  });

  test("enrollment compares with the same term a year earlier for every preset", async () => {
    const token = await login("viewer@umbc.edu");
    for (const range of ["start=2026-08-01&end=2027-07-31", "start=2026-08-15&end=2026-12-31", "start=2026-11-02&end=2026-12-01"]) {
      const res = await api(`/api/dashboard/overview?${range}`, { token });
      assert.equal(res.data.enrollment.term, "Fall 2026", range);
      assert.equal(res.data.enrollment.comparedTo, "Fall 2025", range);
    }
    const spring = await api("/api/dashboard/overview?start=2026-01-01&end=2026-05-31", { token });
    assert.equal(spring.data.enrollment.term, "Spring 2026");
    assert.equal(spring.data.enrollment.comparedTo, null, "no Spring 2025 data, so no comparison");
  });

  test("events page lists every event and filters by office and name", async () => {
    const token = await login("viewer@umbc.edu");
    const all = await api("/api/dashboard/events?start=2026-08-15&end=2026-12-31", { token });
    assert.equal(all.status, 200);
    assert.equal(all.data.events.length, all.data.totals.events);
    assert.equal(all.data.totals.attendance, all.data.events.reduce((s: number, e: any) => s + e.attendance, 0));
    const campus = await api("/api/dashboard/events?start=2026-08-15&end=2026-12-31&office=campus_life", { token });
    assert.ok(campus.data.events.length > 0 && campus.data.events.every((e: any) => e.officeCode === "campus_life"));
    const fair = await api("/api/dashboard/events?start=2026-08-15&end=2026-12-31&search=fair", { token });
    assert.ok(fair.data.events.every((e: any) => /fair/i.test(e.name)));
  });

  test("bad ranges are rejected", async () => {
    const token = await login("viewer@umbc.edu");
    assert.equal((await api("/api/dashboard/overview?start=2026-05-01&end=2026-01-01", { token })).status, 400);
    assert.equal((await api("/api/dashboard/overview?start=2026-02-30&end=2026-03-01", { token })).status, 400);
    assert.equal((await api("/api/dashboard/overview?period=forever", { token })).status, 400);
  });
});

describe("uploads", () => {
  test("upload modal metadata lists datasets and offices", async () => {
    const token = await login("user@umbc.edu");
    const res = await api("/api/uploads/datasets", { token });
    assert.ok(res.data.datasets.some((d: any) => d.type === "pantry_visits"));
    assert.ok(res.data.offices.length >= 5);
    const template = await api("/api/uploads/templates/pantry_visits", { token });
    assert.match(template.data, /^visit_date,patron_category/);
  });

  test("viewer cannot upload", async () => {
    const token = await login("viewer@umbc.edu");
    const res = await upload(token, { datasetType: "pantry_visits", officeCode: "retriever_essentials" }, { name: "a.csv", content: "x" });
    assert.equal(res.status, 403);
  });

  test("CSV pantry upload imports rows, shows in dashboard, and can be undone", async () => {
    const token = await login("user@umbc.edu");
    const csv = "Visit Date,Patron Category,Patron ID,Items,Weight (lbs)\n2030-01-07,Graduate Student,T-1,10,15.5\n01/08/2030,Graduate Student,T-2,4,6\n";
    const res = await upload(token, { datasetType: "pantry_visits", officeCode: "retriever_essentials", periodStart: "2030-01-01", periodEnd: "2030-01-31" }, { name: "pantry.csv", content: csv });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    assert.equal(res.data.rowsAdded, 2);

    const dash = await api("/api/dashboard/retriever-essentials?start=2030-01-01&end=2030-01-31", { token });
    assert.equal(dash.data.metrics.totalVisits.value, 2);
    assert.equal(dash.data.metrics.lbsDistributed.value, 21.5);
    assert.equal(dash.data.metrics.peopleImpacted.value, 2);

    const history = await api("/api/uploads", { token });
    assert.equal(history.data.uploads[0].id, res.data.uploadId);

    const undo = await api(`/api/uploads/${res.data.uploadId}`, { method: "DELETE", token });
    assert.equal(undo.data.rowsRemoved, 2);
    const after = await api("/api/dashboard/retriever-essentials?start=2030-01-01&end=2030-01-31", { token });
    assert.equal(after.data.metrics.totalVisits.value, 0);
  });

  test("invalid rows are reported and nothing is imported", async () => {
    const token = await login("user@umbc.edu");
    const csv = "visit_date,patron_category,items_taken,weight_lbs\n2030-02-01,Graduate Student,3,4\nnot-a-date,Graduate Student,-1,4\n";
    const res = await upload(token, { datasetType: "pantry_visits", officeCode: "retriever_essentials" }, { name: "bad.csv", content: csv });
    assert.equal(res.status, 400);
    assert.equal(res.data.details.errors.length, 2);
    assert.equal(res.data.details.errors[0].row, 3);
    const [rows] = await pool.query<any[]>("SELECT COUNT(*) AS n FROM pantry_visits WHERE visit_date = '2030-02-01'");
    assert.equal(Number(rows[0].n), 0);
    const history = await api("/api/uploads", { token });
    assert.equal(history.data.uploads[0].status, "failed");
  });

  test("missing columns, missing office and wrong file types are rejected", async () => {
    const token = await login("user@umbc.edu");
    const missing = await upload(token, { datasetType: "events", officeCode: "campus_life" }, { name: "e.csv", content: "event_name\nX\n" });
    assert.equal(missing.status, 400);
    assert.deepEqual(missing.data.details.requiredColumns, ["event_name", "event_date", "attendance"]);
    const noOffice = await upload(token, { datasetType: "events" }, { name: "e.csv", content: "event_name,event_date,attendance\nX,2030-01-01,3\n" });
    assert.equal(noOffice.status, 400);
    const pdf = await upload(token, { datasetType: "events", officeCode: "campus_life" }, { name: "e.pdf", content: "%PDF" });
    assert.equal(pdf.status, 400);
  });

  test("the team's .xlsx dataset uploads as service requests (duplicates skipped)", async () => {
    const token = await login("admin@umbc.edu");
    const { readFile } = await import("node:fs/promises");
    const xlsx = await readFile(new URL("../../data/retriever_essentials_demo_dataset.xlsx", import.meta.url));
    const res = await upload(token, { datasetType: "service_requests", officeCode: "retriever_essentials" }, { name: "dataset.xlsx", content: xlsx });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    assert.equal(res.data.sheet, "Synthetic Data");
    assert.equal(res.data.rowsAdded, 0);
    assert.equal(res.data.rowsSkipped, 200);
  });

  test("enrollment upload replaces a term's numbers", async () => {
    const token = await login("admin@umbc.edu");
    const csv = "term,level,class_year,headcount\nFall 2031,undergraduate,First-year,100\nFall 2031,graduate,Graduate,50\n";
    assert.equal((await upload(token, { datasetType: "enrollment", officeCode: "dean_of_students" }, { name: "e.csv", content: csv })).status, 201);
    const csv2 = "term,level,class_year,headcount\nFall 2031,undergraduate,First-year,120\n";
    await upload(token, { datasetType: "enrollment", officeCode: "dean_of_students" }, { name: "e.csv", content: csv2 });
    const res = await api("/api/dashboard/overview?start=2031-09-01&end=2031-09-30", { token });
    assert.equal(res.data.enrollment.total, 170);
  });
});

describe("reports", () => {
  test("JSON, CSV and XLSX reports for a date range", async () => {
    const token = await login("viewer@umbc.edu");
    const json = await api("/api/reports", { method: "POST", token, json: { dashboard: "retriever-essentials", start: "2026-01-01", end: "2026-05-31" } });
    assert.equal(json.status, 200);
    assert.equal(json.data.sections[0].title, "Summary");

    const csv = await api("/api/reports", { method: "POST", token, json: { dashboard: "overview", start: "2026-08-15", end: "2026-12-31", format: "csv" } });
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get("content-disposition")!, /overview_report_2026-08-15_to_2026-12-31\.csv/);
    assert.match(csv.data, /Top events/);

    const xlsx = await fetch(base + "/api/reports", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ dashboard: "overview", start: "2026-08-15", end: "2026-12-31", format: "xlsx" }),
    });
    const bytes = Buffer.from(await xlsx.arrayBuffer());
    assert.equal(bytes.subarray(0, 2).toString(), "PK");

    const history = await api("/api/reports", { token });
    assert.equal(history.data.reports.length, 3);
  });

  test("report validation", async () => {
    const token = await login("viewer@umbc.edu");
    assert.equal((await api("/api/reports", { method: "POST", token, json: { dashboard: "nope", start: "2026-01-01", end: "2026-01-02" } })).status, 400);
    assert.equal((await api("/api/reports", { method: "POST", token, json: { dashboard: "overview", start: "2026-01-02", end: "2026-01-01" } })).status, 400);
  });
});

describe("admin user management", () => {
  test("non-admins are blocked", async () => {
    const token = await login("leadership@umbc.edu");
    assert.equal((await api("/api/admin/users", { token })).status, 403);
  });

  test("admin can list, create, change role, suspend and delete users", async () => {
    const token = await login("admin@umbc.edu");
    const list = await api("/api/admin/users?role=Viewer", { token });
    assert.ok(list.data.users.every((u: any) => u.role === "Viewer"));

    const created = await api("/api/admin/users", { method: "POST", token, json: { name: "New Staff", email: "staff@umbc.edu", password: "temporary1", role: "User" } });
    assert.equal(created.status, 201);
    const id = created.data.user.id;
    const staffToken = await login("staff@umbc.edu", "temporary1");

    const promoted = await api(`/api/admin/users/${id}`, { method: "PATCH", token, json: { role: "Leadership" } });
    assert.equal(promoted.data.user.role, "Leadership");

    await api(`/api/admin/users/${id}`, { method: "PATCH", token, json: { status: "suspended" } });
    assert.equal((await api("/api/auth/me", { token: staffToken })).status, 401, "sessions revoked on suspend");
    assert.equal((await api("/api/auth/login", { method: "POST", json: { email: "staff@umbc.edu", password: "temporary1" } })).status, 403);

    assert.equal((await api(`/api/admin/users/${id}`, { method: "DELETE", token })).status, 204);
    assert.equal((await api(`/api/admin/users/${id}`, { method: "DELETE", token })).status, 404);
  });

  test("cannot remove the last administrator or delete yourself", async () => {
    const token = await login("admin@umbc.edu");
    const me = (await api("/api/auth/me", { token })).data.user;
    assert.equal((await api(`/api/admin/users/${me.id}`, { method: "DELETE", token })).status, 400);
    // Only one active admin exists (others registered in tests may be admins? none are).
    const [rows] = await pool.query<any[]>("SELECT COUNT(*) AS n FROM users WHERE role='Administrator' AND status='active'");
    if (Number(rows[0].n) === 1) {
      assert.equal((await api(`/api/admin/users/${me.id}`, { method: "PATCH", token, json: { role: "Viewer" } })).status, 400);
    }
  });
});

describe("service requests & contact", () => {
  test("create, list by date, export CSV", async () => {
    const token = await login("user@umbc.edu");
    const created = await api("/api/requests", {
      method: "POST", token,
      json: { synthetic_student_id: "DEMO-T1", service_date: "2030-03-03", service_category: "Food Assistance", service_type: "Meal Swipe", urgency: "Low", status: "Completed" },
    });
    assert.equal(created.status, 201);
    const list = await api("/api/requests?start=2030-03-01&end=2030-03-31", { token });
    assert.equal(list.data.length, 1);
    const csv = await api("/api/requests/export?start=2030-03-01&end=2030-03-31", { token });
    assert.match(csv.data, /DEMO-T1/);
  });

  test("CSV export neutralizes formulas", async () => {
    const { escapeCsv } = await import("../src/lib/csv.js");
    assert.equal(escapeCsv("=HYPERLINK(1)"), `"'=HYPERLINK(1)"`);
    assert.equal(escapeCsv(-5), `"-5"`);
  });

  test("contact form is stored", async () => {
    const token = await login("viewer@umbc.edu");
    const res = await api("/api/contact", { method: "POST", token, json: { topic: "Data question", message: "Where does pantry data come from?" } });
    assert.equal(res.status, 201);
  });
});
