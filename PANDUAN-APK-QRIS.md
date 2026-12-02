# Panduan: GC Barber jadi APK + suara QRIS masuk (GoPay Merchant)

Ikuti urutannya, pelan-pelan. Setiap langkah ada cara mengeceknya.

## Cara kerjanya (singkat)
```
GoPay Merchant → notifikasi HP → QrisNotificationService (Android, baca teks)
  → plugin QrisListener → aplikasi kasir (WebView)
  → ambil "Rp35.000" jadi 35000 → bunyi: koin → "Hallo Alfin, ada QRIS masuk ni" → "tiga puluh lima ribu rupiah"
  → simpan ke tabel qris_masuk (Supabase)
```
Anti-ganda ada di 3 lapis: (1) Android mengabaikan isi notifikasi yang sama persis dalam 20 detik, (2) aplikasi menolak id yang sudah diproses, (3) database punya `client_id unique`.

## Langkah 1 — Database (2 menit)
1. Supabase → SQL Editor → New query.
2. Tempel seluruh isi `migrasi-qris-masuk.sql` → Run.
3. Cek: menu Table Editor muncul tabel **qris_masuk**.
File ini hanya MENAMBAH tabel baru. Tabel lama tidak disentuh. Jangan jalankan `supabase.sql`.

## Langkah 2 — Unggah file ke GitHub
Unggah file di zip, **mengikuti nama folder yang sama** (Add file → Upload files; ganti file lama kalau ditanya):

| File | Folder | Keterangan |
|---|---|---|
| `App.jsx` | `src/` | GANTI (5 perubahan kecil, lihat bagian bawah) |
| `QrisPanel.jsx`, `qris.js`, `qrisBridge.js`, `suaraKasir.js` | `src/` | BARU |
| `koin.mp3`, `qris-masuk.mp3` | `public/sounds/` | BARU (suara) |
| `index.html`, `package.json` | utama | GANTI |
| `capacitor.config.json`, `migrasi-qris-masuk.sql` | utama | BARU |
| `patch-android.mjs` | `scripts/` | BARU |
| 4 file `.java` | `android-overlay/` | BARU |
| `debug.keystore` | `android-signing/` | BARU (kunci tanda tangan APK) |
| `build-apk.yml` | `.github/workflows/` | BARU |

Tips: folder `.github` sering tersembunyi. Paling mudah: **Add file → Create new file**, ketik nama `.github/workflows/build-apk.yml` (garis miring otomatis membuat folder), lalu tempel isinya.

## Langkah 3 — Build APK otomatis
1. GitHub → tab **Actions** → **Build APK Android** → **Run workflow**.
2. Tunggu ±5–8 menit sampai ada centang hijau.
3. Buka run tersebut → bagian **Artifacts** → unduh **GC-Barber-QRIS-APK** (zip, isinya `app-debug.apk`).
Kalau merah: buka langkah yang merah, salin pesan errornya, kirim ke saya.

## Langkah 4 — Pasang & beri izin di HP kasir
1. Pindahkan `app-debug.apk` ke HP, ketuk, izinkan "pasang dari sumber ini".
2. Buka aplikasi **GC Barber Kasir**. Di kartu **QRIS Masuk** ketuk tombol merah **Izin notifikasi belum aktif**.
3. Di layar "Akses notifikasi" nyalakan **GC Barber Kasir**.
4. **Android 13+ kalau tombolnya abu-abu / ditolak:** Pengaturan → Aplikasi → GC Barber Kasir → titik tiga (⋮) kanan atas → **Izinkan setelan terbatas** → ulangi langkah 2–3.
5. Pengaturan → Baterai → GC Barber Kasir → **Tidak dibatasi** (supaya tidak dimatikan sistem).

## Langkah 5 — Uji satu per satu
1. Ketuk **Tes suara & notifikasi (Rp35.000)**. Harus bunyi: koin → suara orang → "tiga puluh lima ribu rupiah". Belum ada suara? Ketuk layar sekali, coba lagi; volume media jangan nol.
2. Bayar QRIS asli Rp1.000. Muncul di daftar + terdengar suara. Kalau tidak muncul: lihat bagian "Kalau tidak jalan".
3. Bayar dua kali berturut-turut: suara harus bergantian, tidak bertabrakan.
4. Matikan data HP, bayar lagi: data masuk antrean (bar kuning), terkirim sendiri saat sinyal kembali.

## Memakai kartu QRIS Masuk
- **Masuk (notifikasi)** vs **Tercatat di kasir**: kalau beda, kartu menampilkan selisihnya.
- **Catat** = membuat transaksi QRIS (kapster terpilih, layanan "QRIS GoPay"). Kalau Anda sudah mencatat lewat formulir biasa, JANGAN tekan Catat supaya tidak dobel.
- Tombol **Suara ON/OFF** mematikan suara tanpa menghentikan pencatatan.

## Kalau tidak jalan
- **Tidak ada reaksi dari pembayaran asli:** nama paket GoPay Merchant di `QrisNotificationService.java` (`com.gojek.gopaymerchant`) harus sama dengan di HP. Cek: Play Store → GoPay Merchant → alamat web berakhiran `id=...`. Kalau beda, ganti, commit, build ulang.
- **Muncul tapi nominal salah / tidak terbaca:** lihat `raw_text` di tabel `qris_masuk`, atau kirim contoh teks notifikasinya ke saya; aturan baca ada di `src/qris.js` (fungsi `bacaNotifikasi`).
- **Suara orang ada, bacaan nominal tidak:** Android tidak punya suara bahasa Indonesia. Pengaturan → Sistem → Bahasa → Output teks-ke-suara → pasang bahasa Indonesia.
- **Aplikasi harus tetap terbuka (boleh layar mati bila fitur "layar menyala" dipakai).** Kalau aplikasi di latar belakang, notifikasi tetap tertangkap dan tercatat saat aplikasi dibuka lagi, tetapi suara hanya untuk notifikasi < 2 menit.
- **APK baru gagal menimpa yang lama:** tidak akan terjadi selama `android-signing/debug.keystore` tetap dipakai.

## Lima perubahan di `src/App.jsx` (kalau mau tempel manual)
1. Baris import: `import QrisPanel from './QrisPanel';` (setelah `import KantorAI ...`).
2. Di `sendOrQueue`, ganti baris `const items = rows.map(...)` dengan:
   `const items = rows.map(r => { const { __qid, ...row } = r; return { qid: __qid || newQid(), table, row, createdAt: Date.now() }; });`
3. Di `queueLabel`, tambah sebelum baris `expenses`:
   `if (q.table === 'qris_masuk') return \`QRIS masuk • ${rp(q.row.amount)} • ${q.row.received_time || ''}\`;`
4. Di efek service worker, tambah baris pertama: `if (window.Capacitor?.isNativePlatform?.()) return;`
5. Setelah blok `{backupDue && (...)}`, tambah:
```jsx
<QrisPanel supabase={supabase} sendOrQueue={sendOrQueue} employee={selectedEmployee} todayStr={todayStr}
  transactions={transactionsSrv} alert={alert} tampil={activeTab === 'pos' && role === 'karyawan'} />
```
