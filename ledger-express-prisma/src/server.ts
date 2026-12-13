import { Server } from "http";
import { app } from "./app";
import { ENV } from "./config/env";
import { prisma } from "./config/prisma";
import { verifyDatabaseIntegrity } from "./utils/dbIntegrityGuard";

export { app };

let httpServer: Server | null = null;
let isShuttingDown = false;

async function gracefulShutdown(signal: string): Promise<void> {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`\n🛑 [${signal}] Mematikan server secara rapi...`);

  const forceTimer = setTimeout(() => {
    console.error("⏱️ Graceful shutdown timeout (10s) — keluar paksa");
    process.exit(1);
  }, 10_000);
  if (typeof forceTimer.unref === "function") {
    forceTimer.unref();
  }

  try {
    if (httpServer) {
      await new Promise<void>((resolve, reject) => {
        httpServer!.close((err) => (err ? reject(err) : resolve()));
      });
    }
    await prisma.$disconnect();
    console.log("✅ Koneksi HTTP & Prisma ditutup bersih.");
    process.exit(0);
  } catch (err) {
    console.error("❌ Error saat graceful shutdown:", err);
    process.exit(1);
  }
}

export async function startServer(): Promise<void> {
  try {
    await prisma.$connect();
    console.log("✅ Prisma connected to PostgreSQL");

    const integrity = await verifyDatabaseIntegrity();
    if (!integrity.healthy) {
      console.error("🚨 [STARTUP DB INTEGRITY FAILED]", {
        reason: integrity.reason,
        missingTables: integrity.missingTables,
        missingColumns: integrity.missingColumns,
      });

      if (ENV.NODE_ENV === "production") {
        throw new Error(
          `Startup aborted due to incomplete DB schema: ${integrity.reason}`
        );
      }

      console.warn(
        "⚠️ [DEV MODE] Server tetap dijalankan dalam kondisi WRITE-LOCKED (HTTP 503). Periksa /api/health."
      );
    } else {
      console.log(`✅ Schema integrity complete (${integrity.latencyMs}ms)`);
    }

    httpServer = app.listen(ENV.PORT, () => {
      console.log(
        `🚀 Mini Ledger (Express + Prisma) listening on http://localhost:${ENV.PORT}`
      );
    });

    process.once("SIGTERM", () => void gracefulShutdown("SIGTERM"));
    process.once("SIGINT", () => void gracefulShutdown("SIGINT"));
  } catch (err) {
    console.error("❌ Failed to start server:", err);
    await prisma.$disconnect().catch(() => undefined);
    process.exit(1);
  }
}

if (ENV.NODE_ENV !== "test") {
  void startServer();
}
