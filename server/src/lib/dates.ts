import { badRequest } from "./http.js";
import { isIsoDate } from "./validate.js";

export interface DateRange {
  start: string; // YYYY-MM-DD inclusive
  end: string; // YYYY-MM-DD inclusive
  label: string; // e.g. "Fall semester 2026"
}

export const PERIODS = ["semester", "30d", "year"] as const;
export type Period = (typeof PERIODS)[number];

export function toIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return toIso(d);
}

export function daysBetween(start: string, end: string): number {
  return Math.round(
    (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000
  );
}

/** Local "today" as YYYY-MM-DD (avoids UTC rolling to tomorrow in the evening). */
export function today(): string {
  const now = new Date();
  return toIso(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
}

/**
 * Resolve a dashboard date-range preset relative to `ref`.
 * Semesters: Spring Jan 1–May 31, Summer Jun 1–Aug 14, Fall Aug 15–Dec 31.
 * Academic year: Aug 1 – Jul 31.
 */
export function resolvePeriod(period: Period, ref: string = today()): DateRange {
  const year = Number(ref.slice(0, 4));
  const md = ref.slice(5);

  if (period === "30d") {
    return { start: addDays(ref, -29), end: ref, label: "Past 30 days" };
  }

  if (period === "year") {
    const startYear = md >= "08-01" ? year : year - 1;
    return {
      start: `${startYear}-08-01`,
      end: `${startYear + 1}-07-31`,
      label: `Academic year ${startYear}–${String(startYear + 1).slice(2)}`,
    };
  }

  if (md <= "05-31") return { start: `${year}-01-01`, end: `${year}-05-31`, label: `Spring semester ${year}` };
  if (md < "08-15") return { start: `${year}-06-01`, end: `${year}-08-14`, label: `Summer session ${year}` };
  return { start: `${year}-08-15`, end: `${year}-12-31`, label: `Fall semester ${year}` };
}

/**
 * Read a date range from query params. Accepts either `start` + `end`
 * (YYYY-MM-DD) or `period` (semester | 30d | year). Defaults to the current semester.
 */
export function rangeFromQuery(query: Record<string, unknown>): DateRange {
  const { start, end, period } = query;

  if (start !== undefined || end !== undefined) {
    return customRange(start, end);
  }

  if (period !== undefined && !PERIODS.includes(period as Period)) {
    throw badRequest(`period must be one of: ${PERIODS.join(", ")}.`);
  }
  return resolvePeriod((period as Period) ?? "semester");
}

export function customRange(start: unknown, end: unknown): DateRange {
  if (!isIsoDate(start) || !isIsoDate(end)) {
    throw badRequest("start and end must be dates in YYYY-MM-DD format.");
  }
  if (start > end) throw badRequest("start must be on or before end.");
  if (daysBetween(start, end) > 366 * 5) throw badRequest("Date range cannot exceed 5 years.");
  return { start, end, label: `${start} to ${end}` };
}

/** The range of equal length immediately before `range`, for % change. */
export function previousRange(range: DateRange): DateRange {
  const length = daysBetween(range.start, range.end) + 1;
  const end = addDays(range.start, -1);
  return { start: addDays(end, -(length - 1)), end, label: "previous period" };
}
