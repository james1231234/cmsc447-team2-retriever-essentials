import { Router } from "express";
import type { RowDataPacket } from "mysql2";
import { pool } from "../db.js";
import { rangeFromQuery, resolvePeriod, PERIODS } from "../lib/dates.js";
import { asyncHandler } from "../lib/http.js";
import { overviewDashboard, retrieverEssentialsDashboard } from "../lib/metrics.js";
import { requireAuth, requirePermission } from "../middleware/auth.js";

/**
 * Dashboard data. Every endpoint takes either ?period=semester|30d|year
 * or ?start=YYYY-MM-DD&end=YYYY-MM-DD (defaults to the current semester).
 */
export const dashboardRouter = Router();
dashboardRouter.use(requireAuth, requirePermission("dashboard:read"));

/** GET /api/dashboard/periods — dropdown options with their resolved dates and labels. */
dashboardRouter.get("/periods", (_req, res) => {
  res.json({ periods: PERIODS.map((p) => ({ value: p, ...resolvePeriod(p) })) });
});

dashboardRouter.get(
  "/overview",
  asyncHandler(async (req, res) => {
    res.json(await overviewDashboard(rangeFromQuery(req.query)));
  })
);

dashboardRouter.get(
  "/retriever-essentials",
  asyncHandler(async (req, res) => {
    res.json(await retrieverEssentialsDashboard(rangeFromQuery(req.query)));
  })
);

/** GET /api/offices — mounted separately in app.ts for any signed-in user. */
export const officesRouter = Router();
officesRouter.get(
  "/",
  requireAuth,
  asyncHandler(async (_req, res) => {
    const [rows] = await pool.query<RowDataPacket[]>("SELECT id, code, name FROM offices ORDER BY name");
    res.json({ offices: rows });
  })
);
