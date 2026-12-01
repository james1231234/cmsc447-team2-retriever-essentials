/**
 * Create the database, apply sql/schema.sql and load synthetic demo data.
 *
 *   npm run db:setup           create tables + seed (skips seeding tables that already have data)
 *   npm run db:setup -- --reset   drop everything first, then rebuild
 *
 * All seeded data is synthetic. Demo accounts use the password in DEMO_PASSWORD below.
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import mysql from "mysql2/promise";
import { config } from "../config.js";
import { hashPassword } from "../lib/auth.js";
import { DATASETS, parseDatasetFile } from "../lib/datasets.js";
import { addDays, today } from "../lib/dates.js";

export const DEMO_PASSWORD = "Retriever2026!";

export const DEMO_USERS = [
  { name: "Ada Administrator", email: "admin@umbc.edu", role: "Administrator", office: "dean_of_students" },
  { name: "Lee Leadership", email: "leadership@umbc.edu", role: "Leadership", office: "dean_of_students" },
  { name: "Uma User", email: "user@umbc.edu", role: "User", office: "retriever_essentials" },
  { name: "Vic Viewer", email: "viewer@umbc.edu", role: "Viewer", office: "campus_life" },
] as const;

const OFFICES = [
  ["dean_of_students", "Dean of Students"],
  ["retriever_essentials", "Retriever Essentials"],
  ["retriever_care", "Retriever CARE"],
  ["campus_life", "Campus Life"],
  ["career_center", "Career Center"],
  ["graduate_student_life", "Graduate Student Life"],
] as const;

const TABLES_DROP_ORDER = [
  "contact_messages", "reports", "enrollment", "events", "food_donations", "pantry_visits",
  "service_requests", "uploads", "sessions", "users", "offices",
];

/** Small deterministic PRNG so every teammate gets identical demo data. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(447);
const between = (min: number, max: number) => Math.floor(min + rand() * (max - min + 1));
function pick<T>(items: readonly (readonly [T, number])[]): T {
  const total = items.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [item, weight] of items) if ((r -= weight) <= 0) return item;
  return items[items.length - 1]![0];
}

/** 1 during the semester, lower during breaks, 0 on weekends. */
function activity(iso: string): number {
  const day = new Date(`${iso}T00:00:00Z`).getUTCDay();
  if (day === 0 || day === 6) return 0;
  const md = iso.slice(5);
  if (md >= "12-20" || md <= "01-25") return 0.25; // winter break
  if (md >= "05-20" && md <= "08-24") return 0.35; // summer
  if (md >= "03-14" && md <= "03-22") return 0.4; // spring break
  if (md >= "11-25" && md <= "11-29") return 0.3; // thanksgiving
  return 1;
}

async function main() {
  const reset = process.argv.includes("--reset");
  const root = await mysql.createConnection({ ...config.db, database: undefined, multipleStatements: true });
  await root.query(`CREATE DATABASE IF NOT EXISTS \`${config.db.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await root.end();

  const db = await mysql.createConnection({ ...config.db, multipleStatements: true, dateStrings: ["DATE"] });
  if (reset) {
    console.log("Dropping existing tables…");
    await db.query("SET FOREIGN_KEY_CHECKS = 0");
    for (const t of TABLES_DROP_ORDER) await db.query(`DROP TABLE IF EXISTS ${t}`);
    await db.query("SET FOREIGN_KEY_CHECKS = 1");
  }

  const schema = await readFile(fileURLToPath(new URL("../../sql/schema.sql", import.meta.url)), "utf8");
  await db.query(schema);
  console.log("Schema applied.");

  const isEmpty = async (table: string) => {
    const [rows] = await db.query<mysql.RowDataPacket[]>(`SELECT COUNT(*) AS n FROM ${table}`);
    return Number(rows[0]!.n) === 0;
  };

  // Offices
  for (const [code, name] of OFFICES) {
    await db.execute("INSERT IGNORE INTO offices (code, name) VALUES (?, ?)", [code, name]);
  }
  const [officeRows] = await db.query<mysql.RowDataPacket[]>("SELECT id, code FROM offices");
  const officeId = Object.fromEntries(officeRows.map((o) => [o.code, o.id])) as Record<string, number>;

  // Demo users
  const hash = await hashPassword(DEMO_PASSWORD);
  for (const u of DEMO_USERS) {
    await db.execute(
      "INSERT IGNORE INTO users (name, email, password_hash, role, office_id) VALUES (?, ?, ?, ?, ?)",
      [u.name, u.email, hash, u.role, officeId[u.office]]
    );
  }
  console.log(`Demo users ready (password: ${DEMO_PASSWORD}).`);

  const end = today();
  const start = "2025-08-01";

  // Service requests from the team's synthetic dataset
  if (await isEmpty("service_requests")) {
    const file = process.env.DATA_FILE || fileURLToPath(new URL("../../../data/retriever_essentials_demo_dataset.xlsx", import.meta.url));
    try {
      const buffer = await readFile(file);
      if (buffer.subarray(0, 4).toString() === "vers") {
        throw new Error("the .xlsx is a Git LFS pointer — run `git lfs pull` first");
      }
      const { rows } = await parseDatasetFile(buffer, file, "service_requests");
      const pool = mysql.createPool({ ...config.db, connectionLimit: 1 });
      const conn = await pool.getConnection();
      const { added } = await DATASETS.service_requests!.insert(conn, rows, { uploadId: null, officeId: officeId.retriever_essentials! });
      conn.release();
      await pool.end();
      console.log(`Loaded ${added} service requests from ${file.split("/").pop()}.`);
    } catch (error) {
      console.warn(`Skipped service requests: ${(error as Error).message}`);
    }
  }

  // Pantry visits
  if (await isEmpty("pantry_visits")) {
    const categories = [
      ["Undergraduate Student", 53.5], ["Graduate Student", 19.1], ["Community Member", 16],
      ["Faculty / Staff", 8.2], ["Other / Unreported", 3.2],
    ] as const;
    const patrons = Array.from({ length: 1900 }, (_, i) => ({
      id: `DEMO-P${String(i + 1).padStart(4, "0")}`,
      category: pick(categories),
    }));
    const rows: unknown[][] = [];
    for (let d = start; d <= end; d = addDays(d, 1)) {
      const a = activity(d);
      if (!a) continue;
      const growth = 0.85 + 0.3 * (rows.length / 12000); // slow upward trend
      const count = Math.round(between(22, 40) * a * growth);
      for (let i = 0; i < count; i++) {
        const p = patrons[Math.floor(rand() ** 1.6 * patrons.length)]!; // some patrons return often
        const items = between(4, 18);
        rows.push([d, p.category, p.id, items, Math.round(items * (1.1 + rand() * 0.6) * 10) / 10]);
      }
    }
    for (let i = 0; i < rows.length; i += 1000) {
      await db.query("INSERT INTO pantry_visits (visit_date, patron_category, synthetic_patron_id, items_taken, weight_lbs) VALUES ?", [rows.slice(i, i + 1000)]);
    }
    console.log(`Generated ${rows.length} pantry visits.`);
  }

  // Food collected
  if (await isEmpty("food_donations")) {
    const sources = [
      ["Maryland Food Bank", 40], ["Campus food drives", 20], ["Community donors", 15],
      ["Grocery rescue", 15], ["Purchased", 10],
    ] as const;
    const rows: unknown[][] = [];
    for (let d = start; d <= end; d = addDays(d, 1)) {
      const a = activity(d);
      if (!a || rand() > 0.75) continue;
      rows.push([d, pick(sources), Math.round(between(300, 1250) * Math.max(a, 0.4) * 10) / 10]);
    }
    await db.query("INSERT INTO food_donations (donation_date, source, weight_lbs) VALUES ?", [rows]);
    console.log(`Generated ${rows.length} food donation records.`);
  }

  // Events
  if (await isEmpty("events")) {
    const templates: [string, string, number, number][] = [
      ["Welcome Week Social", "campus_life", 250, 420], ["Career Connections", "career_center", 150, 300],
      ["Retriever Pantry Pop-up", "retriever_essentials", 120, 220], ["Graduate Coffee Hour", "graduate_student_life", 60, 160],
      ["Basic Needs Info Session", "retriever_care", 25, 80], ["Resume Workshop", "career_center", 30, 90],
      ["Dean's Open Hours", "dean_of_students", 15, 50], ["Grocery Skills Workshop", "retriever_essentials", 20, 60],
      ["Late Night Breakfast", "campus_life", 200, 500], ["Wellness Wednesday", "dean_of_students", 40, 120],
      ["Grad Research Mixer", "graduate_student_life", 50, 140], ["Club Fair", "campus_life", 300, 650],
    ];
    const rows: unknown[][] = [];
    for (let d = start; d <= end; d = addDays(d, 1)) {
      const a = activity(d);
      if (!a) continue;
      const count = Math.round(between(0, 4) * a);
      for (let i = 0; i < count; i++) {
        const [name, office, lo, hi] = templates[between(0, templates.length - 1)]!;
        const capacity = Math.round(hi * 1.1);
        rows.push([name, officeId[office], d, between(lo, hi), capacity]);
      }
    }
    await db.query("INSERT INTO events (event_name, office_id, event_date, attendance, capacity) VALUES ?", [rows]);
    console.log(`Generated ${rows.length} events.`);
  }

  // Enrollment
  if (await isEmpty("enrollment")) {
    const terms: [string, string, number][] = [
      ["Fall 2025", "2025-08-15", 13760], ["Spring 2026", "2026-01-01", 13240], ["Fall 2026", "2026-08-15", 13991],
    ];
    const split: [string, "undergraduate" | "graduate", number][] = [
      ["First-year", "undergraduate", 0.21], ["Sophomore", "undergraduate", 0.18], ["Junior", "undergraduate", 0.17],
      ["Senior", "undergraduate", 0.19], ["Graduate", "graduate", 0.25],
    ];
    for (const [term, termStart, total] of terms) {
      for (const [year, level, share] of split) {
        await db.execute(
          "INSERT INTO enrollment (term, term_start, level, class_year, headcount) VALUES (?, ?, ?, ?, ?)",
          [term, termStart, level, year, Math.round(total * share)]
        );
      }
    }
    console.log("Loaded enrollment for Fall 2025, Spring 2026, Fall 2026.");
  }

  await db.end();
  console.log("Database ready.");
}

main().catch((error) => {
  console.error("Database setup failed:", error.message ?? error);
  process.exit(1);
});
