// Logika murni QRIS (tanpa React / Android) supaya mudah diuji.

// Kata yang menandakan BUKAN uang masuk dari pelanggan → diabaikan.
const TOLAK = /(tarik|penarikan|withdraw|pencairan|cashback|promo)/i;
// Notifikasi harus mengandung salah satu kata ini.
const TANDA_MASUK = /(qris|diterima|menerima|masuk|pembayaran|payment|received)/i;

// "Rp35.000" -> 35000 | "Rp 1.250.000,00" -> 1250000 | "IDR 35,000" -> 35000
export function parseNominal(teks) {
  const m = /(?:Rp|IDR)\.?\s*([0-9][0-9.,]*)/i.exec(String(teks || ''));
  if (!m) return null;
  let s = m[1].replace(/[.,]+$/, '');
  const last = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
  if (last >= 0 && /^\d{1,2}$/.test(s.slice(last + 1))) s = s.slice(0, last); // buang desimal (",00")
  const n = parseInt(s.replace(/[.,]/g, ''), 10);
  return n > 0 && n < 100000000 ? n : null;
}

// Terima {judul, teks}. Hasil: {nominal, ringkas} atau null kalau bukan uang masuk.
export function bacaNotifikasi({ judul, teks }) {
  const gabung = `${judul || ''} ${teks || ''}`.replace(/\s+/g, ' ').trim();
  if (!gabung || TOLAK.test(gabung) || !TANDA_MASUK.test(gabung)) return null;
  const nominal = parseNominal(gabung);
  return nominal ? { nominal, ringkas: gabung.slice(0, 200) } : null;
}

const SATUAN = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];
// 35000 -> "tiga puluh lima ribu"
export function terbilang(angka) {
  const f = (n) => {
    if (n < 12) return SATUAN[n];
    if (n < 20) return SATUAN[n - 10] + ' belas';
    if (n < 100) return SATUAN[Math.floor(n / 10)] + ' puluh' + (n % 10 ? ' ' + SATUAN[n % 10] : '');
    if (n < 200) return 'seratus' + (n % 100 ? ' ' + f(n % 100) : '');
    if (n < 1000) return SATUAN[Math.floor(n / 100)] + ' ratus' + (n % 100 ? ' ' + f(n % 100) : '');
    if (n < 2000) return 'seribu' + (n % 1000 ? ' ' + f(n % 1000) : '');
    if (n < 1e6) return f(Math.floor(n / 1e3)) + ' ribu' + (n % 1e3 ? ' ' + f(n % 1e3) : '');
    if (n < 1e9) return f(Math.floor(n / 1e6)) + ' juta' + (n % 1e6 ? ' ' + f(n % 1e6) : '');
    return f(Math.floor(n / 1e9)) + ' miliar' + (n % 1e9 ? ' ' + f(n % 1e9) : '');
  };
  const n = Math.floor(Number(angka) || 0);
  return n === 0 ? 'nol' : f(n);
}

export const rupiah = (n) => 'Rp ' + Number(n || 0).toLocaleString('id-ID');
export const tglWib = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
export const jamWib = (ms) => new Date(ms).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });
