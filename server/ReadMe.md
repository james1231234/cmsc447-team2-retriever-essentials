# Impact Dashboard — Backend

Express 5 + TypeScript + MySQL API for the Retriever Essentials Basic Needs Impact Dashboard (CMSC 447 Team 2).
All seeded data is **synthetic** — no real UMBC students, IDs or service statistics.

## Setup

Requires Node 22 and MySQL 8 (or MariaDB 10.6+).

```bash
cd server
npm install
cp .env.example .env        # then set DB_USER / DB_PASSWORD
git lfs pull                # the demo .xlsx in /data is stored with Git LFS
npm run db:setup            # creates the database, tables and demo data
npm run dev                 # http://localhost:3001
```

`npm run db:reset` drops every table and rebuilds from scratch. `npm test` runs the integration
tests against a separate `impact_dashboard_test` database (it is wiped each run).

### Demo accounts

All use the password **`Retriever2026!`**

| Email | Role |
|---|---|
| admin@umbc.edu | Administrator |
| leadership@umbc.edu | Leadership |
| user@umbc.edu | User |
| viewer@umbc.edu | Viewer |

## Roles

Defined once in `src/lib/auth.ts` (`PERMISSIONS`) — edit there to change access everywhere.

| Permission | Viewer | User | Leadership | Administrator |
|---|:-:|:-:|:-:|:-:|
| View dashboards | ✓ | ✓ | ✓ | ✓ |
| Generate reports | ✓ | ✓ | ✓ | ✓ |
| Upload data / add requests | | ✓ | ✓ | ✓ |
| See everyone's upload history | | | ✓ | ✓ |
| Manage users | | | | ✓ |

## Calling the API from the frontend

Log in, keep the `token`, and send it on every request:

```ts
const res = await fetch("http://localhost:3001/api/auth/login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email, password, remember }),
});
const { token, user } = await res.json();   // store token (localStorage if "remember me")

await fetch("http://localhost:3001/api/dashboard/overview?period=semester", {
  headers: { Authorization: `Bearer ${token}` },
});
```

Errors always come back as `{ "message": "...", "details"?: ... }` with a 4xx/5xx status.

## Endpoints

Date-range endpoints accept `?period=semester|30d|year` **or** `?start=YYYY-MM-DD&end=YYYY-MM-DD`
(default: current semester). Responses include `range.label` (e.g. "Fall semester 2026") for the page header.

### Auth — `/api/auth`
| Method | Path | Body | Notes |
|---|---|---|---|
| POST | `/register` | `name, email, password, role?, remember?` | role only honored when `DEMO_ROLE_SELECTION=true` |
| POST | `/login` | `email, password, remember?` | returns `{ token, expiresAt, user }`; locks for 15 min after 8 failures |
| POST | `/myumbc` | `email, name?` | **demo stub** for "Log in with myUMBC" (any @umbc.edu) |
| POST | `/logout` | — | |
| GET | `/me` | — | current user, incl. `permissions` and `initials` |

### Profile, Settings, Privacy & Security — `/api/users/me`
| Method | Path | Body |
|---|---|---|
| GET / PATCH | `/` | `name?, email?, officeId?` |
| GET / PUT | `/preferences` | `defaultDashboard, defaultPeriod, emailNotifications, uploadAlerts, weeklyDigest, theme, showSensitiveCounts` |
| POST | `/password` | `currentPassword, newPassword` (signs out other sessions) |
| POST | `/sign-out-everywhere` | — |

### Dashboards — `/api/dashboard`
| GET | Returns |
|---|---|
| `/periods` | dropdown options with resolved dates + labels |
| `/overview` | enrollment (latest term + YoY change + class-year split), events (total, this week, top 5, by office), pantry snapshot, service-request summary |
| `/retriever-essentials` | lbs collected / distributed, people impacted, avg lbs per visit, utilization rate (each with previous-period `change` %), people by category, collected by source, weekly/monthly trend, recent transactions, service-request summary |

### Uploads — `/api/uploads`
| Method | Path | Notes |
|---|---|---|
| GET | `/datasets` | dataset types, required/optional columns, offices — everything the upload modal needs |
| GET | `/templates/:type` | blank CSV template |
| POST | `/` | `multipart/form-data`: `file` (.csv/.xlsx, ≤5 MB), `datasetType`, `officeId` or `officeCode`, `periodStart?`, `periodEnd?`, `notes?` |
| GET | `/` | upload history |
| DELETE | `/:id` | undo an upload and remove its rows (uploader or admin) |

Dataset types: `service_requests`, `pantry_visits`, `food_donations`, `events`, `enrollment`.
Headers are matched loosely ("Visit Date", "visit_date", "Service_Date"…). Dates may be `YYYY-MM-DD`, `MM/DD/YYYY`
or Excel dates. Any invalid row rejects the whole file and returns `details.errors: [{ row, message }]`.
For `.xlsx`, the first sheet with the right columns is used (e.g. "Synthetic Data" in the team dataset).

### Reports — `/api/reports`
| Method | Body / Notes |
|---|---|
| POST `/` | `{ dashboard: "overview" \| "retriever-essentials", start, end, format: "json" \| "csv" \| "xlsx" }` — csv/xlsx download as attachments |
| GET `/` | report history |

### Admin — `/api/admin` (Administrator only)
| Method | Path | Body |
|---|---|---|
| GET | `/users?search=&role=&status=` | also returns `countsByRole` |
| POST | `/users` | `name, email, password, role, officeId?` |
| PATCH | `/users/:id` | `name?, role?, status? ("active"/"suspended"), officeId?, password?` |
| DELETE | `/users/:id` | can't delete yourself or the last admin |

### Other
- `GET /api/offices` — office list
- `POST /api/contact` — `{ topic, message }` from the Contact Us menu
- `GET|POST /api/requests`, `GET /api/requests/count`, `GET /api/requests/export`, `POST /api/requests/import` — Sprint 2 service-request API (now requires sign-in; `?start&end` filters)
- `GET /api/health`, `GET /api/db-health`

## Layout

```
server/
  sql/schema.sql            tables
  src/app.ts                route wiring
  src/routes/               auth, users, admin, dashboard, uploads, reports, requests, contact
  src/lib/                  auth & permissions, dataset parsing, metrics, dates, csv
  src/scripts/setup-db.ts   create DB + seed synthetic data
  test/api.test.ts          integration tests (node:test)
```

## Known limits

- myUMBC login is a demo stub; real SSO needs a SAML/Shibboleth service-provider registration with DoIT.
- Reports export CSV/XLSX/JSON; PDF can be produced on the frontend (print the JSON report view).
- Login throttling is in-memory (resets when the server restarts).
