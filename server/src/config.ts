import dotenv from "dotenv";

// Resolve server/.env from both src/ (tsx) and dist/ (compiled).
dotenv.config({ path: new URL("../.env", import.meta.url), quiet: true });

function flag(name: string, fallback: boolean): boolean {
  const value = process.env[name];
  if (value === undefined || value === "") return fallback;
  return ["1", "true", "yes", "on"].includes(value.toLowerCase());
}

export const config = {
  port: Number(process.env.PORT || 3001),
  corsOrigins: (process.env.CORS_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
  db: {
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME || "impact_dashboard",
  },
  /** Session lifetimes in hours. */
  sessionHours: Number(process.env.SESSION_HOURS || 12),
  rememberMeHours: Number(process.env.REMEMBER_ME_HOURS || 24 * 30),
  /** Demo only: let the sign-up form pick any role (User/Viewer/Leadership/Administrator). */
  demoRoleSelection: flag("DEMO_ROLE_SELECTION", true),
  /** Demo only: "Log in with myUMBC" signs in any @umbc.edu address without a password. */
  demoMyUmbc: flag("DEMO_MYUMBC_LOGIN", true),
  maxUploadBytes: Number(process.env.MAX_UPLOAD_MB || 5) * 1024 * 1024,
};
