# Update: 10 Tema + Rekap Rentang Tanggal

## File yang berubah (upload ke GitHub, ganti yang lama)
- `tailwind.config.js` (folder utama)
- `src/index.css`
- `src/App.jsx`
- `src/KantorAI.jsx`, `src/QrisPanel.jsx`, `src/AiChat.jsx` (hanya penyesuaian nama warna agar ikut tema)

Tidak ada perubahan database / SQL. Setelah upload, jalankan lagi **Build APK Android** di GitHub Actions.

## 1. Tema (10 pilihan)
Emas Klasik (tampilan asli), Hijau Zamrud, Biru Samudra, Ungu Royal, Merah Ruby, Oranye Senja, Pink Sakura, Cyan Neon, Cokelat Kopi, Perak Monokrom.
- Mode Kapster: tab baru **Tema** (di baris kedua menu), atau ikon palet di header.
- Mode Owner: ikon palet di header.
- Tema tersimpan di HP masing-masing: tiap orang bebas memilih sendiri, HP lain tidak ikut berubah.
- Background owner (Setting > Tampilan) tetap berlaku dan menimpa warna latar tema bila owner memakainya.

## 2. Rekap rentang tanggal
Setiap pilihan periode kini punya tombol **📅 Atur** di samping Harian / Mingguan / Bulanan:
Transaksi (Hari Ini), Kas, Gaji, Rekap, dan Export Excel/WhatsApp.
- Pilih **Atur**, lalu isi **Dari tanggal** dan **Sampai tanggal**.
- Rentang yang sama dipakai semua tab (angka selalu konsisten) dan tersimpan di HP.
- Harian, Mingguan, dan Bulanan tidak berubah sama sekali.
- Excel dan WhatsApp ikut rentang ini; nama file memuat tanggalnya.
