# Project Rules — Warung POS

## Wajib Sebelum Ngoding
- Baca bagian relevan di `PRD.md` dulu sebelum membuat atau mengubah fitur (baca `DESIGN.md` hanya jika mengubah UI).
- Sebutkan bagian `PRD.md` yang relevan, lalu berikan rencana singkat (3–5 poin) sebelum implementasi.
- Jika request bertentangan dengan `PRD.md` atau belum tercantum di `PRD.md`, tanya & konfirmasi dulu. Jangan nebak.

## Saat Ngoding
- Ikuti struktur folder, naming, dan pola kode yang sudah ada.
- Kerjakan yang diminta saja; jangan refactor, rename, atau ubah bagian lain tanpa izin.
- Jangan tambah dependency/library baru tanpa konfirmasi.
- Jangan hardcode secret atau API key; selalu pakai `.env` / environment variables.
- Validasi semua input di server (`src/lib/validation.ts`) dan tangani error via `AppError` + `handleApiError`.
- **Multi-Tenant & Dual DB:** Selalu isolasi query memakai `session.storeId` dari server (bukan input frontend). Setiap perubahan metode/skema DB wajib sinkron di `src/lib/db/{interface,local,postgres}.ts` dan naikkan `adapterVersion`.
- **Keamanan API:** Setiap endpoint mutasi (`POST/PATCH/DELETE`) wajib pakai `verifySameOrigin`, guard auth (`requireAuth`/`requireAdmin`/`requireSuperAdmin`), rate limit (`enforceRateLimit`/`enforceMutationRateLimit`), dan 100% parameterized SQL (`$1, $2`).
- **Git Workflow:** Commit & push selalu ke branch `dev`. Jangan pernah merge ke `main` kecuali diminta eksplisit.

## Hemat Token & Tetap Fokus
- Baca hanya file atau rentang baris yang relevan (gunakan pencarian terarah, hindari baca file besar penuh jika tidak perlu).
- Untuk pertanyaan sederhana atau perubahan kecil (1–2 file), langsung jawab/eksekusi ringkas tanpa penjelasan bertele-tele.
- Jangan tempel ulang potongan kode panjang di chat; cukup berikan link file dan ringkasan perubahan.

## Setelah Ngoding
- Jalankan `npx tsc --noEmit`, `npm run lint`, dan `npm run build` (plus `npm run test:security` jika menyentuh API, auth, upload, atau validasi). Laporkan hasilnya apa adanya.
- Jika ada fitur baru atau perubahan behavior yang sudah disetujui, update `PRD.md`.
- Ringkas daftar file yang berubah secara singkat di akhir jawaban.
