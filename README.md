# 🏆 SWE-LAB-GOLD — Standar Emas Arsitektur & Fundamental

Repositori ini (`themodeid/SWE-LAB-GOLD`) adalah **patokan standar emas** (*Golden Reference*) yang dijaga selalu bersih, teruji, dan siap dijadikan acuan setiap kali membangun proyek baru.

## 📂 Peta Repositori
```text
SWE-LAB-GOLD/
├── README.md                         ← Peta utama & aturan standar
├── docs/                             ← Ringkasan aturan per pilar
│   ├── 01-database-dan-transaksi.md  ← 3NF, ACID, FOR UPDATE, Idempotency
│   ├── 02-keamanan-dan-auth.md       ← JWT HttpOnly, RBAC, Anti-IDOR, Zod
│   └── 03-testing-dan-integrity.md   ← Mocking, Fail-Closed Write Lock, verify-local
└── 01-backend-express-prisma/        ← Standar Emas v1 (Express + TypeScript + Prisma + PostgreSQL)
    (Menyusul: 02-backend-nestjs-prisma/ dengan studi kasus & standar keamanan yang sama)
```

## ⚡ Quick Start & Verifikasi Lokal
Masuk ke folder `01-backend-express-prisma/` lalu jalankan:
```bat
verify-local.bat
```
Wajib lulus 3 tahap (`prisma generate` → `npm run build` → `npm test` 16/16 test hijau) sebelum perubahan apa pun masuk ke `main`.

## 🔄 Aturan Promosi (Playground `SWE-LAB` → `SWE-LAB-GOLD`)
1. Seluruh eksperimen dan latihan bebas dilakukan di repo kembaran [`themodeid/SWE-LAB`](https://github.com/themodeid/SWE-LAB) (`../swe-lab/`).
2. Hanya pola yang sudah matang, dipahami fundamentalnya, dan lulus `verify-local.bat` (Exit Code 0) yang dipromosikan ke `SWE-LAB-GOLD`.
3. Dilarang commit `.env`, `node_modules/`, `dist/`, atau kode percobaan setengah jadi ke repositori ini.
