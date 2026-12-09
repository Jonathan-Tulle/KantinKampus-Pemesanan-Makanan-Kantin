# Changelog

Catatan perubahan proyek KantinKampus disusun mengikuti format [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) dan [Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-08

### Added
- Menambahkan spesifikasi proyek lengkap di `docs/PRD.md`.
- Menambahkan `services/order-service` (Service B) menggunakan TypeScript, Express, dan SQLite (`node:sqlite`):
  - Endpoint `POST /orders`, `GET /orders`, `GET /orders/:id`, `PATCH /orders/:id/status`, serta `GET /health`.
  - Panggilan REST ke `menu-service` dengan timeout (`AbortController`), retry, circuit breaker (`CLOSED`, `OPEN`, `HALF_OPEN`), dan fallback (`202 Accepted`).
  - Publisher event `order.created` ke RabbitMQ.
  - Verifikasi token JWT (`HS256`), pembatasan role `user` dan `admin`, serta format error RFC 9457 (`application/problem+json`).
  - Log JSON terstruktur, penerusan header `X-Correlation-ID`, dan tracer OpenTelemetry OTLP.
  - Pengujian otomatis unit dan integrasi menggunakan Vitest dan Supertest, serta konfigurasi ESLint.
- Menambahkan dokumentasi awal `docs/quickstart.md` dan `docs/bukti-reliability.md`.
