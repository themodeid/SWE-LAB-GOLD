import assert from "assert";
import { randomUUID } from "crypto";
import { AppError } from "../utils/appError";
import { topupSchema } from "../modules/wallet/wallet.schema";
import {
  TransactionRecord,
  WalletDbClient,
  WalletRecord,
  WalletTxClient,
  createWalletService,
} from "../modules/wallet/wallet.service";

const WALLET_A = "11111111-1111-4111-8111-111111111111";
const WALLET_B = "22222222-2222-4222-8222-222222222222";

function createMockDb(initialWallets: WalletRecord[]) {
  const wallets = new Map<string, WalletRecord>();
  for (const w of initialWallets) {
    wallets.set(w.id, { ...w });
  }
  const transactions: TransactionRecord[] = [];
  const auditLogs: Array<{ action: string; entityId: string; metadata?: unknown }> = [];
  const lockCalls: string[][] = [];

  const db: WalletDbClient = {
    wallet: {
      async findUnique({ where }) {
        const w = wallets.get(where.id);
        return w ? { ...w } : null;
      },
    },
    transaction: {
      async findMany({ where, take }) {
        return transactions
          .filter((t) => t.walletId === where.walletId)
          .slice()
          .reverse()
          .slice(0, take);
      },
    },
    async $transaction<T>(fn: (tx: WalletTxClient) => Promise<T>): Promise<T> {
      // Snapshot state so failed transactions roll back cleanly just like PostgreSQL ACID.
      const walletSnapshot = new Map(
        Array.from(wallets.entries()).map(([k, v]) => [k, { ...v }])
      );
      const txLenSnapshot = transactions.length;
      const auditLenSnapshot = auditLogs.length;

      const tx: WalletTxClient = {
        wallet: {
          async findUnique({ where }) {
            const w = wallets.get(where.id);
            return w ? { ...w } : null;
          },
          async update({ where, data }) {
            const w = wallets.get(where.id);
            if (!w) throw new Error("Wallet not found");
            w.balance = data.balance;
            return { ...w };
          },
        },
        transaction: {
          async findUnique({ where }) {
            return (
              transactions.find((t) => t.idempotencyKey === where.idempotencyKey) || null
            );
          },
          async create({ data }) {
            const rec: TransactionRecord = {
              id: randomUUID(),
              walletId: data.walletId,
              counterpartyWalletId: data.counterpartyWalletId ?? null,
              type: data.type,
              amount: data.amount,
              balanceBefore: data.balanceBefore,
              balanceAfter: data.balanceAfter,
              idempotencyKey: data.idempotencyKey,
              note: data.note ?? null,
              createdAt: new Date(),
            };
            transactions.push(rec);
            return rec;
          },
        },
        auditLog: {
          async create({ data }) {
            auditLogs.push({ ...data });
            return data;
          },
        },
        async lockWalletsInOrder(walletIds: string[]) {
          lockCalls.push([...walletIds]);
          return walletIds
            .map((id) => wallets.get(id))
            .filter((w): w is WalletRecord => Boolean(w))
            .map((w) => ({ ...w }));
        },
      };

      try {
        return await fn(tx);
      } catch (err) {
        wallets.clear();
        for (const [k, v] of walletSnapshot.entries()) {
          wallets.set(k, v);
        }
        transactions.length = txLenSnapshot;
        auditLogs.length = auditLenSnapshot;
        throw err;
      }
    },
  };

  return { db, wallets, transactions, auditLogs, lockCalls };
}

async function runTests() {
  console.log("=== TESTING MINI LEDGER (EXPRESS + PRISMA GOLDEN REFERENCE) ===");
  let failed = 0;

  async function test(name: string, fn: () => Promise<void> | void) {
    try {
      await fn();
      console.log(`✅ PASS: ${name}`);
    } catch (err) {
      failed++;
      console.error(`❌ FAILED: ${name}`, err);
    }
  }

  // 1. Zod rejects 0 or negative amount
  await test("1. Zod rejects zero or negative topup amount", () => {
    const zeroResult = topupSchema.safeParse({
      walletId: WALLET_A,
      amount: 0,
      idempotencyKey: "topup-zero-1",
    });
    const negResult = topupSchema.safeParse({
      walletId: WALLET_A,
      amount: -5000,
      idempotencyKey: "topup-neg-1",
    });
    assert.strictEqual(zeroResult.success, false);
    assert.strictEqual(negResult.success, false);
  });

  // 2. topup updates balance, records balanceBefore/balanceAfter & auditLog
  await test("2. Topup adds balance, records mutation and writes auditLog", async () => {
    const mock = createMockDb([{ id: WALLET_A, balance: 10_000 }]);
    const service = createWalletService(mock.db);

    const res = await service.topup({
      walletId: WALLET_A,
      amount: 50_000,
      idempotencyKey: "topup-001",
      note: "Setor awal",
    });

    assert.strictEqual(res.replayed, false);
    assert.strictEqual(mock.wallets.get(WALLET_A)?.balance, 60_000);
    assert.strictEqual(res.transaction.balanceBefore, 10_000);
    assert.strictEqual(res.transaction.balanceAfter, 60_000);
    assert.strictEqual(mock.auditLogs.length, 1);
    assert.strictEqual(mock.auditLogs[0].action, "WALLET_TOPUP");
  });

  // 3. topup idempotency replay does not double-credit
  await test("3. Duplicate topup idempotencyKey returns replay without double-credit", async () => {
    const mock = createMockDb([{ id: WALLET_A, balance: 0 }]);
    const service = createWalletService(mock.db);

    const first = await service.topup({
      walletId: WALLET_A,
      amount: 25_000,
      idempotencyKey: "topup-dup-1",
    });
    const second = await service.topup({
      walletId: WALLET_A,
      amount: 25_000,
      idempotencyKey: "topup-dup-1",
    });

    assert.strictEqual(first.replayed, false);
    assert.strictEqual(second.replayed, true);
    assert.strictEqual(mock.wallets.get(WALLET_A)?.balance, 25_000);
    assert.strictEqual(mock.transactions.length, 1);
  });

  // 4. transfer updates both wallets and writes paired OUT/IN rows + auditLog
  await test("4. Transfer moves balance atomically with paired OUT/IN ledger rows", async () => {
    const mock = createMockDb([
      { id: WALLET_A, balance: 100_000 },
      { id: WALLET_B, balance: 15_000 },
    ]);
    const service = createWalletService(mock.db);

    const res = await service.transfer({
      fromWalletId: WALLET_A,
      toWalletId: WALLET_B,
      amount: 40_000,
      idempotencyKey: "trf-001",
      note: "Bayar kopi",
    });

    assert.strictEqual(res.replayed, false);
    assert.strictEqual(mock.wallets.get(WALLET_A)?.balance, 60_000);
    assert.strictEqual(mock.wallets.get(WALLET_B)?.balance, 55_000);
    assert.strictEqual(mock.transactions.length, 2);
    assert.strictEqual(mock.transactions[0].type, "TRANSFER_OUT");
    assert.strictEqual(mock.transactions[1].type, "TRANSFER_IN");
    assert.strictEqual(mock.auditLogs.length, 1);
  });

  // 5. transfer fails with 409 when balance insufficient and rolls back cleanly
  await test("5. Transfer rejects insufficient balance (409) with zero mutation", async () => {
    const mock = createMockDb([
      { id: WALLET_A, balance: 10_000 },
      { id: WALLET_B, balance: 20_000 },
    ]);
    const service = createWalletService(mock.db);

    await assert.rejects(
      () =>
        service.transfer({
          fromWalletId: WALLET_A,
          toWalletId: WALLET_B,
          amount: 50_000,
          idempotencyKey: "trf-fail-1",
        }),
      (err: unknown) =>
        err instanceof AppError &&
        err.statusCode === 409 &&
        err.code === "INSUFFICIENT_BALANCE"
    );

    assert.strictEqual(mock.wallets.get(WALLET_A)?.balance, 10_000);
    assert.strictEqual(mock.wallets.get(WALLET_B)?.balance, 20_000);
    assert.strictEqual(mock.transactions.length, 0);
  });

  // 6. transfer to self rejected with 400
  await test("6. Transfer to same wallet is rejected with 400", async () => {
    const mock = createMockDb([{ id: WALLET_A, balance: 50_000 }]);
    const service = createWalletService(mock.db);

    await assert.rejects(
      () =>
        service.transfer({
          fromWalletId: WALLET_A,
          toWalletId: WALLET_A,
          amount: 10_000,
          idempotencyKey: "trf-self-1",
        }),
      (err: unknown) =>
        err instanceof AppError &&
        err.statusCode === 400 &&
        err.code === "SAME_WALLET_TRANSFER"
    );
  });

  // 7. transfer idempotency replay does not double-debit
  await test("7. Duplicate transfer idempotencyKey returns replay without double-debit", async () => {
    const mock = createMockDb([
      { id: WALLET_A, balance: 100_000 },
      { id: WALLET_B, balance: 0 },
    ]);
    const service = createWalletService(mock.db);

    const first = await service.transfer({
      fromWalletId: WALLET_A,
      toWalletId: WALLET_B,
      amount: 30_000,
      idempotencyKey: "trf-dup-1",
    });
    const second = await service.transfer({
      fromWalletId: WALLET_A,
      toWalletId: WALLET_B,
      amount: 30_000,
      idempotencyKey: "trf-dup-1",
    });

    assert.strictEqual(first.replayed, false);
    assert.strictEqual(second.replayed, true);
    assert.strictEqual(mock.wallets.get(WALLET_A)?.balance, 70_000);
    assert.strictEqual(mock.wallets.get(WALLET_B)?.balance, 30_000);
    assert.strictEqual(mock.transactions.length, 2);
  });

  // 8. deterministic lock ordering prevents deadlocks (A->B and B->A lock smaller UUID first)
  await test("8. Lock ordering is deterministic for both A->B and B->A transfers", async () => {
    const mock = createMockDb([
      { id: WALLET_A, balance: 100_000 },
      { id: WALLET_B, balance: 100_000 },
    ]);
    const service = createWalletService(mock.db);

    await service.transfer({
      fromWalletId: WALLET_A,
      toWalletId: WALLET_B,
      amount: 10_000,
      idempotencyKey: "trf-order-ab",
    });
    await service.transfer({
      fromWalletId: WALLET_B,
      toWalletId: WALLET_A,
      amount: 10_000,
      idempotencyKey: "trf-order-ba",
    });

    assert.deepStrictEqual(mock.lockCalls[0], [WALLET_A, WALLET_B]);
    assert.deepStrictEqual(mock.lockCalls[1], [WALLET_A, WALLET_B]);
  });

  if (failed > 0) {
    console.error(`\n❌ ${failed} test(s) failed.`);
    process.exit(1);
  }
  console.log("\n🎉 All 8 Mini Ledger tests passed!");
}

runTests();
