# Product Requirements Document (PRD) — Warung POS

**Versi Dokumen:** 2.0 (Multi-Tenant SaaS)  
**Terakhir Diperbarui:** 10 Desember 2026  
**Repository:** `warung-pos`  
**Stack:** Next.js 15 (App Router) · React 19 · TypeScript · Tailwind CSS v4 · Neon PostgreSQL / Local JSON

---

## 1. Ringkasan Produk & Visi

**Warung POS** adalah aplikasi Point-of-Sale (POS), manajemen stok, shift kasir, dan laporan penjualan berbasis web (PWA) yang dirancang khusus untuk **UMKM kuliner Indonesia** (warung makan, kedai kopi, ayam bakar, soto, dll.) dalam arsitektur **Multi-Tenant SaaS**.

### Masalah yang Diselesaikan
- Aplikasi POS konvensional sering terlalu kompleks, lambat saat jam ramai, atau butuh perangkat keras khusus.
- Pemilik warung membutuhkan kontrol penuh dari HP (laporan omzet, stok, pembatalan order, tutup shift) sekaligus kasir butuh layar transaksi yang super cepat, tetap jalan saat internet putus, dan mendukung printer termal 58mm/80mm.
- Pengelola platform membutuhkan sistem SaaS yang memungkinkan banyak warung mendaftar mandiri, terisolasi per toko, dengan kontrol masa aktif (`Trial` / `Pro` / `Selamanya`).

---

## 2. Target Pengguna & Peran (Roles)

| Role | Akses Halaman | Tanggung Jawab Utama |
|---|---|---|
| **Super Admin** (`superadmin`) | `/superadmin` | Mengelola seluruh warung/tenant: memantau statistik, memperpanjang paket (`Trial`, `Pro`, `Selamanya`), menangguhkan/mengaktifkan toko, menghapus toko, reset password pemilik toko, mengatur nomor WhatsApp CS platform, serta mengganti password Super Admin sendiri. |
| **Admin / Pemilik Warung** (`admin`) | `/admin`, `/pos` | Mengelola operasional warung: melihat laporan penjualan (harian/rentang tanggal + ekspor CSV & kirim via email), mengatur stok menu, membatalkan transaksi, memantau/tutup-paksa/koreksi shift, mengelola menu & harga (termasuk menu paket & harga ojol), mengelola akun kasir/admin, serta mengatur profil toko, QRIS, printer dapur, dan fitur aplikasi. |
| **Kasir** (`kasir`) | `/pos` | Mengoperasikan kasir harian: membuka/menutup shift, mencatat kas masuk/keluar, memproses pesanan (*Walk-in* & *Ojol*), menerima pembayaran Tunai/QRIS/Platform, mencetak struk pelanggan & tiket dapur, serta melihat riwayat pesanan hari ini. |

---

## 3. Arsitektur Multi-Tenant & Siklus Langganan

### 3.1 Isolasi Data (*Tenant Isolation*)
- Setiap warung memiliki entitas `stores` (`id`, `slug`, `plan`, `expires_at`, `is_active`, `suspend_reason`).
- Seluruh data operasional (`users`, `categories`, `menus`, `orders`, `stock_logs`, `shifts`, `store_settings`) terisolasi menggunakan `store_id` yang diambil strictly dari sesi terverifikasi di server (`session.storeId`), bukan dari parameter klien.

### 3.2 Pendaftaran Mandiri (`/register`)
- Pemilik usaha baru dapat mendaftar mandiri tanpa intervensi manual admin platform.
- Saat registrasi:
  - Warung otomatis dibuat dengan paket **Trial 14 Hari**.
  - Kategori starter bersih (`Makanan`, `Minuman`, `Lainnya`) otomatis dibuat.
  - Opsi opsional **"Isi menu contoh dulu"** untuk langsung mencoba alur POS.
  - Akun pemilik langsung aktif dengan role `admin` dan diarahkan ke `/admin`.

### 3.3 Skema Paket & Masa Aktif
- **`trial`**: Masa percobaan 14 hari sejak registrasi.
- **`pro`**: Paket berbayar dengan batas waktu (`expires_at`), dapat diperpanjang (+30 hari, +365 hari, atau tanggal custom) oleh Super Admin.
- **`lifetime`**: Aktif selamanya (`expires_at = null`).
- **Kedaluwarsa / Suspend**: Jika masa aktif habis atau toko disuspend oleh Super Admin, sesi user toko tersebut otomatis ditolak di server (*auto-logout*) dan login diblokir dengan pesan jelas + tombol kontak **WhatsApp CS**.
- **Banner Pengingat**: Admin warung melihat badge status paket di header `/admin` dan banner peringatan otomatis saat masa aktif tersisa <= 5 hari.

### 3.4 Mode Demo Publik (Khusus Store #1)
- Jika `DEMO_MODE=true` di Production, **hanya Store #1** yang masuk Mode Demo (pengaturan profil/fitur dikunci dan data di-reset harian pukul 03:00 WIB via `/api/cron/reset-demo`).
- Semua warung yang mendaftar mandiri (`store_id >= 2`) **tidak pernah** terkena reset demo atau penguncian Mode Demo.

---

## 4. Fitur & Persyaratan Fungsional

### 4.1 Autentikasi & Keamanan Akun (`/login`, `/register`, `/forgot-password`, `/reset-password`)
- Login menggunakan **Username atau Email** + Password (`scrypt` + `timingSafeEqual`).
- Cookie sesi `httpOnly`, `sameSite=lax`, `secure` di production, ditandatangani HMAC-SHA256, dan divalidasi ulang ke database pada setiap request (cek user aktif, role, masa aktif toko, dan `passwordChangedAt`).
- **Lupa Password & Reset Password**:
  - Kirim link reset via SMTP Gmail (`nodemailer`) dengan token acak 32-byte yang disimpan sebagai hash SHA-256, berlaku **15 menit**, dan **single-use**.
  - Anti-spam: cooldown 2 menit per akun/identifier di server & UI countdown, plus rate limit per IP.
  - Anti account enumeration: respons UI selalu seragam baik email terdaftar maupun tidak.
  - Halaman `/reset-password` memvalidasi status token di server sebelum form ditampilkan.

### 4.2 Kasir / Point-of-Sale (`/pos`)
- **Mode Transaksi**:
  - **Walk-in**: Pilih `Makan Sini` / `Bungkus`, nomor meja/nama pelanggan, dan catatan order.
  - **Ojol (Platform Delivery)**: Tab terpisah (jika `enableOjol` aktif) dengan daftar platform aktif (GoFood, GrabFood, ShopeeFood, atau custom) beserta markup harga otomatis atau harga khusus per platform.
- **Katalog Menu & Keranjang**:
  - Filter kategori, pencarian cepat, badge stok real-time (jika `enableStock` aktif), **Varian Menu** (menu tanpa varian 1-tap langsung masuk keranjang; menu bervarian membuka popup cepat 1-tap pilih varian dengan baris keranjang terpisah per varian), dan tampilan detail komponen isi untuk **Menu Paket (Combo)**.
  - **Catatan Cepat (Quick Notes)**: Chip catatan 1-tap per item yang bisa dikustomisasi langsung.
- **Pembayaran**:
  - Tunai (dengan tombol nominal cepat & hitung kembalian otomatis), QRIS (menampilkan gambar QRIS toko), dan Platform Ojol.
- **Cetak Struk Termal & Tiket Dapur (`58mm` & `80mm`)**:
  - Cetak langsung via main-window `@media print` ([thermal-print.ts](file:///Users/fadliraharjo/Documents/warung-pos/src/lib/thermal-print.ts)) untuk mencegah bug freeze/deadlock Print Preview di Chrome/macOS.
  - **Mode Cetak 2 Langkah (58mm Manual Tear)**: Jika `enableKitchenTicket` aktif, tersedia flow `Cetak Struk (1/2)` → sobek manual → `Lanjut Cetak Dapur (2/2)` atau cetak ulang Tiket Dapur (`*** SALINAN ***`).
- **Mode Offline (PWA + IndexedDB Queue)**:
  - Indikator status **Online / Offline** real-time di header.
  - Saat internet putus, transaksi tetap dapat diproses ke antrean lokal (terisolasi per `storeId`) dan otomatis tersinkronisasi ke server saat koneksi kembali.

### 4.3 Manajemen Shift Kasir (`/pos` & `/admin`)
- Penomoran shift **per warung** (`shifts.shift_number`, selalu dimulai dari `Shift #1` untuk tiap toko baru).
- Kasir buka shift dengan modal awal, mencatat kas masuk/keluar selama shift, lalu tutup shift dengan rekonsiliasi laci kas (mendukung mode *Blind Shift Close* agar kasir menghitung fisik tanpa melihat target sistem terlebih dahulu).
- Admin dapat memantau riwayat shift, mencetak laporan tutup kasir termal, melakukan **Tutup Paksa**, dan menambahkan **Koreksi Audit Shift**.

### 4.4 Back-Office Admin (`/admin`)
- **Laporan Penjualan**: Filter preset tanggal (`Hari Ini`, `7 Hari`, `30 Hari`, custom range), breakdown Tunai vs QRIS vs Platform Ojol (termasuk estimasi komisi & bersih), **Total Modal (HPP), Estimasi Laba Kotor, & Margin (%)** (khusus Admin, menggunakan snapshot `cost_price` saat transaksi), per-menu sales, jam tersibuk, **Export CSV** (UTF-8 BOM), dan **Kirim Laporan via Email** (ringkasan HTML + lampiran CSV).
- **Stok Menu**: Pengaturan stok awal harian, restock, penyesuaian (*adjustment*), serta log riwayat pergerakan stok (`restock`, `sale`, `cancel`, `adjustment`). Dapat dinonaktifkan lewat flag `enableStock` (saat nonaktif, info stok pada setting menu paket disembunyikan agar tidak membingungkan).
- **Riwayat Pesanan**: Pencarian, lihat ulang struk, dan pembatalan pesanan (*Admin-only*) dengan pengembalian stok otomatis.
- **Menu & Harga**: CRUD menu, kategori, urutan menu (*reorder*), upload foto menu, **Harga Modal (HPP)** opsional dengan preview margin (termasuk tombol hitung otomatis dari komponen paket), **Varian Menu** (maks 10 varian pilih-1 per menu seperti *Regular / Large* beserta harga & HPP per varian), harga khusus ojol, dan **Menu Paket (Combo)** yang otomatis memotong stok komponennya saat terjual. Data HPP tidak pernah dikirim atau ditampilkan ke role Kasir.
- **Pengaturan & Pengguna**:
  - Profil warung, upload logo & gambar QRIS, footer struk, toggle **Tiket Dapur**, toggle fitur (`enableShift`, `enableStock`, `enableOjol`), mode tutup shift, dan konfigurasi platform Ojol.
  - CRUD pengguna (`admin` / `kasir`), edit email pengguna, serta hapus akun dengan modal konfirmasi (data pesanan historis tetap aman tersimpan).
  - Info **Paket & Masa Aktif** warung beserta link perpanjangan ke WhatsApp CS.

### 4.5 Dashboard Super Admin (`/superadmin`)
- Ringkasan metrik seluruh platform (total warung, aktif, trial, pro/lifetime, hampir habis, total omzet).
- Daftar warung dengan filter, pencarian, dan **pagination** (`10 / 20 / 50` per halaman), info transaksi terakhir (`lastOrderAt`), aksi cepat perpanjang paket (`+30 Hari`, `+365 Hari`, `Aktif Selamanya`), suspend dengan alasan, hapus warung permanen, dan reset password pemilik warung.
- Form pengaturan **Nomor WhatsApp CS / Pengelola** langsung dari dashboard (`platform_settings`) dan ganti password Super Admin.

---

## 5. Persyaratan Non-Fungsional & Keamanan

| Aspek | Implementasi Saat Ini |
|---|---|
| **Kontrol Akses & CSRF** | Semua 33 endpoint API terproteksi `requireAuth` / `requireAdmin` / `requireSuperAdmin` + `verifySameOrigin` (wajib header `Origin`/`Referer` valid di production). |
| **Rate Limiting** | Berbasis database (`rate_limits`) pada endpoint auth (`login`, `register`, `forgot-password`, `reset-password`), order (`POST /api/orders`, `cancel`), email report, serta seluruh endpoint mutasi admin & superadmin. |
| **Proteksi SQLi & XSS** | 100% query PostgreSQL memakai parameterized queries (`$1, $2`); tidak ada `dangerouslySetInnerHTML`; semua template cetak termal di-escape (`escapeHtml`). |
| **Validasi Upload** | Gambar (`storeLogo`, `qrisImage`, `imageUrl`) divalidasi ukuran (`~350KB`), MIME (`PNG/JPEG/WebP` saja — SVG ditolak), dan **magic bytes** header file di server. |
| **HTTP Security Headers** | `Content-Security-Policy` (strict `default-src 'self'`, `object-src 'none'`), `Strict-Transport-Security`, `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, tanpa wildcard CORS. |
| **Audit & Sanitasi Log** | Error log di production otomatis meredaksi alamat email (`[redacted-email]`) dan tidak membuang raw stack/object PII. |
| **Verifikasi Otomatis** | `npm run test:security` ([security-test.mjs](file:///Users/fadliraharjo/Documents/warung-pos/scripts/security-test.mjs)) menguji 30 skenario keamanan end-to-end secara terisolasi. |

---

## 6. Struktur Route Utama

- **Halaman Web:** `/`, `/login`, `/register`, `/forgot-password`, `/reset-password`, `/pos`, `/admin`, `/superadmin`
- **API Auth:** `/api/auth/{login,logout,me,register,forgot-password,reset-password}`
- **API Operasional:** `/api/menus`, `/api/menus/[id]`, `/api/menus/reorder`, `/api/categories`, `/api/categories/[slug]`, `/api/orders`, `/api/orders/[id]/cancel`, `/api/stock`, `/api/shifts`, `/api/shifts/[id]/{cash,close,adjust}`, `/api/reports`, `/api/reports/email`
- **API Pengaturan & User:** `/api/settings`, `/api/settings/{features,platforms,quick-notes,shift-mode}`, `/api/users`, `/api/users/[id]`
- **API Super Admin & Cron:** `/api/superadmin/{stores,settings,password}`, `/api/superadmin/stores/[id]`, `/api/superadmin/stores/[id]/reset-owner-password`, `/api/cron/reset-demo`

---

## 7. Roadmap Berikutnya (Backlog)

1. **Topping / Add-on (Multi-Select):** Opsi tambahan berbayar yang bisa dipilih lebih dari satu per item (misal *+ Keju*, *+ Telur*, *+ Extra Shot*).
2. **Ekspansi Super Admin (Kelompok #2 & #3):** Log aktivitas (*audit trail*) lintas toko, pengumuman/broadcast banner ke dashboard warung, dan ekspor laporan platform.
3. **Notifikasi & Integrasi Lanjutan:** Webhook/notifikasi WhatsApp otomatis saat masa trial hampir habis dan dukungan printer Bluetooth ESC/POS langsung dari browser Android (Web Bluetooth).
