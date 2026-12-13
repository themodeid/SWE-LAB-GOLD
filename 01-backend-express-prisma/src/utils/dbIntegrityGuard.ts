import { NextFunction, Request, Response } from "express";
import { ENV } from "../config/env";
import { prisma } from "../config/prisma";

export const REQUIRED_LEDGER_SCHEMA: Record<string, readonly string[]> = {
  users: ["id", "email", "password_hash", "name", "role", "created_at"],
  wallets: ["id", "user_id", "balance", "created_at", "updated_at"],
  transactions: [
    "id",
    "wallet_id",
    "type",
    "amount",
    "balance_before",
    "balance_after",
    "idempotency_key",
    "created_at",
  ],
  audit_logs: ["id", "action", "entity_id", "created_at"],
};

export const SCHEMA_CORRUPTION_PG_CODES = new Set([
  "42P01",
  "42703",
  "42883",
  "3F000",
]);

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export interface ColumnRow {
  table_name: string;
  column_name: string;
}

export interface SchemaCompletenessResult {
  complete: boolean;
  missingTables: string[];
  missingColumns: Record<string, string[]>;
}

export interface DbIntegrityState {
  locked: boolean;
  databaseConnected: boolean;
  reason: string | null;
  missingTables: string[];
  missingColumns: Record<string, string[]>;
  latencyMs: number | null;
  checkedAt: string | null;
}

export interface DbIntegrityReport {
  healthy: boolean;
  database: "connected" | "disconnected";
  schemaIntegrity: "complete" | "corrupted";
  writeLock: boolean;
  latencyMs: number;
  checkedAt: string;
  reason: string | null;
  missingTables: string[];
  missingColumns: Record<string, string[]>;
}

export type IntegrityQueryFn = (tableNames: string[]) => Promise<ColumnRow[]>;

const integrityState: DbIntegrityState = {
  locked: false,
  databaseConnected: false,
  reason: null,
  missingTables: [],
  missingColumns: {},
  latencyMs: null,
  checkedAt: null,
};

/**
 * Evaluate whether all required ledger tables and columns exist.
 */
export function evaluateSchemaCompleteness(
  rows: ColumnRow[],
  requiredSchema: Record<string, readonly string[]> = REQUIRED_LEDGER_SCHEMA
): SchemaCompletenessResult {
  const columnsByTable = new Map<string, Set<string>>();

  for (const row of rows) {
    let colSet = columnsByTable.get(row.table_name);
    if (!colSet) {
      colSet = new Set<string>();
      columnsByTable.set(row.table_name, colSet);
    }
    colSet.add(row.column_name);
  }

  const missingTables: string[] = [];
  const missingColumns: Record<string, string[]> = {};

  for (const [tableName, requiredCols] of Object.entries(requiredSchema)) {
    const actualCols = columnsByTable.get(tableName);
    if (!actualCols) {
      missingTables.push(tableName);
      continue;
    }

    const missing = requiredCols.filter((col) => !actualCols.has(col));
    if (missing.length > 0) {
      missingColumns[tableName] = missing;
    }
  }

  return {
    complete: missingTables.length === 0 && Object.keys(missingColumns).length === 0,
    missingTables,
    missingColumns,
  };
}

/**
 * Detect PostgreSQL errors indicating missing table, column, function, or schema (raw or wrapped by Prisma).
 */
export function isSchemaCorruptionError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const candidate = err as { code?: unknown; meta?: { code?: unknown } };
  if (
    typeof candidate.code === "string" &&
    SCHEMA_CORRUPTION_PG_CODES.has(candidate.code)
  ) {
    return true;
  }
  if (
    candidate.meta &&
    typeof candidate.meta.code === "string" &&
    SCHEMA_CORRUPTION_PG_CODES.has(candidate.meta.code)
  ) {
    return true;
  }
  return false;
}

/**
 * Immediately activate fail-closed write lock when runtime queries encounter schema corruption.
 */
export function tripDbIntegrityLock(reason: string, pgCode?: string): void {
  const formatted = pgCode ? `[PG ${pgCode}] ${reason}` : reason;
  integrityState.locked = true;
  integrityState.reason = formatted;
  integrityState.checkedAt = new Date().toISOString();
  console.error(`🚨 [DB INTEGRITY LOCK] Write endpoints locked: ${formatted}`);
}

/**
 * Query information_schema.columns once and update fail-closed lock state.
 */
export async function verifyDatabaseIntegrity(
  queryFn?: IntegrityQueryFn
): Promise<DbIntegrityReport> {
  const start = Date.now();
  const checkedAt = new Date().toISOString();
  const tableNames = Object.keys(REQUIRED_LEDGER_SCHEMA);

  const runQuery: IntegrityQueryFn =
    queryFn ??
    ((names) =>
      prisma.$queryRaw<ColumnRow[]>`
        SELECT table_name, column_name
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = ANY(${names}::text[])
      `);

  try {
    const rows = await runQuery(tableNames);
    const latencyMs = Date.now() - start;
    const completeness = evaluateSchemaCompleteness(rows, REQUIRED_LEDGER_SCHEMA);

    integrityState.databaseConnected = true;
    integrityState.latencyMs = latencyMs;
    integrityState.checkedAt = checkedAt;
    integrityState.missingTables = completeness.missingTables;
    integrityState.missingColumns = completeness.missingColumns;

    if (completeness.complete) {
      integrityState.locked = false;
      integrityState.reason = null;
      return {
        healthy: true,
        database: "connected",
        schemaIntegrity: "complete",
        writeLock: false,
        latencyMs,
        checkedAt,
        reason: null,
        missingTables: [],
        missingColumns: {},
      };
    }

    const parts: string[] = [];
    if (completeness.missingTables.length > 0) {
      parts.push(`Missing tables: ${completeness.missingTables.join(", ")}`);
    }
    const colEntries = Object.entries(completeness.missingColumns);
    if (colEntries.length > 0) {
      parts.push(
        `Missing columns: ${colEntries
          .map(([t, cols]) => `${t}(${cols.join(", ")})`)
          .join("; ")}`
      );
    }
    const reason = parts.join(" | ");

    integrityState.locked = true;
    integrityState.reason = reason;
    console.error(`🚨 [DB INTEGRITY CORRUPTED] ${reason}`);

    return {
      healthy: false,
      database: "connected",
      schemaIntegrity: "corrupted",
      writeLock: true,
      latencyMs,
      checkedAt,
      reason,
      missingTables: completeness.missingTables,
      missingColumns: completeness.missingColumns,
    };
  } catch (err: any) {
    const latencyMs = Date.now() - start;
    const reason = err?.message || "Database connection check failed";

    integrityState.locked = true;
    integrityState.databaseConnected = false;
    integrityState.latencyMs = latencyMs;
    integrityState.checkedAt = checkedAt;
    integrityState.reason = reason;
    integrityState.missingTables = [];
    integrityState.missingColumns = {};

    return {
      healthy: false,
      database: "disconnected",
      schemaIntegrity: "corrupted",
      writeLock: true,
      latencyMs,
      checkedAt,
      reason,
      missingTables: [],
      missingColumns: {},
    };
  }
}

export function getDbIntegrityState(): DbIntegrityState {
  return {
    ...integrityState,
    missingTables: [...integrityState.missingTables],
    missingColumns: { ...integrityState.missingColumns },
  };
}

export function resetDbIntegrityStateForTest(): void {
  integrityState.locked = false;
  integrityState.databaseConnected = false;
  integrityState.reason = null;
  integrityState.missingTables = [];
  integrityState.missingColumns = {};
  integrityState.latencyMs = null;
  integrityState.checkedAt = null;
}

/**
 * Fail-closed guard (Option A): block mutating requests with HTTP 503 while keeping GET/HEAD/OPTIONS open.
 */
export function dbIntegrityWriteGuard(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (!integrityState.locked || !WRITE_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }

  const payload: Record<string, unknown> = {
    status: "error",
    statusCode: 503,
    code: "DB_INTEGRITY_LOCKED",
    message:
      "Transaksi dikunci sementara karena struktur database tidak lengkap atau sedang dalam perbaikan.",
  };

  if (ENV.NODE_ENV !== "production") {
    payload.reason = integrityState.reason;
    payload.missingTables = integrityState.missingTables;
    payload.missingColumns = integrityState.missingColumns;
  }

  res.status(503).json(payload);
}
