# Panduan Update GC Barber (paket ini)

## Apa yang berubah
| File | Perubahan |
|---|---|
| `src/App.jsx` | Laporan Excel dan WhatsApp sekarang punya baris Voucher (jumlah dan total). Excel juga punya sheet "Voucher". |
| `index.html` | Ikon tab browser diperbaiki. `OWNER_PIN: "1234"` dihapus. |
| `supabase.sql` (BARU) | Cadangan struktur database. **Hanya disimpan, jangan dijalankan di database yang sekarang.** |
| `cek-rls.sql` (BARU) | Pemeriksa keamanan database. Hanya membaca. |

File lain tidak berubah.

## Langkah 1 — Unggah ke GitHub (sekitar 5 menit)
1. Ekstrak zip ini di komputer.
2. Buka repository GitHub Anda, lalu masuk ke folder utama.
3. Klik **Add file → Upload files**.
4. Seret **hanya 4 file** ini dari hasil ekstrak: `index.html`, `supabase.sql`, `cek-rls.sql`, `PANDUAN-UPDATE.md`.
5. Klik **Commit changes**.
6. Untuk `App.jsx`: buka folder `src` di GitHub, klik **Add file → Upload files**, seret `src/App.jsx`, lalu **Commit changes**. Jika diminta mengganti file, pilih ya.
7. Tunggu 1–2 menit sampai hosting (Vercel/Netlify/dll.) selesai memproses ulang otomatis.

## Langkah 2 — Cek aplikasi
1. Buka aplikasi, lalu tarik layar untuk menyegarkan (kadang perlu 2x).
2. Tab browser sekarang menampilkan logo GC.
3. Masuk Owner → Setting → **Kirim WhatsApp**. Baris "🎟️ VOUCHER" muncul.
4. Unduh Excel. Ada baris voucher di sheet Ringkasan dan sheet baru "Voucher".

## Langkah 3 — Pemeriksaan keamanan Supabase (opsional tapi disarankan)
1. Buka Supabase → **SQL Editor** → **New query**.
2. Tempel isi `cek-rls.sql` → **Run**. File ini hanya membaca.
3. Salin 3 tabel hasilnya ke Claude untuk diperiksa.

Simpan `supabase.sql` sebagai cadangan. Jalankan hanya di proyek Supabase baru yang kosong, lalu ganti PIN awal `1234` segera.
