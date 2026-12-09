# Bukti Evaluasi ISO/IEC 25010: Reliability

Catatan pengujian karakteristik Reliability (Fault Tolerance dan Recoverability) pada `services/order-service` untuk dimasukkan ke `docs/evaluasi.md`.

## 1. Hasil Pengujian Otomatis

Pengujian dijalankan di `services/order-service/` memakai Vitest v3.2.7 dan Supertest dengan server mock HTTP `menu-service` lokal serta database SQLite in-memory:

- `npm run build` (`tsc`): exit code 0
- `npm run lint` (`eslint .`): exit code 0
- `npm test` (`vitest run`): 2 file test lulus, total 9 test lulus (durasi 6.80s)
  - `tests/circuitBreaker.test.ts`: 2/2 lulus (8 ms)
  - `tests/orders.integration.test.ts`: 7/7 lulus (1274 ms), termasuk pengujian propagasi header W3C `traceparent`

## 2. Tabel Bukti Pengujian Reliability

| Sub-karakteristik | Skenario yang Diuji | Hasil yang Diamati | Status |
| :--- | :--- | :--- | :---: |
| Fault Tolerance (Timeout & Retry) | Request ke `menu-service` dengan `delayMs=500`, `timeoutMs=250`, dan `maxRetries=1` | Dua percobaan gagal karena `timeout_after_250ms` (`hitCount=2`), lalu `order-service` membalas `202 Accepted` (`X-Fallback-Used: true`) dalam 564 ms (durasi test 581 ms). | Lulus |
| Fault Tolerance (Fallback saat Service A Mati) | Server mock `menu-service` dihentikan saat `failureThreshold=2` | `order-service` tetap menerima pesanan sebagai `202 Accepted` (`menu_source: "fallback"`, `status: "PENDING_VERIFICATION"`, `degraded: true`) tanpa crash. | Lulus |
| Fault Tolerance (Circuit Breaker OPEN) | Request ke-3 setelah dua kali gagal beruntun | Request langsung dialihkan ke fallback (`202 Accepted`, `fallback_reason: "circuit_breaker_open"`, header `X-Circuit-Breaker-State: OPEN`) tanpa memanggil jaringan (`hitCount` tetap). | Lulus |
| Recoverability (Pemulihan Otomatis) | Server mock `menu-service` dinyalakan lagi pada port yang sama setelah melewati `resetTimeoutMs` | Request berikutnya otomatis mencoba `HALF_OPEN`, berhasil mendapat respon `200`, mengembalikan `201 Created` (`menu_source: "live"`, `X-Fallback-Used: false`), dan state breaker kembali ke `CLOSED` (durasi siklus test 306 ms). | Lulus |
| Penanganan Error Bisnis (`404`) | `menu-service` mengembalikan `404` untuk `menu_id: 999` | `order-service` meneruskan `404` berformat RFC 9457 tanpa retry dan tanpa menambah `failureCount` (`state` tetap `CLOSED`, `failureCount: 0`). | Lulus |

## 3. Rencana Perbaikan Berikutnya

1. Menambahkan proses pengecekan ulang untuk pesanan berstatus `PENDING_VERIFICATION` agar harga dan status ketersediaan menu diperbarui otomatis setelah `menu-service` kembali aktif.
2. Menyimpan cache menu lokal secara opsional dengan masa berlaku (TTL) bila diperlukan estimasi total harga langsung pada mode fallback.
