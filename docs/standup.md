# Catatan Stand-Up & Koordinasi Tim KantinKampus

Dokumen ini mencatat kesepakatan kontrak, hasil review PR lintas anggota, serta handoff teknis oleh **Anggota 2 (Koordinator & Arsitek + Keamanan)**.

---

## Stand-Up 1 — Penguncian Kontrak Awal & Tech Stack

- **Keputusan Stack:** Seragam **Node.js 24 LTS + TypeScript 5 + Express 4 + SQLite (`node:sqlite`)** dengan RabbitMQ dan Jaeger OTLP HTTP (`http://jaeger:4318/v1/traces`).
- **Kontrak Port & DNS Internal:**
  - `menu-service` (Service A): `http://menu-service:8001`
  - `order-service` (Service B): `http://order-service:8002`
  - `notification-service` (Service C): `http://notification-service:8003`
- **Kontrak REST `B -> A`:** `GET /menus/:id` wajib mengembalikan objek top-level `{ id, name, price, available }` (`200 OK`) atau error `404` berformat `application/problem+json`.
- **Kontrak Keamanan & Error:** JWT `HS256` dengan klaim `{ sub, role }`, zero hardcoded secret, serta RFC 9457 (`https://kantinkampus.local/errors/<kode>`).
- **Kontrak Event `B -> C`:** Queue durable `order.created` pada RabbitMQ dengan header `correlation_id`.

---

## Stand-Up 2 — Review PR #1 (`feat/order-service` — Anggota 1)

- **Reviewer:** Anggota 2 (`@kobayashikaitoo`)
- **Hasil Pemeriksaan Kontrak:**
  1. `services/order-service/src/clients/menuClient.ts` memvalidasi respons `GET /menus/:id` sebagai objek top-level (`id`, `name`, `price`, `available`), meneruskan `X-Correlation-ID` + W3C `traceparent`, serta tidak memicu retry/breaker untuk `404`.
  2. `services/order-service/src/middleware/auth.ts` memverifikasi JWT `HS256` dengan klaim `sub` + `role` (`"user" | "admin"`) dan menolak permintaan tanpa token (`401`) atau salah peran (`403`) memakai RFC 9457.
  3. `services/order-service/src/config.ts` tidak menyimpan secret hardcoded dan menolak startup bila `JWT_SECRET` kosong.
  4. Ketahanan (`timeout 1500 ms`, `retry 2x`, `circuitBreaker threshold=2, resetTimeout=10000 ms`, fallback `202 Accepted`) selaras dengan `docs/PRD.md`.
- **Status:** Siap digabung ke `main` setelah `menu-service` dan `compose.yaml` siap.

---

## Stand-Up 3 — Penyelesaian `feat/auth-menu-rfc9457` (Anggota 2) & Handoff ke Anggota 3

- **Selesai di branch `feat/auth-menu-rfc9457`:**
  - `services/menu-service/` (Service A: `GET /health`, `POST /login`, `GET /menus`, `GET /menus/:id`, `POST /menus` khusus `admin`, SQLite `node:sqlite`, hash `scrypt`, RFC 9457, OpenTelemetry + `X-Correlation-ID`, serta security test suite).
  - `.env.example` (root), `README.md`, `docs/api/openapi.yaml`, `docs/adr/0001-pemilihan-message-broker.md`, `docs/adr/0002-strategi-autentikasi.md`, `docs/errors.md`, `docs/bukti-security.md`, `docs/penggunaan-ai.md`.
- **Catatan Handoff untuk Anggota 3 (DevOps & Observabilitas + Service C):**
  1. Pada `compose.yaml`, pastikan variabel environment berikut diteruskan agar `docker compose up` langsung berhasil dari clone bersih tanpa langkah manual menyalin `.env`:
     - `JWT_SECRET=${JWT_SECRET:-dev-only-change-me}` (sama persis di `menu-service` dan `order-service`)
     - `SEED_USER_PASSWORD=${SEED_USER_PASSWORD:-pass123}` dan `SEED_ADMIN_PASSWORD=${SEED_ADMIN_PASSWORD:-admin123}` khusus pada container `menu-service`
     - `OTEL_ENABLED=${OTEL_ENABLED:-true}` dan `OTEL_EXPORTER_OTLP_ENDPOINT=http://jaeger:4318/v1/traces`
  2. Gunakan `Dockerfile` dengan base image Node.js yang mendukung `node:sqlite` (`node:24-alpine` atau `node:22-alpine`) untuk `menu-service`, `order-service`, dan `notification-service`.
  3. Pada `.github/workflows/ci.yml`, jalankan `npm ci`, `npm run build`, `npm run lint`, dan `npm test` untuk ketiga service pada setiap push/PR.
  4. Setelah `compose.yaml` dan `notification-service` ter-merge ke `main`, Anggota 2 akan menjalankan uji `docs/quickstart.md` dari folder clone bersih untuk melengkapi bukti Portability (`Checklist #12`).
