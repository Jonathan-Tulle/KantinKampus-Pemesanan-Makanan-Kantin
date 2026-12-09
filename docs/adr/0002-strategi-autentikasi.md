# ADR 0002: Strategi Autentikasi, Otorisasi (RBAC), dan Penanganan Error Seragam (RFC 9457)

- **Status:** Accepted
- **Tanggal:** 2026-12-08
- **Penulis / Peran:** Anggota 2 (Koordinator & Arsitek + Keamanan)

## Konteks

Ketentuan tugas wajib TIK3181 mensyaratkan:
1. Endpoint login yang menghasilkan token autentikasi.
2. Seluruh endpoint pengubah data wajib dilindungi token dengan minimal 2 peran (`user` dan `admin`).
3. Tidak ada secret, password, atau token yang ditulis secara hardcoded di dalam source code.
4. Seluruh respons error pada ketiga service memakai format seragam Problem Details (**RFC 9457**, `Content-Type: application/problem+json`).

Service A (`menu-service`) bertanggung jawab sebagai penerbit token (`POST /login`), sedangkan Service B (`order-service`) perlu memverifikasi token dan peran secara mandiri tanpa harus memanggil Service A setiap kali ada permintaan ke `/orders` (agar ketahanan dan latensi Service B terjaga bahkan saat Service A sedang mati).

## Alternatif yang Dipertimbangkan

1. **JWT Stateless (`HS256`) + RBAC Klaim Token + Hash Password `scrypt`**
   - Kelebihan: Service B dapat memverifikasi tanda tangan JWT dan klaim `sub`/`role` secara lokal menggunakan `JWT_SECRET` bersama. Saat Service A dimatikan pada demo ketahanan, pengguna yang sudah login tetap bisa membuat pesanan di Service B. Password di database SQLite Service A disimpan menggunakan `crypto.scryptSync` dengan salt acak dan verifikasi `timingSafeEqual`.
   - Kekurangan: Token tidak bisa langsung dicabut sebelum masa berlaku habis (`expiresIn = 3600` detik) tanpa mekanisme blacklist.
2. **Opaque Session Token + Introspection Endpoint ke Service A**
   - Kelebihan: Pencabutan sesi bersifat instan.
   - Kekurangan: Menciptakan single point of failure: jika Service A dimatikan saat demo circuit breaker, semua request terautentikasi ke Service B langsung gagal `401/500`.

## Keputusan

1. **Autentikasi & Otorisasi:**
   - Memakai **JWT `HS256` stateless** yang diterbitkan oleh `POST /login` di `menu-service`.
   - Klaim minimal yang divalidasi oleh middleware di `menu-service` dan `order-service`: `sub` (username) dan `role` (`"user"` | `"admin"`).
   - Otorisasi berbasis peran (RBAC):
     - `POST /menus` dan `PATCH /orders/:id/status`: khusus role `admin` (`403` untuk `user`).
     - `POST /orders`, `GET /orders`, `GET /orders/:id`: dapat diakses `user` dan `admin`, dengan pembatasan kepemilikan data pada `order-service` agar role `user` hanya melihat pesanan miliknya (`403` jika membaca pesanan milik orang lain).
2. **Manajemen Secret & Konfigurasi:**
   - Aplikasi mewajibkan variabel lingkungan `JWT_SECRET` saat startup (`process.exit(1)` jika kosong) dan menerima kredensial seed akun melalui `SEED_USER_PASSWORD` serta `SEED_ADMIN_PASSWORD` — tidak ada secret atau password produksi di source code.
   - Nilai contoh aman didokumentasikan pada `.env.example` dan `services/*/.env.example`, sedangkan `compose.yaml` menggunakan fallback khusus development (`${JWT_SECRET:-dev-only-change-me}`) agar `docker compose up` berhasil dari repository bersih tanpa langkah manual menyalin `.env`.
3. **Standar Error Lintas Service (RFC 9457):**
   - Ketiga service mengembalikan `Content-Type: application/problem+json` dengan struktur `{ type, title, status, detail, instance, correlation_id }` menggunakan base URI `https://kantinkampus.local/errors/<kode-error>`.

## Konsekuensi

- **Positif:**
  - Service B tetap dapat memvalidasi JWT dan menjalankan skenario fallback `202 Accepted` meskipun Service A sedang dihentikan.
  - Kontrak error konsisten di seluruh service sehingga klien mudah menangani `400`, `401`, `403`, `404`, `409`, dan `500`.
  - Lulus audit keamanan tanpa hardcoded secret di source code.
- **Negatif / Mitigasi:**
  - Masa berlaku token dibatasi 1 jam (`3600` detik) untuk meminimalkan risiko apabila token bocor.
  - Semua service yang memverifikasi JWT harus memakai nilai `JWT_SECRET` yang identik.
