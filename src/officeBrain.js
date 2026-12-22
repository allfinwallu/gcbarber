// Otak data Kantor AI: menjawab pertanyaan Rina (penghasilan & bagi hasil kapster)
// dan Pak Budi (detail pengeluaran + hitungan tabungan masuk/keluar) langsung dari data aplikasi, tanpa menulis apa pun ke database.

export const rp = (n) => 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID');

const MONTHS = {
  jan: 1, januari: 1, feb: 2, februari: 2, mar: 3, maret: 3, apr: 4, april: 4, mei: 5,
  jun: 6, juni: 6, jul: 7, juli: 7, agu: 8, ags: 8, agt: 8, agustus: 8,
  sep: 9, sept: 9, september: 9, okt: 10, oktober: 10, nov: 11, november: 11, des: 12, desember: 12,
};
const BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const pad = (n) => String(n).padStart(2, '0');
// Nama kapster berasal dari database: karakter khusus regex (mis. "a(b") tidak boleh membuat pencarian error.
const escapeRe = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hasWord = (low, n) => !!n && new RegExp(`(^|[^a-z0-9])${escapeRe(n)}($|[^a-z0-9])`).test(low);
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const dayShift = (s, n) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export const fmtTgl = (s, withYear = true) => { const [y, m, d] = String(s).split('-').map(Number); return `${d} ${BLN[m - 1]}${withYear ? ' ' + y : ''}`; };
export const labelRange = (r) => (r.start === r.end ? fmtTgl(r.start) : `${fmtTgl(r.start, r.start.slice(0, 4) !== r.end.slice(0, 4))} – ${fmtTgl(r.end)}`);

// Cari "tanggal [bulan] [tahun]" dalam potongan teks. Angka diikuti ribu/jt/dll diabaikan.
function dateSpecs(s) {
  const out = [];
  const re = /(\d{1,2})(?:\s*\/\s*(\d{1,2})(?:\s*\/\s*(\d{2,4}))?)?(?:\s+([a-z]{3,9}))?(?:\s+(\d{4}))?/g;
  let m;
  while ((m = re.exec(s))) {
    const after = s.slice(re.lastIndex).trim().split(/\s+/)[0] || '';
    const UNIT = /^(ribu|rb|k|jt|juta|kepala|x|hari|minggu|bulan|orang|org|kali|potong|tahun)$/;
    if (UNIT.test(after) || (m[4] && !MONTHS[m[4]] && UNIT.test(m[4]))) continue;
    let day = parseInt(m[1], 10), month = null, year = null;
    if (m[2]) { month = parseInt(m[2], 10); day = parseInt(m[1], 10); if (m[3]) { year = parseInt(m[3], 10); if (year < 100) year += 2000; } }
    else if (m[4] && MONTHS[m[4]]) { month = MONTHS[m[4]]; if (m[5]) year = parseInt(m[5], 10); }
    if (day < 1 || day > 31 || (month && (month < 1 || month > 12))) continue;
    out.push({ day, month, year });
  }
  return out;
}

// Mengembalikan {start,end,label,assumed} atau null. today = "YYYY-MM-DD" (WIB).
export function parsePeriod(text, today) {
  let s = ' ' + String(text || '').toLowerCase() + ' ';
  const [ty, tm] = today.split('-').map(Number);
  const mk = (start, end) => ({ start, end, label: labelRange({ start, end }) });
  if (/\bsemua (data|waktu|periode)\b|keseluruhan|seluruh data/.test(s)) return { start: '0000-01-01', end: '9999-12-31', label: 'Semua data' };
  // Nominal uang ("80.000", "Rp 80000", "80 ribu") bukan tanggal: buang dulu.
  s = s.replace(/rp\.?\s*\d[\d.,]*|\b\d{1,3}(?:\.\d{3})+\b|\b\d+(?:[.,]\d+)?\s*(?:ribu|rb|juta|jt)\b/g, ' ');
  // Nama bulan atau tahun saja: "bulan november", "desember 2026", "tahun 2025".
  const bl = /\b(januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember)\b(?:\s+(\d{4}))?/.exec(s);
  if (bl && !new RegExp(`\\d\\s*${bl[1]}`).test(s) && !/\b(tanggal|tgl)\b|\d\s*(sampai|hingga|sd|s\/d|-)\s*\d/.test(s)) {
    const m = MONTHS[bl[1]], y = bl[2] ? +bl[2] : (m > tm ? ty - 1 : ty);
    return mk(iso(y, m, 1), iso(y, m, lastDay(y, m)));
  }
  const th = /\btahun\s+(20\d\d)\b/.exec(s);
  if (th) return mk(iso(+th[1], 1, 1), iso(+th[1], 12, 31));
  let rel;
  if ((rel = /(\d{1,3})\s*hari\s*(?:terakhir|belakangan|ke belakang)/.exec(s))) { const n = Math.min(366, Math.max(1, +rel[1])); return mk(dayShift(today, -(n - 1)), today); }
  if ((rel = /(\d{1,2})\s*minggu\s*(?:terakhir|belakangan|ke belakang)/.exec(s))) { const n = Math.min(52, Math.max(1, +rel[1])); return mk(dayShift(today, -(7 * n - 1)), today); }
  if ((rel = /(\d{1,3})\s*hari\s*(?:yang\s+)?lalu/.exec(s))) { const d = dayShift(today, -Math.min(366, +rel[1])); return mk(d, d); }
  if (/tahun lalu|tahun kemarin/.test(s)) return mk(iso(ty - 1, 1, 1), iso(ty - 1, 12, 31));
  if (/tahun ini/.test(s)) return mk(iso(ty, 1, 1), iso(ty, 12, 31));
  if (/bulan lalu|bulan kemarin/.test(s)) { const y = tm === 1 ? ty - 1 : ty, m = tm === 1 ? 12 : tm - 1; return mk(iso(y, m, 1), iso(y, m, lastDay(y, m))); }
  if (/bulan ini/.test(s)) return mk(iso(ty, tm, 1), iso(ty, tm, lastDay(ty, tm)));
  if (/minggu lalu|pekan lalu/.test(s)) return mk(dayShift(today, -13), dayShift(today, -7));
  if (/minggu ini|pekan ini|seminggu|7 hari/.test(s)) return mk(dayShift(today, -6), today);
  if (/kemarin/.test(s)) { const y = dayShift(today, -1); return mk(y, y); }
  s = s.replace(/(\d{1,2})\s*[-–—]\s*(\d{1,2})(?![\d-])/g, '$1 - $2');
  s = s.replace(/\b(tanggal|tgl|dari|periode|antara)\b/g, ' ');
  const sep = /\s(?:s\/d|s\.d\.?|sd|sampai|hingga|hingga|ke|–|—|-|until|to)\s/;
  const parts = s.split(sep);
  const toDate = (sp, fm, fy) => {
    const month = sp.month || fm || tm, year = sp.year || fy || ty;
    return { d: Math.min(sp.day, lastDay(year, month)), m: month, y: year, explicitM: !!sp.month };
  };
  if (parts.length >= 2) {
    const L = dateSpecs(parts[0]).pop(), R = dateSpecs(parts.slice(1).join(' '))[0];
    if (L && R) {
      const r = toDate(R, null, null);
      const l = toDate(L, R.month, R.year || null);
      if (!L.month && !R.month && L.day > R.day) { l.m = r.m === 1 ? 12 : r.m - 1; l.y = r.m === 1 ? r.y - 1 : r.y; l.d = Math.min(L.day, lastDay(l.y, l.m)); }
      let a = iso(l.y, l.m, l.d), b = iso(r.y, r.m, r.d);
      if (a > b) [a, b] = [b, a];
      return mk(a, b);
    }
  }
  const one = dateSpecs(s)[0];
  if (one) { const r = toDate(one); const d = iso(r.y, r.m, r.d); return mk(d, d); }
  if (/hari ini|sekarang|today/.test(s)) return mk(today, today);
  return null;
}

const inRange = (date, r) => { const d = String(date || '').slice(0, 10); return d >= r.start && d <= r.end; };
const sum = (arr, f = (x) => x.amount) => arr.reduce((a, x) => a + (Number(f(x)) || 0), 0);
const pctOf = (emp) => (emp ? parseFloat(String(emp.ratio || '').split('/')[0]) || 60 : 60);

// Pengeluaran: awalan [NAMA] atau [NAMA|QRIS] pada keterangan (sama dengan aplikasi).
export const expSpender = (e) => { const m = /^\[([^\]|]+)(\|[^\]]*)?\]/.exec(e.description || ''); return m ? m[1].trim().toUpperCase() : 'OWNER'; };
export const expMethod = (e) => (/^\[[^\]]*\|QRIS\]/i.test(e.description || '') ? 'QRIS' : 'Tunai');
export const expReason = (e) => (e.description || '').replace(/^\[[^\]]*\]\s*/, '').trim() || '(tanpa keterangan)';
const expGroup = (e) => { const n = expSpender(e); return n === 'OWNER' ? 'Owner' : n === 'UMUM' ? 'Operasional Toko' : 'Kapster'; };

export function todayStats(transactions, expenses, today) {
  const tx = transactions.filter((t) => String(t.date).slice(0, 10) === today);
  const ex = expenses.filter((e) => String(e.date).slice(0, 10) === today);
  return { income: sum(tx), expense: sum(ex), heads: tx.length };
}

const QUERY = /(penghasilan|pendapatan|omset|omzet|bagi hasil|komisi|gaji|rekap|laporan|kepala|setoran|income)/;
const RECORDLIKE = /\b\d[\d.,]*\s*(ribu|rb|k|jt|juta)\b/;

// ===== RINA =====
// ctx: { transactions, employees, today, role, me, canView }
export function rinaAnswer(text, ctx) {
  const low = String(text || '').toLowerCase();
  if (!QUERY.test(low) || RECORDLIKE.test(low) || /\b(catat|tambah|input|simpan)\b/.test(low)) return null;
  if (/pengeluaran|biaya|belanja|beli /.test(low) && !/penghasilan|pendapatan|omset|bagi hasil/.test(low)) return null;
  const per = parsePeriod(low, ctx.today);
  const range = per || { start: ctx.today, end: ctx.today, label: fmtTgl(ctx.today) };
  const allEmps = ctx.employees || [];
  const emps = allEmps.filter((e) => e.active !== false);
  const names = emps.map((e) => e.name.toLowerCase());
  // Nama yang bisa ditanyakan: semua kapster terdaftar (termasuk nonaktif) + nama yang pernah muncul di transaksi.
  const known = [...new Set([...allEmps.map((e) => e.name.toLowerCase()), ...ctx.transactions.map((t) => (t.employee || '').toLowerCase()).filter(Boolean)])];
  const asked = known.filter((n) => hasWord(low, n));
  const isOwner = ctx.role === 'owner';
  const mine = (ctx.me || '').toLowerCase();
  let targets = asked;
  if (!isOwner) {
    if (/\b(saya|ku|aku)\b|punya(ku| saya)/.test(low) || asked.length === 0) targets = mine ? [mine] : [];
    else if (!ctx.canView && asked.some((n) => n !== mine)) {
      return { ok: false, text: `Maaf, data penghasilan kapster lain hanya bisa dilihat Owner. Saya bisa cek punya ${mine ? mine.toUpperCase() : 'Anda'} saja ya.` };
    }
  } else if (targets.length === 0) targets = names;
  if (!targets.length) return { ok: false, text: 'Siapa kapster yang mau dicek? Sebut namanya, misalnya "penghasilan molan minggu ini".' };

  const lines = [];
  lines.push(`Laporan penghasilan • ${range.label}`);
  if (!isOwner && asked.length === 0 && /semua|seluruh|kapster/.test(low)) lines.push('(Menampilkan penghasilan Anda saja.)');
  let totShare = 0, totOmzet = 0, totHeads = 0;
  for (const n of targets) {
    const emp = allEmps.find((e) => e.name.toLowerCase() === n) || null; // null = belum terdaftar
    const tx = ctx.transactions.filter((t) => (t.employee || '').toLowerCase() === n && inRange(t.date, range));
    const tunai = sum(tx.filter((t) => t.payment_method !== 'QRIS')), qris = sum(tx.filter((t) => t.payment_method === 'QRIS'));
    // Kapster belum terdaftar: bagi hasil tidak dihitung (sama seperti di aplikasi), bukan ditebak 60/40.
    const omzet = tunai + qris, pct = emp ? pctOf(emp) : 0, share = (omzet * pct) / 100;
    totShare += share; totOmzet += omzet; totHeads += tx.length;
    lines.push('');
    lines.push(`✂️ ${n.toUpperCase()} ${emp ? `(skema ${emp.ratio}${emp.active === false ? ', nonaktif' : ''})` : '(belum terdaftar di daftar kapster)'}`);
    lines.push(`• Kepala: ${tx.length}`);
    lines.push(`• Omset: ${rp(omzet)} (Tunai ${rp(tunai)}, QRIS ${rp(qris)})`);
    if (emp) {
      lines.push(`• Bagi hasil kapster ${pct}%: ${rp(share)}`);
      lines.push(`• Bagian toko: ${rp(omzet - share)}`);
    } else lines.push('• Bagi hasil tidak dihitung — daftarkan dulu kapsternya di Pengaturan.');
    lines.push('  (Bagi hasil kotor: belum dikurangi kasbon, voucher, atau ditambah uang makan.)');
    if (range.start !== range.end && targets.length === 1) {
      const byDay = {};
      tx.forEach((t) => { const d = String(t.date).slice(0, 10); (byDay[d] = byDay[d] || []).push(t); });
      const days = Object.keys(byDay).sort();
      if (days.length) {
        lines.push('Per tanggal:');
        days.slice(0, 31).forEach((d) => {
          const o = sum(byDay[d]);
          lines.push(`  ${fmtTgl(d, false)}: ${byDay[d].length} kepala • ${rp(o)}${emp ? ` → bagi hasil ${rp((o * pct) / 100)}` : ''}`);
        });
      }
    }
  }
  if (targets.length > 1) {
    lines.push('');
    lines.push(`TOTAL: ${totHeads} kepala • omset ${rp(totOmzet)} • total bagi hasil kapster ${rp(totShare)} • bagian toko ${rp(totOmzet - totShare)}`);
  }
  if (totHeads === 0) lines.push('', 'Belum ada transaksi di periode ini.');
  if (!per) lines.push('', 'Mau periode lain? Contoh: "tanggal 1 sampai 4 desember" atau "minggu ini".');
  return { ok: true, text: lines.join('\n') };
}

// ===== PAK BUDI =====
// ctx: { transactions, expenses, employees, today }
export function budiAnswer(text, ctx) {
  // Lapis pengaman kedua: pembukuan hanya untuk Owner, walau UI sudah membatasinya.
  if (ctx.role !== 'owner') return { ok: false, text: 'Maaf, data pembukuan dan pengeluaran khusus Owner.' };
  const low = String(text || '').toLowerCase();
  if (RECORDLIKE.test(low) || /\b(catat|tambah|input|simpan)\b/.test(low)) return null;
  // Pertanyaan tentang tabungan (setoran / pengambilan / saldo / target) dijawab Pak Budi dari data tabungan.
  if (/(tabung|nabung|celengan)/.test(low)) return tabunganAnswer(text, ctx);
  const wantsExp = /\b(pengeluaran|biaya|keluar|belanja|alasan|voucher|detail|rincian|rekap|laporan|kas|operasional)\b/.test(low);
  if (!wantsExp) return null;
  const per = parsePeriod(low, ctx.today);
  const range = per || { start: ctx.today, end: ctx.today, label: fmtTgl(ctx.today) };
  const ex = ctx.expenses.filter((e) => inRange(e.date, range)).sort((a, b) => (String(a.date) + (a.expense_time || '')).localeCompare(String(b.date) + (b.expense_time || '')));
  const tx = ctx.transactions.filter((t) => inRange(t.date, range));
  const inT = sum(tx.filter((t) => t.payment_method !== 'QRIS')), inQ = sum(tx.filter((t) => t.payment_method === 'QRIS'));
  const outT = sum(ex.filter((e) => expMethod(e) === 'Tunai')), outQ = sum(ex.filter((e) => expMethod(e) === 'QRIS'));
  const lines = [`Pembukuan • ${range.label}`, ''];
  lines.push(`💰 Pemasukan: ${rp(inT + inQ)} (${tx.length} kepala; Tunai ${rp(inT)}, QRIS ${rp(inQ)})`);
  lines.push(`💸 Pengeluaran: ${rp(outT + outQ)} (${ex.length} catatan; Tunai ${rp(outT)}, QRIS ${rp(outQ)})`);
  lines.push(`🧮 Selisih (pemasukan − pengeluaran): ${rp(inT + inQ - outT - outQ)}`);
  if (!ex.length) { lines.push('', 'Tidak ada pengeluaran tercatat di periode ini.'); }
  else {
    const groups = {};
    ex.forEach((e) => { const g = expGroup(e); (groups[g] = groups[g] || []).push(e); });
    lines.push('', 'Per kelompok:');
    Object.entries(groups).forEach(([g, l]) => lines.push(`• ${g}: ${rp(sum(l))} (${l.length}x)`));
    const who = {};
    ex.forEach((e) => { const n = expSpender(e); who[n] = (who[n] || 0) + (Number(e.amount) || 0); });
    if (Object.keys(who).length > 1) lines.push('Per orang: ' + Object.entries(who).sort((a, b) => b[1] - a[1]).map(([n, v]) => `${n === 'UMUM' ? 'OPERASIONAL TOKO' : n} ${rp(v)}`).join(', '));
    lines.push('', 'Rincian lengkap (tanggal • jam • oleh • alasan • jumlah):');
    const MAX = 40;
    ex.slice(0, MAX).forEach((e, i) => {
      const v = /^\[[^\]]*\]\s*VOUCHER PELANGGAN/i.test(e.description || '');
      lines.push(`${i + 1}. ${fmtTgl(String(e.date).slice(0, 10), false)} ${e.expense_time || ''} • ${expSpender(e) === 'UMUM' ? 'TOKO' : expSpender(e)} • ${v ? '🎟️ ' : ''}${expReason(e)} • ${rp(e.amount)}${expMethod(e) === 'QRIS' ? ' (QRIS)' : ''}`);
    });
    if (ex.length > MAX) lines.push(`… dan ${ex.length - MAX} catatan lain (lihat tab Kas untuk lengkapnya).`);
  }
  if (!per) lines.push('', 'Mau periode lain? Contoh: "pengeluaran bulan ini" atau "1 sampai 4 desember".');
  return { ok: true, text: lines.join('\n') };
}

// ===== TABUNGAN (dijawab Pak Budi) =====
// Data savings: amount > 0 = setoran (pendapatan tabungan), amount < 0 = pengambilan (pengeluaran tabungan).
// saver_name: nama penabung (kosong = Umum); untuk pengambilan berbentuk "Diambil: alasan".
const TABUNG_TARGET = 10000000;            // sama dengan target di aplikasi
const TABUNG_DEADLINE = '2027-02-28';      // menabung sampai tanggal ini, TIDAK setiap hari Senin
const utcMs = (str) => { const [y, m, d] = str.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const countDaysNoMonday = (from, to) => {
  let total = 0, mondays = 0;
  for (let t = utcMs(from); t <= utcMs(to); t += 86400000) { total++; if (new Date(t).getUTCDay() === 1) mondays++; }
  return { total: Math.max(total, 0), mondays, nonMonday: Math.max(total - mondays, 0) };
};
const savWho = (x) => {
  const n = String(x.saver_name || '').trim();
  if (Number(x.amount) < 0) return n.replace(/^diambil:?\s*/i, '').trim() || '(tanpa alasan)';
  return n ? n.toUpperCase() : 'Umum';
};

export function tabunganAnswer(text, ctx) {
  const low = String(text || '').toLowerCase();
  const all = (ctx.savings || []).filter((x) => x && x.date != null && Number.isFinite(Number(x.amount)));
  const per = parsePeriod(low, ctx.today);
  const range = per || { start: '0000-01-01', end: '9999-12-31', label: 'Semua data' };
  const rows = all.filter((x) => inRange(x.date, range)).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const dep = rows.filter((x) => Number(x.amount) > 0), wd = rows.filter((x) => Number(x.amount) < 0);
  const inSum = sum(dep), outSum = Math.abs(sum(wd));
  const wantWd = /(pengeluaran|keluar|diambil|pengambilan|ambil|tarik|dipakai)/.test(low);
  const wantDep = /(pendapatan|pemasukan|masuk|setor|setoran|nabung|menabung|terkumpul)/.test(low);
  const onlyWd = wantWd && !wantDep, onlyDep = wantDep && !wantWd;

  // saldo & target (selalu dari semua data, tidak terpengaruh periode)
  const saldo = sum(all), totalIn = sum(all.filter((x) => Number(x.amount) > 0)), totalOut = Math.abs(sum(all.filter((x) => Number(x.amount) < 0)));
  const sisa = Math.max(TABUNG_TARGET - saldo, 0), prog = Math.min((saldo / TABUNG_TARGET) * 100, 100);

  const lines = [`🏦 Tabungan Ruko • ${range.label}`, ''];
  lines.push(`📥 Pendapatan tabungan (setoran): ${rp(inSum)} (${dep.length}x)`);
  lines.push(`📤 Pengeluaran tabungan (pengambilan): ${rp(outSum)} (${wd.length}x)`);
  lines.push(`🧮 Selisih periode (setoran − pengambilan): ${rp(inSum - outSum)}`);

  if (!rows.length) lines.push('', 'Belum ada catatan tabungan di periode ini.');

  if (!onlyWd && dep.length) {
    const who = {};
    dep.forEach((x) => { const n = savWho(x); who[n] = (who[n] || 0) + Number(x.amount); });
    lines.push('', 'Setoran per penabung: ' + Object.entries(who).sort((a, b) => b[1] - a[1]).map(([n, v]) => `${n} ${rp(v)}`).join(', '));
    const days = {};
    dep.forEach((x) => { const d = String(x.date).slice(0, 10); days[d] = (days[d] || 0) + Number(x.amount); });
    const dk = Object.keys(days).sort();
    if (dk.length > 1 || range.start !== range.end) {
      lines.push('Setoran per tanggal:');
      dk.slice(0, 31).forEach((d) => lines.push(`  ${fmtTgl(d, false)}: ${rp(days[d])}`));
      if (dk.length > 31) lines.push(`  … dan ${dk.length - 31} tanggal lain`);
      if (dk.length > 1) lines.push(`  Rata-rata per hari menabung: ${rp(inSum / dk.length)} (${dk.length} hari)`);
    }
  }
  if (!onlyDep && wd.length) {
    lines.push('', 'Rincian pengambilan (tanggal • alasan • jumlah):');
    wd.slice(0, 40).forEach((x, i) => lines.push(`${i + 1}. ${fmtTgl(String(x.date).slice(0, 10), false)} • ${savWho(x)} • ${rp(Math.abs(Number(x.amount)))}`));
    if (wd.length > 40) lines.push(`… dan ${wd.length - 40} catatan lain.`);
  }

  lines.push('', '— Posisi tabungan saat ini (semua data) —');
  lines.push(`Total setoran ${rp(totalIn)} − total diambil ${rp(totalOut)} = terkumpul ${rp(saldo)}`);
  lines.push(`Target ${rp(TABUNG_TARGET)}: ${prog.toFixed(1)}% tercapai, sisa ${rp(sisa)}`);
  if (ctx.today && ctx.today <= TABUNG_DEADLINE) {
    const cd = countDaysNoMonday(ctx.today, TABUNG_DEADLINE);
    const left = Math.max(cd.nonMonday, 1);
    const perDay = Math.ceil(sisa / left);
    lines.push(`Sisa ${cd.nonMonday} hari menabung sampai ${fmtTgl(TABUNG_DEADLINE)} (Senin libur ${cd.mondays}x) → perlu ±${rp(perDay)}/hari atau ±${rp(perDay * 6)}/minggu.`);
  }
  if (!per) lines.push('', 'Mau periode tertentu? Contoh: "tabungan bulan ini" atau "pengambilan tabungan 1 sampai 4 desember".');
  return { ok: true, text: lines.join('\n') };
}

export function localAnswer(agent, text, ctx) {
  try {
    if (agent === 'rina') return rinaAnswer(text, ctx);
    if (agent === 'budi') return budiAnswer(text, ctx);
  } catch (e) {
    return { ok: false, text: 'Maaf, saya gagal membaca datanya. Coba kalimat lain, misalnya "penghasilan hari ini".' };
  }
  return null;
}
