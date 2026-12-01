import cors from "cors";
import express from "express";
import { config } from "./config.js";
import { pool } from "./db.js";
import { HttpError, errorHandler } from "./lib/http.js";
import { adminRouter } from "./routes/admin.js";
import { authRouter } from "./routes/auth.js";
import { contactRouter } from "./routes/contact.js";
import { dashboardRouter, officesRouter } from "./routes/dashboard.js";
import { reportsRouter } from "./routes/reports.js";
import { requestsRouter } from "./routes/requests.js";
import { uploadsRouter } from "./routes/uploads.js";
import { meRouter } from "./routes/users.js";

export function createApp() {
  const app = express();
  app.set("trust proxy", "loopback");
  app.disable("x-powered-by");

  app.use(
    cors({
      origin: config.corsOrigins.length ? config.corsOrigins : true,
      exposedHeaders: ["Content-Disposition"],
    })
  );
  app.use(express.json({ limit: "2mb" }));

  app.get("/", (_req, res) => {
    res.send("Impact Dashboard Backend is running");
  });

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", message: "Impact Dashboard API is running" });
  });

  app.get("/api/db-health", async (_req, res) => {
    try {
      await pool.query("SELECT 1");
      res.json({ status: "ok", message: "MySQL database connected successfully" });
    } catch (error) {
      console.error("Database connection failed:", error);
      res.status(500).json({ status: "error", message: "Database connection failed" });
    }
  });

  app.use("/api/auth", authRouter);
  app.use("/api/users/me", meRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api/offices", officesRouter);
  app.use("/api/dashboard", dashboardRouter);
  app.use("/api/uploads", uploadsRouter);
  app.use("/api/reports", reportsRouter);
  app.use("/api/requests", requestsRouter);
  app.use("/api/contact", contactRouter);

  app.use("/api", (_req, _res, next) => next(new HttpError(404, "Not found.")));
  app.use(errorHandler);
  return app;
}
