# Panduan Quickstart KantinKampus

Panduan singkat untuk menyalakan seluruh layanan KantinKampus lewat Docker Compose, serta langkah menjalankan dan menguji `order-service` secara terpisah di lokal.

## 1. Kebutuhan Awal

- Docker Desktop (dengan Docker Compose v2) untuk menjalankan seluruh stack
- Node.js 24 LTS (opsional, jika ingin menjalankan atau mengetes `services/order-service` langsung di laptop)
- `curl` atau Postman untuk mencoba endpoint API

## 2. Menjalankan Sistem lewat Docker Compose

Catatan: langkah di bawah mengasumsikan `compose.yaml`, `menu-service`, dan `notification-service` sudah tergabung di repository utama.

1. Clone repository lalu masuk ke folder proyek:

```bash
git clone <url-repository-kantinkampus>
cd kantinkampus
```

2. Jalankan seluruh container sekaligus:

```bash
docker compose up --build -d
```

3. Cek status container dan health check:

```bash
docker compose ps
```

Daftar alamat yang aktif:
- `menu-service` (Service A): `http://localhost:8001/health`
- `order-service` (Service B): `http://localhost:8002/health`
- `notification-service` (Service C): `http://localhost:8003/health`
- RabbitMQ UI: `http://localhost:15672`
- Jaeger UI: `http://localhost:16686`

## 3. Akun Uji

| Peran | Username | Password | Hak Akses |
| :--- | :--- | :--- | :--- |
| `user` | `user1` | `pass123` | Buat pesanan (`POST /orders`), lihat pesanan sendiri (`GET /orders`) |
| `admin` | `admin1` | `admin123` | Tambah menu (`POST /menus`), lihat semua pesanan, ubah status (`PATCH /orders/:id/status`) |

## 4. Uji Alur Utama, Keamanan, dan Ketahanan

1. Login untuk mengambil token JWT:

```bash
curl -s -X POST http://localhost:8001/login \
  -H "Content-Type: application/json" \
  -d "{\"username\":\"user1\",\"password\":\"pass123\"}"
```

Simpan nilai `access_token` ke variabel `TOKEN` di shell.

2. Buat pesanan (`POST /orders`, memicu REST `B -> A` dan event `B -> C`):

```bash
curl -i -X POST http://localhost:8002/orders \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "X-Correlation-ID: demo-corr-001" \
  -d "{\"menu_id\":1,\"quantity\":2,\"notes\":\"Tidak pedas\"}"
```

Jika normal, server membalas `201 Created` (`X-Fallback-Used: false`) dan notifikasi masuk ke `GET http://localhost:8003/notifications`.

3. Uji keamanan tanpa token dan role yang salah:

```bash
# Tanpa token -> 401 application/problem+json
curl -i -X POST http://localhost:8002/orders \
  -H "Content-Type: application/json" \
  -d "{\"menu_id\":1,\"quantity\":1}"

# Role user mencoba update status -> 403 application/problem+json
curl -i -X PATCH http://localhost:8002/orders/1/status \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"status\":\"READY\"}"
```

4. Uji ketahanan saat `menu-service` dimatikan lalu dinyalakan lagi:

```bash
docker compose stop menu-service

# Permintaan ke-1 (fallback, breaker masih CLOSED -> setelah 1 gagal)
curl -i -X POST http://localhost:8002/orders \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"menu_id\":1,\"quantity\":1}"

# Permintaan ke-2 (memicu CB_FAILURE_THRESHOLD=2 -> breaker pindah ke OPEN)
curl -i -X POST http://localhost:8002/orders \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"menu_id\":1,\"quantity\":1}"

# Cek status circuit breaker di /health (state: OPEN)
curl -s http://localhost:8002/health

# Permintaan ke-3 saat OPEN langsung fallback (circuit_breaker_open) tanpa menunggu jaringan
curl -i -X POST http://localhost:8002/orders \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"menu_id\":1,\"quantity\":1}"

docker compose start menu-service
```

Tunggu sekitar 10 detik (`resetTimeoutMs`), lalu kirim ulang `POST /orders`. Respons kembali `201 Created` (`X-Fallback-Used: false`) dan status `circuit_breaker.state` pada `GET http://localhost:8002/health` otomatis kembali menjadi `CLOSED`.

## 5. Menjalankan `order-service` Secara Lokal (Tanpa Docker)

```bash
cd services/order-service
npm install
npm run build
npm run lint
npm test
```

Untuk menyalakan server lokal di PowerShell:

```powershell
$env:JWT_SECRET="isi-secret-lokal-untuk-testing"
$env:OTEL_ENABLED="false"
npm run dev
```

Cek health endpoint:

```bash
curl http://localhost:8002/health
```
