# 🏆 SWE-LAB-GOLD — Standar Emas Arsitektur & Fundamental

Repositori ini (`themodeid/SWE-LAB-GOLD`) adalah **patokan standar emas** (*Golden Reference*) yang selalu dijaga bersih, teruji, dan siap dijadikan acuan setiap kali membangun proyek baru.

## 📦 Struktur Standar Emas
- **`ledger-express-prisma/`** *(Standar Emas v1)* — Mini Dompet & Buku Kas dengan **Express + TypeScript + Prisma ORM + PostgreSQL + Zod + Testing/Mocking**.
- **`ledger-nestjs-prisma/`** *(Standar Emas v2 — menyusul)* — Kasus domain yang sama dibangun dengan **NestJS + Prisma ORM**.

## 🔄 Aturan Promosi (Playground → Gold)
1. **Eksperimen bebas** dilakukan di folder lokal `../swe-lab/` (tidak terhubung ke GitHub).
2. Hanya pola, arsitektur, dan kode yang sudah **bersih, paham fundamentalnya, dan lulus verifikasi penuh** (`verify-local.bat` exit code 0) yang dipromosikan ke `swe-lab-gold/`.
3. Dilarang commit `.env`, `node_modules/`, atau kode percobaan setengah jadi ke repositori ini.
