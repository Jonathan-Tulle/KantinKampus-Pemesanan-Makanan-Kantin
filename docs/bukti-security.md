# Bukti Pengujian Security & Kepatuhan RFC 9457

Dokumen ini berisi bukti terukur aspek **Security** dan kepatuhan **RFC 9457** untuk bahan evaluasi ISO/IEC 25010 (`docs/evaluasi.md`) dan verifikasi kualitas oleh **Anggota 2 (`menu-service`)**.

## 1. Cakupan Verifikasi

- **Autentikasi JWT (`HS256`):** `POST /login` mengeluarkan token dengan klaim `sub` dan `role`, sedangkan kredensial salah ditolak `401 Unauthorized`.
- **Otorisasi RBAC (`user` vs `admin`):** Endpoint pengubah data (`POST /menus`) menolak permintaan tanpa token (`401`), token tidak valid/tampered (`401`), maupun token dengan role `user` (`403`), dan hanya menerima role `admin` (`201`).
- **Format Error Seragam (RFC 9457):** Seluruh error mengembalikan `Content-Type: application/problem+json` dengan field `type`, `title`, `status`, `detail`, `instance`, dan `correlation_id`.
- **Zero Hardcoded Secrets & Hashing Password:** Password akun di database disimpan sebagai salted `scrypt` hash (`salt:hash`), aplikasi menolak startup jika `JWT_SECRET` kosong, serta tidak ada secret/password hardcoded di source code.

## 2. Hasil Eksekusi Otomatis (`services/menu-service`)

Pengujian dijalankan pada **Node.js v22.22.0** di branch `feat/auth-menu-rfc9457`:

| Pemeriksaan | Perintah | Hasil | Keterangan |
| :--- | :--- | :---: | :--- |
| TypeScript Build | `npm run build` (`tsc`) | Lulus | Exit code `0`, tanpa error kompilasi |
| Linter | `npm run lint` (`eslint .`) | Lulus | Exit code `0`, `0` error dan `0` warning |
| Security & API Tests | `npm test` (`vitest run`) | Lulus (`14/14`) | `1 test file`, `14 passed (14)` dalam `6.38s` (`tests 3.79s`) |
| Validasi OpenAPI | `js-yaml` parse `docs/api/openapi.yaml` | Lulus | OpenAPI `3.0.3`, `8` paths, `15` schemas valid |
| Audit Hardcoded Secret | Pemindaian `16` file `.ts` di `src/` & `tests/` | Lulus | `0` password/token/secret hardcoded (`randomBytes` untuk test) |

### Ringkasan Skenario Uji Terukur (`tests/menu.security.test.ts`)

| Skenario Uji | Kondisi Uji | Hasil Aktual | Status |
| :--- | :--- | :--- | :---: |
| Health & Seed Menu | `GET /health` dan `GET /menus` | `200 OK`, `database: "up"`, `>= 4` menu awal (`id: 1` `Nasi Goreng Kampus`) | Lulus |
| Kontrak Sinkron `B -> A` | `GET /menus/1` | `200 OK` mengembalikan `{ id, name, price, available }` top-level | Lulus |
| Login JWT `HS256` | `POST /login` untuk `user1` & `admin1` | `200 OK` mengembalikan `Bearer` JWT valid dengan klaim `sub` & `role` | Lulus |
| Tolak Kredensial Salah | `POST /login` password salah / field kosong | `401` (`unauthorized`) & `400` (`validation-error`) berformat RFC 9457 | Lulus |
| Tolak Tanpa Token (`401`) | `POST /menus` tanpa header `Authorization` | `401 Unauthorized` (`application/problem+json`) | Lulus |
| Tolak Token Invalid (`401`) | `POST /menus` dengan JWT signature salah / malformed | `401 Unauthorized` (`application/problem+json`) | Lulus |
| Tolak Role Salah (`403`) | `POST /menus` memakai JWT role `user` | `403 Forbidden` (`application/problem+json`) | Lulus |
| Akses Admin (`201`) | `POST /menus` memakai JWT role `admin` | `201 Created`, menu baru tersimpan di SQLite & terbaca via `GET /menus/:id` | Lulus |
| Propagasi `X-Correlation-ID` | Request ke route tidak dikenal dengan `X-Correlation-ID` | Header dikembalikan & tertulis pada field `correlation_id` di respons `404` | Lulus |
| Keamanan Penyimpanan Password | Inspeksi record `users.password_hash` di SQLite | Tersimpan sebagai `salt:hash` (`32:128` hex chars `scrypt`), bukan plaintext | Lulus |

## 3. Verifikasi Quickstart & Clean Clone (Checklist #12)

- **Pengujian lokal `menu-service`:** Lulus oleh Anggota 2 (`npm install`, `npm run build`, `npm run lint`, `npm test`).
- **Pengujian `docs/quickstart.md` dengan `docker compose up` dari folder clone bersih:** **Lulus** oleh Anggota 2 (Docker `29.10.1`, Compose `v5.8.1`), mencakup seluruh 5 container sehat, login `user1`/`admin1`, alur `B -> A -> C`, penolakan `401`/`403` RFC 9457, fallback `202` + pemulihan `CLOSED`, serta trace & `correlation_id` lintas service. Laporan lengkap tersedia di [laporan-uji-quickstart.md](./laporan-uji-quickstart.md).
