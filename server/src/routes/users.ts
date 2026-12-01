import { Router } from "express";
import { pool } from "../db.js";
import {
  deleteUserSessions,
  findUserByEmail,
  findUserById,
  hashPassword,
  publicUser,
  verifyPassword,
} from "../lib/auth.js";
import { HttpError, asyncHandler, badRequest } from "../lib/http.js";
import { optionalString, requirePassword } from "../lib/validate.js";
import { requireAuth } from "../middleware/auth.js";

/** Profile, settings and security for the signed-in user. Mounted at /api/users/me. */
export const meRouter = Router();
meRouter.use(requireAuth);

const DEFAULT_PREFERENCES = {
  defaultDashboard: "overview",
  defaultPeriod: "semester",
  emailNotifications: true,
  uploadAlerts: true,
  weeklyDigest: false,
  theme: "light",
  showSensitiveCounts: true,
};
type Preferences = typeof DEFAULT_PREFERENCES;

function readPreferences(raw: unknown): Preferences {
  let parsed: unknown = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = {};
    }
  }
  return { ...DEFAULT_PREFERENCES, ...((parsed as object) ?? {}) };
}

meRouter.get("/", (req, res) => {
  res.json({ user: publicUser(req.user!) });
});

/** PATCH /api/users/me  { name?, email?, officeId? } */
meRouter.patch(
  "/",
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};
    const user = req.user!;
    const name = optionalString(body, "name", 120);
    const email = optionalString(body, "email", 190)?.toLowerCase();

    if (email && email !== user.email) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest("Enter a valid email address.");
      if (user.auth_provider === "myumbc") throw badRequest("myUMBC accounts cannot change email.");
      if (await findUserByEmail(email)) throw new HttpError(409, "That email is already in use.");
    }

    let officeId: number | null | undefined;
    if (body.officeId === null) officeId = null;
    else if (body.officeId !== undefined) {
      officeId = Number(body.officeId);
      if (!Number.isInteger(officeId)) throw badRequest("Invalid officeId.");
    }

    await pool.execute(
      `UPDATE users SET name = COALESCE(?, name), email = COALESCE(?, email),
         office_id = IF(?, ?, office_id) WHERE id = ?`,
      [name ?? null, email ?? null, officeId !== undefined, officeId ?? null, user.id]
    );
    res.json({ user: publicUser((await findUserById(user.id))!) });
  })
);

/** POST /api/users/me/password  { currentPassword, newPassword } — signs out other sessions. */
meRouter.post(
  "/password",
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};
    const user = req.user!;
    const newPassword = requirePassword(body, "newPassword");

    // myUMBC accounts have no local password yet; they may set one.
    if (user.password_hash && !(await verifyPassword(String(body.currentPassword ?? ""), user.password_hash))) {
      throw badRequest("Current password is incorrect.");
    }

    await pool.execute("UPDATE users SET password_hash = ? WHERE id = ?", [
      await hashPassword(newPassword),
      user.id,
    ]);
    await deleteUserSessions(user.id, req.token);
    res.json({ message: "Password updated. Other sessions were signed out." });
  })
);

/** POST /api/users/me/sign-out-everywhere */
meRouter.post(
  "/sign-out-everywhere",
  asyncHandler(async (req, res) => {
    await deleteUserSessions(req.user!.id, req.token);
    res.json({ message: "Signed out of all other sessions." });
  })
);

meRouter.get("/preferences", (req, res) => {
  res.json({ preferences: readPreferences(req.user!.preferences) });
});

/** PUT /api/users/me/preferences  { ...partial preferences } */
meRouter.put(
  "/preferences",
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};
    const next = readPreferences(req.user!.preferences);

    for (const [key, fallback] of Object.entries(DEFAULT_PREFERENCES)) {
      if (!(key in body)) continue;
      const value = body[key];
      if (typeof value !== typeof fallback || (typeof value === "string" && value.length > 40)) {
        throw badRequest(`Invalid value for ${key}.`);
      }
      (next as Record<string, unknown>)[key] = value;
    }

    await pool.execute("UPDATE users SET preferences = ? WHERE id = ?", [
      JSON.stringify(next),
      req.user!.id,
    ]);
    res.json({ preferences: next });
  })
);
