import { badRequest } from "./http.js";

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function requireString(
  body: Record<string, unknown>,
  field: string,
  { max = 255, min = 1 }: { max?: number; min?: number } = {}
): string {
  const value = body[field];
  if (typeof value !== "string" || value.trim().length < min) {
    throw badRequest(`${field} is required.`);
  }
  const trimmed = value.trim();
  if (trimmed.length > max) throw badRequest(`${field} must be at most ${max} characters.`);
  return trimmed;
}

export function optionalString(
  body: Record<string, unknown>,
  field: string,
  max = 255
): string | undefined {
  const value = body[field];
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") throw badRequest(`${field} must be text.`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw badRequest(`${field} must be at most ${max} characters.`);
  return trimmed || undefined;
}

export function requireEmail(body: Record<string, unknown>, field = "email"): string {
  const email = requireString(body, field, { max: 190 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest("Enter a valid email address.");
  return email;
}

export function requirePassword(body: Record<string, unknown>, field = "password"): string {
  const value = body[field];
  if (typeof value !== "string" || value.length < 8) {
    throw badRequest("Password must be at least 8 characters.");
  }
  if (value.length > 200) throw badRequest("Password is too long.");
  return value;
}

export function oneOf<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    throw badRequest(`${field} must be one of: ${allowed.join(", ")}.`);
  }
  return value as T;
}

export function positiveIntParam(value: unknown, field = "id"): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw badRequest(`Invalid ${field}.`);
  return n;
}
