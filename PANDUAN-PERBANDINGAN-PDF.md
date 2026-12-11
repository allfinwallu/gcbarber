# Update: Perbandingan Periode, Rentang Cepat, Grafik Tren, PDF

## File yang berubah / baru (upload ke GitHub, ganti yang lama)
- `src/App.jsx` (diubah)
- `src/laporanUtil.js` (BARU)
- `src/laporanPdf.js` (BARU)
- `package.json` (ditambah paket `pdf-lib`)

Tidak ada perubahan database / SQL. Setelah upload, jalankan lagi **Build APK Android** di GitHub Actions (otomatis memasang `pdf-lib`).

## Yang bertambah (menu lama tidak ada yang dihapus)
1. **Rentang cepat**: tombol Hari ini, Kemarin, 7 hari, 14 hari, 30 hari, Bulan ini, Bulan lalu, 3 bulan, Tahun ini. Muncul di bawah tombol Harian/Mingguan/Bulanan/Atur pada Transaksi, Kas, Gaji, Rekap, dan Export. Sekali ketuk langsung mengisi "Atur". Tombol Harian/Mingguan/Bulanan/Atur tetap ada.
2. **Perbandingan periode** (tab Rekap): omset, pengeluaran, pendapatan bersih, dan jumlah transaksi dibanding periode sebelumnya, lengkap dengan selisih dan persen, plus tabel omset per kapster.
   - Harian = hari sebelumnya, Mingguan = 7 hari sebelumnya, Bulanan = bulan sebelumnya, Atur = rentang sama panjang tepat sebelumnya.
3. **Grafik tren** (tab Rekap): batang omset, garis pengeluaran, garis putus-putus omset periode sebelumnya. Rentang pendek per hari, panjang per minggu, sangat panjang per 30 hari. Untuk Harian, grafik menampilkan 7 hari berakhir di tanggal itu. Grafik 7 hari yang lama tetap ada.
4. **PDF rapi**: tombol **Unduh PDF** di samping Excel dan WhatsApp. Isinya kop + logo, ringkasan, perbandingan periode, grafik tren, Tunai/QRIS, pengeluaran per kelompok, performa kapster, layanan terlaris, voucher, nomor halaman.

Kartu perbandingan dan grafik mengikuti tombol periode di kartu "Rekap Tunai & QRIS". PDF mengikuti tombol periode di kartu "Export Laporan".

## PDF di APK Android
Di APK, tombol PDF menyimpan file lalu membuka menu bagikan HP (Simpan ke File, WhatsApp, Drive, dll). Ini memakai plugin `@capacitor/filesystem` dan `@capacitor/share` (sudah ada di `package.json`), jadi **APK harus dibuild ulang** agar plugin ikut terpasang. Update web saja tidak cukup.

## Tema Kartu (tata letak kartu)
Menu baru **Tata Letak Kartu** ada di bawah pilihan warna: jendela Tema (ikon palet di header, owner dan kapster) dan tab **Tema** kapster. 7 pilihan: Polos (asli), Bingkai Emas, Tiang Barber, Garis Gunting, Karakter di Garis (Allfin, Molan, Bima, Budi, Rina, Sari berdiri bergantian di garis atas kartu), Karakter Sudut, dan Struk Kasir.
- Tersimpan per HP dan bisa dipadukan dengan 10 tema warna.
- File baru: `src/cardThemes.css`, folder `src/cardChars/` (gambar karakter), ubah: `src/main.jsx`, `src/App.jsx`.
- Tema kartu cukup update web (Vercel); tidak perlu build APK ulang, kecuali PDF di atas.

## Total Kepala & Bersih Ruko
Di PDF, Excel (sheet Ringkasan), pesan WhatsApp, dan tab Rekap sekarang tampil: **total kepala dipotong**, **gaji/bagi hasil kapster** (omset × skema tiap kapster), dan **bersih ruko = omset − seluruh pengeluaran − gaji kapster**.
