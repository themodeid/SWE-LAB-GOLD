import { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { ENV } from "../config/env";
import { AppError } from "../utils/appError";
import {
  isSchemaCorruptionError,
  tripDbIntegrityLock,
} from "../utils/dbIntegrityGuard";

export function errorHandler(
  err: any,
  _req: Request,
  res: Response,
  _next: NextFunction
) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      status: "fail",
      statusCode: 400,
      code: "VALIDATION_ERROR",
      message: "Input tidak valid",
      errors: err.errors,
    });
  }

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      status: err.statusCode >= 500 ? "error" : "fail",
      statusCode: err.statusCode,
      code: err.code,
      message: err.message,
    });
  }

  if (err?.name === "JsonWebTokenError") {
    return res.status(401).json({
      status: "fail",
      statusCode: 401,
      code: "INVALID_TOKEN",
      message: "Token tidak valid",
    });
  }

  if (err?.name === "TokenExpiredError") {
    return res.status(401).json({
      status: "fail",
      statusCode: 401,
      code: "TOKEN_EXPIRED",
      message: "Token sudah kadaluarsa",
    });
  }

  // Prisma known request errors
  if (err?.code === "P2002") {
    return res.status(409).json({
      status: "fail",
      statusCode: 409,
      code: "DUPLICATE_RECORD",
      message: "Data duplikat terdeteksi",
    });
  }

  if (err?.code === "P2025") {
    return res.status(404).json({
      status: "fail",
      statusCode: 404,
      code: "NOT_FOUND",
      message: "Data tidak ditemukan",
    });
  }

  if (isSchemaCorruptionError(err)) {
    const pgCode =
      typeof err?.code === "string"
        ? err.code
        : typeof err?.meta?.code === "string"
          ? err.meta.code
          : undefined;
    tripDbIntegrityLock(err?.message || "Database schema error detected", pgCode);
    return res.status(503).json({
      status: "error",
      statusCode: 503,
      code: "DB_INTEGRITY_LOCKED",
      message:
        "Transaksi dikunci sementara karena struktur database tidak lengkap atau sedang dalam perbaikan.",
      ...(ENV.NODE_ENV !== "production" ? { detail: err?.message } : {}),
    });
  }

  console.error("Unhandled error:", err);
  return res.status(500).json({
    status: "error",
    statusCode: 500,
    code: "INTERNAL_ERROR",
    message:
      ENV.NODE_ENV === "development"
        ? err?.message || "Internal server error"
        : "Internal server error",
  });
}
