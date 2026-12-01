import { Router } from "express";
import type { ResultSetHeader } from "mysql2";
import { config } from "../config.js";
import { pool } from "../db.js";
import {
  ROLES,
  clearFailures,
  createSession,
  deleteSession,
  findUserByEmail,
  findUserById,
  hashPassword,
  isLockedOut,
  publicUser,
  recordFailure,
  verifyPassword,
  type Role,
} from "../lib/auth.js";
import { HttpError, asyncHandler } from "../lib/http.js";
import { oneOf, requireEmail, requirePassword, requireString } from "../lib/validate.js";
import { requireAuth } from "../middleware/auth.js";

export const authRouter = Router();

async function startSession(userId: number, remember: boolean) {
  await pool.execute("UPDATE users SET last_login_at = NOW() WHERE id = ?", [userId]);
  const session = await createSession(userId, remember ? config.rememberMeHours : config.sessionHours);
  const user = await findUserById(userId);
  return { ...session, user: publicUser(user!) };
}

/** POST /api/auth/register  { name, email, password, role? } */
authRouter.post(
  "/register",
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};
    const name = requireString(body, "name", { max: 120 });
    const email = requireEmail(body);
    const password = requirePassword(body);

    let role: Role = "Viewer";
    if (config.demoRoleSelection && body.role !== undefined) {
      role = oneOf(body.role, ROLES, "role");
    }

    if (await findUserByEmail(email)) {
      throw new HttpError(409, "An account with that email already exists.");
    }

    const [result] = await pool.execute<ResultSetHeader>(
      "INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)",
      [name, email, await hashPassword(password), role]
    );

    res.status(201).json(await startSession(result.insertId, body.remember === true));
  })
);

/** POST /api/auth/login  { email, password, remember? } */
authRouter.post(
  "/login",
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};
    const email = requireEmail(body);
    const password = typeof body.password === "string" ? body.password : "";
    const throttleKey = `${email}|${req.ip}`;

    if (isLockedOut(throttleKey)) {
      throw new HttpError(429, "Too many failed sign-in attempts. Try again in 15 minutes.");
    }

    const user = await findUserByEmail(email);
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      recordFailure(throttleKey);
      throw new HttpError(401, "Incorrect email or password.");
    }
    if (user.status !== "active") throw new HttpError(403, "This account is suspended.");

    clearFailures(throttleKey);
    res.json(await startSession(user.id, body.remember === true));
  })
);

/**
 * POST /api/auth/myumbc  { email, name? }
 * DEMO ONLY. Real myUMBC sign-in is SAML/Shibboleth through DoIT and can't be
 * wired up without a registered service provider. With DEMO_MYUMBC_LOGIN=true
 * this signs in (or creates) a @umbc.edu account without a password.
 */
authRouter.post(
  "/myumbc",
  asyncHandler(async (req, res) => {
    if (!config.demoMyUmbc) {
      throw new HttpError(501, "myUMBC sign-in is not configured on this server.");
    }
    const body = req.body ?? {};
    const email = requireEmail(body);
    if (!email.endsWith("@umbc.edu")) throw new HttpError(400, "Use your @umbc.edu email address.");

    let user = await findUserByEmail(email);
    if (!user) {
      const name =
        typeof body.name === "string" && body.name.trim()
          ? body.name.trim().slice(0, 120)
          : email.split("@")[0]!;
      const [result] = await pool.execute<ResultSetHeader>(
        "INSERT INTO users (name, email, role, auth_provider) VALUES (?, ?, 'User', 'myumbc')",
        [name, email]
      );
      user = await findUserById(result.insertId);
    }
    if (user!.status !== "active") throw new HttpError(403, "This account is suspended.");

    res.json(await startSession(user!.id, body.remember === true));
  })
);

/** POST /api/auth/logout */
authRouter.post(
  "/logout",
  requireAuth,
  asyncHandler(async (req, res) => {
    await deleteSession(req.token!);
    res.status(204).end();
  })
);

/** GET /api/auth/me */
authRouter.get("/me", requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user!) });
});
