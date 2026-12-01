import ExcelJS from "exceljs";
import { Router } from "express";
import type { RowDataPacket } from "mysql2";
import { pool } from "../db.js";
import { can } from "../lib/auth.js";
import { CSV_BOM, toCsv } from "../lib/csv.js";
import { customRange, type DateRange } from "../lib/dates.js";
import { asyncHandler } from "../lib/http.js";
import { overviewDashboard, retrieverEssentialsDashboard } from "../lib/metrics.js";
import { oneOf } from "../lib/validate.js";
import { requireAuth, requirePermission } from "../middleware/auth.js";

export const reportsRouter = Router();
reportsRouter.use(requireAuth);

const DASHBOARDS = ["overview", "retriever-essentials"] as const;
const FORMATS = ["json", "csv", "xlsx"] as const;
type Dashboard = (typeof DASHBOARDS)[number];

interface Section {
  title: string;
  columns: string[];
  rows: unknown[][];
}

const fmtChange = (c: number | null | undefined) => (c === null || c === undefined ? "" : `${c > 0 ? "+" : ""}${c}%`);
const breakdown = (title: string, items: { name: string; value: number; percent: number }[], unit = "Count"): Section => ({
  title,
  columns: ["Name", unit, "Percent"],
  rows: items.map((i) => [i.name, i.value, i.percent]),
});

async function buildReport(dashboard: Dashboard, range: DateRange) {
  const sections: Section[] = [];

  if (dashboard === "retriever-essentials") {
    const data = await retrieverEssentialsDashboard(range);
    const m = data.metrics;
    sections.push({
      title: "Summary",
      columns: ["Metric", "Value", "Previous period", "Change"],
      rows: [
        ["Pounds of food collected", m.lbsCollected.value, m.lbsCollected.previous, fmtChange(m.lbsCollected.change)],
        ["Pounds of food distributed", m.lbsDistributed.value, m.lbsDistributed.previous, fmtChange(m.lbsDistributed.change)],
        ["People impacted", m.peopleImpacted.value, m.peopleImpacted.previous, fmtChange(m.peopleImpacted.change)],
        ["Pantry visits", m.totalVisits.value, m.totalVisits.previous, fmtChange(m.totalVisits.change)],
        ["Avg. weight per visit (lbs)", m.avgWeightPerVisit.value, m.avgWeightPerVisit.previous, fmtChange(m.avgWeightPerVisit.change)],
        ["Food utilization rate (%)", m.utilizationRate.value ?? "", m.utilizationRate.previous ?? "", fmtChange(m.utilizationRate.change)],
        ["Service requests", data.serviceRequests.total, "", fmtChange(data.serviceRequests.change)],
        ["Request completion rate (%)", data.serviceRequests.completionRate, "", ""],
      ],
    });
    sections.push(breakdown("People impacted by category", data.peopleByCategory, "People"));
    sections.push(breakdown("Food collected by source", data.collectedBySource, "Pounds"));
    sections.push({
      title: `Pantry activity by ${data.trend.granularity}`,
      columns: ["Period starting", "Visits", "Lbs distributed", "Lbs collected"],
      rows: data.trend.points.map((p) => [p.period, p.visits, p.lbsDistributed, p.lbsCollected]),
    });
    sections.push(breakdown("Service requests by category", data.serviceRequests.byCategory));
  } else {
    const data = await overviewDashboard(range);
    sections.push({
      title: "Summary",
      columns: ["Metric", "Value", "Change"],
      rows: [
        ["Enrollment term", data.enrollment?.term ?? "", ""],
        ["Total students", data.enrollment?.total ?? "", fmtChange(data.enrollment?.change)],
        ["Undergraduate", data.enrollment?.undergraduate ?? "", fmtChange(data.enrollment?.undergraduateChange)],
        ["Graduate", data.enrollment?.graduate ?? "", fmtChange(data.enrollment?.graduateChange)],
        ["Events", data.events.total, fmtChange(data.events.change)],
        ["Event attendance", data.events.totalAttendance, fmtChange(data.events.attendanceChange)],
        ["Avg. attendance rate (%)", data.events.avgAttendanceRate ?? "", ""],
        ["Pantry visits", data.basicNeeds.pantryVisits, ""],
        ["Service requests", data.serviceRequests.total, fmtChange(data.serviceRequests.change)],
        ["Avg. days to resolution", data.serviceRequests.avgDaysToResolution ?? "", ""],
      ],
    });
    sections.push({
      title: "Top events",
      columns: ["Event", "Department", "Date", "Attendance", "Capacity", "Attendance rate (%)"],
      rows: data.events.top.map((e) => [e.name, e.department, e.date, e.attendance, e.capacity ?? "", e.percentage ?? ""]),
    });
    sections.push(breakdown("Attendance by office", data.events.attendanceByOffice, "Attendance"));
    if (data.enrollment) sections.push(breakdown("Enrollment by class year", data.enrollment.classYears, "Students"));
    sections.push(breakdown("Service requests by category", data.serviceRequests.byCategory));
  }

  // Detail rows for the range.
  const [requests] = await pool.query<RowDataPacket[]>(
    `SELECT request_id, DATE_FORMAT(service_date, '%Y-%m-%d') AS service_date, service_category, service_type,
            request_channel, referral_source, urgency, status, outcome, days_to_resolution
     FROM service_requests WHERE service_date BETWEEN ? AND ? ORDER BY service_date, request_id`,
    [range.start, range.end]
  );
  const detailColumns = ["request_id", "service_date", "service_category", "service_type", "request_channel", "referral_source", "urgency", "status", "outcome", "days_to_resolution"];
  sections.push({
    title: "Service request detail",
    columns: detailColumns,
    rows: requests.map((r) => detailColumns.map((c) => r[c])),
  });

  return sections;
}

/**
 * POST /api/reports  { dashboard, start, end, format }
 *   dashboard: overview | retriever-essentials
 *   format: json (default) | csv | xlsx
 */
reportsRouter.post(
  "/",
  requirePermission("report:create"),
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};
    const dashboard = oneOf(body.dashboard, DASHBOARDS, "dashboard");
    const format = body.format === undefined ? "json" : oneOf(body.format, FORMATS, "format");
    const range = customRange(body.start, body.end);

    const sections = await buildReport(dashboard, range);
    await pool.execute(
      "INSERT INTO reports (user_id, dashboard, start_date, end_date, format) VALUES (?, ?, ?, ?, ?)",
      [req.user!.id, dashboard, range.start, range.end, format]
    );

    const title = dashboard === "overview" ? "Division Impact Overview" : "Retriever Essentials";
    const generatedAt = new Date().toISOString();
    const filename = `${dashboard}_report_${range.start}_to_${range.end}`;

    if (format === "json") {
      return res.json({ title, dashboard, range, generatedAt, generatedBy: req.user!.name, sections });
    }

    if (format === "csv") {
      const rows: unknown[][] = [[`${title} report`], [`Period: ${range.start} to ${range.end}`], [`Generated ${generatedAt} by ${req.user!.name}`], ["Synthetic demo data"], []];
      for (const s of sections) rows.push([s.title], s.columns, ...s.rows, []);
      return res.attachment(`${filename}.csv`).type("text/csv").send(CSV_BOM + toCsv(rows));
    }

    const workbook = new ExcelJS.Workbook();
    workbook.creator = "Retriever Essentials Impact Dashboard";
    workbook.created = new Date();
    for (const s of sections) {
      const sheet = workbook.addWorksheet(s.title.slice(0, 31).replace(/[\\/?*[\]:]/g, "-"));
      if (s === sections[0]) {
        sheet.addRow([`${title} report — ${range.start} to ${range.end}`]).font = { bold: true, size: 14 };
        sheet.addRow([`Generated ${generatedAt} by ${req.user!.name} · synthetic demo data`]);
        sheet.addRow([]);
      }
      sheet.addRow(s.columns).font = { bold: true };
      s.rows.forEach((r) => sheet.addRow(r));
      sheet.columns.forEach((col) => (col.width = 22));
    }
    const buffer = await workbook.xlsx.writeBuffer();
    res
      .attachment(`${filename}.xlsx`)
      .type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
      .send(Buffer.from(buffer));
  })
);

/** GET /api/reports — report history (own; admins see everyone's). */
reportsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const all = can(req.user!.role, "users:manage");
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT r.id, r.dashboard, DATE_FORMAT(r.start_date, '%Y-%m-%d') AS start, DATE_FORMAT(r.end_date, '%Y-%m-%d') AS end,
              r.format, r.created_at AS createdAt, u.name AS userName
       FROM reports r LEFT JOIN users u ON u.id = r.user_id
       ${all ? "" : "WHERE r.user_id = ?"} ORDER BY r.created_at DESC, r.id DESC LIMIT 100`,
      all ? [] : [req.user!.id]
    );
    res.json({ reports: rows });
  })
);
