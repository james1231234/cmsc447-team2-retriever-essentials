import { Router } from "express";
import type { ResultSetHeader } from "mysql2";
import { pool } from "../db.js";
import { asyncHandler } from "../lib/http.js";
import { requireString } from "../lib/validate.js";
import { requireAuth } from "../middleware/auth.js";

/** POST /api/contact  { topic, message } — stores the Contact Us form. */
export const contactRouter = Router();

contactRouter.post(
  "/",
  requireAuth,
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};
    const topic = requireString(body, "topic", { max: 60 });
    const message = requireString(body, "message", { max: 2000 });
    const [result] = await pool.execute<ResultSetHeader>(
      "INSERT INTO contact_messages (user_id, topic, message) VALUES (?, ?, ?)",
      [req.user!.id, topic, message]
    );
    res.status(201).json({ message: "Thanks — the dashboard team will get back to you.", id: result.insertId });
  })
);
