# ADR 0001: Pemilihan Message Broker (RabbitMQ)

- **Status:** Accepted
- **Tanggal:** 2026-12-08
- **Penulis / Peran:** Anggota 2 (Koordinator & Arsitek + Keamanan)

## Konteks

Arsitektur KantinKampus memisahkan proses pembuatan pesanan (`order-service` / Service B) dan pencatatan notifikasi (`notification-service` / Service C). Ketika pesanan dibuat melalui `POST /orders`, Service B perlu menerbitkan event `order.created` secara asinkron agar Service C dapat memproses notifikasi tanpa coupling sinkron dan tetap tangguh apabila Service C sempat lambat atau restart.

Dibutuhkan message broker yang:
1. Ringan untuk dijalankan dalam 1 container pada Docker Compose di laptop mahasiswa/dosen.
2. Memiliki dukungan library resmi/populer untuk ekosistem Node.js & TypeScript (`amqplib`).
3. Mendukung queue durable dan manajemen pesan yang mudah diamati selama demo (UI manajemen).
4. Memenuhi ketentuan butir wajib komunikasi asinkron pada mata kuliah TIK3181 tanpa kompleksitas operasional berlebihan.

## Alternatif yang Dipertimbangkan

1. **RabbitMQ (`rabbitmq:3-management-alpine`)**
   - Kelebihan: Ringan (~250 MB RAM), hanya 1 container tanpa koordinator tambahan, protokol AMQP 0-9-1 matang, mendukung `durable` queue + `persistent` message, dilengkapi Management UI (`:15672`) untuk demo langsung.
   - Kekurangan: Throughput maksimum di bawah Kafka untuk skala big-data (tidak relevan untuk skala proyek kampus).
2. **Apache Kafka**
   - Kelebihan: Throughput tinggi dan log retensi jangka panjang.
   - Kekurangan: Kebutuhan memori lebih berat dan konfigurasi KRaft/broker lebih kompleks untuk demo 10 menit di lingkungan lokal mahasiswa.
3. **Redis Streams**
   - Kelebihan: Sangat ringan dan cepat.
   - Kekurangan: Semantik consumer group dan antarmuka observasi pesan bawaan tidak sejelas RabbitMQ Management UI untuk demonstrasi event-driven broker tradisional.
4. **NATS**
   - Kelebihan: Biner kecil dan latensi sangat rendah.
   - Kekurangan: Fitur persistensi memerlukan konfigurasi JetStream tambahan dan tidak memiliki dashboard web bawaan seperti RabbitMQ.

## Keputusan

Tim memilih **RabbitMQ (`rabbitmq:3-management-alpine`)** sebagai message broker utama dengan kontrak:
- URL koneksi standar Compose: `amqp://rabbitmq:5672`
- Queue durable: `order.created`
- Header pesan wajib membawa `correlation_id` dan metadata event JSON (`order_id`, `user_id`, `menu_id`, `menu_name`, `quantity`, `total_price`, `status`, `degraded`, `correlation_id`, `created_at`).

## Konsekuensi

- **Positif:**
  - `docker compose up` cepat dan stabil di laptop standar tanpa kehabisan RAM.
  - Event `order.created` bersifat durable sehingga pesan tidak hilang saat Service C restart.
  - Tim dapat memperlihatkan antrean pesan langsung di `http://localhost:15672` bila diperlukan saat tanya jawab.
- **Negatif / Mitigasi:**
  - Startup container RabbitMQ membutuhkan waktu ±10–15 detik sebelum port `5672` siap menerima koneksi AMQP; oleh karena itu `compose.yaml` wajib memakai `healthcheck` (`rabbitmq-diagnostics -q ping`) dan `order-service` harus tetap menangani kegagalan koneksi broker secara gracefully tanpa crash.
