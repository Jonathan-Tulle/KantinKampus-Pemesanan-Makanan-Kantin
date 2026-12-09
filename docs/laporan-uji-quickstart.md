# Laporan Uji Quickstart dari Repository Bersih (Checklist #12)

Dokumen ini mencatat hasil pengujian end-to-end terhadap panduan [docs/quickstart.md](./quickstart.md) oleh anggota yang **tidak menulisnya** (**Anggota 2**, di laptop sendiri dari folder hasil clone bersih).

## 1. Identitas & Lingkungan Pengujian

- **Penguji:** Friederik Ferdinand (`@kobayashikaitoo` — Anggota 2, Koordinator & Arsitek + Keamanan)
- **Penulis Quickstart:** Jonathan Christian .M.P. Tulle (`@Jonathan-Tulle` — Anggota 1)
- **Tanggal Uji:** 2026-12-09
- **Sistem Operasi:** Windows 10 Home Single Language (Docker Engine `29.10.1`, Docker Compose `v5.8.1`)
- **Lokasi Uji:** Folder clone bersih sementara (`%TEMP%\kantinkampus-quickstart-test`, branch `fix/final-polish-contracts` commit `69c01b5`) tanpa salinan `.env` manual.

## 2. Hasil Uji Langkah demi Langkah

| Langkah Quickstart | Perintah / Skenario | Hasil Aktual yang Diamati | Status |
| :--- | :--- | :--- | :---: |
| **1. Menyalakan Stack** | `docker compose up --build -d` dan `docker compose ps` | Seluruh **5 container** (`kantinkampus-menu-service`, `kantinkampus-order-service`, `kantinkampus-notification-service`, `kantinkampus-rabbitmq`, `kantinkampus-jaeger`) naik; seluruh container ber-healthcheck berstatus `healthy` | Lulus |
| **2. Health Endpoint** | `GET /health` pada `:8001`, `:8002`, `:8003` | Ketiganya membalas `200 OK` (`database: "up"`, `order-service` `circuit_breaker.state: "CLOSED"`, `notification-service` `broker_connected: true`) | Lulus |
| **3. Login Akun Uji** | `POST /login` untuk `user1` (`pass123`) & `admin1` (`admin123`) | Keduanya membalas `200 OK` dengan `token_type: "Bearer"` dan token JWT `HS256` valid | Lulus |
| **4. Alur Utama `B -> A -> C`** | `POST /orders` (`menu_id: 1`, `quantity: 2`, `X-Correlation-ID: quickstart-corr-001`) lalu `GET /notifications` | `order-service` membalas `201 Created` (`X-Fallback-Used: false`, `X-Circuit-Breaker-State: CLOSED`, `total_price: 30000`); `GET /notifications` membalas `200 OK` (`total: 1`, `order_id: 2`, `correlation_id: "quickstart-corr-001"`) | Lulus |
| **5. Keamanan (`401` / `403` / `201`)** | `POST /orders` tanpa token; `PATCH /orders/1/status` & `POST /menus` pakai role `user`; `POST /menus` pakai role `admin` | Tanpa token → `401` (`application/problem+json`, `unauthorized`); role `user` → `403` (`application/problem+json`, `forbidden`); role `admin` → `201 Created` (`id: 6`, `"Bakso Uji"`) | Lulus |
| **6. Ketahanan (`menu-service` mati)** | `docker compose stop menu-service`, lalu kirim 3 request `POST /orders` dan cek `GET /health` | Req #1 → `202 Accepted` (`X-Fallback-Used: true`, `CLOSED`, `timeout_after_1500ms`); Req #2 → `202 Accepted` (`OPEN`); `GET /health` → `state: "OPEN"`, `failureCount: 2`; Req #3 → `202 Accepted` (`fallback_reason: "circuit_breaker_open"`) | Lulus |
| **7. Pemulihan Otomatis** | `docker compose start menu-service`, tunggu >10 detik (`resetTimeoutMs`), lalu `POST /orders` & `GET /health` | `POST /orders` kembali membalas `201 Created` (`X-Fallback-Used: false`, `X-Circuit-Breaker-State: CLOSED`, `menu_source: "live"`); `GET /health` otomatis kembali `state: "CLOSED"`, `failureCount: 0` | Lulus |

## 3. Bukti Observabilitas (Jaeger & Log JSON Ber-Correlation ID)

- **Jaeger Services (`http://localhost:16686/api/services`):** Tercatat aktif `order-service`, `notification-service`, dan `menu-service`.
- **Jaeger Traces (`http://localhost:16686/api/traces?service=order-service&limit=5`):** Terverifikasi 5 trace tercatat (masing-masing 7–8 span).
- **Log JSON Nyata dengan `correlation_id: "quickstart-corr-001"` dan `trace_id: "c507ecd1a8ba128744aff8520c762dc0"`:**

```json
{"timestamp":"2026-12-09T14:29:12.229Z","level":"info","service":"menu-service","correlation_id":"quickstart-corr-001","trace_id":"c507ecd1a8ba128744aff8520c762dc0","message":"HTTP request completed","method":"GET","path":"/menus/1","status":200,"duration_ms":2}
{"timestamp":"2026-12-09T14:29:12.343Z","level":"info","service":"order-service","correlation_id":"quickstart-corr-001","trace_id":"c507ecd1a8ba128744aff8520c762dc0","message":"Published order.created event","order_id":2,"queue":"order.created"}
{"timestamp":"2026-12-09T14:29:12.343Z","level":"info","service":"order-service","correlation_id":"quickstart-corr-001","trace_id":"c507ecd1a8ba128744aff8520c762dc0","message":"Order created","order_id":2,"menu_source":"live","degraded":false,"breaker_state":"CLOSED"}
{"timestamp":"2026-12-09T14:29:12.343Z","level":"info","service":"order-service","correlation_id":"quickstart-corr-001","trace_id":"c507ecd1a8ba128744aff8520c762dc0","message":"HTTP request completed","method":"POST","path":"/orders","status":201,"duration_ms":165}
{"timestamp":"2026-12-09T14:29:12.380Z","level":"info","service":"notification-service","correlation_id":"quickstart-corr-001","trace_id":"none","message":"Consumed order.created event and stored notification","notification_id":1,"order_id":2,"user_id":"user1","queue":"order.created"}
```

## 4. Temuan Selama Uji Clean Clone & Perbaikan

1. **Tag image Jaeger di `compose.yaml`:** Semula tertulis `jaegertracing/all-in-one:1.62` yang tidak ditemukan di Docker Hub (`not found` saat `docker compose up`). Diperbaiki menjadi `jaegertracing/all-in-one:1.62.0`.
2. **Healthcheck `jaeger` di `compose.yaml`:** Semula memakai `wget` yang tidak tersedia di image minimal Jaeger sehingga berisiko memunculkan status `unhealthy`. Healthcheck `wget` dihapus dan seluruh 5 container menyala normal tanpa error.

## 5. Kesimpulan

Seluruh langkah di [docs/quickstart.md](./quickstart.md) berjalan lancar dari clone bersih dengan satu perintah `docker compose up --build -d` tanpa langkah manual tambahan (**Checklist #1, #2, #3, #4, #5, dan #12 Lulus**).
