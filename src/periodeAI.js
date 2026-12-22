// Jawaban per periode untuk SEMUA AI (Rina, Pak Budi, Bima, Sari): uang selisih/kurang, pengeluaran,
// jumlah kepala, dan rincian layanan. Dihitung langsung dari data aplikasi, tidak menulis apa pun.
import { rp, parsePeriod, fmtTgl, labelRange, expSpender, expMethod, expReason } from './officeBrain';

const SELISIH = /selisih|tekor|nombok|uang\w*\b.{0,30}\b(kurang|hilang|lebih)|\b(kurang|hilang)\b(?! lebih).{0,20}(\d|uang|duit|kas)|(tidak|gak|ga|nggak) (cocok|pas|sesuai|balance)/;
const TANYA = /uang\w*\s+(kurang|hilang)|\?|kenapa|mengapa|\bkok\b|\bapa\b|mana|berapa|siapa|\bcek\b|jelaskan|selisih|kemana/;
const EXP = /pengeluaran|\bbiaya\b|belanja|uang keluar/;
const KEPALA = /\bkepala\b|pelanggan|dicukur|potongan/;
const LAYANAN = /layanan|servis|service/;
const PERINTAH = /\b(catat|catatkan|tambah|tambahkan|input|simpan|hapus)\b/;
const NOMINAL = /(?:rp\.?\s*)?(\d+(?:[.,]\d+)*)\s*(ribu|rb|k\b|juta|jt)|rp\.?\s*(\d[\d.]*)|\b(\d{1,3}(?:\.\d{3})+)\b/;

const dstr = (x) => String(x.date || '').slice(0, 10);
const inR = (x, r) => dstr(x) >= r.start && dstr(x) <= r.end;
const sum = (a) => a.reduce((s, x) => s + (Number(x.amount) || 0), 0);
const isQ = (t) => t.payment_method === 'QRIS';
const svc = (t) => String(t.service || 'Tanpa nama').trim() || 'Tanpa nama';
const up = (s) => String(s || '-').toUpperCase();
const who = (e) => (expSpender(e) === 'UMUM' ? 'TOKO' : expSpender(e));
const group = (rows, key) => rows.reduce((m, x) => { const k = key(x); (m[k] = m[k] || []).push(x); return m; }, {});
const BLN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

export function nominal(low) {
  const m = NOMINAL.exec(low);
  if (!m) return 0;
  if (m[1]) {
    const n = parseFloat(/^\d{1,3}(\.\d{3})+$/.test(m[1]) ? m[1].replace(/\./g, '') : m[1].replace(',', '.'));
    return Math.round(n * (/juta|jt/.test(m[2]) ? 1e6 : 1e3));
  }
  return Number(String(m[3] || m[4]).replace(/\./g, '')) || 0;
}

const mode = (low) => (/harian|per ?hari|tiap hari|setiap hari/.test(low) ? 'hari'
  : /mingguan|per ?minggu|tiap minggu|setiap minggu/.test(low) ? 'minggu'
  : /bulanan|per ?bulan|tiap bulan|setiap bulan/.test(low) ? 'bulan'
  : /tahunan|per ?tahun|tiap tahun|setiap tahun/.test(low) ? 'tahun' : null);

function rentang(low, today, g, memo, lanjut) {
  const p = parsePeriod(low, today);
  if (p) return p;
  const mk = (start, end) => ({ start, end, label: labelRange({ start, end }) });
  if (g === 'hari' || g === 'minggu') return mk(today.slice(0, 8) + '01', today);
  if (g === 'bulan') return mk(today.slice(0, 4) + '-01-01', today);
  if (g === 'tahun') return { start: '0000-01-01', end: '9999-12-31', label: 'Semua data' };
  if (lanjut && memo.range) return memo.range;
  return { start: today, end: today, label: fmtTgl(today) };
}

// Kelompok waktu: hari, minggu (Senin–Minggu), bulan, tahun.
function kunci(d, g) {
  if (g === 'tahun') return d.slice(0, 4);
  if (g === 'bulan') return d.slice(0, 7);
  if (g === 'minggu') {
    const t = new Date(d + 'T00:00:00Z');
    t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
    return t.toISOString().slice(0, 10);
  }
  return d;
}
function namaKunci(k, g) {
  if (g === 'tahun') return k;
  if (g === 'bulan') return `${BLN[+k.slice(5) - 1]} ${k.slice(0, 4)}`;
  if (g === 'minggu') {
    const e = new Date(k + 'T00:00:00Z'); e.setUTCDate(e.getUTCDate() + 6);
    return `Minggu ${fmtTgl(k, false)} – ${fmtTgl(e.toISOString().slice(0, 10), false)}`;
  }
  return fmtTgl(k, false);
}
function perWaktu(rows, range, g, tulis) {
  if (!rows.length) return [];
  const days = rows.map(dstr).sort();
  const span = (Date.parse(days[days.length - 1]) - Date.parse(days[0])) / 86400000;
  const unit = g || (span <= 31 ? 'hari' : span <= 92 ? 'minggu' : span <= 730 ? 'bulan' : 'tahun');
  if (range.start === range.end) return [];
  const m = group(rows, (x) => kunci(dstr(x), unit));
  return ['', `Per ${unit}:`, ...Object.keys(m).sort().map((k) => `• ${namaKunci(k, unit)}: ${tulis(m[k])}`)];
}

const barisExp = (e) => `${fmtTgl(dstr(e), false)} ${e.expense_time || ''} • ${who(e)} • ${expReason(e)} • ${rp(e.amount)}${expMethod(e) === 'QRIS' ? ' (QRIS)' : ''}`;
const barisTx = (t) => `${fmtTgl(dstr(t), false)} ${t.transaction_time || ''} • ${up(t.employee)} • ${svc(t)} • ${rp(t.amount)} ${isQ(t) ? 'QRIS' : 'Tunai'}`;
const batas = (rows, f, n) => [...rows.slice(0, n).map((x) => `  - ${f(x)}`), ...(rows.length > n ? [`  … dan ${rows.length - n} lagi`] : [])];

function jawabSelisih(ctx, range, X) {
  const tx = (ctx.transactions || []).filter((t) => inR(t, range));
  const ex = (ctx.expenses || []).filter((e) => inR(e, range));
  const tunai = tx.filter((t) => !isQ(t)), qris = tx.filter(isQ);
  const exT = ex.filter((e) => expMethod(e) === 'Tunai');
  const L = [`🔎 Cek selisih${X ? ' ' + rp(X) : ''} • ${range.label}`, ''];
  if (!tx.length && !ex.length) return [...L, 'Tidak ada data di periode ini.'].join('\n');
  L.push(`Pemasukan tunai: ${rp(sum(tunai))}`, `Pengeluaran tunai: ${rp(sum(exT))}`,
    `➡️ Uang tunai menurut catatan: ${rp(sum(tunai) - sum(exT))} (sebelum gaji kapster & setoran tabungan)`,
    `QRIS (tidak ada di laci): ${rp(sum(qris))}`);
  const days = [...new Set([...tunai, ...exT].map(dstr))].sort();
  if (days.length > 1) {
    L.push('', 'Per tanggal (masuk tunai − keluar tunai):');
    days.slice(-31).forEach((d) => {
      const a = sum(tunai.filter((t) => dstr(t) === d)), b = sum(exT.filter((e) => dstr(e) === d));
      L.push(`• ${fmtTgl(d, false)}: ${rp(a)} − ${rp(b)} = ${rp(a - b)}`);
    });
  }

  const cek = [];
  const dup = (rows, key) => Object.values(group(rows, key)).filter((v) => v.length > 1);
  const dt = dup(tx, (t) => [dstr(t), t.transaction_time, t.employee, t.customer, t.service, t.amount, t.payment_method].join('|'));
  if (dt.length) cek.push('Transaksi kembar (bisa dobel input, bisa juga memang rombongan):', ...batas(dt, (v) => `${v.length}x ${barisTx(v[0])}`, 8));
  const de = dup(ex, (e) => [dstr(e), e.description, e.amount].join('|'));
  if (de.length) cek.push('Pengeluaran kembar:', ...batas(de, (v) => `${v.length}x ${barisExp(v[0])}`, 8));
  if (X) {
    const e1 = ex.filter((e) => Number(e.amount) === X);
    if (e1.length) cek.push(`Pengeluaran yang nilainya pas ${rp(X)}:`, ...batas(e1, barisExp, 8));
    const pasang = [];
    for (let i = 0; i < exT.length && pasang.length < 5; i++) {
      for (let j = i + 1; j < exT.length && pasang.length < 5; j++) {
        if (dstr(exT[i]) === dstr(exT[j]) && Number(exT[i].amount) + Number(exT[j].amount) === X) pasang.push([exT[i], exT[j]]);
      }
    }
    if (pasang.length) cek.push(`Dua pengeluaran sehari yang jumlahnya ${rp(X)}:`, ...batas(pasang, (p) => `${barisExp(p[0])} + ${barisExp(p[1])}`, 5));
    const t1 = tx.filter((t) => Number(t.amount) === X);
    if (t1.length) cek.push(`Transaksi yang nilainya pas ${rp(X)} (cek uangnya benar diterima):`, ...batas(t1, barisTx, 8));
    const q = qris.filter((t) => Number(t.amount) <= X);
    if (q.length) cek.push('Transaksi QRIS (pastikan tidak terhitung sebagai tunai, dan uangnya benar masuk):', ...batas(q, barisTx, 10));
    const kali = [...new Set(tx.map((t) => Number(t.amount)))].filter((h) => h > 0 && X % h === 0 && X / h <= 8);
    if (kali.length) cek.push(`${rp(X)} setara ${kali.slice(0, 4).map((h) => `${X / h}x ${rp(h)}`).join(' atau ')} (cek pembayaran yang belum diterima).`);
  }
  const vou = exT.filter((e) => /VOUCHER PELANGGAN/i.test(e.description || ''));
  if (vou.length) cek.push(`Voucher di periode ini ${rp(sum(vou))} (sudah dihitung sebagai uang keluar).`);
  const sav = (ctx.savings || []).filter((s) => inR(s, range) && Number(s.amount) !== 0);
  if (sav.length) cek.push('Tabungan (kalau diambil dari / dimasukkan ke laci, ikut memengaruhi uang):', ...batas(sav, (s) => `${fmtTgl(dstr(s), false)} • ${s.saver_name || 'Umum'} • ${rp(s.amount)}`, 10));
  L.push('', cek.length ? 'Yang perlu dicek:' : 'Tidak ada catatan yang mencurigakan.', ...cek);
  L.push('', 'Catatan: aplikasi tidak menyimpan hitungan uang fisik di laci, jadi ini daftar kemungkinan, bukan bukti. Cocokkan uang fisik per tanggal dengan angka di atas untuk menemukan harinya.');
  return L.join('\n');
}

function jawabPengeluaran(ctx, range, g) {
  const ex = (ctx.expenses || []).filter((e) => inR(e, range)).sort((a, b) => dstr(a).localeCompare(dstr(b)));
  const L = [`💸 Pengeluaran • ${range.label}`, '', `Total: ${rp(sum(ex))} (${ex.length} catatan)`,
    `Tunai ${rp(sum(ex.filter((e) => expMethod(e) === 'Tunai')))}, QRIS ${rp(sum(ex.filter((e) => expMethod(e) === 'QRIS')))}`];
  if (!ex.length) return L.join('\n');
  L.push('', 'Per orang / toko:', ...Object.entries(group(ex, who)).sort((a, b) => sum(b[1]) - sum(a[1])).map(([n, v]) => `• ${n}: ${rp(sum(v))}`));
  L.push(...perWaktu(ex, range, g, (v) => `${rp(sum(v))} (${v.length}x)`));
  if (!g && ex.length <= 40) L.push('', 'Rincian:', ...batas(ex, barisExp, 40));
  return L.join('\n');
}

function jawabKepala(tx, range, g) {
  const perNama = (v) => Object.entries(group(v, (t) => up(t.employee))).map(([n, x]) => `${n} ${x.length}`).join(', ');
  const L = [`✂️ Jumlah kepala • ${range.label}`, '', `Total: ${tx.length} kepala • omset ${rp(sum(tx))}`];
  if (!tx.length) return L.join('\n');
  L.push(`Per kapster: ${perNama(tx)}`);
  L.push(...perWaktu(tx, range, g, (v) => `${v.length} kepala (${perNama(v)})`));
  if (range.start === range.end) L.push('', 'Daftar:', ...batas(tx, (t) => `${t.transaction_time || ''} • ${up(t.employee)} • ${t.customer || 'Walk-in'} • ${svc(t)}`, 40));
  return L.join('\n');
}

function jawabLayanan(tx, range, g) {
  const urut = (v) => Object.entries(group(v, svc)).sort((a, b) => b[1].length - a[1].length);
  const L = [`💈 Rincian layanan • ${range.label}`, '', `Total: ${tx.length} layanan • ${rp(sum(tx))}`];
  if (!tx.length) return L.join('\n');
  urut(tx).forEach(([n, v]) => L.push(`• ${n}: ${v.length}x = ${rp(sum(v))} (Tunai ${v.filter((t) => !isQ(t)).length}x, QRIS ${v.filter(isQ).length}x; ${Object.entries(group(v, (t) => up(t.employee))).map(([k, x]) => `${k} ${x.length}`).join(', ')})`));
  L.push(...perWaktu(tx, range, g, (v) => urut(v).map(([n, x]) => `${n} ${x.length}x`).join(', ')));
  return L.join('\n');
}

// memo = objek yang sama sepanjang chat, supaya "kalau bulan lalu?" melanjutkan topik terakhir.
export function periodeAnswer(agent, text, ctx, memo) {
  const low = String(text || '').toLowerCase().trim();
  if (PERINTAH.test(low)) return null;
  const g = mode(low);
  const X = nominal(low);
  const per = parsePeriod(low, ctx.today);
  let topik = null;
  if (SELISIH.test(low) && !/tabung|celengan/.test(low) && (!X || TANYA.test(low))) topik = 'selisih';
  else if (X) return null; // ada nominal tanpa pertanyaan selisih: kemungkinan perintah mencatat
  else if (/tabung|celengan|harga|promo|bersih|kotor|untung|\blaba\b|\brugi\b|bagi hasil|\bgaji\b|komisi|penghasilan/.test(low)) return null; // sudah ditangani bagian lain
  else if (EXP.test(low)) topik = 'exp';
  else if (LAYANAN.test(low) && !/daftar layanan/.test(low)) topik = 'layanan';
  else if (KEPALA.test(low)) topik = 'kepala';
  else if (memo.topik && (per || g) && /^(kalau|kalo|klo|bagaimana|gimana|terus|lalu|yang|untuk|dari|tanggal|tgl|per)\b/.test(low)) topik = memo.topik;
  if (!topik) return null;

  const owner = ctx.role === 'owner';
  if (!owner && (topik === 'selisih' || topik === 'exp')) return { ok: false, text: 'Maaf, data keuangan toko khusus Owner.' };
  const range = rentang(low, ctx.today, g, memo, topik === memo.topik);
  memo.topik = topik;
  memo.range = range;
  if (topik === 'selisih') return { ok: true, text: jawabSelisih(ctx, range, X) };
  if (topik === 'exp') return { ok: true, text: jawabPengeluaran(ctx, range, g) };
  const mine = String(ctx.me || '').toLowerCase();
  let tx = (ctx.transactions || []).filter((t) => inR(t, range)).sort((a, b) => dstr(a).localeCompare(dstr(b)));
  // Kapster hanya melihat datanya sendiri; kalau menyebut nama, saring ke nama itu.
  const nama = (ctx.employees || []).map((e) => e.name.toLowerCase()).filter((n) => low.split(/[^a-z0-9]+/).includes(n));
  const saring = !owner && !ctx.canView ? [mine] : nama;
  if (saring.length) tx = tx.filter((t) => saring.includes(String(t.employee || '').toLowerCase()));
  const text2 = topik === 'kepala' ? jawabKepala(tx, range, g) : jawabLayanan(tx, range, g);
  return { ok: true, text: saring.length ? `(Data ${saring.map(up).join(', ')})\n${text2}` : text2 };
}
