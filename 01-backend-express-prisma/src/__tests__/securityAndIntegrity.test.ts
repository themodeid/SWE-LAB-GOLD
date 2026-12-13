import assert from "assert";
import jwt from "jsonwebtoken";
import { ENV } from "../config/env";
import { authGuard } from "../middlewares/authGuard";
import { requireRole } from "../middlewares/roleGuard";
import {
  AuthDbClient,
  AuthUserRecord,
  createAuthService,
} from "../modules/auth/auth.service";
import {
  getMutationsController,
  transferController,
} from "../modules/wallet/wallet.controller";
import { AppError } from "../utils/appError";
import {
  ColumnRow,
  REQUIRED_LEDGER_SCHEMA,
  dbIntegrityWriteGuard,
  getDbIntegrityState,
  isSchemaCorruptionError,
  resetDbIntegrityStateForTest,
  tripDbIntegrityLock,
  verifyDatabaseIntegrity,
} from "../utils/dbIntegrityGuard";

const USER_1_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const WALLET_1_ID = "11111111-1111-4111-8111-111111111111";
const WALLET_2_ID = "22222222-2222-4222-8222-222222222222";

function buildCompleteRows(): ColumnRow[] {
  const rows: ColumnRow[] = [];
  for (const [tableName, cols] of Object.entries(REQUIRED_LEDGER_SCHEMA)) {
    for (const col of cols) {
      rows.push({ table_name: tableName, column_name: col });
    }
  }
  return rows;
}

function makeMockRes() {
  let statusCode = 200;
  let body: any = null;
  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
      return res;
    },
  };
  return {
    res: res as any,
    getStatus: () => statusCode,
    getBody: () => body,
  };
}

function createMockAuthDb() {
  const users: AuthUserRecord[] = [];
  const db: AuthDbClient = {
    user: {
      async findUnique({ where }) {
        return (
          users.find(
            (u) =>
              (where.email && u.email === where.email) ||
              (where.id && u.id === where.id)
          ) || null
        );
      },
    },
    async $transaction(fn) {
      return fn({
        user: {
          async create({ data }) {
            const record: AuthUserRecord = {
              id: USER_1_ID,
              email: data.email,
              passwordHash: data.passwordHash,
              name: data.name,
              role: data.role,
              createdAt: new Date(),
              wallet: { id: WALLET_1_ID, balance: data.wallet.create.balance },
            };
            users.push(record);
            return record;
          },
        },
      });
    },
  };
  return { db, users };
}

async function runTests() {
  console.log("=== TESTING PRODUCTION SECURITY & DB INTEGRITY GUARD ===");
  let failed = 0;

  async function test(name: string, fn: () => Promise<void> | void) {
    resetDbIntegrityStateForTest();
    try {
      await fn();
      console.log(`✅ PASS: ${name}`);
    } catch (err) {
      failed++;
      console.error(`❌ FAILED: ${name}`, err);
    }
  }

  // 1. authGuard blocks missing/invalid token (401) and allows valid HttpOnly cookie token
  await test("1. authGuard enforces 401 on missing/bad token and parses valid cookie", () => {
    let missingErr: unknown = null;
    authGuard({ cookies: {}, headers: {} } as any, {} as any, (err) => {
      missingErr = err;
    });
    assert.ok(missingErr instanceof AppError && missingErr.statusCode === 401);

    let badErr: unknown = null;
    authGuard(
      { cookies: { ledger_token: "broken.jwt.token" }, headers: {} } as any,
      {} as any,
      (err) => {
        badErr = err;
      }
    );
    assert.ok(badErr instanceof Error);

    const validToken = jwt.sign(
      { userId: USER_1_ID, role: "USER", walletId: WALLET_1_ID },
      ENV.JWT_SECRET,
      { expiresIn: "1h" }
    );
    const req: any = { cookies: { ledger_token: validToken }, headers: {} };
    let passErr: unknown = "NOT_CALLED";
    authGuard(req, {} as any, (err) => {
      passErr = err;
    });
    assert.strictEqual(passErr, undefined);
    assert.strictEqual(req.user?.userId, USER_1_ID);
    assert.strictEqual(req.user?.walletId, WALLET_1_ID);
  });

  // 2. requireRole rejects USER on ADMIN route with 403
  await test("2. requireRole('ADMIN') rejects USER with 403 and allows ADMIN", () => {
    const guard = requireRole("ADMIN");

    let forbiddenErr: unknown = null;
    guard(
      { user: { userId: USER_1_ID, role: "USER", walletId: WALLET_1_ID } } as any,
      {} as any,
      (err) => {
        forbiddenErr = err;
      }
    );
    assert.ok(forbiddenErr instanceof AppError && forbiddenErr.statusCode === 403);

    let adminErr: unknown = "NOT_CALLED";
    guard(
      { user: { userId: USER_1_ID, role: "ADMIN", walletId: WALLET_1_ID } } as any,
      {} as any,
      (err) => {
        adminErr = err;
      }
    );
    assert.strictEqual(adminErr, undefined);
  });

  // 3. Anti-IDOR on transferController
  await test("3. Anti-IDOR blocks USER transferring from another user's wallet (403)", async () => {
    let capturedErr: unknown = null;
    await transferController(
      {
        user: { userId: USER_1_ID, role: "USER", walletId: WALLET_1_ID },
        body: {
          fromWalletId: WALLET_2_ID,
          toWalletId: WALLET_1_ID,
          amount: 10_000,
          idempotencyKey: "idor-transfer-1",
        },
      } as any,
      makeMockRes().res,
      (err) => {
        capturedErr = err;
      }
    );
    assert.ok(
      capturedErr instanceof AppError &&
        capturedErr.statusCode === 403 &&
        capturedErr.code === "FORBIDDEN_WALLET_ACCESS"
    );
  });

  // 4. Anti-IDOR on getMutationsController
  await test("4. Anti-IDOR blocks USER reading another user's wallet mutations (403)", async () => {
    let capturedErr: unknown = null;
    await getMutationsController(
      {
        user: { userId: USER_1_ID, role: "USER", walletId: WALLET_1_ID },
        params: { id: WALLET_2_ID },
        query: {},
      } as any,
      makeMockRes().res,
      (err) => {
        capturedErr = err;
      }
    );
    assert.ok(
      capturedErr instanceof AppError &&
        capturedErr.statusCode === 403 &&
        capturedErr.code === "FORBIDDEN_WALLET_ACCESS"
    );
  });

  // 5. authService.register hashes password with bcrypt & enforces USER role
  await test("5. authService.register hashes password and enforces USER role", async () => {
    const mock = createMockAuthDb();
    const auth = createAuthService(mock.db);

    const res = await auth.register({
      email: "UserTest@Example.com",
      name: "User Test",
      password: "Password123!",
    });

    assert.strictEqual(res.user.email, "usertest@example.com");
    assert.strictEqual(res.user.role, "USER");
    assert.ok(res.token.length > 20);
    assert.notStrictEqual(mock.users[0].passwordHash, "Password123!");
    assert.ok(mock.users[0].passwordHash.startsWith("$2"));
  });

  // 6. verifyDatabaseIntegrity passes when all 4 tables & required columns exist
  await test("6. DB Integrity passes when all 4 tables and required columns exist", async () => {
    const rows = buildCompleteRows();
    const report = await verifyDatabaseIntegrity(async () => rows);
    assert.strictEqual(report.healthy, true);
    assert.strictEqual(report.schemaIntegrity, "complete");
    assert.strictEqual(report.writeLock, false);
  });

  // 7. Missing column (wallets.balance) engages Option-A write lock (503 POST, open GET)
  await test("7. Missing wallets.balance engages write lock (503 POST, GET stays open)", async () => {
    const rowsWithoutBalance = buildCompleteRows().filter(
      (r) => !(r.table_name === "wallets" && r.column_name === "balance")
    );
    const report = await verifyDatabaseIntegrity(async () => rowsWithoutBalance);
    assert.strictEqual(report.healthy, false);
    assert.strictEqual(report.writeLock, true);
    assert.ok(report.missingColumns.wallets?.includes("balance"));

    let postNext = false;
    const postRes = makeMockRes();
    dbIntegrityWriteGuard({ method: "POST" } as any, postRes.res, () => {
      postNext = true;
    });
    assert.strictEqual(postNext, false);
    assert.strictEqual(postRes.getStatus(), 503);
    assert.strictEqual(postRes.getBody()?.code, "DB_INTEGRITY_LOCKED");

    let getNext = false;
    dbIntegrityWriteGuard({ method: "GET" } as any, makeMockRes().res, () => {
      getNext = true;
    });
    assert.strictEqual(getNext, true);
  });

  // 8. Auto-recovery unlocks after schema is restored & normal PG errors do not lock
  await test("8. Auto-recovery unlocks after repair and normal PG errors do not lock", async () => {
    assert.strictEqual(isSchemaCorruptionError({ code: "42703" }), true);
    assert.strictEqual(isSchemaCorruptionError({ code: "P2002" }), false);
    assert.strictEqual(isSchemaCorruptionError({ code: "23505" }), false);

    tripDbIntegrityLock('column "balance" missing', "42703");
    assert.strictEqual(getDbIntegrityState().locked, true);

    const report = await verifyDatabaseIntegrity(async () => buildCompleteRows());
    assert.strictEqual(report.healthy, true);
    assert.strictEqual(getDbIntegrityState().locked, false);
  });

  if (failed > 0) {
    console.error(`\n❌ ${failed} security/integrity test(s) failed.`);
    process.exit(1);
  }
  console.log("\n🎉 All 8 Security & Integrity tests passed!");
}

void runTests();
