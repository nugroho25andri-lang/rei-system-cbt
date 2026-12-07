# REI CBT Rust API

Backend baru REI CBT menggunakan Rust, Axum, Tokio, dan SQLx/PostgreSQL.

## Status

Tahap awal: service skeleton dan endpoint health/readiness. Belum menggantikan API Next.js dan belum digunakan untuk data produksi.

## Menjalankan lokal

1. Pasang Rust stable dan PostgreSQL.
2. Buat database dan user khusus aplikasi.
3. Salin `.env.example` menjadi `.env`, lalu isi `DATABASE_URL` dengan kredensial lokal.
4. Jalankan:

```powershell
cargo check
cargo run
```

Endpoint:
- `GET http://127.0.0.1:3200/health` — status proses API.
- `GET http://127.0.0.1:3200/ready` — status koneksi PostgreSQL.

## Prinsip keamanan

- Jangan commit file `.env`, password, token, atau dump database.
- PostgreSQL hanya boleh menerima koneksi dari host aplikasi/jaringan internal.
- Jangan expose port API secara langsung ke internet; gunakan reverse proxy atau Cloudflare Tunnel.
- Gunakan akun PostgreSQL khusus aplikasi dengan hak minimum.
- Endpoint bisnis, autentikasi, dan migrasi data akan ditambahkan setelah skema PostgreSQL diaudit.

## Strategi migrasi

Backend lama tetap berjalan. Fitur dipindahkan per modul dan diuji di staging. Tidak ada perubahan otomatis terhadap database MySQL produksi.
