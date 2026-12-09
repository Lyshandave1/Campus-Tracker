import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";
import cors from "cors";
import { pool } from "./db/index.js";
import { createRateLimiter } from "./lib/rateLimit.js";
import {
  csrfOriginGuard,
  getAllowedOrigins,
  securityHeadersMiddleware,
} from "./lib/security.js";
import { attendanceRouter } from "./routes/attendance.js";
import { authRouter } from "./routes/auth.js";
import { teacherRouter } from "./routes/teacher.js";
import { adminRouter } from "./routes/admin.js";
import { eventsRouter } from "./routes/events.js";

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  // OWASP A05: Security headers
  app.use(securityHeadersMiddleware);

  // OWASP A01: Strict CORS allowlist with credentials
  const allowedOrigins = getAllowedOrigins();
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin.replace(/\/+$/, ""))) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
      methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "X-Tab-Session"],
    })
  );

  // OWASP A01 / CSRF: Verify Origin/Referer on mutating requests
  app.use(csrfOriginGuard);

  // OWASP A04: General API rate limit (300 req / min per IP)
  const apiRateLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 300,
    keyPrefix: "api",
    message: "Too many API requests. Please slow down and try again shortly.",
  });
  app.use("/api", apiRateLimiter);

  // OWASP A05: Tiered JSON body size limits
  app.use("/api/auth/profile", express.json({ limit: "1mb" }));
  app.use("/api/admin/students/import", express.json({ limit: "2mb" }));
  app.use(express.json({ limit: "100kb" }));

  app.use("/api", (req: Request, res: Response, next: NextFunction) => {
    if (!req.path.startsWith("/events/stream")) {
      res.setHeader("Cache-Control", "no-store");
    }
    next();
  });

  app.get("/api/health", async (_req: Request, res: Response) => {
    try {
      await pool.query("SELECT 1");
      res.status(200).json({
        status: "ok",
        database: "connected",
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      console.error("[CampusTrack] Healthcheck database failure:", error);
      res.status(503).json({
        status: "error",
        database: "disconnected",
        timestamp: new Date().toISOString(),
      });
    }
  });

  app.use("/api/attendance", attendanceRouter);
  app.use("/api/auth", authRouter);
  app.use("/api/teacher", teacherRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api/events", eventsRouter);

  // OWASP A05: Safe JSON global error handler (never leaks stack traces or HTML)
  app.use(
    (
      err: Error & { status?: number; type?: string },
      _req: Request,
      res: Response,
      _next: NextFunction
    ) => {
      if (err.type === "entity.too.large" || err.status === 413) {
        res.status(413).json({ error: "Request payload is too large." });
        return;
      }
      if (err instanceof SyntaxError && err.status === 400) {
        res.status(400).json({ error: "Invalid JSON payload." });
        return;
      }
      console.error("[CampusTrack] Unhandled server error:", err);
      res.status(500).json({ error: "Internal server error." });
    }
  );

  return app;
}
