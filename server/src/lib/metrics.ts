import type { RowDataPacket } from "mysql2";
import { pool } from "../db.js";
import { addDays, daysBetween, previousRange, today, type DateRange } from "./dates.js";

type Row = RowDataPacket & Record<string, unknown>;

async function one(sql: string, params: unknown[]): Promise<Row> {
  const [rows] = await pool.query<Row[]>(sql, params);
  return rows[0] ?? ({} as Row);
}
async function many(sql: string, params: unknown[]): Promise<Row[]> {
  const [rows] = await pool.query<Row[]>(sql, params);
  return rows;
}

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const round = (v: number, places = 1) => Math.round(v * 10 ** places) / 10 ** places;

/** % change from previous to current, or null when there is no baseline. */
export function pctChange(current: number, previous: number): number | null {
  if (!previous) return null;
  return round(((current - previous) / previous) * 100);
}

function withPercents<T extends { value: number }>(items: T[]): (T & { percent: number })[] {
  const total = items.reduce((sum, i) => sum + i.value, 0);
  return items.map((i) => ({ ...i, percent: total ? round((i.value / total) * 100) : 0 }));
}

function bucketExpr(column: string, range: DateRange) {
  const monthly = daysBetween(range.start, range.end) > 120;
  return {
    granularity: monthly ? "month" : "week",
    expr: monthly
      ? `DATE_FORMAT(${column}, '%Y-%m-01')`
      : `DATE_FORMAT(DATE_SUB(${column}, INTERVAL WEEKDAY(${column}) DAY), '%Y-%m-%d')`,
  };
}

async function lastUpdated(): Promise<string | null> {
  const row = await one("SELECT MAX(created_at) AS t FROM uploads WHERE status = 'processed'", []);
  return row.t ? new Date(row.t as string).toISOString() : null;
}

// ---------- Retriever Essentials (pantry) ----------

async function pantryTotals(range: DateRange) {
  const visits = await one(
    `SELECT COUNT(*) AS visits, COALESCE(SUM(weight_lbs), 0) AS lbs, COALESCE(SUM(items_taken), 0) AS items,
            COUNT(DISTINCT COALESCE(synthetic_patron_id, CONCAT('row-', id))) AS people
     FROM pantry_visits WHERE visit_date BETWEEN ? AND ?`,
    [range.start, range.end]
  );
  const donations = await one(
    "SELECT COALESCE(SUM(weight_lbs), 0) AS lbs FROM food_donations WHERE donation_date BETWEEN ? AND ?",
    [range.start, range.end]
  );
  const v = num(visits.visits);
  const distributed = num(visits.lbs);
  const collected = num(donations.lbs);
  return {
    lbsCollected: round(collected),
    lbsDistributed: round(distributed),
    peopleImpacted: num(visits.people),
    totalVisits: v,
    itemsDistributed: num(visits.items),
    avgWeightPerVisit: v ? round(distributed / v) : 0,
    utilizationRate: collected ? round((distributed / collected) * 100) : null,
  };
}

export async function serviceRequestSummary(range: DateRange) {
  const params = [range.start, range.end];
  const where = "WHERE service_date BETWEEN ? AND ?";
  const totals = await one(
    `SELECT COUNT(*) AS total,
            SUM(status IN ('Completed', 'Closed')) AS completed,
            SUM(status NOT IN ('Completed', 'Closed')) AS open,
            AVG(days_to_resolution) AS avgDays,
            SUM(follow_up_required = 1) AS followUp,
            SUM(repeat_user = 1) AS repeatUsers,
            COUNT(DISTINCT synthetic_student_id) AS uniqueStudents,
            SUM(outcome IN ('Need Met', 'Connected to Resource')) AS needMet
     FROM service_requests ${where}`,
    params
  );
  const breakdown = async (column: string) =>
    withPercents(
      (
        await many(
          `SELECT COALESCE(${column}, 'Unspecified') AS name, COUNT(*) AS value
           FROM service_requests ${where} GROUP BY name ORDER BY value DESC`,
          params
        )
      ).map((r) => ({ name: String(r.name), value: num(r.value) }))
    );

  const total = num(totals.total);
  const prev = await one(
    `SELECT COUNT(*) AS total FROM service_requests WHERE service_date BETWEEN ? AND ?`,
    [previousRange(range).start, previousRange(range).end]
  );
  const { granularity, expr } = bucketExpr("service_date", range);
  const trend = await many(
    `SELECT ${expr} AS period, COUNT(*) AS requests FROM service_requests ${where} GROUP BY period ORDER BY period`,
    params
  );

  return {
    total,
    change: pctChange(total, num(prev.total)),
    completed: num(totals.completed),
    open: num(totals.open),
    completionRate: total ? round((num(totals.completed) / total) * 100) : 0,
    needMetRate: total ? round((num(totals.needMet) / total) * 100) : 0,
    avgDaysToResolution: totals.avgDays === null ? null : round(num(totals.avgDays)),
    followUpRequired: num(totals.followUp),
    repeatUsers: num(totals.repeatUsers),
    uniqueStudents: num(totals.uniqueStudents),
    byCategory: await breakdown("service_category"),
    byUrgency: await breakdown("urgency"),
    byStatus: await breakdown("status"),
    byChannel: await breakdown("request_channel"),
    byReferralSource: await breakdown("referral_source"),
    trend: { granularity, points: trend.map((r) => ({ period: r.period, requests: num(r.requests) })) },
  };
}

export async function retrieverEssentialsDashboard(range: DateRange) {
  const current = await pantryTotals(range);
  const prior = await pantryTotals(previousRange(range));
  const params = [range.start, range.end];

  const categories = withPercents(
    (
      await many(
        `SELECT patron_category AS name,
                COUNT(DISTINCT COALESCE(synthetic_patron_id, CONCAT('row-', id))) AS value
         FROM pantry_visits WHERE visit_date BETWEEN ? AND ? GROUP BY patron_category ORDER BY value DESC`,
        params
      )
    ).map((r) => ({ name: String(r.name), value: num(r.value) }))
  );

  const { granularity, expr } = bucketExpr("visit_date", range);
  const visitTrend = await many(
    `SELECT ${expr} AS period, COUNT(*) AS visits, ROUND(SUM(weight_lbs), 1) AS lbs
     FROM pantry_visits WHERE visit_date BETWEEN ? AND ? GROUP BY period ORDER BY period`,
    params
  );
  const collectedTrend = await many(
    `SELECT ${bucketExpr("donation_date", range).expr} AS period, ROUND(SUM(weight_lbs), 1) AS lbs
     FROM food_donations WHERE donation_date BETWEEN ? AND ? GROUP BY period ORDER BY period`,
    params
  );
  const collectedByPeriod = new Map(collectedTrend.map((r) => [r.period, num(r.lbs)]));

  const recent = await many(
    `SELECT id, DATE_FORMAT(visit_date, '%Y-%m-%d') AS date, patron_category AS category,
            items_taken AS items, weight_lbs AS lbs
     FROM pantry_visits WHERE visit_date BETWEEN ? AND ? ORDER BY visit_date DESC, id DESC LIMIT 10`,
    params
  );
  const sources = withPercents(
    (
      await many(
        `SELECT source AS name, ROUND(SUM(weight_lbs), 1) AS value FROM food_donations
         WHERE donation_date BETWEEN ? AND ? GROUP BY source ORDER BY value DESC`,
        params
      )
    ).map((r) => ({ name: String(r.name), value: num(r.value) }))
  );

  const metric = (key: keyof typeof current) => ({
    value: current[key],
    previous: prior[key],
    change: pctChange(num(current[key]), num(prior[key])),
  });

  return {
    range,
    previousRange: previousRange(range),
    metrics: {
      lbsCollected: metric("lbsCollected"),
      lbsDistributed: metric("lbsDistributed"),
      peopleImpacted: metric("peopleImpacted"),
      avgWeightPerVisit: metric("avgWeightPerVisit"),
      totalVisits: metric("totalVisits"),
      itemsDistributed: metric("itemsDistributed"),
      utilizationRate: metric("utilizationRate"),
    },
    peopleByCategory: categories,
    collectedBySource: sources,
    trend: {
      granularity,
      points: visitTrend.map((r) => ({
        period: r.period,
        visits: num(r.visits),
        lbsDistributed: num(r.lbs),
        lbsCollected: collectedByPeriod.get(r.period) ?? 0,
      })),
    },
    recentTransactions: recent.map((r) => ({ ...r, items: num(r.items), lbs: num(r.lbs) })),
    serviceRequests: await serviceRequestSummary(range),
    lastUpdated: await lastUpdated(),
    source: "synthetic demo data",
  };
}

// ---------- Division overview ----------

/**
 * Enrollment for the latest term starting on or before `date`,
 * or (with exact=true) for the term starting exactly on `date`.
 */
async function enrollmentAsOf(date: string, exact = false) {
  const term = await one(
    exact
      ? "SELECT term, DATE_FORMAT(term_start, '%Y-%m-%d') AS term_start FROM enrollment WHERE term_start = ? LIMIT 1"
      : "SELECT term, DATE_FORMAT(term_start, '%Y-%m-%d') AS term_start FROM enrollment WHERE term_start <= ? ORDER BY term_start DESC LIMIT 1",
    [date]
  );
  if (!term.term) return null;
  const rows = await many("SELECT level, class_year, headcount FROM enrollment WHERE term = ?", [term.term]);
  const undergraduate = rows.filter((r) => r.level === "undergraduate").reduce((s, r) => s + num(r.headcount), 0);
  const graduate = rows.filter((r) => r.level === "graduate").reduce((s, r) => s + num(r.headcount), 0);
  const order = ["First-year", "Sophomore", "Junior", "Senior", "Graduate"];
  const byYear = new Map<string, number>();
  for (const r of rows) byYear.set(String(r.class_year), (byYear.get(String(r.class_year)) ?? 0) + num(r.headcount));
  const classYears = withPercents(
    [...byYear.entries()]
      .sort((a, b) => (order.indexOf(a[0]) + 99) % 99 - (order.indexOf(b[0]) + 99) % 99)
      .map(([name, value]) => ({ name, value }))
  );
  return { term: String(term.term), termStart: String(term.term_start), total: undergraduate + graduate, undergraduate, graduate, classYears };
}

async function eventTotals(range: DateRange) {
  return one(
    `SELECT COUNT(*) AS events, COALESCE(SUM(attendance), 0) AS attendance,
            AVG(CASE WHEN capacity > 0 THEN attendance / capacity END) AS rate
     FROM events WHERE event_date BETWEEN ? AND ?`,
    [range.start, range.end]
  );
}

export async function overviewDashboard(range: DateRange) {
  const prior = previousRange(range);
  const enrollment = await enrollmentAsOf(range.end);
  // Compare with the same term one year earlier (Fall 2026 vs. Fall 2025).
  const lastYear = enrollment
    ? await enrollmentAsOf(`${Number(enrollment.termStart.slice(0, 4)) - 1}${enrollment.termStart.slice(4)}`, true)
    : null;

  const ev = await eventTotals(range);
  const evPrev = await eventTotals(prior);

  // "This week" = Monday–Sunday of the week containing min(today, range end).
  const anchor = today() < range.end ? today() : range.end;
  const weekday = (new Date(`${anchor}T00:00:00Z`).getUTCDay() + 6) % 7;
  const weekStart = addDays(anchor, -weekday);
  const thisWeek = await one("SELECT COUNT(*) AS n FROM events WHERE event_date BETWEEN ? AND ?", [weekStart, addDays(weekStart, 6)]);
  const lastWeek = await one("SELECT COUNT(*) AS n FROM events WHERE event_date BETWEEN ? AND ?", [addDays(weekStart, -7), addDays(weekStart, -1)]);

  const topEvents = await many(
    `SELECT e.id, e.event_name AS name, o.name AS department, DATE_FORMAT(e.event_date, '%Y-%m-%d') AS date,
            e.attendance, e.capacity,
            CASE WHEN e.capacity > 0 THEN ROUND(e.attendance / e.capacity * 100) END AS percentage
     FROM events e JOIN offices o ON o.id = e.office_id
     WHERE e.event_date BETWEEN ? AND ? ORDER BY e.attendance DESC LIMIT 5`,
    [range.start, range.end]
  );
  const byOffice = withPercents(
    (
      await many(
        `SELECT o.name AS name, SUM(e.attendance) AS value, COUNT(*) AS events
         FROM events e JOIN offices o ON o.id = e.office_id
         WHERE e.event_date BETWEEN ? AND ? GROUP BY o.name ORDER BY value DESC`,
        [range.start, range.end]
      )
    ).map((r) => ({ name: String(r.name), value: num(r.value), events: num(r.events) }))
  );
  const pantry = await pantryTotals(range);

  return {
    range,
    previousRange: prior,
    enrollment: enrollment && {
      ...enrollment,
      termStart: undefined,
      change: lastYear ? pctChange(enrollment.total, lastYear.total) : null,
      undergraduateChange: lastYear ? pctChange(enrollment.undergraduate, lastYear.undergraduate) : null,
      graduateChange: lastYear ? pctChange(enrollment.graduate, lastYear.graduate) : null,
      comparedTo: lastYear?.term ?? null,
    },
    events: {
      total: num(ev.events),
      change: pctChange(num(ev.events), num(evPrev.events)),
      totalAttendance: num(ev.attendance),
      attendanceChange: pctChange(num(ev.attendance), num(evPrev.attendance)),
      avgAttendanceRate: ev.rate === null ? null : round(num(ev.rate) * 100),
      thisWeek: num(thisWeek.n),
      thisWeekChange: num(thisWeek.n) - num(lastWeek.n),
      weekOf: weekStart,
      top: topEvents.map((e) => ({ id: num(e.id), name: String(e.name), department: String(e.department), date: String(e.date), attendance: num(e.attendance), capacity: e.capacity === null ? null : num(e.capacity), percentage: e.percentage === null ? null : num(e.percentage) })),
      attendanceByOffice: byOffice,
    },
    basicNeeds: {
      pantryVisits: pantry.totalVisits,
      lbsDistributed: pantry.lbsDistributed,
      peopleImpacted: pantry.peopleImpacted,
    },
    serviceRequests: await serviceRequestSummary(range),
    lastUpdated: await lastUpdated(),
    source: "synthetic demo data",
  };
}

// ---------- Events page ----------

export async function eventsDashboard(range: DateRange, filters: { office?: string; search?: string }) {
  const where = ["e.event_date BETWEEN ? AND ?"];
  const params: unknown[] = [range.start, range.end];
  if (filters.office) {
    where.push("o.code = ?");
    params.push(filters.office);
  }
  if (filters.search) {
    where.push("e.event_name LIKE ?");
    params.push(`%${filters.search.replace(/[%_\\]/g, "\\$&")}%`);
  }
  const clause = where.join(" AND ");

  const totals = await one(
    `SELECT COUNT(*) AS events, COALESCE(SUM(e.attendance), 0) AS attendance,
            AVG(e.attendance) AS avgAttendance,
            AVG(CASE WHEN e.capacity > 0 THEN e.attendance / e.capacity END) AS rate
     FROM events e JOIN offices o ON o.id = e.office_id WHERE ${clause}`,
    params
  );
  const rows = await many(
    `SELECT e.id, e.event_name AS name, o.name AS department, o.code AS officeCode,
            DATE_FORMAT(e.event_date, '%Y-%m-%d') AS date, e.attendance, e.capacity,
            CASE WHEN e.capacity > 0 THEN ROUND(e.attendance / e.capacity * 100) END AS percentage
     FROM events e JOIN offices o ON o.id = e.office_id
     WHERE ${clause} ORDER BY e.event_date DESC, e.id DESC LIMIT 500`,
    params
  );
  const byOffice = withPercents(
    (
      await many(
        `SELECT o.name AS name, SUM(e.attendance) AS value, COUNT(*) AS events
         FROM events e JOIN offices o ON o.id = e.office_id
         WHERE ${clause} GROUP BY o.name ORDER BY value DESC`,
        params
      )
    ).map((r) => ({ name: String(r.name), value: num(r.value), events: num(r.events) }))
  );
  const { granularity, expr } = bucketExpr("e.event_date", range);
  const trend = await many(
    `SELECT ${expr} AS period, COUNT(*) AS events, SUM(e.attendance) AS attendance
     FROM events e JOIN offices o ON o.id = e.office_id
     WHERE ${clause} GROUP BY period ORDER BY period`,
    params
  );

  return {
    range,
    filters,
    totals: {
      events: num(totals.events),
      attendance: num(totals.attendance),
      avgAttendance: totals.avgAttendance === null ? null : round(num(totals.avgAttendance)),
      avgCapacityRate: totals.rate === null ? null : round(num(totals.rate) * 100),
    },
    byOffice,
    trend: {
      granularity,
      points: trend.map((r) => ({ period: r.period, events: num(r.events), attendance: num(r.attendance) })),
    },
    events: rows.map((r) => ({
      id: num(r.id),
      name: String(r.name),
      department: String(r.department),
      officeCode: String(r.officeCode),
      date: String(r.date),
      attendance: num(r.attendance),
      capacity: r.capacity === null ? null : num(r.capacity),
      percentage: r.percentage === null ? null : num(r.percentage),
    })),
    truncated: rows.length === 500,
    lastUpdated: await lastUpdated(),
  };
}
