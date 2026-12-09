# KantinKampus — Sistem Pemesanan Makanan Kantin (TIK3181)

Aplikasi pemesanan makanan kantin berbasis arsitektur **microservices** (Tema Studi Kasus No. 1 — Mata Kuliah **Aplikasi Berorientasi Service / TIK3181**) yang terdiri atas tiga service terpisah dengan basis data masing-masing, komunikasi sinkron REST dengan pola ketahanan (*timeout, retry, circuit breaker, fallback*), komunikasi asinkron melalui RabbitMQ, autentikasi JWT berbasis peran (RBAC), standar error RFC 9457, serta observabilitas terpusat dengan log JSON, `X-Correlation-ID`, dan Jaeger.

---

## 1. Identitas Kelompok

| Posisi | Nama Lengkap | NIM | Akun GitHub | Peran Resmi |
| :--- | :--- | :--- | :--- | :--- |
| **Anggota 1** | `Jonathan Christian .M.P. Tulle` | `240211060042` | `@Jonathan-Tulle` | Backend & Integrasi (`order-service`, Ketahanan, `quickstart.md`, `CHANGELOG.md`) |
| **Anggota 2** | `Friederik Ferdinand` | `240211060035` | `@kobayashikaitoo` | Koordinator & Arsitek + Keamanan (`menu-service`, JWT/RBAC, RFC 9457, OpenAPI, ADR) |
| **Anggota 3** | `Muhammad Taufik Akbar` | `240211060048` | `@blackaceraining` | DevOps & Observabilitas (`notification-service`, Compose, CI, Jaeger, `evaluasi.md`) |

---

## 2. Gambaran Sistem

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

- **Service A (`menu-service`, port `8001`):** Katalog menu kantin, penerbit token JWT (`POST /login`), dan kontrol akses berbasis peran (`admin` untuk `POST /menus`).
- **Service B (`order-service`, port `8002`):** Pembuatan dan pengelolaan pesanan (`POST/GET/PATCH /orders`), validasi menu ke Service A dengan *timeout*, *retry*, *circuit breaker*, dan *fallback* `202 Accepted`, serta penerbit event `order.created`.
- **Service C (`notification-service`, port `8003`):** Konsumen event `order.created` dari RabbitMQ yang menyimpan riwayat notifikasi ke SQLite dan meneruskan `correlation_id`.

---

## 3. Cara Menjalankan (Maksimal 5 Langkah)

Pastikan **Docker Desktop (Compose v2)** sudah aktif, lalu jalankan perintah berikut dari terminal:

1. **Clone repository dan masuk ke direktori proyek:**
   ```bash
   git clone https://github.com/Jonathan-Tulle/KantinKampus-Pemesanan-Makanan-Kantin.git
   cd KantinKampus-Pemesanan-Makanan-Kantin
   ```
2. **Nyalakan seluruh sistem dalam satu perintah (3 service + RabbitMQ + Jaeger):**
   ```bash
   docker compose up --build -d
   ```
3. **Verifikasi seluruh container dan health check berstatus `healthy`:**
   ```bash
   docker compose ps
   ```
4. **Login untuk mengambil JWT dan uji alur pemesanan (`B -> A -> C`):**
   ```bash
   curl -s http://localhost:8001/health
   curl -s http://localhost:8002/health
   curl -s http://localhost:8003/health
   ```
5. **Buka dashboard observabilitas bila diperlukan:**
   - Jaeger Tracing UI: `http://localhost:16686`
   - RabbitMQ Management UI: `http://localhost:15672`

Untuk skenario pengujian lengkap (order normal, uji `401`/`403` RFC 9457, dan simulasi mematikan `menu-service`), ikuti [docs/quickstart.md](docs/quickstart.md).

---

## 4. Akun Uji

| Peran | Username | Password | Hak Akses Utama |
| :--- | :--- | :--- | :--- |
| `user` | `user1` | `pass123` | `POST /orders`, `GET /orders` (pesanan sendiri), `GET /orders/:id` (milik sendiri) |
| `admin` | `admin1` | `admin123` | `POST /menus`, seluruh `GET /orders`, dan `PATCH /orders/:id/status` |

> **Catatan Keamanan:** Password dan secret tidak ditulis secara hardcoded di source code; nilai di atas disuntikkan melalui variabel environment pada konfigurasi runtime (lihat `.env.example`).

---

## 5. Daftar Tautan Dokumentasi (`docs/` & Rilis)

| Dokumen | Tautan | Keterangan |
| :--- | :--- | :--- |
| Spesifikasi Teknis (PRD) | [docs/PRD.md](docs/PRD.md) | Acuan arsitektur, kontrak endpoint, ketahanan, dan observability |
| Panduan Quickstart | [docs/quickstart.md](docs/quickstart.md) | Panduan langkah demi langkah demo alur utama, keamanan, dan ketahanan |
| Laporan Uji Quickstart | [docs/laporan-uji-quickstart.md](docs/laporan-uji-quickstart.md) | Bukti hasil uji clean-clone Docker Compose & end-to-end oleh Anggota 2 |
| Kontrak REST API | [docs/api/openapi.yaml](docs/api/openapi.yaml) | Spesifikasi OpenAPI 3.0.3 untuk seluruh endpoint REST |
| Kontrak Event Asinkron | [docs/api/asyncapi.yaml](docs/api/asyncapi.yaml) | Spesifikasi AsyncAPI 3.x untuk event `order.created` |
| Katalog Error RFC 9457 | [docs/errors.md](docs/errors.md) | Daftar kode error `application/problem+json` dan contoh respons |
| ADR 0001 | [docs/adr/0001-pemilihan-message-broker.md](docs/adr/0001-pemilihan-message-broker.md) | Keputusan pemilihan RabbitMQ sebagai message broker |
| ADR 0002 | [docs/adr/0002-strategi-autentikasi.md](docs/adr/0002-strategi-autentikasi.md) | Strategi autentikasi JWT `HS256`, RBAC, secret, dan RFC 9457 |
| Laporan Evaluasi ISO/IEC 25010 | [docs/evaluasi.md](docs/evaluasi.md) | Evaluasi kualitas perangkat lunak (Functional, Reliability, Security, Portability) |
| Bukti Reliability | [docs/bukti-reliability.md](docs/bukti-reliability.md) | Hasil terukur pengujian timeout, retry, circuit breaker, dan pemulihan |
| Bukti Security | [docs/bukti-security.md](docs/bukti-security.md) | Hasil terukur uji autentikasi JWT, RBAC `401`/`403`, RFC 9457, dan audit secret |
| Catatan Stand-Up & Koordinasi | [docs/standup.md](docs/standup.md) | Ringkasan kesepakatan kontrak, review PR, dan handoff antar anggota |
| Catatan Penggunaan AI | [docs/penggunaan-ai.md](docs/penggunaan-ai.md) | Transparansi pemakaian asisten AI dan verifikasi per anggota |
| Folder Bukti Observabilitas & Video | [docs/bukti/](docs/bukti/) | Screenshot trace Jaeger, contoh log JSON ber-correlation ID, dan video cadangan |
| Slide Presentasi | [docs/slide.pdf](docs/slide.pdf) | Materi presentasi kelompok (maks. 10 slide) |
| Riwayat Perubahan | [CHANGELOG.md](CHANGELOG.md) | Catatan rilis `v1.0.0` (Keep a Changelog) |
