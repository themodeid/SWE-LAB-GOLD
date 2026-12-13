# 01 — Standar Database & Transaksi

Cheat sheet ringkas arsitektur data dan transaksi aman (*ACID & Concurrency*).

## Aturan Baku
1. **Desain 3NF & Integritas Relasi**:
   - 4 tabel inti: `users`, `wallets`, `transactions`, `audit_logs`.
   - Primary key memakai `UUID`; relasi anak ke induk memakai `onDelete: Restrict` agar histori finansial tidak terhapus diam-diam.
   - Index komposit `[walletId, createdAt]` dan `[entityId, createdAt]` untuk query histori cepat.
2. **Transaksi ACID (`db.$transaction`)**:
   - Perubahan saldo (`wallets.balance`), pencatatan mutasi (`transactions`), dan pencatatan jejak (`audit_logs`) wajib dalam **1 transaksi atomik** — gagal satu, batal semua.
3. **Penguncian Baris Deterministik (`FOR UPDATE`)**:
   - Transfer antar-dompet wajib mengunci baris dompet dengan `SELECT ... FROM wallets WHERE id = $1::uuid FOR UPDATE` secara berurutan (*deterministic lock ordering* lewat `lockWalletsInOrder`) untuk mencegah *race condition* dan *deadlock* saat `A -> B` dan `B -> A` berjalan bersamaan.
4. **Idempotency & Paginasi**:
   - Setiap mutasi wajib membawa `idempotencyKey` unik untuk mencegah kredit/debit ganda saat request terkirim ulang.
   - Daftar mutasi memakai *cursor pagination* (`limit` maks 50, `cursor` UUID) — dilarang query tanpa batas.
5. **Migrasi DDL Murni**:
   - File migrasi hanya untuk struktur tabel (`CREATE`/`ALTER`), tanpa menyelipkan data dummy/siluman.

## Rujukan Kode
- Skema Prisma: [`prisma/schema.prisma`](../01-backend-express-prisma/prisma/schema.prisma)
- Logika transaksi & lock ordering: [`src/modules/wallet/wallet.service.ts`](../01-backend-express-prisma/src/modules/wallet/wallet.service.ts)
- Validasi payload & paginasi: [`src/modules/wallet/wallet.schema.ts`](../01-backend-express-prisma/src/modules/wallet/wallet.schema.ts)
