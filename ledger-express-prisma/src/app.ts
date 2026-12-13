import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import { ENV } from "./config/env";
import { errorHandler } from "./middlewares/errorHandler";
import authRoutes from "./modules/auth/auth.route";
import walletRoutes from "./modules/wallet/wallet.route";
import {
  dbIntegrityWriteGuard,
  verifyDatabaseIntegrity,
} from "./utils/dbIntegrityGuard";

export const app = express();

// Trust reverse proxy (Caddy / Nginx) for accurate client IP rate limiting
app.set("trust proxy", 1);

const allowedOrigins = ENV.CORS_ORIGIN.split(",")
  .map((o) => o.trim())
  .filter(Boolean);

app.use(helmet());
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error(`Blocked by CORS: ${origin} is not allowed`));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
  })
);
app.use(cookieParser());
app.use(express.json({ limit: "1mb" }));

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => ENV.NODE_ENV === "test",
  message: {
    status: "fail",
    statusCode: 429,
    code: "RATE_LIMIT_AUTH",
    message: "Terlalu banyak percobaan login/register. Coba lagi setelah 15 menit.",
  },
});

const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => ENV.NODE_ENV === "development" || ENV.NODE_ENV === "test",
  message: {
    status: "fail",
    statusCode: 429,
    code: "RATE_LIMIT_GLOBAL",
    message: "Terlalu banyak permintaan dari IP ini. Silakan coba lagi nanti.",
  },
});

app.use("/api/auth/login", authLimiter);
app.use("/api/auth/register", authLimiter);
app.use("/api", globalLimiter);

// Deep Database Healthcheck & Column-Level Integrity Probe
app.get("/api/health", async (_req, res) => {
  const report = await verifyDatabaseIntegrity();

  if (report.healthy) {
    return res.status(200).json({
      status: "ok",
      database: report.database,
      schemaIntegrity: report.schemaIntegrity,
      writeLock: report.writeLock,
      latencyMs: report.latencyMs,
      timestamp: report.checkedAt,
      env: ENV.NODE_ENV,
    });
  }

  const errorPayload: Record<string, unknown> = {
    status: "error",
    database: report.database,
    schemaIntegrity: report.schemaIntegrity,
    writeLock: report.writeLock,
    latencyMs: report.latencyMs,
    message:
      report.database === "disconnected"
        ? "Database connection check failed"
        : "Database schema integrity check failed — transaksi dikunci demi keamanan data",
    timestamp: report.checkedAt,
  };

  if (ENV.NODE_ENV !== "production") {
    errorPayload.reason = report.reason;
    errorPayload.missingTables = report.missingTables;
    errorPayload.missingColumns = report.missingColumns;
  }

  return res.status(503).json(errorPayload);
});

app.use("/api", dbIntegrityWriteGuard);
app.use("/api/auth", authRoutes);
app.use("/api/wallets", walletRoutes);

app.use((req, res) => {
  res.status(404).json({
    status: "fail",
    statusCode: 404,
    message: `Route ${req.method} ${req.path} tidak ditemukan`,
  });
});

app.use(errorHandler);
