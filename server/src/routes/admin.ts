import { Router } from "express";
import type { ResultSetHeader, RowDataPacket } from "mysql2";
import { pool } from "../db.js";
import {
  ROLES,
  USER_SELECT,
  deleteUserSessions,
  findUserByEmail,
  findUserById,
  hashPassword,
  publicUser,
  type UserRow,
} from "../lib/auth.js";
import { HttpError, asyncHandler, badRequest } from "../lib/http.js";
import {
  oneOf,
  optionalString,
  positiveIntParam,
  requireEmail,
  requirePassword,
  requireString,
} from "../lib/validate.js";
import { requireAuth, requirePermission } from "../middleware/auth.js";

/** Administrator user management. Mounted at /api/admin. */
export const adminRouter = Router();
adminRouter.use(requireAuth, requirePermission("users:manage"));

async function activeAdminCount(): Promise<number> {
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT COUNT(*) AS n FROM users WHERE role = 'Administrator' AND status = 'active'"
  );
  return Number(rows[0]!.n);
}

/** GET /api/admin/users?search=&role=&status= */
adminRouter.get(
  "/users",
  asyncHandler(async (req, res) => {
    const where: string[] = [];
    const params: unknown[] = [];

    if (typeof req.query.search === "string" && req.query.search.trim()) {
      where.push("(u.name LIKE ? OR u.email LIKE ?)");
      const like = `%${req.query.search.trim().replace(/[%_\\]/g, "\\$&")}%`;
      params.push(like, like);
    }
    if (req.query.role !== undefined) {
      where.push("u.role = ?");
      params.push(oneOf(req.query.role, ROLES, "role"));
    }
    if (req.query.status !== undefined) {
      where.push("u.status = ?");
      params.push(oneOf(req.query.status, ["active", "suspended"] as const, "status"));
    }

    const [rows] = await pool.execute<UserRow[]>(
      `${USER_SELECT} ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY u.created_at DESC`,
      params as never[]
    );

    const counts = Object.fromEntries(ROLES.map((r) => [r, 0])) as Record<string, number>;
    for (const row of rows) counts[row.role]! += 1;

    res.json({ users: rows.map(publicUser), total: rows.length, countsByRole: counts });
  })
);

/** POST /api/admin/users  { name, email, password, role, officeId? } */
adminRouter.post(
  "/users",
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};
    const name = requireString(body, "name", { max: 120 });
    const email = requireEmail(body);
    const password = requirePassword(body);
    const role = oneOf(body.role, ROLES, "role");
    const officeId = body.officeId == null ? null : positiveIntParam(body.officeId, "officeId");

    if (await findUserByEmail(email)) throw new HttpError(409, "An account with that email already exists.");

    const [result] = await pool.execute<ResultSetHeader>(
      "INSERT INTO users (name, email, password_hash, role, office_id) VALUES (?, ?, ?, ?, ?)",
      [name, email, await hashPassword(password), role, officeId]
    );
    res.status(201).json({ user: publicUser((await findUserById(result.insertId))!) });
  })
);

/** PATCH /api/admin/users/:id  { name?, role?, status?, officeId? } */
adminRouter.patch(
  "/users/:id",
  asyncHandler(async (req, res) => {
    const id = positiveIntParam(req.params.id);
    const body = req.body ?? {};
    const target = await findUserById(id);
    if (!target) throw new HttpError(404, "User not found.");

    const name = optionalString(body, "name", 120);
    const role = body.role === undefined ? undefined : oneOf(body.role, ROLES, "role");
    const status =
      body.status === undefined ? undefined : oneOf(body.status, ["active", "suspended"] as const, "status");

    const losingAdmin =
      target.role === "Administrator" &&
      target.status === "active" &&
      ((role && role !== "Administrator") || status === "suspended");
    if (losingAdmin && (await activeAdminCount()) <= 1) {
      throw badRequest("You cannot remove the last active administrator.");
    }
    if (id === req.user!.id && status === "suspended") throw badRequest("You cannot suspend yourself.");

    const sets: string[] = [];
    const params: unknown[] = [];
    if (name) (sets.push("name = ?"), params.push(name));
    if (role) (sets.push("role = ?"), params.push(role));
    if (status) (sets.push("status = ?"), params.push(status));
    if (body.officeId !== undefined) {
      sets.push("office_id = ?");
      params.push(body.officeId === null ? null : positiveIntParam(body.officeId, "officeId"));
    }
    if (body.password !== undefined) {
      sets.push("password_hash = ?");
      params.push(await hashPassword(requirePassword(body)));
    }
    if (!sets.length) throw badRequest("Nothing to update.");

    await pool.execute(`UPDATE users SET ${sets.join(", ")} WHERE id = ?`, [...params, id] as never[]);
    if (status === "suspended" || body.password !== undefined) await deleteUserSessions(id);

    res.json({ user: publicUser((await findUserById(id))!) });
  })
);

/** DELETE /api/admin/users/:id */
adminRouter.delete(
  "/users/:id",
  asyncHandler(async (req, res) => {
    const id = positiveIntParam(req.params.id);
    if (id === req.user!.id) throw badRequest("You cannot delete your own account.");

    const target = await findUserById(id);
    if (!target) throw new HttpError(404, "User not found.");
    if (target.role === "Administrator" && target.status === "active" && (await activeAdminCount()) <= 1) {
      throw badRequest("You cannot delete the last active administrator.");
    }

    await pool.execute("DELETE FROM users WHERE id = ?", [id]);
    res.status(204).end();
  })
);
