import { prisma } from "../../config/prisma";
import { AppError } from "../../utils/appError";
import { TopupInput, TransferInput, MutationsQueryInput } from "./wallet.schema";

export type LedgerTxType = "TOPUP" | "TRANSFER_OUT" | "TRANSFER_IN";

export interface WalletRecord {
  id: string;
  userId?: string;
  balance: number;
}

export interface TransactionRecord {
  id: string;
  walletId: string;
  counterpartyWalletId: string | null;
  type: LedgerTxType;
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  idempotencyKey: string;
  note: string | null;
  createdAt: Date;
}

export interface WalletTxClient {
  wallet: {
    findUnique(args: { where: { id: string } }): Promise<WalletRecord | null>;
    update(args: {
      where: { id: string };
      data: { balance: number };
    }): Promise<WalletRecord>;
  };
  transaction: {
    findUnique(args: {
      where: { idempotencyKey: string };
    }): Promise<TransactionRecord | null>;
    create(args: {
      data: {
        walletId: string;
        counterpartyWalletId?: string | null;
        type: LedgerTxType;
        amount: number;
        balanceBefore: number;
        balanceAfter: number;
        idempotencyKey: string;
        note?: string | null;
      };
    }): Promise<TransactionRecord>;
  };
  auditLog: {
    create(args: {
      data: {
        action: string;
        entityId: string;
        metadata?: unknown;
      };
    }): Promise<unknown>;
  };
  lockWalletsInOrder(walletIds: string[]): Promise<WalletRecord[]>;
}

export interface WalletDbClient {
  wallet: {
    findUnique(args: { where: { id: string } }): Promise<WalletRecord | null>;
  };
  transaction: {
    findMany(args: {
      where: { walletId: string };
      orderBy: Array<{ createdAt: "desc" } | { id: "desc" }>;
      take: number;
      cursor?: { id: string };
      skip?: number;
    }): Promise<TransactionRecord[]>;
  };
  $transaction<T>(fn: (tx: WalletTxClient) => Promise<T>): Promise<T>;
}

function createPrismaAdapter(): WalletDbClient {
  return {
    wallet: prisma.wallet,
    transaction: prisma.transaction,
    $transaction: async <T>(fn: (tx: WalletTxClient) => Promise<T>): Promise<T> => {
      return prisma.$transaction(async (rawTx) => {
        const txAdapter: WalletTxClient = {
          wallet: rawTx.wallet,
          transaction: rawTx.transaction,
          auditLog: rawTx.auditLog,
          lockWalletsInOrder: async (walletIds: string[]) => {
            const locked: WalletRecord[] = [];
            for (const id of walletIds) {
              const rows = await rawTx.$queryRaw<WalletRecord[]>`
                SELECT id, user_id AS "userId", balance
                FROM wallets
                WHERE id = ${id}::uuid
                FOR UPDATE
              `;
              if (rows[0]) {
                locked.push(rows[0]);
              }
            }
            return locked;
          },
        };
        return fn(txAdapter);
      });
    },
  };
}

/**
 * Create a WalletService backed by either the default Prisma adapter or a mock DB client for unit tests.
 */
export function createWalletService(db: WalletDbClient = createPrismaAdapter()) {
  return {
    async topup(input: TopupInput) {
      return db.$transaction(async (tx) => {
        const existing = await tx.transaction.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
        });
        if (existing) {
          return { replayed: true, transaction: existing };
        }

        const locked = await tx.lockWalletsInOrder([input.walletId]);
        const wallet = locked[0];
        if (!wallet) {
          throw new AppError("Dompet tidak ditemukan", 404, "WALLET_NOT_FOUND");
        }

        const balanceBefore = wallet.balance;
        const balanceAfter = balanceBefore + input.amount;

        await tx.wallet.update({
          where: { id: wallet.id },
          data: { balance: balanceAfter },
        });

        const transaction = await tx.transaction.create({
          data: {
            walletId: wallet.id,
            counterpartyWalletId: null,
            type: "TOPUP",
            amount: input.amount,
            balanceBefore,
            balanceAfter,
            idempotencyKey: input.idempotencyKey,
            note: input.note ?? null,
          },
        });

        await tx.auditLog.create({
          data: {
            action: "WALLET_TOPUP",
            entityId: wallet.id,
            metadata: {
              transactionId: transaction.id,
              amount: input.amount,
              balanceBefore,
              balanceAfter,
            },
          },
        });

        return { replayed: false, transaction };
      });
    },

    async transfer(input: TransferInput) {
      if (input.fromWalletId === input.toWalletId) {
        throw new AppError(
          "Tidak bisa transfer ke dompet sendiri",
          400,
          "SAME_WALLET_TRANSFER"
        );
      }

      const outKey = `${input.idempotencyKey}:OUT`;
      const inKey = `${input.idempotencyKey}:IN`;

      return db.$transaction(async (tx) => {
        const existingOut = await tx.transaction.findUnique({
          where: { idempotencyKey: outKey },
        });
        if (existingOut) {
          return { replayed: true, outgoing: existingOut };
        }

        // Deterministic ID sort prevents deadlocks when A->B and B->A run concurrently.
        const sortedIds = [input.fromWalletId, input.toWalletId].sort();
        const lockedRows = await tx.lockWalletsInOrder(sortedIds);
        const byId = new Map(lockedRows.map((w) => [w.id, w]));

        const sender = byId.get(input.fromWalletId);
        const receiver = byId.get(input.toWalletId);

        if (!sender || !receiver) {
          throw new AppError(
            "Dompet pengirim atau penerima tidak ditemukan",
            404,
            "WALLET_NOT_FOUND"
          );
        }

        if (sender.balance < input.amount) {
          throw new AppError("Saldo tidak mencukupi", 409, "INSUFFICIENT_BALANCE");
        }

        const senderBefore = sender.balance;
        const senderAfter = senderBefore - input.amount;
        const receiverBefore = receiver.balance;
        const receiverAfter = receiverBefore + input.amount;

        await tx.wallet.update({
          where: { id: sender.id },
          data: { balance: senderAfter },
        });
        await tx.wallet.update({
          where: { id: receiver.id },
          data: { balance: receiverAfter },
        });

        const outgoing = await tx.transaction.create({
          data: {
            walletId: sender.id,
            counterpartyWalletId: receiver.id,
            type: "TRANSFER_OUT",
            amount: input.amount,
            balanceBefore: senderBefore,
            balanceAfter: senderAfter,
            idempotencyKey: outKey,
            note: input.note ?? null,
          },
        });

        const incoming = await tx.transaction.create({
          data: {
            walletId: receiver.id,
            counterpartyWalletId: sender.id,
            type: "TRANSFER_IN",
            amount: input.amount,
            balanceBefore: receiverBefore,
            balanceAfter: receiverAfter,
            idempotencyKey: inKey,
            note: input.note ?? null,
          },
        });

        await tx.auditLog.create({
          data: {
            action: "WALLET_TRANSFER",
            entityId: sender.id,
            metadata: {
              fromWalletId: sender.id,
              toWalletId: receiver.id,
              amount: input.amount,
              outgoingId: outgoing.id,
              incomingId: incoming.id,
            },
          },
        });

        return { replayed: false, outgoing, incoming };
      });
    },

    async getMutations(walletId: string, query: MutationsQueryInput) {
      const wallet = await db.wallet.findUnique({ where: { id: walletId } });
      if (!wallet) {
        throw new AppError("Dompet tidak ditemukan", 404, "WALLET_NOT_FOUND");
      }

      const items = await db.transaction.findMany({
        where: { walletId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: query.limit,
        ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      });

      const nextCursor =
        items.length === query.limit ? items[items.length - 1].id : null;

      return {
        wallet: { id: wallet.id, balance: wallet.balance },
        items,
        nextCursor,
      };
    },
  };
}

export const walletService = createWalletService();
