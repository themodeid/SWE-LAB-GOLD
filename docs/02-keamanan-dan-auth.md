# 02 — Standar Keamanan & Autentikasi

Cheat sheet ringkas pertahanan berlapis (*Defense in Depth*) di level backend.

## Aturan Baku
1. **Validasi Input Ketat (Zod)**:
   - Seluruh `req.body`, `req.params`, dan `req.query` wajib lolos skema Zod sebelum masuk ke service (termasuk batas `min`/`max` nominal integer dan validasi format UUID).
2. **Hashing Password & Pencegahan Privilege Escalation**:
   - Password di-hash dengan `bcryptjs` (salt rounds 10) sebelum disimpan.
   - Endpoint registrasi publik (`register`) selalu memaksa `role: "USER"` di server — dilarang menerima pilihan role dari client.
3. **Autentikasi JWT via `HttpOnly` Cookie (`authGuard`)**:
   - `authGuard` memverifikasi token (prioritas cookie `ledger_token`, fallback header `Bearer`) dengan `ENV.JWT_SECRET` dan mengembalikan `401 UNAUTHORIZED` jika kosong/tidak valid.
   - Di mode `production`, `ENV.JWT_SECRET` wajib minimal 32 karakter (fail-fast saat startup di `env.ts`).
4. **Otorisasi RBAC & Anti-IDOR**:
   - **RBAC (`requireRole`)**: Membatasi endpoint sensitif (mis. `requireRole("ADMIN")`) dengan respons `403 FORBIDDEN_ROLE`.
   - **Anti-IDOR**: Pengguna non-admin hanya boleh mentransfer dari atau melihat mutasi `walletId` miliknya sendiri (`403 FORBIDDEN_WALLET_ACCESS`).
5. **Proteksi HTTP & Rate Limiting**:
   - Terpasang `helmet()`, `cors()` dengan whitelist `ENV.CORS_ORIGIN`, `express.json({ limit: "1mb" })`, `authLimiter` (10 req / 15 menit), dan `globalLimiter` (200 req / 15 menit).

## Rujukan Kode
- Konfigurasi app & security middleware: [`src/app.ts`](../01-backend-express-prisma/src/app.ts) & [`src/config/env.ts`](../01-backend-express-prisma/src/config/env.ts)
- Auth & RBAC: [`authGuard.ts`](../01-backend-express-prisma/src/middlewares/authGuard.ts), [`roleGuard.ts`](../01-backend-express-prisma/src/middlewares/roleGuard.ts), [`auth.service.ts`](../01-backend-express-prisma/src/modules/auth/auth.service.ts)
- Anti-IDOR & validasi: [`wallet.controller.ts`](../01-backend-express-prisma/src/modules/wallet/wallet.controller.ts), [`auth.schema.ts`](../01-backend-express-prisma/src/modules/auth/auth.schema.ts)
