# Warung POS — Aplikasi Kasir, Pesanan & Stok

Aplikasi kasir (Point of Sale) modern berbasis **Next.js (App Router) + Tailwind CSS** untuk warung, kafe, dan usaha kuliner UMKM. Siap jalan lokal tanpa setup database, dan siap deploy gratis di **Vercel + Neon PostgreSQL**.

## Live Demo

Coba langsung aplikasinya di: **[https://warpos-fdl.vercel.app/](https://warpos-fdl.vercel.app/)**

| Role | Username | Password | Akses |
|---|---|---|---|
| **Admin** | `admin` | `admin123` | Dashboard laporan, manajemen stok, pesanan & pembatalan, menu & harga, pengaturan |
| **Kasir** | `kasir` | `kasir123` | Layar kasir POS, pembayaran Tunai & QRIS, cetak struk 58mm/80mm, riwayat harian |

> **Catatan Mode Demo:**
> - Di halaman login tersedia tombol **isi otomatis** untuk akun Kasir & Admin.
> - Anda bebas mencoba membuat transaksi, mencetak struk, menambah/mengurangi stok, membatalkan pesanan, serta menambah/mengedit menu.
> - Demi menjaga kenyamanan pengunjung lain, akun demo (`admin` & `kasir`) serta pengaturan toko/logo dikunci, dan **data demo di-reset otomatis setiap hari pukul 03:00 WIB**.

## Fitur Utama

- **2 Role Login (Kasir & Admin)**
  - **Kasir:** Layar order cepat dengan filter kategori & pencarian menu, dukungan pembayaran **Tunai** (hitung kembalian otomatis) dan **QRIS**, cetak struk termal ukuran **58mm / 80mm**, serta riwayat transaksi harian.
  - **Admin:**
    - **Laporan Penjualan:** Ringkasan omzet harian/rentang tanggal, metode pembayaran (Tunai vs QRIS), grafik tren omzet harian, serta rekap jumlah terjual per menu & kategori.
    - **Stok Menu:** Pelacakan stok otomatis untuk menu pilihan, penambahan/penyesuaian stok, serta riwayat keluar-masuk stok dengan paginasi.
    - **Daftar Pesanan & Pembatalan:** Filter berdasarkan tanggal dan metode pembayaran; pembatalan pesanan khusus Admin yang otomatis mengembalikan stok.
    - **Menu, Kategori & Harga:** Kelola kategori kustom, tambah/edit/hapus menu, atur status aktif/nonaktif, dan ubah urutan kartu menu di layar kasir (drag-and-drop atau tombol naik/turun).
    - **Pengaturan General & Pengguna:** Ubah nama usaha, logo toko, alamat, nomor telepon, footer struk, serta kelola akun admin & kasir.

## Keamanan

- **HTTP Security Headers:** `HSTS`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, dan `Permissions-Policy`.
- **Autentikasi & Sesi:** Password hashing `scrypt` + random salt, cookie sesi bertanda tangan HMAC-SHA256 (`httpOnly`, `sameSite: lax`, `secure`), validasi sesi ke database (auto-logout saat ganti password/role/hapus akun), serta fail-fast `AUTH_SECRET` di production.
- **Anti Brute-Force & CSRF:** Rate limiting berbasis database pada login & transaksi serta pengecekan `Origin`/`Referer` (`verifySameOrigin`) pada seluruh endpoint mutating.
- **Transaksi & Stok Aman:** Perhitungan harga 100% di server, query PostgreSQL terparameterisasi, serta transaksi atomik dengan `SELECT ... FOR UPDATE` untuk mencegah race condition stok.

## Cara Menjalankan di Lokal

```bash
npm install
npm run dev
```

Buka [http://localhost:3000](http://localhost:3000) di browser.
Secara default tanpa file `.env`, data tersimpan otomatis di `.local-data/db.json` sehingga bisa langsung dicoba.

## Cara Deploy Gratis ke Vercel + Neon PostgreSQL

1. Push repository ini ke GitHub.
2. Masuk ke [vercel.com](https://vercel.com) → **Add New Project** → import repository GitHub.
3. Di dashboard project Vercel, buka tab **Storage** → **Create Database** → pilih **Neon (Serverless Postgres)** → hubungkan ke project (otomatis mengisi `DATABASE_URL`).
4. Tambahkan environment variable `AUTH_SECRET` di **Settings → Environment Variables** dengan string acak panjang (minimal 32 karakter).
   - *(Opsional untuk mode demo publik)* Tambahkan `DEMO_MODE=true`, `NEXT_PUBLIC_DEMO_MODE=true`, `NEXT_PUBLIC_SHOW_DEMO_ACCOUNTS=true`, dan `CRON_SECRET` untuk mengaktifkan proteksi akun demo & auto-reset harian.
5. Klik **Redeploy**. Saat pertama kali diakses, tabel database serta akun & data awal akan terbuat secara otomatis.
6. Untuk penggunaan warung sungguhan (`DEMO_MODE=false`), login sebagai `admin` / `admin123` lalu segera ganti password dan sesuaikan nama/logo usaha di menu **Pengaturan**.
