import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { RowDataPacket } from "mysql2";
import { pool, withTransaction } from "../db.js";
import { CSV_BOM, toCsv } from "../lib/csv.js";
import { DATASETS, SERVICE_REQUEST_COLUMNS, parseDatasetFile } from "../lib/datasets.js";
import { badRequest, asyncHandler } from "../lib/http.js";
import { isIsoDate, optionalString, requireString } from "../lib/validate.js";
import { requireAuth, requirePermission } from "../middleware/auth.js";

/** Service request CRUD + CSV import/export (from the original Sprint 2 API). */
export const requestsRouter = Router();
requestsRouter.use(requireAuth);

const COLUMNS = SERVICE_REQUEST_COLUMNS.map((c) => c.name);
const SELECT = `SELECT ${COLUMNS.map((c) => (c === "service_date" ? "DATE_FORMAT(service_date, '%Y-%m-%d') AS service_date" : c)).join(", ")}
                FROM service_requests`;

function dateFilter(query: Record<string, unknown>): { where: string; params: string[] } {
  const { start, end } = query;
  if (start === undefined && end === undefined) return { where: "", params: [] };
  if (!isIsoDate(start) || !isIsoDate(end)) throw badRequest("start and end must be YYYY-MM-DD.");
  return { where: "WHERE service_date BETWEEN ? AND ?", params: [start, end] };
}

requestsRouter.get(
  "/count",
  requirePermission("dashboard:read"),
  asyncHandler(async (req, res) => {
    const { where, params } = dateFilter(req.query);
    const [rows] = await pool.query<RowDataPacket[]>(`SELECT COUNT(*) AS total_requests FROM service_requests ${where}`, params);
    res.json({ total_requests: Number(rows[0]!.total_requests) });
  })
);

/** GET /api/requests?start=&end= */
requestsRouter.get(
  "/",
  requirePermission("dashboard:read"),
  asyncHandler(async (req, res) => {
    const { where, params } = dateFilter(req.query);
    const [rows] = await pool.query(`${SELECT} ${where} ORDER BY service_date DESC, request_id`, params);
    res.json(rows);
  })
);

requestsRouter.get(
  "/export",
  requirePermission("report:create"),
  asyncHandler(async (req, res) => {
    const { where, params } = dateFilter(req.query);
    const [rows] = await pool.query<RowDataPacket[]>(`${SELECT} ${where} ORDER BY service_date DESC, request_id`, params);
    const csv = toCsv([COLUMNS, ...rows.map((r) => COLUMNS.map((c) => r[c]))]);
    res.attachment("service_requests.csv").type("text/csv").send(CSV_BOM + csv);
  })
);

/** POST /api/requests — create one request; request_id is generated. */
requestsRouter.post(
  "/",
  requirePermission("data:upload"),
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};
    const record = {
      synthetic_student_id: requireString(body, "synthetic_student_id", { max: 40 }),
      service_date: requireString(body, "service_date", { max: 10 }),
      service_category: requireString(body, "service_category", { max: 100 }),
      service_type: requireString(body, "service_type", { max: 100 }),
      request_channel: optionalString(body, "request_channel", 50) ?? null,
      referral_source: optionalString(body, "referral_source", 100) ?? null,
      urgency: requireString(body, "urgency", { max: 30 }),
      status: requireString(body, "status", { max: 30 }),
      outcome: optionalString(body, "outcome", 100) ?? null,
    };
    if (!isIsoDate(record.service_date)) throw badRequest("service_date must be YYYY-MM-DD.");

    const request_id = `REQ-${randomUUID()}`;
    const cols = ["request_id", ...Object.keys(record)];
    await pool.execute(
      `INSERT INTO service_requests (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
      [request_id, ...Object.values(record)]
    );
    res.status(201).json({ message: "Service request created successfully", request_id });
  })
);

/** POST /api/requests/import  { csv: "<csv text>" } — kept for compatibility; prefer POST /api/uploads. */
requestsRouter.post(
  "/import",
  requirePermission("data:upload"),
  asyncHandler(async (req, res) => {
    const csv = req.body?.csv;
    if (typeof csv !== "string" || !csv.trim()) throw badRequest("Please provide CSV data.");
    const { rows } = await parseDatasetFile(Buffer.from(csv, "utf8"), "import.csv", "service_requests");
    const { added, skipped } = await withTransaction((connection) =>
      DATASETS.service_requests!.insert(connection, rows, { uploadId: null, officeId: null })
    );
    res.json({ message: "CSV import completed", added, skipped });
  })
);
