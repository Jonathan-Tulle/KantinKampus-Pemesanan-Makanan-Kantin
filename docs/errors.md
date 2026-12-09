# Katalog Error KantinKampus (RFC 9457 Problem Details)

Seluruh layanan KantinKampus (`menu-service`, `order-service`, dan `notification-service`) menggunakan format respons error standar **RFC 9457 (Problem Details for HTTP APIs)** dengan header:

```http
Content-Type: application/problem+json
```

## 1. Struktur Payload Standar

Setiap respons error mengembalikan objek JSON dengan properti berikut:

| Properti | Tipe | Wajib | Keterangan |
| :--- | :--- | :---: | :--- |
| `type` | `string` (URI) | Ya | Pengenal jenis error unik dengan prefix `https://kantinkampus.local/errors/<kode>` |
| `title` | `string` | Ya | Ringkasan singkat error yang konsisten untuk setiap kode |
| `status` | `integer` | Ya | Kode status HTTP yang sama dengan status respons |
| `detail` | `string` | Ya | Penjelasan spesifik mengapa permintaan gagal |
| `instance` | `string` | Ya | Path endpoint yang dipanggil (`req.originalUrl`) |
| `correlation_id` | `string` | Opsional | ID korelasi permintaan dari header `X-Correlation-ID` untuk pelacakan log |

## 2. Daftar Kode Error

| Kode `type` (`https://kantinkampus.local/errors/...`) | HTTP Status | `title` | Service Terkait | Penyebab Umum |
| :--- | :---: | :--- | :--- | :--- |
| `validation-error` | `400` | `Validation Error` | Service A, B, C | Payload JSON rusak, field wajib kosong, tipe/rentang nilai tidak valid, atau parameter URL `:id` bukan integer positif |
| `unauthorized` | `401` | `Unauthorized` | Service A, B | Header `Authorization: Bearer <token>` tidak ada, token kedaluwarsa/tidak valid, atau kredensial login salah |
| `forbidden` | `403` | `Forbidden` | Service A, B | Token valid, namun role (`user`) tidak berhak mengakses endpoint khusus `admin` atau mencoba melihat order milik pengguna lain |
| `not-found` | `404` | `Not Found` | Service A, B, C | Data menu/pesanan tidak ditemukan atau path endpoint tidak terdaftar |
| `menu-unavailable` | `409` | `Menu Unavailable` | Service B | Menu berhasil ditemukan di `menu-service`, tetapi statusnya `available: false` |
| `internal-error` | `500` | `Internal Server Error` | Service A, B, C | Kegagalan tak terduga pada database atau runtime internal service |

## 3. Contoh Respons Error per Kasus

### `400 Bad Request` (`validation-error`)
```json
{
  "type": "https://kantinkampus.local/errors/validation-error",
  "title": "Validation Error",
  "status": 400,
  "detail": "Field 'name' (string 1..120 karakter) dan 'price' (integer > 0) wajib valid.",
  "instance": "/menus",
  "correlation_id": "demo-corr-001"
}
```

### `401 Unauthorized` (`unauthorized`)
```json
{
  "type": "https://kantinkampus.local/errors/unauthorized",
  "title": "Unauthorized",
  "status": 401,
  "detail": "Token autentikasi Bearer wajib disertakan pada header Authorization.",
  "instance": "/orders",
  "correlation_id": "demo-corr-001"
}
```

### `403 Forbidden` (`forbidden`)
```json
{
  "type": "https://kantinkampus.local/errors/forbidden",
  "title": "Forbidden",
  "status": 403,
  "detail": "Role 'user' tidak memiliki izin untuk mengakses endpoint ini.",
  "instance": "/menus",
  "correlation_id": "demo-corr-001"
}
```

### `404 Not Found` (`not-found`)
```json
{
  "type": "https://kantinkampus.local/errors/not-found",
  "title": "Not Found",
  "status": 404,
  "detail": "Menu dengan id 999 tidak ditemukan.",
  "instance": "/menus/999",
  "correlation_id": "demo-corr-001"
}
```

### `409 Conflict` (`menu-unavailable`)
```json
{
  "type": "https://kantinkampus.local/errors/menu-unavailable",
  "title": "Menu Unavailable",
  "status": 409,
  "detail": "Menu 'Soto Ayam Spesial' saat ini sedang tidak tersedia.",
  "instance": "/orders",
  "correlation_id": "demo-corr-001"
}
```

### `500 Internal Server Error` (`internal-error`)
```json
{
  "type": "https://kantinkampus.local/errors/internal-error",
  "title": "Internal Server Error",
  "status": 500,
  "detail": "Terjadi kesalahan internal pada menu-service.",
  "instance": "/menus",
  "correlation_id": "demo-corr-001"
}
```
