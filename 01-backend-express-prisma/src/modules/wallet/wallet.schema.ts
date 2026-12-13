import { z } from "zod";

export const walletIdParamSchema = z.object({
  id: z.string().uuid("ID dompet harus UUID yang valid"),
});

export const topupSchema = z.object({
  walletId: z.string().uuid("walletId harus UUID yang valid"),
  amount: z
    .number()
    .int("Nominal harus bilangan bulat Rupiah")
    .min(1000, "Minimal setor Rp 1.000")
    .max(100_000_000, "Maksimal setor Rp 100.000.000 per transaksi"),
  idempotencyKey: z
    .string()
    .trim()
    .min(4, "idempotencyKey minimal 4 karakter")
    .max(100, "idempotencyKey maksimal 100 karakter"),
  note: z.string().trim().max(150).optional(),
});

export const transferSchema = z.object({
  fromWalletId: z.string().uuid("fromWalletId harus UUID yang valid"),
  toWalletId: z.string().uuid("toWalletId harus UUID yang valid"),
  amount: z
    .number()
    .int("Nominal harus bilangan bulat Rupiah")
    .min(1000, "Minimal transfer Rp 1.000")
    .max(100_000_000, "Maksimal transfer Rp 100.000.000 per transaksi"),
  idempotencyKey: z
    .string()
    .trim()
    .min(4, "idempotencyKey minimal 4 karakter")
    .max(100, "idempotencyKey maksimal 100 karakter"),
  note: z.string().trim().max(150).optional(),
});

export const mutationsQuerySchema = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1, "limit minimal 1")
    .max(50, "limit maksimal 50")
    .default(20),
  cursor: z.string().uuid("cursor harus UUID yang valid").optional(),
});

export type TopupInput = z.infer<typeof topupSchema>;
export type TransferInput = z.infer<typeof transferSchema>;
export type MutationsQueryInput = z.infer<typeof mutationsQuerySchema>;
