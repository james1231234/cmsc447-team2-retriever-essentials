import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { RowDataPacket } from "mysql2";
import { pool } from "../db.js";

const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: Buffer,
  keylen: number
) => Promise<Buffer>;

export const ROLES = ["User", "Viewer", "Leadership", "Administrator"] as const;
export type Role = (typeof ROLES)[number];

/**
 * What each role may do. Change this table to change access rules everywhere.
 *  - Viewer: read dashboards and export reports
 *  - User: + upload data and add service requests
 *  - Leadership: same as User (cross-office view is implicit; all data is shared)
 *  - Administrator: everything, including user management
 */
export const PERMISSIONS = {
  "dashboard:read": ["Viewer", "User", "Leadership", "Administrator"],
  "report:create": ["Viewer", "User", "Leadership", "Administrator"],
  "data:upload": ["User", "Leadership", "Administrator"],
  "upload:read-all": ["Leadership", "Administrator"],
  "users:manage": ["Administrator"],
} as const satisfies Record<string, readonly Role[]>;
export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly Role[]).includes(role);
}

export function permissionsFor(role: Role): Permission[] {
  return (Object.keys(PERMISSIONS) as Permission[]).filter((p) => can(role, p));
}

// ---------- passwords ----------

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${key.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  if (!stored) return false;
  const [scheme, saltHex, keyHex] = stored.split("$");
  if (scheme !== "scrypt" || !saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex, "hex");
  const actual = await scryptAsync(password, Buffer.from(saltHex, "hex"), expected.length);
  return timingSafeEqual(expected, actual);
}

// ---------- sessions ----------

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function createSession(userId: number, hours: number) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + hours * 3_600_000);
  await pool.execute("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)", [
    hashToken(token),
    userId,
    expiresAt,
  ]);
  return { token, expiresAt: expiresAt.toISOString() };
}

export async function deleteSession(token: string) {
  await pool.execute("DELETE FROM sessions WHERE token_hash = ?", [hashToken(token)]);
}

export async function deleteUserSessions(userId: number, exceptToken?: string) {
  if (exceptToken) {
    await pool.execute("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?", [
      userId,
      hashToken(exceptToken),
    ]);
  } else {
    await pool.execute("DELETE FROM sessions WHERE user_id = ?", [userId]);
  }
}

// ---------- user shape ----------

export interface UserRow extends RowDataPacket {
  id: number;
  name: string;
  email: string;
  password_hash: string | null;
  role: Role;
  status: "active" | "suspended";
  auth_provider: "local" | "myumbc";
  office_id: number | null;
  office_name: string | null;
  preferences: unknown;
  last_login_at: Date | null;
  created_at: Date;
}

export const USER_SELECT = `
  SELECT u.id, u.name, u.email, u.password_hash, u.role, u.status, u.auth_provider,
         u.office_id, o.name AS office_name, u.preferences, u.last_login_at, u.created_at
  FROM users u LEFT JOIN offices o ON o.id = u.office_id`;

/** Public view of a user — never includes the password hash. */
export function publicUser(row: UserRow) {
  const initials = row.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    initials,
    role: row.role,
    status: row.status,
    authProvider: row.auth_provider,
    officeId: row.office_id,
    officeName: row.office_name,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
    permissions: permissionsFor(row.role),
  };
}

export async function findUserByEmail(email: string): Promise<UserRow | undefined> {
  const [rows] = await pool.execute<UserRow[]>(`${USER_SELECT} WHERE u.email = ?`, [email]);
  return rows[0];
}

export async function findUserById(id: number): Promise<UserRow | undefined> {
  const [rows] = await pool.execute<UserRow[]>(`${USER_SELECT} WHERE u.id = ?`, [id]);
  return rows[0];
}

export async function findUserByToken(token: string): Promise<UserRow | undefined> {
  const [rows] = await pool.execute<UserRow[]>(
    `${USER_SELECT} JOIN sessions s ON s.user_id = u.id
     WHERE s.token_hash = ? AND s.expires_at > NOW()`,
    [hashToken(token)]
  );
  return rows[0];
}

// ---------- login throttling (in-memory, per email + IP) ----------

const failures = new Map<string, { count: number; until: number }>();
const MAX_FAILURES = 8;
const WINDOW_MS = 15 * 60_000;

export function isLockedOut(key: string): boolean {
  const entry = failures.get(key);
  if (!entry) return false;
  if (Date.now() > entry.until) {
    failures.delete(key);
    return false;
  }
  return entry.count >= MAX_FAILURES;
}

export function recordFailure(key: string) {
  const entry = failures.get(key);
  if (!entry || Date.now() > entry.until) {
    failures.set(key, { count: 1, until: Date.now() + WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

export function clearFailures(key: string) {
  failures.delete(key);
}
