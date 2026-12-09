# Bukti Observabilitas (`docs/bukti/`)

Folder ini menyimpan bukti observabilitas sistem **KantinKampus**:

1. **`sample-json-logs.jsonl`** — Contoh log terstruktur JSON dari `order-service`, `menu-service`, dan `notification-service` yang membawa `correlation_id` yang sama pada satu transaksi pemesanan.
2. **Screenshot Trace Jaeger (`jaeger-trace.png`)** — Diambil setelah menjalankan `docker compose up --build` lalu melakukan satu request `POST /orders` dan membuka UI Jaeger di `http://localhost:16686` (pilih service `order-service` untuk melihat span `order-service` → `menu-service`).
3. **Video Cadangan Demo (`demo-cadangan.mp4`)** — Rekaman maksimal 5 menit dari seluruh alur demo (opsional/cadangan jika terjadi kendala teknis saat hari H).
