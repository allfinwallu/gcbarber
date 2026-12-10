// Helper murni (tanpa React) untuk perbandingan periode, tren, dan data PDF.
// Semua tanggal berupa teks "YYYY-MM-DD" dan dihitung tanpa zona waktu supaya tidak bergeser di HP mana pun.

export const shiftDay = (str, n) => {
  const [y, m, d] = str.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
export const diffDays = (a, b) => {
  const [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
};
const BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
export const fmtTglPendek = (s, withYear = false) => {
  const [y, m, d] = String(s).split('-').map(Number);
  return `${d} ${BLN[m - 1]}${withYear ? ' ' + y : ''}`;
};
export const labelRentang = (start, end) => {
  if (start === end) return fmtTglPendek(start, true);
  return start.slice(0, 4) === end.slice(0, 4)
    ? `${fmtTglPendek(start)} – ${fmtTglPendek(end, true)}`
    : `${fmtTglPendek(start, true)} – ${fmtTglPendek(end, true)}`;
};

// Periode pembanding: harian = hari sebelumnya, mingguan = 7 hari sebelumnya,
// bulanan = bulan kalender sebelumnya, rentang bebas = rentang sama panjang tepat sebelumnya.
export const prevRangeOf = (type, start, end) => {
  if (type === 'semua') return null;
  if (type === 'harian') { const d = shiftDay(start, -1); return { start: d, end: d }; }
  if (type === 'mingguan') return { start: shiftDay(start, -7), end: shiftDay(start, -1) };
  if (type === 'bulanan') {
    const [y, m] = start.split('-').map(Number);
    const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1;
    const last = new Date(Date.UTC(py, pm, 0)).getUTCDate();
    const mm = String(pm).padStart(2, '0');
    return { start: `${py}-${mm}-01`, end: `${py}-${mm}-${String(last).padStart(2, '0')}` };
  }
  const n = diffDays(start, end) + 1;
  return { start: shiftDay(start, -n), end: shiftDay(start, -1) };
};

const num = (v) => Number(v) || 0;
const dkey = (s) => String(s || '').slice(0, 10);
const isQris = (t) => t.payment_method === 'QRIS';

// Ringkasan satu rentang tanggal. expMethod = fungsi (pengeluaran) => 'Tunai' | 'QRIS'.
export const summarizeRange = (transactions, expenses, start, end, expMethod) => {
  let omset = 0, count = 0, inT = 0, inQ = 0, outT = 0, outQ = 0;
  for (const t of transactions) {
    const d = dkey(t.date); if (d < start || d > end) continue;
    const a = num(t.amount); omset += a; count++;
    if (isQris(t)) inQ += a; else inT += a;
  }
  for (const e of expenses) {
    const d = dkey(e.date); if (d < start || d > end) continue;
    const a = num(e.amount);
    if (expMethod(e) === 'QRIS') outQ += a; else outT += a;
  }
  const exp = outT + outQ;
  return { omset, exp, net: omset - exp, count, avg: count ? Math.round(omset / count) : 0, inT, inQ, outT, outQ };
};

// Omset per kapster (huruf kecil) pada satu rentang
export const omsetPerKapster = (transactions, start, end) => {
  const m = {};
  for (const t of transactions) {
    const d = dkey(t.date); if (d < start || d > end) continue;
    const k = String(t.employee || '-').toLowerCase();
    m[k] = m[k] || { omset: 0, count: 0 };
    m[k].omset += num(t.amount); m[k].count++;
  }
  return m;
};

// Selisih: nilai, persen (null bila pembanding 0), arah (up/down/flat)
export const delta = (cur, prev) => {
  const diff = cur - prev;
  const pct = prev === 0 ? null : (diff / Math.abs(prev)) * 100;
  return { diff, pct, dir: diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat' };
};

// Data tren: omset & pengeluaran per hari (atau per minggu / per 30 hari untuk rentang panjang),
// dengan omset periode pembanding disejajarkan per urutan. Satu hari saja -> ditampilkan 7 hari berakhir di hari itu.
export const buildTrend = (transactions, expenses, start, end, type) => {
  let s = start, e = end, prev = prevRangeOf(type, start, end), note = '';
  if (s === e) { s = shiftDay(e, -6); prev = { start: shiftDay(s, -7), end: shiftDay(s, -1) }; note = '7 hari berakhir di tanggal terpilih'; }
  const n = diffDays(s, e) + 1;
  const step = n <= 31 ? 1 : n <= 186 ? 7 : 30;
  const omMap = {}, exMap = {};
  const lo = prev ? prev.start : s;
  for (const t of transactions) { const d = dkey(t.date); if (d >= lo && d <= e) omMap[d] = (omMap[d] || 0) + num(t.amount); }
  for (const x of expenses) { const d = dkey(x.date); if (d >= s && d <= e) exMap[d] = (exMap[d] || 0) + num(x.amount); }
  const sumMap = (map, a, b) => { let v = 0; for (let d = a; d <= b; d = shiftDay(d, 1)) v += map[d] || 0; return v; };
  const points = [];
  for (let i = 0; i * step < n; i++) {
    const bs = shiftDay(s, i * step), be0 = shiftDay(bs, step - 1), be = be0 > e ? e : be0;
    let label;
    if (step === 1) label = n <= 8 ? `${Number(bs.slice(8))}/${Number(bs.slice(5, 7))}` : String(Number(bs.slice(8)));
    else if (step === 7) label = fmtTglPendek(bs);
    else label = BLN[Number(bs.slice(5, 7)) - 1] + ' ' + bs.slice(2, 4);
    const p = { label, start: bs, end: be, omset: sumMap(omMap, bs, be), exp: sumMap(exMap, bs, be), prevOmset: null };
    if (prev) {
      const ps = shiftDay(prev.start, i * step), pe0 = shiftDay(ps, step - 1), pe = pe0 > prev.end ? prev.end : pe0;
      if (ps <= prev.end) p.prevOmset = sumMap(omMap, ps, pe);
    }
    points.push(p);
  }
  return { points, step, start: s, end: e, prev, note };
};

// Layanan utama terlaris pada rentang
export const topLayanan = (transactions, start, end, limit = 8) => {
  const m = {};
  for (const t of transactions) {
    const d = dkey(t.date); if (d < start || d > end) continue;
    const main = String(t.service || '').split('+')[0].trim(); if (!main) continue;
    m[main] = m[main] || { count: 0, omset: 0 };
    m[main].count++; m[main].omset += num(t.amount);
  }
  return Object.entries(m).map(([name, v]) => ({ name, ...v })).sort((a, b) => b.omset - a.omset).slice(0, limit);
};
