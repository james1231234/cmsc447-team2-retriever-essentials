import path from "node:path";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { parse } from "csv-parse/sync";
import type { PoolConnection, ResultSetHeader } from "mysql2/promise";
import { badRequest } from "./http.js";
import { isIsoDate } from "./validate.js";

/**
 * Upload dataset definitions. Each dataset maps spreadsheet columns to a table.
 * Header names are matched case-insensitively with spaces/punctuation folded to
 * underscores, so "Service Date", "service_date" and "Service_Date" all match.
 */

type Kind = "string" | "date" | "int" | "decimal" | "bool";
interface Column {
  name: string;
  kind: Kind;
  required?: boolean;
  max?: number;
  aliases?: string[];
}

export interface DatasetDef {
  label: string;
  description: string;
  columns: Column[];
  insert: (
    connection: PoolConnection,
    rows: Record<string, unknown>[],
    ctx: { uploadId: number | null; officeId: number | null }
  ) => Promise<{ added: number; skipped: number }>;
}

export const MAX_ROWS = 5000;

async function insertMany(
  connection: PoolConnection,
  table: string,
  columns: string[],
  rows: unknown[][]
): Promise<number> {
  let added = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500);
    const placeholders = chunk.map(() => `(${columns.map(() => "?").join(", ")})`).join(", ");
    const [result] = await connection.query<ResultSetHeader>(
      `INSERT INTO ${table} (${columns.join(", ")}) VALUES ${placeholders}`,
      chunk.flat()
    );
    added += result.affectedRows;
  }
  return added;
}

export const SERVICE_REQUEST_COLUMNS: Column[] = [
  { name: "request_id", kind: "string", required: true, max: 40 },
  { name: "synthetic_student_id", kind: "string", required: true, max: 40, aliases: ["student_id"] },
  { name: "service_date", kind: "date", required: true, aliases: ["date"] },
  { name: "service_category", kind: "string", required: true, max: 100, aliases: ["category"] },
  { name: "service_type", kind: "string", required: true, max: 100 },
  { name: "request_channel", kind: "string", max: 50 },
  { name: "referral_source", kind: "string", max: 100 },
  { name: "urgency", kind: "string", required: true, max: 30 },
  { name: "status", kind: "string", required: true, max: 30 },
  { name: "outcome", kind: "string", max: 100 },
  { name: "repeat_user", kind: "bool" },
  { name: "days_to_resolution", kind: "int" },
  { name: "follow_up_required", kind: "bool" },
];

function termStart(term: string): string | null {
  const match = /^(Spring|Summer|Fall|Winter)\s+(\d{4})$/i.exec(term.trim());
  if (!match) return null;
  const season = match[1]!.toLowerCase();
  const year = match[2]!;
  return { winter: `${year}-01-02`, spring: `${year}-01-01`, summer: `${year}-06-01`, fall: `${year}-08-15` }[season]!;
}

export const DATASETS: Record<string, DatasetDef> = {
  service_requests: {
    label: "Service requests",
    description: "Basic-needs requests (one row per request). Rows whose request_id already exists are skipped.",
    columns: SERVICE_REQUEST_COLUMNS,
    async insert(connection, rows, { uploadId, officeId }) {
      const ids = rows.map((r) => r.request_id as string);
      const existing = new Set<string>();
      for (let i = 0; i < ids.length; i += 500) {
        const chunk = ids.slice(i, i + 500);
        const [found] = await connection.query<(ResultSetHeader & { request_id: string })[]>(
          "SELECT request_id FROM service_requests WHERE request_id IN (?)",
          [chunk]
        );
        for (const row of found as unknown as { request_id: string }[]) existing.add(row.request_id);
      }
      const seen = new Set<string>();
      const fresh = rows.filter((r) => {
        const id = r.request_id as string;
        if (existing.has(id) || seen.has(id)) return false;
        seen.add(id);
        return true;
      });
      const cols = SERVICE_REQUEST_COLUMNS.map((c) => c.name);
      const added = await insertMany(
        connection,
        "service_requests",
        [...cols, "office_id", "upload_id"],
        fresh.map((r) => [...cols.map((c) => r[c] ?? null), officeId, uploadId])
      );
      return { added, skipped: rows.length - added };
    },
  },

  pantry_visits: {
    label: "Pantry visits (PantrySoft export)",
    description: "One row per pantry check-in.",
    columns: [
      { name: "visit_date", kind: "date", required: true, aliases: ["date", "check_in_date"] },
      { name: "patron_category", kind: "string", required: true, max: 60, aliases: ["category", "patron_type"] },
      { name: "synthetic_patron_id", kind: "string", max: 40, aliases: ["patron_id"] },
      { name: "items_taken", kind: "int", required: true, aliases: ["items"] },
      { name: "weight_lbs", kind: "decimal", required: true, aliases: ["weight", "lbs"] },
    ],
    async insert(connection, rows, { uploadId }) {
      const cols = ["visit_date", "patron_category", "synthetic_patron_id", "items_taken", "weight_lbs"];
      const added = await insertMany(
        connection,
        "pantry_visits",
        [...cols, "upload_id"],
        rows.map((r) => [...cols.map((c) => r[c] ?? null), uploadId])
      );
      return { added, skipped: 0 };
    },
  },

  food_donations: {
    label: "Food collected",
    description: "Donations, food drives and purchases, by weight.",
    columns: [
      { name: "donation_date", kind: "date", required: true, aliases: ["date"] },
      { name: "source", kind: "string", required: true, max: 100, aliases: ["donor"] },
      { name: "weight_lbs", kind: "decimal", required: true, aliases: ["weight", "lbs"] },
    ],
    async insert(connection, rows, { uploadId }) {
      const added = await insertMany(
        connection,
        "food_donations",
        ["donation_date", "source", "weight_lbs", "upload_id"],
        rows.map((r) => [r.donation_date, r.source, r.weight_lbs, uploadId])
      );
      return { added, skipped: 0 };
    },
  },

  events: {
    label: "Events & attendance",
    description: "Division events. The office chosen in the upload form is used for every row.",
    columns: [
      { name: "event_name", kind: "string", required: true, max: 150, aliases: ["event", "name"] },
      { name: "event_date", kind: "date", required: true, aliases: ["date"] },
      { name: "attendance", kind: "int", required: true, aliases: ["attendees"] },
      { name: "capacity", kind: "int", aliases: ["expected", "registered"] },
    ],
    async insert(connection, rows, { uploadId, officeId }) {
      if (officeId == null) throw badRequest("Events uploads need an office.");
      const added = await insertMany(
        connection,
        "events",
        ["event_name", "office_id", "event_date", "attendance", "capacity", "upload_id"],
        rows.map((r) => [r.event_name, officeId, r.event_date, r.attendance, r.capacity ?? null, uploadId])
      );
      return { added, skipped: 0 };
    },
  },

  enrollment: {
    label: "Enrollment headcount",
    description: "Headcount by term, level and class year. Re-uploading a term replaces its numbers.",
    columns: [
      { name: "term", kind: "string", required: true, max: 20 },
      { name: "level", kind: "string", required: true, max: 20 },
      { name: "class_year", kind: "string", required: true, max: 30 },
      { name: "headcount", kind: "int", required: true },
    ],
    async insert(connection, rows, { uploadId }) {
      let added = 0;
      for (const r of rows) {
        await connection.execute(
          `INSERT INTO enrollment (term, term_start, level, class_year, headcount, upload_id)
           VALUES (?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE headcount = VALUES(headcount), upload_id = VALUES(upload_id)`,
          [r.term, termStart(r.term as string), r.level, r.class_year, r.headcount, uploadId] as (string | number | null)[]
        );
        added++;
      }
      return { added, skipped: 0 };
    },
  },
};

export const DATASET_TYPES = Object.keys(DATASETS);

// ---------- parsing ----------

export function normalizeHeader(header: unknown): string {
  return String(header ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/** Unwrap ExcelJS rich values (formulas, rich text, hyperlinks) to a plain value. */
function cellValue(value: unknown): unknown {
  if (value && typeof value === "object" && !(value instanceof Date)) {
    const v = value as Record<string, unknown>;
    if ("result" in v) return cellValue(v.result);
    if ("richText" in v && Array.isArray(v.richText)) {
      return (v.richText as { text: string }[]).map((t) => t.text).join("");
    }
    if ("text" in v) return v.text;
    if ("error" in v) return null;
  }
  return value;
}

interface RawTable {
  headers: string[];
  rows: unknown[][];
  sheet?: string;
}

/**
 * Some exporters (e.g. .NET Open XML SDK) write byte-order marks and absolute
 * relationship targets like Target="/xl/workbook.xml", which ExcelJS can't read.
 * Strip the BOMs and rewrite targets relative to the part that owns the .rels file.
 */
const PREFIXABLE_NAMESPACES = [
  "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
  "http://schemas.openxmlformats.org/package/2006/relationships",
  "http://schemas.openxmlformats.org/package/2006/content-types",
];

async function normalizeXlsx(buffer: Buffer): Promise<Buffer> {
  const zip = await JSZip.loadAsync(buffer);
  let changed = false;
  for (const name of Object.keys(zip.files)) {
    if (zip.files[name]!.dir || !/\.(xml|rels)$/.test(name)) continue;
    let xml = await zip.file(name)!.async("string");
    // A UTF-8 byte-order mark before <?xml breaks ExcelJS's parser.
    if (xml.charCodeAt(0) === 0xfeff) {
      xml = xml.slice(1);
      changed = true;
    }
    // ExcelJS only understands the default namespace (<workbook>), not a
    // prefixed one (<x:workbook>). Drop the prefix for the core namespaces.
    for (const ns of PREFIXABLE_NAMESPACES) {
      const match = new RegExp(`xmlns:([A-Za-z_][\\w.-]*)="${ns.replace(/[./]/g, "\\$&")}"`).exec(xml);
      if (!match || new RegExp(`xmlns="${ns.replace(/[./]/g, "\\$&")}"`).test(xml)) continue;
      const p = match[1]!;
      xml = xml
        .replace(new RegExp(`(</?)${p}:`, "g"), "$1")
        .replace(`xmlns:${p}="${ns}"`, `xmlns="${ns}"`);
      changed = true;
    }
    if (name.endsWith(".rels")) {
      const sourceDir = path.posix.dirname(path.posix.dirname(name)); // "xl/_rels/x.rels" -> "xl"
      xml = xml.replace(/Target="\/([^"]+)"/g, (_m, target: string) => {
        changed = true;
        return `Target="${path.posix.relative(sourceDir === "." ? "" : sourceDir, target)}"`;
      });
    }
    zip.file(name, xml);
  }
  return changed ? zip.generateAsync({ type: "nodebuffer" }) : buffer;
}

async function readXlsx(buffer: Buffer): Promise<RawTable[]> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load((await normalizeXlsx(buffer)) as unknown as ArrayBuffer);
  } catch {
    throw badRequest("Could not read the Excel file. Make sure it is a valid .xlsx file.");
  }
  const tables: RawTable[] = [];
  workbook.eachSheet((sheet) => {
    const values: unknown[][] = [];
    sheet.eachRow({ includeEmpty: false }, (row) => {
      const cells = (row.values as unknown[]).slice(1).map(cellValue);
      values.push(cells);
    });
    if (values.length) {
      tables.push({ headers: values[0]!.map(normalizeHeader), rows: values.slice(1), sheet: sheet.name });
    }
  });
  return tables;
}

function readCsv(buffer: Buffer): RawTable[] {
  let rows: string[][];
  try {
    rows = parse(buffer, { bom: true, skip_empty_lines: true, trim: true, relax_column_count: true });
  } catch {
    throw badRequest("Could not read the CSV file. Check that it is comma-separated with a header row.");
  }
  if (!rows.length) return [];
  return [{ headers: rows[0]!.map(normalizeHeader), rows: rows.slice(1) }];
}

function resolveColumnIndexes(headers: string[], def: DatasetDef): Map<string, number> | null {
  const map = new Map<string, number>();
  for (const column of def.columns) {
    const names = [column.name, ...(column.aliases ?? [])];
    const index = headers.findIndex((h) => names.includes(h));
    if (index >= 0) map.set(column.name, index);
  }
  return def.columns.every((c) => !c.required || map.has(c.name)) ? map : null;
}

function excelSerialToIso(serial: number): string {
  return new Date(Math.round((serial - 25569) * 86_400_000)).toISOString().slice(0, 10);
}

function coerce(raw: unknown, column: Column): { value?: unknown; error?: string } {
  const empty = raw === null || raw === undefined || (typeof raw === "string" && raw.trim() === "");
  if (empty) return column.required ? { error: `${column.name} is required` } : { value: null };

  switch (column.kind) {
    case "string": {
      const text = String(raw).trim();
      if (column.max && text.length > column.max) return { error: `${column.name} is longer than ${column.max} characters` };
      return { value: text };
    }
    case "date": {
      if (raw instanceof Date) return { value: raw.toISOString().slice(0, 10) };
      if (typeof raw === "number") return { value: excelSerialToIso(raw) };
      const text = String(raw).trim();
      if (isIsoDate(text)) return { value: text };
      const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
      if (us) {
        const iso = `${us[3]}-${us[1]!.padStart(2, "0")}-${us[2]!.padStart(2, "0")}`;
        if (isIsoDate(iso)) return { value: iso };
      }
      return { error: `${column.name} must be a date (YYYY-MM-DD or MM/DD/YYYY)` };
    }
    case "int": {
      const n = Number(String(raw).replace(/,/g, ""));
      if (!Number.isInteger(n) || n < 0 || n > 2_147_483_647) return { error: `${column.name} must be a whole number` };
      return { value: n };
    }
    case "decimal": {
      const n = Number(String(raw).replace(/,/g, ""));
      if (!Number.isFinite(n) || n < 0 || n > 99_999_999) return { error: `${column.name} must be a number` };
      return { value: Math.round(n * 100) / 100 };
    }
    case "bool": {
      const text = String(raw).trim().toLowerCase();
      if (["1", "yes", "y", "true"].includes(text)) return { value: 1 };
      if (["0", "no", "n", "false"].includes(text)) return { value: 0 };
      return { error: `${column.name} must be Yes/No or 1/0` };
    }
  }
}

export interface ParsedDataset {
  rows: Record<string, unknown>[];
  sheet?: string;
}

/**
 * Parse an uploaded CSV/XLSX into validated rows for `datasetType`.
 * Throws a 400 with row-level `details` if anything is invalid.
 */
export async function parseDatasetFile(
  buffer: Buffer,
  filename: string,
  datasetType: string
): Promise<ParsedDataset> {
  const def = DATASETS[datasetType];
  if (!def) throw badRequest(`Unknown dataset type. Use one of: ${DATASET_TYPES.join(", ")}.`);

  const lower = filename.toLowerCase();
  let tables: RawTable[];
  if (lower.endsWith(".xlsx")) tables = await readXlsx(buffer);
  else if (lower.endsWith(".csv")) tables = readCsv(buffer);
  else throw badRequest("Upload a .csv or .xlsx file.");

  let table: RawTable | undefined;
  let indexes: Map<string, number> | null = null;
  for (const candidate of tables) {
    indexes = resolveColumnIndexes(candidate.headers, def);
    if (indexes) {
      table = candidate;
      break;
    }
  }
  if (!table || !indexes) {
    const required = def.columns.filter((c) => c.required).map((c) => c.name);
    throw badRequest(`The file is missing required columns for ${def.label}.`, {
      requiredColumns: required,
      optionalColumns: def.columns.filter((c) => !c.required).map((c) => c.name),
    });
  }

  const dataRows = table.rows.filter((r) => r.some((v) => v !== null && v !== undefined && String(v).trim() !== ""));
  if (!dataRows.length) throw badRequest("The file has a header row but no data.");
  if (dataRows.length > MAX_ROWS) throw badRequest(`Files can have at most ${MAX_ROWS} rows.`);

  const errors: { row: number; message: string }[] = [];
  const rows: Record<string, unknown>[] = [];
  dataRows.forEach((raw, i) => {
    const out: Record<string, unknown> = {};
    for (const column of def.columns) {
      const index = indexes!.get(column.name);
      const result = coerce(index === undefined ? null : raw[index], column);
      if (result.error) errors.push({ row: i + 2, message: result.error });
      else out[column.name] = result.value;
    }
    if (datasetType === "enrollment") {
      if (out.term && !termStart(out.term as string)) errors.push({ row: i + 2, message: 'term must look like "Fall 2026"' });
      if (out.level) {
        const level = String(out.level).toLowerCase();
        if (!["undergraduate", "graduate"].includes(level)) errors.push({ row: i + 2, message: "level must be undergraduate or graduate" });
        out.level = level;
      }
    }
    rows.push(out);
  });

  if (errors.length) {
    throw badRequest(`Found ${errors.length} problem(s) in the file. Nothing was imported.`, {
      errors: errors.slice(0, 25),
      sheet: table.sheet,
    });
  }
  return { rows, sheet: table.sheet };
}

/** CSV header line users can download as an upload template. */
export function templateCsv(datasetType: string): string | undefined {
  const def = DATASETS[datasetType];
  return def ? def.columns.map((c) => c.name).join(",") + "\r\n" : undefined;
}
