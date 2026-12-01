import type { NextFunction, Request, Response } from "express";
import { can, findUserByToken, type Permission, type UserRow } from "../lib/auth.js";
import { HttpError } from "../lib/http.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: UserRow;
      token?: string;
    }
  }
}

function bearerToken(req: Request): string | undefined {
  const header = req.get("authorization");
  if (!header?.toLowerCase().startsWith("bearer ")) return undefined;
  return header.slice(7).trim() || undefined;
}

/** Require a valid, active session. Sets req.user and req.token. */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = bearerToken(req);
    if (!token) throw new HttpError(401, "Please sign in.");

    const user = await findUserByToken(token);
    if (!user) throw new HttpError(401, "Your session has expired. Please sign in again.");
    if (user.status !== "active") throw new HttpError(403, "This account is suspended.");

    req.user = user;
    req.token = token;
    next();
  } catch (error) {
    next(error);
  }
}

/** Require that the signed-in user's role has `permission`. Use after requireAuth. */
export function requirePermission(permission: Permission) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(new HttpError(401, "Please sign in."));
    if (!can(req.user.role, permission)) {
      return next(new HttpError(403, "You do not have permission to do that."));
    }
    next();
  };
}
