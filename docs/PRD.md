# Product Requirements Document (PRD): KantinKampus

Dokumen acuan spesifikasi teknis untuk Tugas Akhir Kelompok Aplikasi Berorientasi Service (TIK3181), tema studi kasus no. 1: KantinKampus (pemesanan makanan kantin).

## 1. Ringkasan dan Ruang Lingkup

KantinKampus dibangun menggunakan tiga service kecil yang saling berkomunikasi lewat REST dan message broker, dilengkapi ketahanan lintas service, autentikasi JWT berbasis peran, format error RFC 9457, observabilitas terpusat, serta konfigurasi Docker Compose dan GitHub Actions CI.

Fokus pengerjaan dibatasi pada pemenuhan seluruh 12 butir wajib (Bagian 3), 11 luaran (Bagian 5), dan 16 checklist pengumpulan (Bagian 8). Seluruh butir nilai tambah (API gateway, pagination/filter, DLQ/idempotent consumer, rate limiting, header Deprecation, Prometheus/Grafana, MkDocs, dan uji beban k6) ditahan dulu sampai seluruh butir wajib berjalan stabil dengan satu perintah `docker compose up`.

## 2. Arsitektur dan Tech Stack

Ketiga service memakai stack yang sama agar integrasi, shared pattern, dan penyiapan CI berjalan seragam:

- Runtime dan bahasa: Node.js 24 LTS + TypeScript 5
- Framework HTTP: Express 4
- Database per service: SQLite terisolasi memakai built-in `node:sqlite` (`DatabaseSync`)
- Autentikasi: `jsonwebtoken` (`HS256`)
- Message broker: RabbitMQ (`rabbitmq:3-management-alpine`) lewat `amqplib`
- Observabilitas: log JSON terstruktur, header `X-Correlation-ID`, dan OpenTelemetry OTLP HTTP ke Jaeger (`:4318`)
- Linter dan pengujian: ESLint 9 (`typescript-eslint`), Vitest, Supertest
- Deployment dan CI: Docker Compose (5 container) dan GitHub Actions

### Daftar Container dan Port

| Container | Peran | Port | Penyimpanan |
| :--- | :--- | :---: | :--- |
| `menu-service` | Service A (Katalog Menu dan Login) | `8001` | `./data/menu.db` |
| `order-service` | Service B (Pemesanan dan Ketahanan) | `8002` | `./data/order.db` |
| `notification-service` | Service C (Konsumen Event) | `8003` | `./data/notification.db` |
| `rabbitmq` | Message Broker | `5672`, `15672` | Volume broker |
| `jaeger` | Distributed Tracing Collector & UI | `16686`, `4318` | In-memory |

### Diagram Alur Sistem

```mermaid
flowchart LR
    Client["Client (curl / Postman)"]
    A["Service A: menu-service (:8001) + SQLite"]
    B["Service B: order-service (:8002) + SQLite"]
    MQ["RabbitMQ (:5672)"]
    C["Service C: notification-service (:8003) + SQLite"]
    J["Jaeger OTLP (:4318 / UI :16686)"]

    Client -->|"POST /login"| A
    Client -->|"POST/GET/PATCH /orders (JWT + X-Correlation-ID)"| B
    B -->|"REST GET /menus/:id (Timeout, Retry, Circuit Breaker)"| A
    B -->|"Publish event: order.created"| MQ
    MQ -->|"Consume: order.created"| C
    A -.->|"OTLP Trace"| J
    B -.->|"OTLP Trace"| J
    C -.->|"OTLP Trace"| J
```

## 3. Kontrak API per Service

### 3.1 Service A: `menu-service` (`:8001`)

- `GET /health`: Status kesehatan service dan koneksi SQLite (`200 OK`).
- `POST /login`: Autentikasi akun uji dan menghasilkan token JWT (`HS256`, berlaku 1 jam).
  - Akun uji auto-seed: `user1` / `pass123` (role `user`) dan `admin1` / `admin123` (role `admin`).
  - Klaim JWT wajib: `{ "sub": "<username>", "role": "user" | "admin" }`.
  - Contoh respons `200 OK`:
    ```json
    {
      "access_token": "<jwt-hs256>",
      "token_type": "Bearer",
      "expires_in": 3600,
      "user": {
        "username": "user1",
        "role": "user"
      }
    }
    ```
- `GET /menus`: Daftar seluruh menu (minimal 4 menu contoh di-seed otomatis saat startup, `200 OK`).
- `GET /menus/:id`: Detail 1 menu (`200 OK`) atau error `404` format RFC 9457.
  ```json
  {
    "id": 1,
    "name": "Nasi Goreng Kampus",
    "price": 15000,
    "available": true
  }
  ```
- `POST /menus`: Menambah item menu baru (`201 Created`). Wajib token JWT dengan role `admin` (`401` tanpa token, `403` jika role `user`).

### 3.2 Service B: `order-service` (`:8002`)

- `GET /health`: Mengembalikan status service, database SQLite, dan snapshot `circuit_breaker` (`state`, `failureCount`, `failureThreshold`, `resetTimeoutMs`).
- `POST /orders`: Membuat pesanan baru (wajib JWT role `user` atau `admin`).
  - Body: `{ "menu_id": number, "quantity": number (1..100), "notes"?: string }`.
  - Memanggil `GET http://menu-service:8001/menus/{menu_id}` dengan membawa `X-Correlation-ID` dan header trace `traceparent`.
  - Jika `menu-service` merespons normal dan `available: true`: simpan order dengan status `CREATED`, `menu_source: "live"`, `degraded: false`, terbitkan event `order.created`, lalu balas `201 Created` (header `X-Fallback-Used: false`).
  - Jika `menu-service` membalas `404`: teruskan `404 Not Found` format RFC 9457 tanpa retry dan tanpa menambah `failureCount` circuit breaker.
  - Jika menu ditemukan namun `available: false`: balas `409 Conflict` (`menu-unavailable`).
  - Jika `menu-service` mati, timeout, atau circuit breaker dalam status `OPEN`: simpan order dengan status `PENDING_VERIFICATION`, `degraded: true`, `menu_source: "fallback"`, terbitkan event `order.created`, lalu balas `202 Accepted` dengan header `X-Fallback-Used: true`, `X-Circuit-Breaker-State`, dan field `fallback_reason`.
- `GET /orders`: Mengembalikan daftar pesanan (`200 OK`). Role `admin` melihat semua pesanan; role `user` hanya melihat pesanan milik `sub` sendiri.
- `GET /orders/:id`: Mengembalikan detail pesanan (`200 OK`). Role `user` ditolak `403 Forbidden` bila mencoba membaca pesanan milik user lain.
- `PATCH /orders/:id/status`: Mengubah status pesanan (`PENDING_VERIFICATION | CREATED | PREPARING | READY | COMPLETED | CANCELLED`, `200 OK`). Hanya boleh diakses oleh role `admin`.

### 3.3 Service C: `notification-service` (`:8003`)

- Consumer RabbitMQ yang mendengarkan queue `order.created`, menyimpan catatan notifikasi ke database SQLite sendiri, dan mencetak log JSON dengan `correlation_id` yang sama.
- `GET /notifications`: Mengembalikan daftar notifikasi tersimpan untuk pengecekan demo (`200 OK`).
- `GET /health`: Status service, SQLite, dan koneksi RabbitMQ (`200 OK`).

## 4. Kontrak Event Asinkron (`order.created`)

- Broker: RabbitMQ (`amqp://rabbitmq:5672`)
- Queue (durable): `order.created`
- Header pesan: `correlation_id` sesuai `X-Correlation-ID`
- Payload JSON:
  ```json
  {
    "order_id": 101,
    "user_id": "user1",
    "menu_id": 1,
    "menu_name": "Nasi Goreng Kampus",
    "quantity": 2,
    "total_price": 30000,
    "status": "CREATED",
    "degraded": false,
    "correlation_id": "corr-abc-123",
    "created_at": "2026-12-08T10:00:00.000Z"
  }
  ```

## 5. Ketentuan Lintas Service

### 5.1 Ketahanan (`B -> A`)

- Timeout: `1500 ms` per percobaan HTTP memakai `AbortController`.
- Retry: maksimal `2` kali percobaan ulang (jeda `200 ms`) hanya untuk kegagalan jaringan, timeout, atau HTTP `5xx`.
- Circuit Breaker: `failureThreshold = 2` (2 kegagalan beruntun memindahkan `CLOSED` ke `OPEN`), `resetTimeoutMs = 10000` (10 detik, agar transisi `HALF_OPEN` ke `CLOSED` mudah didemokan saat `menu-service` dinyalakan lagi).
- Fallback: ketika `menu-service` tidak terjangkau, `order-service` tetap merespons `202 Accepted` dengan status `PENDING_VERIFICATION` untuk diproses verifikasi saat layanan pulih.

### 5.2 Keamanan dan Secret

- Token memakai JWT `HS256` dengan `JWT_SECRET` dari environment variable.
- Tidak ada secret, kunci penandatanganan, atau password produksi yang ditulis di source code. Semua variabel dikonfigurasi lewat environment dan didokumentasikan pada `.env.example`.
- Di `compose.yaml`, gunakan default dev lokal seperti `${JWT_SECRET:-dev-only-change-me}` agar `docker compose up` langsung berjalan dari clean clone tanpa langkah manual, sementara aplikasi menolak startup bila `JWT_SECRET` kosong.

### 5.3 Format Error RFC 9457

Semua respons error mengembalikan `Content-Type: application/problem+json` dengan field `type`, `title`, `status`, `detail`, `instance`, dan `correlation_id`:

| Kode `type` (`https://kantinkampus.local/errors/...`) | HTTP Status | Keterangan |
| :--- | :---: | :--- |
| `validation-error` | `400` | Payload JSON tidak valid atau parameter di luar batas |
| `unauthorized` | `401` | Header `Authorization` kosong atau token JWT tidak valid |
| `forbidden` | `403` | Role tidak berhak atau akses ke order milik pengguna lain |
| `not-found` | `404` | Data menu/order atau route tidak ditemukan |
| `menu-unavailable` | `409` | Menu ditemukan secara live namun `available: false` |
| `internal-error` | `500` | Kesalahan internal service |

### 5.4 Observabilitas

- Log terstruktur: setiap baris log ke `stdout`/`stderr` berupa JSON valid berisi `timestamp`, `level`, `service`, `correlation_id`, `trace_id`, dan `message`.
- Correlation ID: membaca `X-Correlation-ID` (atau membuat UUID jika kosong) lalu meneruskannya di header respons, REST `B -> A`, dan pesan RabbitMQ.
- Distributed tracing: OpenTelemetry mengekspor span ke Jaeger (`http://jaeger:4318/v1/traces`), dan request outbound `fetch` menyuntikkan header W3C `traceparent` agar trace `order-service -> menu-service` tersambung di UI Jaeger (`http://localhost:16686`).

## 6. Pembagian Peran, Kriteria Lulus, dan Evaluasi

### Pembagian Peran Tim

- Backend & Integrasi + Dokumentasi Rilis: `services/order-service/` (Service B, DB sendiri, REST `B -> A`, ketahanan, publish `order.created`, integration test), `docs/quickstart.md`, `CHANGELOG.md` (`1.0.0`), dan bukti Reliability.
- Koordinator/Arsitek + Keamanan + Service A: `services/menu-service/` (Service A, DB sendiri, `/login` JWT, RBAC 2 peran, seed menu, security test `401`/`403` & RFC 9457), `.env.example`, `docs/api/openapi.yaml`, 2 ADR di `docs/adr/`, `docs/errors.md`, `README.md`, catatan stand-up, dan uji `quickstart.md` di laptop bersih.
- DevOps & Observabilitas + Service C: `services/notification-service/` (Service C, DB sendiri, consumer `order.created`, test consumer), `Dockerfile` tiap service, `compose.yaml`, `.github/workflows/ci.yml`, logging JSON + Correlation ID + Jaeger tracing, `docs/api/asyncapi.yaml`, `docs/bukti/`, dan penggabungan `docs/evaluasi.md` (ISO/IEC 25010).

### Kriteria Penerimaan Utama

1. `docker compose up` dari repo bersih menyalakan seluruh 5 container hingga health check hijau tanpa langkah manual.
2. Login di Service A -> `POST /orders` di Service B -> REST ke Service A -> `201 Created` -> event `order.created` tersimpan di Service C.
3. Menghentikan `menu-service` tidak menjatuhkan `order-service` (`202 Accepted` fallback + breaker `OPEN`), dan menyalakan ulang `menu-service` memulihkan breaker ke `CLOSED` otomatis.
4. Permintaan tanpa token (`401`), salah role (`403`), dan validasi gagal (`400`/`404`) seluruhnya mengembalikan `application/problem+json`.
5. GitHub Actions CI hijau menjalankan linter dan minimal 3 automated tests; UI Jaeger menampilkan trace `B -> A` dan log dua service memiliki `correlation_id` yang sama.

### Rencana Evaluasi ISO/IEC 25010 (`docs/evaluasi.md`)

1. Functional Suitability: bukti kesesuaian endpoint REST dan alur event terhadap kontrak OpenAPI dan AsyncAPI.
2. Reliability: bukti uji timeout, retry, circuit breaker `OPEN`, fallback `202`, dan auto-recovery.
3. Security: bukti uji akses `401`/`403`, format RFC 9457, dan pengecekan nol secret di kode.
4. Portability: bukti keberhasilan menjalankan `docs/quickstart.md` dengan `docker compose up` di laptop anggota lain.

## 7. Jadwal Demo (15 Menit) dan Checklist Pengumpulan

| Menit | Kegiatan | PIC | Yang Ditunjukkan |
| :---: | :--- | :---: | :--- |
| 0-1 | Gambaran sistem | Arsitek & Keamanan | Diagram 3 service, broker RabbitMQ, dan alur data |
| 1-3 | Menyalakan sistem | DevOps & Observabilitas | `docker compose up` sampai seluruh health check hijau |
| 3-5 | Alur utama | Arsitek & Keamanan | Login -> `POST /orders` -> panggilan ke Service A -> notifikasi di Service C |
| 5-6 | Keamanan | Arsitek & Keamanan | Request tanpa token (`401`) dan salah role (`403`) berformat RFC 9457 |
| 6-8 | Ketahanan | Backend & Integrasi | Matikan Service A -> fallback aktif -> nyalakan lagi -> pulih otomatis |
| 8-9 | Observabilitas | DevOps & Observabilitas | Trace `B -> A` di Jaeger dan log JSON ber-`correlation_id` sama |
| 9-10 | Dokumentasi & evaluasi | Backend & Integrasi | `README.md`, `openapi.yaml`, 1 ADR, dan ringkasan ISO/IEC 25010 |
| 10-15 | Tanya jawab | Semua | Penjelasan kode, keputusan arsitektur, dan alur sistem |

Sebelum dikumpulkan, pastikan seluruh 16 butir Checklist Bagian 8 pada dokumen tugas tercentang, termasuk `docs/penggunaan-ai.md`, `docs/slide.pdf` (maks. 10 slide, link repo di slide terakhir), video cadangan di `docs/bukti/`, dan akses repository untuk dosen.
