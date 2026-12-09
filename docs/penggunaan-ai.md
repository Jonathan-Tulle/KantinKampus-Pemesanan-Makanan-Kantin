# Catatan Penggunaan AI (Transparansi Akademik)

Dokumen ini disusun untuk memenuhi ketentuan **Bagian 7 (Penggunaan AI)** dan **Checklist #14** pada tugas akhir mata kuliah Aplikasi Berorientasi Service (TIK3181).

---

## Anggota 1 — Backend & Integrasi (`services/order-service`)

- **Alat yang dipakai:** Google Gemini melalui Antigravity IDE.
- **Bagian yang dibantu:**
  - Pembuatan kode awal `services/order-service` mencakup 4 endpoint `/orders`, akses SQLite (`node:sqlite`), pola ketahanan (`timeout`, `retry`, `circuit breaker`), publisher RabbitMQ, tracing OpenTelemetry, serta test otomatis dengan Vitest dan Supertest.
  - Perumusan draf dokumentasi teknis awal (`docs/PRD.md`, `docs/quickstart.md`, `docs/bukti-reliability.md`, dan `CHANGELOG.md`).
- **Modifikasi dan verifikasi mandiri:**
  - Menyederhanakan logika fallback di `menuClient.ts` dan `routes/orders.ts` agar cukup memakai satu jalur fallback (`202 Accepted`, status `PENDING_VERIFICATION`) supaya kode lebih ringkas, sekaligus memastikan error `404` dari `menu-service` tidak memicu retry atau circuit breaker.
  - Memastikan tracing OpenTelemetry menyala paling awal lewat `bootstrapTracing.ts` dan header pelacakan (`X-Correlation-ID` serta header trace) ikut terkirim saat `order-service` memanggil `menu-service`.
  - Menyiapkan `.gitignore` dan memeriksa seluruh file agar tidak ada secret atau file lokal yang ikut ter-push ke repository GitHub, lalu memverifikasi `npm run build`, `npm run lint`, dan seluruh 9 test otomatis (`npm test`) berjalan lulus sebelum mengunggah kode ke repository GitHub.

---

## Anggota 2 — Koordinator & Arsitek + Keamanan (`services/menu-service`, Kontrak, Dokumentasi)

- **Alat yang dipakai:** Antigravity AI coding assistant.
- **Bagian yang dibantu:**
  - Penyusunan struktur `services/menu-service/` (`src/app.ts`, `src/config.ts`, `src/db/menuRepository.ts`, `src/security/password.ts`, `src/security/jwt.ts`, `src/middleware/auth.ts`, `src/errors/problemDetails.ts`, `src/routes/auth.ts`, `src/routes/menus.ts`, serta unit/security test di `tests/menu.security.test.ts`).
  - Penyusunan spesifikasi awal `docs/api/openapi.yaml`, `docs/errors.md`, `docs/adr/0001-pemilihan-message-broker.md`, `docs/adr/0002-strategi-autentikasi.md`, `.env.example`, dan `README.md`.
- **Modifikasi dan verifikasi yang dilakukan sendiri:**
  - Memeriksa keselarasan kontrak antara `services/order-service/src/clients/menuClient.ts` (karya Anggota 1) dan `GET /menus/:id` di `menu-service` agar mengembalikan objek menu top-level `{ id, name, price, available }` tanpa wrapper `{ data }`.
  - Memastikan nol secret/password hardcoded di source code dan test (password seed dibaca dari environment variable; test menggunakan `crypto.randomBytes`).
  - Menjalankan `npm install`, `npm run build`, `npm run lint`, `npm test`, validasi YAML `docs/api/openapi.yaml`, dan audit secret secara langsung serta meninjau ulang seluruh kode yang di-commit agar dapat dijelaskan saat sesi tanya jawab.

---

## Anggota 3 — DevOps & Observabilitas (`services/notification-service`, Compose, CI, Evaluasi)

- **Alat yang dipakai:** `[Diisi oleh Anggota 3]`
- **Bagian yang dibantu:** `[Diisi oleh Anggota 3]`
- **Modifikasi dan verifikasi mandiri:** `[Diisi oleh Anggota 3]`
