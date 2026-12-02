# Panduan Update GC Barber — Laporan Pengeluaran & Periode Seragam

## Apa yang berubah
| File | Perubahan |
|---|---|
| `src/App.jsx` | (1) Satu aturan periode untuk semua tab, Excel, dan WhatsApp. (2) Pengeluaran sekarang dikelompokkan **Owner / Kapster / Umum**. (3) Excel punya sheet baru **Rekap Pengeluaran**. (4) WhatsApp punya tabel total pengeluaran + perbandingan periode. |
| `migrasi-laporan-pengeluaran.sql` (BARU) | View dan fungsi SQL untuk laporan pengeluaran. Hanya menambah, tidak mengubah data. |
| `supabase.sql` | Ditambah bagian 6 (salinan SQL di atas) untuk cadangan. Tetap **jangan dijalankan** di database yang sedang dipakai. |
| `PANDUAN-UPDATE.md` | Panduan ini. |

File lain tidak berubah.

## Aturan periode (sama di mana-mana)
- **Harian** = tanggal terpilih (bawaan: hari ini).
- **Mingguan** = 7 hari terakhir: tanggal terpilih mundur 6 hari sampai tanggal terpilih. Contoh acuan 2 Des 2026 → 26 Nov – 2 Des 2026.
- **Bulanan** = tanggal 1 sampai akhir bulan dari tanggal terpilih.
- Sebelumnya aturan ini ditulis ulang di sekitar 8 tempat berbeda. Sekarang hanya satu, jadi angka di tab Kas, Rekap, Gaji, Excel, dan WhatsApp selalu sama.

## Pengeluaran Umum
- Di form pengeluaran (kapster dan owner) ada pilihan baru **Umum (kebutuhan toko)**, misalnya listrik, air, beli perlengkapan toko.
- Pengeluaran lama tanpa nama tetap dianggap **Owner**. Data lama tidak berubah.
- Tabel Rekap Pengeluaran menampilkan kolom Owner, Kapster, Umum, dan Total untuk harian, mingguan, bulanan.

## Isi laporan baru
**Excel** (urutan sheet): Ringkasan, **Rekap Pengeluaran** (baru), Per Kapster, Rincian Layanan, Transaksi, Pengeluaran (sekarang ada kolom Kelompok dan subtotal), Voucher, Tabungan. Nama file memuat rentang tanggal, misalnya `Laporan_RekapGCBangAll_mingguan_2026-11-26_sd_2026-12-02.xlsx`.

**WhatsApp**: total pengeluaran (tunai/QRIS), lalu Owner, Kapster (per nama), Umum. Untuk laporan harian ada rincian tiap pengeluaran. Di bagian bawah ada perbandingan pengeluaran harian, mingguan, bulanan.

## Langkah 1 — Unggah ke GitHub
1. Ekstrak zip ini di komputer.
2. Buka repository GitHub, folder utama → **Add file → Upload files**. Seret 3 file: `migrasi-laporan-pengeluaran.sql`, `supabase.sql`, `PANDUAN-UPDATE.md`. Klik **Commit changes**.
3. Buka folder `src` → **Add file → Upload files** → seret `src/App.jsx` → **Commit changes**. Pilih ya jika diminta mengganti file.
4. Tunggu 1–2 menit sampai hosting selesai memproses ulang.

## Langkah 2 — Cek aplikasi
1. Buka aplikasi, tarik layar untuk menyegarkan (kadang perlu 2x).
2. Owner → Setting → Export Laporan. Pilih **Mingguan**: tulisan "Periode laporan" harus menampilkan 7 hari sampai hari ini.
3. Catat satu pengeluaran dengan pilihan **Umum**, lalu unduh Excel dan buka sheet **Rekap Pengeluaran**.
4. Tekan **Kirim Rekap ke WhatsApp** dan cek baris Owner / Kapster / Umum.

## Langkah 3 — SQL (opsional, untuk laporan lewat Supabase)
1. Supabase → **SQL Editor** → **New query**.
2. Tempel isi `migrasi-laporan-pengeluaran.sql` → **Run**. Aman: hanya menambah view dan fungsi baru.
3. Coba: `select * from public.v_rekap_pengeluaran_periode;` atau `select * from public.laporan_pengeluaran('mingguan');`

Aplikasi tidak membutuhkan langkah 3 untuk berjalan. Langkah ini hanya untuk melihat laporan yang sama langsung dari database.
