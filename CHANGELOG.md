# Changelog

Catatan perubahan proyek KantinKampus mengikuti format [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) dan [Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-09

### Added
- `services/menu-service` (Service A): endpoint `GET /health`, `POST /login` (JWT `HS256`), `GET /menus`, `GET /menus/:id`, dan `POST /menus` (khusus `admin`) menggunakan SQLite (`node:sqlite`), hashing password `scrypt`, serta 14 unit dan security test.
- `services/order-service` (Service B): endpoint `POST /orders`, `GET /orders`, `GET /orders/:id`, `PATCH /orders/:id/status`, dan `GET /health`, komunikasi REST ke `menu-service` dengan timeout (`AbortController`), retry, circuit breaker (`CLOSED`, `OPEN`, `HALF_OPEN`), fallback (`202 Accepted`), publisher event `order.created` ke RabbitMQ, proteksi JWT + RBAC, serta 9 unit dan integration test.
- `services/notification-service` (Service C): consumer event `order.created` dari RabbitMQ dengan penyimpanan SQLite, endpoint `GET /notifications`, `GET /notifications/:id`, dan `GET /health`, serta 4 unit test.
- Format error seragam RFC 9457 (`application/problem+json`), log JSON terstruktur, penerusan `X-Correlation-ID`, dan tracing OpenTelemetry (OTLP) ke Jaeger pada ketiga service.
- `Dockerfile` untuk ketiga service, orkestrasi `compose.yaml` (3 service, RabbitMQ, dan Jaeger), template `.env.example`, serta workflow CI di `.github/workflows/ci.yml`.
- Dokumentasi proyek: `README.md`, `docs/PRD.md`, `docs/quickstart.md`, `docs/laporan-uji-quickstart.md`, kontrak `docs/api/openapi.yaml` dan `docs/api/asyncapi.yaml`, katalog error `docs/errors.md`, 2 ADR (`0001-pemilihan-message-broker.md` dan `0002-strategi-autentikasi.md`), `docs/evaluasi.md`, `docs/bukti-reliability.md`, `docs/bukti-security.md`, `docs/standup.md`, `docs/penggunaan-ai.md`, serta bukti observabilitas di `docs/bukti/` (`jaeger-trace.png` dan `sample-json-logs.jsonl`).

### Fixed
- Menyelaraskan default password seed di `compose.yaml`, field respons `GET /health` & `GET /notifications`, serta kode error RFC 9457 di `notification-service` dengan kontrak `openapi.yaml` dan `errors.md`.
- Memperbaiki tag image Jaeger (`1.62.0`) dan konfigurasi healthcheck di `compose.yaml` berdasarkan hasil uji clean-clone Docker Compose.
