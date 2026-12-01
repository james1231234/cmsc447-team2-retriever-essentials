import { Router } from "express";
import multer from "multer";
import type { ResultSetHeader, RowDataPacket } from "mysql2";
import { config } from "../config.js";
import { pool, withTransaction } from "../db.js";
import { can } from "../lib/auth.js";
import { DATASETS, DATASET_TYPES, parseDatasetFile, templateCsv } from "../lib/datasets.js";
import { HttpError, asyncHandler, badRequest } from "../lib/http.js";
import { isIsoDate, oneOf, optionalString, positiveIntParam } from "../lib/validate.js";
import { requireAuth, requirePermission } from "../middleware/auth.js";

export const uploadsRouter = Router();
uploadsRouter.use(requireAuth);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadBytes, files: 1 },
});

const DATA_TABLES = ["service_requests", "pantry_visits", "food_donations", "events", "enrollment"];

/** GET /api/uploads/datasets — what the upload modal needs: dataset types, columns, offices. */
uploadsRouter.get(
  "/datasets",
  asyncHandler(async (_req, res) => {
    const [offices] = await pool.query<RowDataPacket[]>("SELECT id, code, name FROM offices ORDER BY name");
    res.json({
      datasets: DATASET_TYPES.map((type) => ({
        type,
        label: DATASETS[type]!.label,
        description: DATASETS[type]!.description,
        requiredColumns: DATASETS[type]!.columns.filter((c) => c.required).map((c) => c.name),
        optionalColumns: DATASETS[type]!.columns.filter((c) => !c.required).map((c) => c.name),
        templateUrl: `/api/uploads/templates/${type}`,
      })),
      offices,
      acceptedFileTypes: [".csv", ".xlsx"],
      maxFileSizeMb: config.maxUploadBytes / 1024 / 1024,
    });
  })
);

/** GET /api/uploads/templates/:type — blank CSV with the right headers. */
uploadsRouter.get("/templates/:type", (req, res, next) => {
  const csv = templateCsv(req.params.type);
  if (!csv) return next(new HttpError(404, "Unknown dataset type."));
  res.attachment(`${req.params.type}_template.csv`).type("text/csv").send(csv);
});

/**
 * POST /api/uploads  (multipart/form-data)
 *   file         .csv or .xlsx
 *   datasetType  service_requests | pantry_visits | food_donations | events | enrollment
 *   officeId     office the data belongs to (or officeCode)
 *   periodStart, periodEnd  optional YYYY-MM-DD reporting period
 *   notes        optional
 */
uploadsRouter.post(
  "/",
  requirePermission("data:upload"),
  upload.single("file"),
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const file = req.file;
    if (!file) throw badRequest("Choose a file to upload.");

    const datasetType = oneOf(body.datasetType, DATASET_TYPES, "datasetType");

    let officeId: number | undefined;
    if (body.officeId) officeId = positiveIntParam(body.officeId, "officeId");
    else if (typeof body.officeCode === "string") {
      const [rows] = await pool.execute<RowDataPacket[]>("SELECT id FROM offices WHERE code = ?", [body.officeCode]);
      officeId = rows[0]?.id;
    }
    if (!officeId) throw badRequest("Choose which office this data is for.");
    const [office] = await pool.execute<RowDataPacket[]>("SELECT id, name FROM offices WHERE id = ?", [officeId]);
    if (!office.length) throw badRequest("Unknown office.");

    const periodStart = (body.periodStart || null) as string | null;
    const periodEnd = (body.periodEnd || null) as string | null;
    if ((periodStart && !isIsoDate(periodStart)) || (periodEnd && !isIsoDate(periodEnd))) {
      throw badRequest("Reporting period dates must be YYYY-MM-DD.");
    }
    if (periodStart && periodEnd && periodStart > periodEnd) throw badRequest("Period start must be before period end.");
    const notes = optionalString(body, "notes", 500) ?? null;
    const filename = file.originalname.slice(0, 255);

    const logUpload = (status: "processed" | "failed", added = 0, skipped = 0, error: string | null = null) =>
      pool.execute<ResultSetHeader>(
        `INSERT INTO uploads (user_id, office_id, dataset_type, original_filename, file_size,
           period_start, period_end, notes, status, rows_added, rows_skipped, error_message)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [req.user!.id, officeId, datasetType, filename, file.size, periodStart, periodEnd, notes, status, added, skipped, error]
      );

    let parsed;
    try {
      parsed = await parseDatasetFile(file.buffer, filename, datasetType);
    } catch (error) {
      if (error instanceof HttpError) await logUpload("failed", 0, 0, error.message.slice(0, 1000));
      throw error;
    }

    const result = await withTransaction(async (connection) => {
      const [log] = await connection.execute<ResultSetHeader>(
        `INSERT INTO uploads (user_id, office_id, dataset_type, original_filename, file_size,
           period_start, period_end, notes, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'processed')`,
        [req.user!.id, officeId, datasetType, filename, file.size, periodStart, periodEnd, notes]
      );
      const counts = await DATASETS[datasetType]!.insert(connection, parsed.rows, {
        uploadId: log.insertId,
        officeId: officeId!,
      });
      await connection.execute("UPDATE uploads SET rows_added = ?, rows_skipped = ? WHERE id = ?", [
        counts.added,
        counts.skipped,
        log.insertId,
      ]);
      return { uploadId: log.insertId, ...counts };
    });

    res.status(201).json({
      message: `Imported ${result.added} row(s) for ${office[0]!.name}.`,
      uploadId: result.uploadId,
      datasetType,
      office: office[0],
      rowsAdded: result.added,
      rowsSkipped: result.skipped,
      sheet: parsed.sheet,
    });
  })
);

/** GET /api/uploads?limit=50 — upload history (own uploads; Leadership/Admin see all). */
uploadsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const all = can(req.user!.role, "upload:read-all");
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT up.id, up.dataset_type AS datasetType, up.original_filename AS filename, up.file_size AS fileSize,
              DATE_FORMAT(up.period_start, '%Y-%m-%d') AS periodStart, DATE_FORMAT(up.period_end, '%Y-%m-%d') AS periodEnd,
              up.notes, up.status, up.rows_added AS rowsAdded, up.rows_skipped AS rowsSkipped,
              up.error_message AS errorMessage, up.created_at AS createdAt,
              o.id AS officeId, o.name AS officeName, u.id AS userId, u.name AS userName
       FROM uploads up
       JOIN offices o ON o.id = up.office_id
       LEFT JOIN users u ON u.id = up.user_id
       ${all ? "" : "WHERE up.user_id = ?"}
       ORDER BY up.created_at DESC, up.id DESC
       LIMIT ${limit}`,
      all ? [] : [req.user!.id]
    );
    res.json({ uploads: rows });
  })
);

/** DELETE /api/uploads/:id — undo an upload and remove the rows it added (uploader or admin). */
uploadsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = positiveIntParam(req.params.id);
    const [rows] = await pool.execute<RowDataPacket[]>("SELECT id, user_id FROM uploads WHERE id = ?", [id]);
    if (!rows.length) throw new HttpError(404, "Upload not found.");
    const isOwner = rows[0]!.user_id === req.user!.id && can(req.user!.role, "data:upload");
    if (!isOwner && !can(req.user!.role, "users:manage")) {
      throw new HttpError(403, "Only the uploader or an administrator can remove this upload.");
    }

    const removed = await withTransaction(async (connection) => {
      let total = 0;
      for (const table of DATA_TABLES) {
        const [result] = await connection.execute<ResultSetHeader>(`DELETE FROM ${table} WHERE upload_id = ?`, [id]);
        total += result.affectedRows;
      }
      await connection.execute("DELETE FROM uploads WHERE id = ?", [id]);
      return total;
    });
    res.json({ message: `Upload removed along with ${removed} row(s).`, rowsRemoved: removed });
  })
);
