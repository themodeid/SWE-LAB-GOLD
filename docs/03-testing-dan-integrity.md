# 03 — Standar Testing & Integritas Sistem

Cheat sheet ringkas verifikasi otomatis (*Verification-Driven*) dan proteksi saat skema database bermasalah.

## Aturan Baku
1. **Dependency Injection untuk Unit Test & Mocking**:
   - Service menerima adapter database lewat parameter (`createWalletService(db)` dan `createAuthService(db)`), sehingga seluruh logika bisnis bisa diuji cepat memakai mock DB tanpa tergantung koneksi PostgreSQL aktif.
2. **Cakupan Uji Wajib (`npm test`)**:
   - **Unit Test Bisnis** (`wallet.service.test.ts` — 8 skenario): validasi Zod, top-up + audit log, replay idempotency, transfer atomik, penolakan saldo kurang (`409`), transfer ke dompet sendiri (`400`), dan *deterministic lock ordering* (`A->B` vs `B->A`).
   - **Security & Integrity Test** (`securityAndIntegrity.test.ts` — 8 skenario): `authGuard` (`401`), `requireRole` (`403`), Anti-IDOR transfer & mutasi (`403`), hashing password + paksa role `USER`, hingga simulasi kerusakan skema DB & auto-recovery.
3. **Fail-Closed Write Lock (`dbIntegrityGuard`)**:
   - Endpoint `GET /api/health` mengecek keberadaan seluruh tabel & kolom wajib di `REQUIRED_LEDGER_SCHEMA`.
   - Jika tabel/kolom hilang atau muncul kode error PostgreSQL struktural (`42P01`, `42703`, `42883`, `3F000`), middleware `dbIntegrityWriteGuard` otomatis mengunci seluruh rute tulis (`POST`, `PUT`, `PATCH`, `DELETE`) dengan status `503` sementara rute baca (`GET`) tetap terbuka, lalu pulih otomatis (*auto-recovery*) saat skema diperbaiki.
4. **Gatekeeper Lokal (`verify-local.bat`)**:
   - Wajib lulus **Exit Code 0** (`prisma generate` → `npm run build` → `npm test`) sebelum kode dipromosikan ke `SWE-LAB-GOLD` atau di-push ke `main`.

## Rujukan Kode
- DB Integrity Guard: [`src/utils/dbIntegrityGuard.ts`](../01-backend-express-prisma/src/utils/dbIntegrityGuard.ts)
- Test suite: [`wallet.service.test.ts`](../01-backend-express-prisma/src/__tests__/wallet.service.test.ts) & [`securityAndIntegrity.test.ts`](../01-backend-express-prisma/src/__tests__/securityAndIntegrity.test.ts)
- Gatekeeper script: [`verify-local.bat`](../01-backend-express-prisma/verify-local.bat)
