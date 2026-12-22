// Diskusi keuangan tim AI: dihitung langsung dari data aplikasi (bukan ditebak AI server).
// Rumus sama dengan tab Rekap: kotor = semua transaksi; bersih = kotor − pengeluaran; bersih ruko = bersih − gaji kapster.
import { rp, parsePeriod, fmtTgl, labelRange, expSpender, expMethod, rinaAnswer } from './officeBrain';
import { summarizeRange, omsetPerKapster, prevRangeOf, topLayanan } from './laporanUtil';

const TOPIK = /(bersih|kotor|untung|keuntungan|\blaba\b|\brugi\b|profit|omset|omzet|keuangan|pendapatan|pemasukan)/;
const CATAT = /\b\d[\d.,]*\s*(ribu|rb|k|jt|juta)\b|\b(catat|tambah|input|simpan|hapus)\b/;
const LANJUT = /(kenapa|mengapa|\bkok\b|jelaskan|rumus|hitung(an)?nya|rincian|detail|banding|diskusi)/;

const pct = (emp) => parseFloat(String(emp.ratio || '').split('/')[0]) || 60;

export function hitungKeuangan(ctx, range) {
  const s = summarizeRange(ctx.transactions || [], ctx.expenses || [], range.start, range.end, expMethod);
  const kel = { owner: 0, toko: 0, kapster: 0 };
  for (const e of ctx.expenses || []) {
    const d = String(e.date || '').slice(0, 10);
    if (d < range.start || d > range.end) continue;
    const n = expSpender(e);
    kel[n === 'OWNER' ? 'owner' : n === 'UMUM' ? 'toko' : 'kapster'] += Number(e.amount) || 0;
  }
  const per = omsetPerKapster(ctx.transactions || [], range.start, range.end);
  let gaji = 0;
  for (const [nama, v] of Object.entries(per)) {
    const emp = (ctx.employees || []).find((x) => x.name.toLowerCase() === nama);
    if (emp) gaji += (v.omset * pct(emp)) / 100;
  }
  return { ...s, kel, per, gaji, ruko: s.net - gaji };
}

function susun(ctx, range, low) {
  const k = hitungKeuangan(ctx, range);
  const L = [`📊 Diskusi keuangan • ${range.label}`, ''];
  L.push(`🧾 Rina (Kasir): Pendapatan KOTOR ${rp(k.omset)} (Tunai ${rp(k.inT)}, QRIS ${rp(k.inQ)}).`);
  L.push('', `📒 Pak Budi (Akuntan): Pengeluaran BERSIH (semua catatan) ${rp(k.exp)}:`);
  L.push(`• Operasional Toko: ${rp(k.kel.toko)}`, `• Owner: ${rp(k.kel.owner)}`, `• Kapster: ${rp(k.kel.kapster)}`);
  L.push(`Pendapatan BERSIH (sebelum gaji) = ${rp(k.omset)} − ${rp(k.exp)} = ${rp(k.net)}`);
  L.push(`Gaji bagi hasil kapster = ${rp(k.gaji)}`);
  L.push(`Pendapatan BERSIH RUKO = ${rp(k.net)} − ${rp(k.gaji)} = ${rp(k.ruko)}`);

  const top = Object.entries(k.per).sort((a, b) => b[1].omset - a[1].omset)[0];
  L.push('', `🗂️ Bima (Admin): ${k.count} transaksi, rata-rata ${rp(k.avg)}.${top ? ` Omset tertinggi: ${top[0].toUpperCase()} ${rp(top[1].omset)} (${top[1].count} kepala).` : ''}`);
  const lay = topLayanan(ctx.transactions || [], range.start, range.end, 3);
  L.push('', `💈 Sari (Layanan): ${lay.length ? 'Layanan teratas: ' + lay.map((x) => `${x.name} ${x.count}x (${rp(x.omset)})`).join(', ') + '.' : 'Belum ada layanan tercatat.'}`);

  if (/kenapa|mengapa|\bkok\b/.test(low) && k.omset > 0) {
    const porsi = (n) => `${Math.round((n / k.omset) * 100)}%`;
    L.push('', `🔎 Kenapa segitu: dari pendapatan kotor, gaji kapster memakan ${porsi(k.gaji)} dan pengeluaran ${porsi(k.exp)}, jadi tersisa ${porsi(k.ruko)}.`);
  }

  if (/banding/.test(low) && range.start !== '0000-01-01') {
    const tipe = range.start === range.end ? 'harian' : 'bebas';
    const pr = prevRangeOf(tipe, range.start, range.end);
    if (pr) {
      const p = hitungKeuangan(ctx, pr);
      const beda = (a, b) => (a === b ? 'tetap' : `${a > b ? 'naik' : 'turun'} ${rp(Math.abs(a - b))}`);
      L.push('', `🔁 Dibanding ${labelRange(pr)}: kotor ${beda(k.omset, p.omset)}, pengeluaran ${beda(k.exp, p.exp)}, bersih ruko ${beda(k.ruko, p.ruko)}.`);
    }
  }

  if (!k.count && !k.exp) L.push('', 'Belum ada data di periode ini.');
  else if (k.ruko < 0) L.push('', `⚠️ Kesimpulan: minus ${rp(-k.ruko)}. Pengeluaran + gaji lebih besar dari pendapatan.`);
  else L.push('', `✅ Kesimpulan: sisa untuk toko ${rp(k.ruko)}.`);
  L.push('', 'Bisa lanjut tanya: "kenapa segitu?", "bandingkan", atau "kalau bulan lalu?"');
  return L.join('\n');
}

// memo = objek yang sama sepanjang chat, menyimpan periode terakhir supaya bisa dilanjutkan oleh agen mana pun.
export function diskusiKeuangan(agent, text, ctx, memo) {
  const low = String(text || '').toLowerCase().trim();
  if (CATAT.test(low) || /tabung|celengan|bagi hasil|\bgaji\b|komisi/.test(low)) return null;
  // Minta saran/strategi: diteruskan ke AI server supaya dibahas dengan bahasa bebas.
  if (ctx.role === 'owner' && /saran|solusi|strategi|(gimana|bagaimana) (cara|supaya|biar)|naikkan|tingkatkan/.test(low)) return null;
  const per = parsePeriod(low, ctx.today);
  const topik = TOPIK.test(low);
  const lanjut = !!memo.range && !/pengeluaran|biaya|harga|layanan|dicukur|penghasilan/.test(low)
    && (LANJUT.test(low) || (!!per && /^(kalau|kalo|klo|bagaimana|gimana|terus|lalu|yang|untuk)\b/.test(low)));
  if (!topik && !lanjut) return null;

  // Nama kapster disebut: itu urusan penghasilan pribadi, dijawab dengan data per kapster.
  const nama = (ctx.employees || []).some((e) => new RegExp(`(^|\\W)${e.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|\\W)`).test(low));
  if (nama) return rinaAnswer(text, ctx);
  if (ctx.role !== 'owner') {
    // Kapster tetap boleh menanyakan penghasilannya sendiri, bukan pembukuan toko.
    return /bersih|kotor|untung|laba|rugi|profit|keuangan/.test(low)
      ? { ok: false, text: 'Maaf, pendapatan dan pengeluaran toko khusus Owner.' } : null;
  }
  const range = per || (lanjut || LANJUT.test(low) ? memo.range : null) || { start: ctx.today, end: ctx.today, label: fmtTgl(ctx.today) };
  memo.range = range;
  return { ok: true, text: susun(ctx, range, low) };
}
