// Pembuat PDF laporan keuangan GC Barber (A4, rapi, tanpa tombol cetak browser).
// Input berupa data biasa (lihat buatLaporanPdf) supaya mudah diuji. Font bawaan Helvetica.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const A4 = [595.28, 841.89];
const M = 36; // margin
const W = A4[0] - M * 2;
const C = {
  ink: rgb(0.1, 0.11, 0.13), mute: rgb(0.42, 0.45, 0.5), line: rgb(0.86, 0.88, 0.9),
  head: rgb(0.07, 0.13, 0.11), gold: rgb(0.83, 0.62, 0.1), goldLt: rgb(0.99, 0.95, 0.82),
  zebra: rgb(0.97, 0.97, 0.96), green: rgb(0.07, 0.6, 0.38), red: rgb(0.8, 0.2, 0.2), blue: rgb(0.2, 0.4, 0.75),
  white: rgb(1, 1, 1),
};

// Helvetica hanya mengenal Latin-1: karakter lain (emoji, dll.) dibuang supaya PDF tidak gagal dibuat.
const safe = (s) => String(s ?? '').replace(/[^\x20-\x7E\u00A0-\u00FF\u2013\u2014\u2022\u2018\u2019\u201C\u201D]/g, '').replace(/\s+/g, ' ').trim();
export const rpFmt = (v) => {
  const n = Math.round(Number(v) || 0), neg = n < 0;
  return (neg ? '-' : '') + 'Rp ' + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};
const rpShort = (v) => {
  const a = Math.abs(v);
  if (a >= 1e6) return (v / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace('.', ',') + ' jt';
  if (a >= 1e3) return Math.round(v / 1e3) + ' rb';
  return String(Math.round(v));
};
const pctText = (d) => (d.pct == null ? (d.diff === 0 ? '0%' : 'baru') : (d.diff > 0 ? '+' : '') + d.pct.toFixed(1).replace('.', ',') + '%');

export async function buatLaporanPdf(data) {
  const doc = await PDFDocument.create();
  doc.setTitle(safe(data.title || 'Laporan'));
  doc.setAuthor(safe(data.shopName || 'GC Barber'));
  doc.setCreator('GC Barber POS');
  const f = await doc.embedFont(StandardFonts.Helvetica);
  const fb = await doc.embedFont(StandardFonts.HelveticaBold);
  let logo = null;
  if (data.logoBytes) { try { logo = await doc.embedJpg(data.logoBytes); } catch (e) { try { logo = await doc.embedPng(data.logoBytes); } catch (e2) { logo = null; } } }

  let page, y;
  const pages = [];
  const tw = (t, size, bold) => (bold ? fb : f).widthOfTextAtSize(safe(t), size);
  const fit = (t, size, maxW, bold) => {
    let s = safe(t);
    if (tw(s, size, bold) <= maxW) return s;
    while (s.length > 1 && tw(s + '...', size, bold) > maxW) s = s.slice(0, -1);
    return s + '...';
  };
  const text = (t, x, yy, { size = 9, bold = false, color = C.ink, align = 'left', maxW } = {}) => {
    let s = maxW ? fit(t, size, maxW, bold) : safe(t);
    const w = tw(s, size, bold);
    const px = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
    page.drawText(s, { x: px, y: yy, size, font: bold ? fb : f, color });
  };

  const newPage = () => {
    page = doc.addPage(A4); pages.push(page); y = A4[1] - M;
    if (pages.length > 1) {
      page.drawRectangle({ x: 0, y: A4[1] - 26, width: A4[0], height: 26, color: C.head });
      text(`${data.shopName || 'GC Barber'}  |  ${data.title || 'Laporan'}`, M, A4[1] - 17, { size: 8.5, bold: true, color: C.white });
      text(data.periodLabel, A4[0] - M, A4[1] - 17, { size: 8.5, color: C.goldLt, align: 'right' });
      y = A4[1] - 50;
    }
  };
  const need = (h) => { if (y - h < M + 22) newPage(); };

  const section = (title, sub) => {
    need(40);
    page.drawRectangle({ x: M, y: y - 3, width: 3, height: 15, color: C.gold });
    text(title, M + 9, y, { size: 11.5, bold: true });
    if (sub) text(sub, A4[0] - M, y, { size: 8, color: C.mute, align: 'right' });
    y -= 20;
  };

  // Tabel: cols = [{ h, w (pecahan), a: 'left'|'right', bold?, color?(row)=>color }], rows = array of array (teks) atau {cells, bold, fill}
  const table = (cols, rows, { rowH = 18, size = 8.5 } = {}) => {
    const tot = cols.reduce((a, c) => a + c.w, 0);
    const xs = []; let acc = M;
    cols.forEach(c => { xs.push(acc); acc += (c.w / tot) * W; });
    const cw = cols.map(c => (c.w / tot) * W);
    const header = () => {
      page.drawRectangle({ x: M, y: y - 5, width: W, height: rowH, color: C.head });
      cols.forEach((c, i) => text(c.h, c.a === 'right' ? xs[i] + cw[i] - 6 : xs[i] + 6, y, { size: size - 0.5, bold: true, color: C.white, align: c.a === 'right' ? 'right' : 'left' }));
      y -= rowH;
    };
    need(rowH * 3); header();
    rows.forEach((r, ri) => {
      if (y - rowH < M + 22) { newPage(); header(); }
      const row = Array.isArray(r) ? { cells: r } : r;
      if (row.fill) page.drawRectangle({ x: M, y: y - 5, width: W, height: rowH, color: row.fill });
      else if (ri % 2 === 1) page.drawRectangle({ x: M, y: y - 5, width: W, height: rowH, color: C.zebra });
      row.cells.forEach((cell, i) => {
        const c = cols[i];
        const colr = (row.colors && row.colors[i]) || C.ink;
        text(cell, c.a === 'right' ? xs[i] + cw[i] - 6 : xs[i] + 6, y, { size, bold: !!row.bold || !!c.bold, color: colr, align: c.a === 'right' ? 'right' : 'left', maxW: cw[i] - 12 });
      });
      y -= rowH;
    });
    page.drawLine({ start: { x: M, y: y + rowH - 5 }, end: { x: M + W, y: y + rowH - 5 }, thickness: 0.6, color: C.line });
    y -= 10;
  };

  // ---------- HALAMAN 1: kop ----------
  newPage();
  page.drawRectangle({ x: 0, y: A4[1] - 96, width: A4[0], height: 96, color: C.head });
  page.drawRectangle({ x: 0, y: A4[1] - 99, width: A4[0], height: 3, color: C.gold });
  let tx0 = M;
  if (logo) { const s = 58 / Math.max(logo.width, logo.height); page.drawImage(logo, { x: M, y: A4[1] - 78, width: logo.width * s, height: logo.height * s }); tx0 = M + 58 * (logo.width / Math.max(logo.width, logo.height)) + 14; }
  text(data.shopName || 'GC Barber', tx0, A4[1] - 40, { size: 20, bold: true, color: C.white });
  text(data.title || 'Laporan Keuangan', tx0, A4[1] - 58, { size: 11, color: C.goldLt });
  text(`Periode: ${data.periodName}  |  ${data.periodLabel}`, tx0, A4[1] - 76, { size: 9, color: rgb(0.8, 0.85, 0.82) });
  text('Dicetak', A4[0] - M, A4[1] - 40, { size: 7.5, color: rgb(0.7, 0.75, 0.72), align: 'right' });
  text(data.generatedAt, A4[0] - M, A4[1] - 52, { size: 9, bold: true, color: C.white, align: 'right' });
  y = A4[1] - 126;

  // ---------- KPI ----------
  const k = data.cur, p = data.prev;
  const kpis = [
    { l: 'OMSET', v: rpFmt(k.omset), d: p && data.dOmset, good: 'up', c: C.gold },
    { l: 'PENGELUARAN', v: rpFmt(k.exp), d: p && data.dExp, good: 'down', c: C.red },
    { l: 'GAJI KAPSTER', v: rpFmt(k.gaji), d: p && data.dGaji, good: 'down', c: C.blue },
    { l: 'TOTAL KEPALA', v: k.count + ' kepala', d: p && data.dCount, good: 'up', c: C.green },
  ];
  const gap = 8, bw = (W - gap * 3) / 4, bh = 62;
  kpis.forEach((q, i) => {
    const x = M + i * (bw + gap);
    page.drawRectangle({ x, y: y - bh + 12, width: bw, height: bh, color: C.white, borderColor: C.line, borderWidth: 0.8 });
    page.drawRectangle({ x, y: y - bh + 12, width: 3, height: bh, color: q.c });
    text(q.l, x + 10, y, { size: 7, bold: true, color: C.mute });
    text(q.v, x + 10, y - 17, { size: q.v.length > 13 ? 11 : 13, bold: true, maxW: bw - 16 });
    if (q.d) {
      const ok = q.d.dir === 'flat' ? null : (q.d.dir === q.good);
      const col = ok === null ? C.mute : ok ? C.green : C.red;
      text(`${pctText(q.d)} vs sebelumnya`, x + 10, y - 33, { size: 7.5, bold: true, color: col, maxW: bw - 16 });
    } else text('tanpa pembanding', x + 10, y - 33, { size: 7.5, color: C.mute });
  });
  y -= bh + 8;

  // ---------- Band: bersih ruko setelah pengeluaran & gaji ----------
  {
    const hh = 58, top = y + 4;
    page.drawRectangle({ x: M, y: top - hh, width: W, height: hh, color: C.head });
    page.drawRectangle({ x: M, y: top - hh, width: 5, height: hh, color: C.gold });
    text('PENDAPATAN BERSIH RUKO', M + 16, top - 18, { size: 8.5, bold: true, color: C.goldLt });
    text('setelah dikurangi seluruh pengeluaran dan gaji kapster', M + 16, top - 30, { size: 7.5, color: rgb(0.75, 0.8, 0.77) });
    text(rpFmt(k.ruko), M + 16, top - 50, { size: 19, bold: true, color: k.ruko < 0 ? rgb(1, 0.55, 0.55) : C.white });
    // rumus di kanan
    const fx = A4[0] - M - 12;
    text(`Omset ${rpFmt(k.omset)}`, fx, top - 15, { size: 8, color: C.white, align: 'right' });
    text(`- Pengeluaran ${rpFmt(k.exp)}`, fx, top - 28, { size: 8, color: rgb(1, 0.7, 0.7), align: 'right' });
    text(`- Gaji kapster ${rpFmt(k.gaji)}`, fx, top - 41, { size: 8, color: rgb(1, 0.7, 0.7), align: 'right' });
    if (p && data.dRuko) {
      const d = data.dRuko, ok = d.dir === 'up', col = d.dir === 'flat' ? C.goldLt : ok ? rgb(0.45, 0.9, 0.65) : rgb(1, 0.55, 0.55);
      text(`${pctText(d)} vs periode sebelumnya`, fx, top - 54, { size: 8, bold: true, color: col, align: 'right' });
    }
    y = top - hh - 24;
  }

  // ---------- Perbandingan periode ----------
  if (p) {
    section('Perbandingan Periode', `${data.periodLabel}  vs  ${data.prevLabel}`);
    const row = (nm, a, b, d, good, money = true) => {
      const ok = d.dir === 'flat' ? null : d.dir === good;
      const col = ok === null ? C.mute : ok ? C.green : C.red;
      const fm = money ? rpFmt : (v) => String(Math.round(v));
      return { cells: [nm, fm(a), fm(b), (d.diff > 0 ? '+' : '') + fm(d.diff), pctText(d)], colors: [C.ink, C.ink, C.mute, col, col] };
    };
    table(
      [{ h: 'Ukuran', w: 2.2 }, { h: 'Periode ini', w: 2, a: 'right' }, { h: 'Sebelumnya', w: 2, a: 'right' }, { h: 'Selisih', w: 2, a: 'right' }, { h: '%', w: 1, a: 'right' }],
      [
        row('Omset', k.omset, p.omset, data.dOmset, 'up'),
        row('Pengeluaran', k.exp, p.exp, data.dExp, 'down'),
        row('Bersih sebelum gaji', k.net, p.net, data.dNet, 'up'),
        row('Gaji kapster', k.gaji, p.gaji, data.dGaji, 'down'),
        row('Bersih ruko (setelah gaji)', k.ruko, p.ruko, data.dRuko, 'up'),
        row('Total kepala dipotong', k.count, p.count, data.dCount, 'up', false),
        row('Rata-rata per transaksi', k.avg, p.avg, data.dAvg, 'up'),
      ]
    );
  }

  // ---------- Grafik tren ----------
  if (data.trend && data.trend.points.length) {
    section('Grafik Tren', data.trend.note || (data.trend.step === 1 ? 'per hari' : data.trend.step === 7 ? 'per minggu' : 'per 30 hari'));
    const pts = data.trend.points, ch = 150, cx = M + 44, cwid = W - 52, cy = y - ch - 6;
    const hasPrev = pts.some(q => q.prevOmset != null);
    let mx = Math.max(...pts.map(q => Math.max(q.omset, q.exp, q.prevOmset || 0)), 1);
    const mag = Math.pow(10, Math.floor(Math.log10(mx))); mx = Math.ceil(mx / (mag / 2)) * (mag / 2);
    page.drawRectangle({ x: M, y: cy - 22, width: W, height: ch + 34, color: C.white, borderColor: C.line, borderWidth: 0.8 });
    for (let g = 0; g <= 4; g++) {
      const gy = cy + (ch * g) / 4;
      page.drawLine({ start: { x: cx, y: gy }, end: { x: cx + cwid, y: gy }, thickness: 0.4, color: C.line });
      text(rpShort((mx * g) / 4), cx - 5, gy - 3, { size: 7, color: C.mute, align: 'right' });
    }
    const slot = cwid / pts.length, bwid = Math.min(26, slot * 0.6);
    const X = (i) => cx + slot * i + slot / 2, Y = (v) => cy + (v / mx) * ch;
    pts.forEach((q, i) => {
      if (q.omset > 0) page.drawRectangle({ x: X(i) - bwid / 2, y: cy, width: bwid, height: Math.max(0.8, Y(q.omset) - cy), color: C.gold });
      const every = Math.ceil(pts.length / 15);
      if (i % every === 0) text(q.label, X(i), cy - 12, { size: 7, color: C.mute, align: 'center' });
    });
    // garis: pengeluaran (merah) & omset periode sebelumnya (biru putus-putus)
    for (let i = 1; i < pts.length; i++) {
      page.drawLine({ start: { x: X(i - 1), y: Y(pts[i - 1].exp) }, end: { x: X(i), y: Y(pts[i].exp) }, thickness: 1.4, color: C.red });
      if (hasPrev && pts[i - 1].prevOmset != null && pts[i].prevOmset != null)
        page.drawLine({ start: { x: X(i - 1), y: Y(pts[i - 1].prevOmset) }, end: { x: X(i), y: Y(pts[i].prevOmset) }, thickness: 1.4, color: C.blue, dashArray: [4, 3] });
    }
    pts.forEach((q, i) => {
      if (pts.length <= 16) {
        page.drawCircle({ x: X(i), y: Y(q.exp), size: 1.8, color: C.red });
        if (hasPrev && q.prevOmset != null) page.drawCircle({ x: X(i), y: Y(q.prevOmset), size: 1.8, color: C.blue });
      }
    });
    // legenda
    let lx = cx; const ly = cy + ch + 12;
    page.drawRectangle({ x: lx, y: ly - 1, width: 9, height: 7, color: C.gold }); text('Omset', lx + 13, ly, { size: 7.5 }); lx += 55;
    page.drawLine({ start: { x: lx, y: ly + 2 }, end: { x: lx + 12, y: ly + 2 }, thickness: 1.4, color: C.red }); text('Pengeluaran', lx + 16, ly, { size: 7.5 }); lx += 70;
    if (hasPrev) { page.drawLine({ start: { x: lx, y: ly + 2 }, end: { x: lx + 12, y: ly + 2 }, thickness: 1.4, color: C.blue, dashArray: [3, 2] }); text('Omset periode sebelumnya', lx + 16, ly, { size: 7.5 }); }
    y = cy - 36;
  }

  // ---------- Tunai & QRIS ----------
  section('Tunai & QRIS');
  table(
    [{ h: 'Metode', w: 2 }, { h: 'Pendapatan', w: 2, a: 'right' }, { h: 'Pengeluaran', w: 2, a: 'right' }, { h: 'Bersih', w: 2, a: 'right' }],
    [
      { cells: ['Tunai', rpFmt(k.inT), rpFmt(k.outT), rpFmt(k.inT - k.outT)] },
      { cells: ['QRIS', rpFmt(k.inQ), rpFmt(k.outQ), rpFmt(k.inQ - k.outQ)] },
      { cells: ['Total', rpFmt(k.omset), rpFmt(k.exp), rpFmt(k.net)], bold: true, fill: C.goldLt },
    ]
  );

  // ---------- Perhitungan bersih ruko ----------
  section('Perhitungan Bersih Ruko');
  table(
    [{ h: 'Komponen', w: 4 }, { h: 'Jumlah', w: 2.4, a: 'right' }],
    [
      ['Pendapatan kotor (omset)  -  ' + k.count + ' kepala', rpFmt(k.omset)],
      { cells: ['(-) Seluruh pengeluaran / pemakaian', '-' + rpFmt(k.exp).replace('-', '')], colors: [C.ink, C.red] },
      { cells: ['(-) Gaji / bagi hasil seluruh kapster', '-' + rpFmt(k.gaji).replace('-', '')], colors: [C.ink, C.red] },
      { cells: ['Pendapatan bersih ruko', rpFmt(k.ruko)], bold: true, fill: C.goldLt, colors: [C.ink, k.ruko < 0 ? C.red : C.green] },
    ]
  );

  // ---------- Pengeluaran ----------
  if (data.kel) {
    section('Pengeluaran per Kelompok');
    const ks = data.kel;
    table(
      [{ h: 'Kelompok', w: 2 }, { h: 'Tunai', w: 2, a: 'right' }, { h: 'QRIS', w: 2, a: 'right' }, { h: 'Total', w: 2, a: 'right' }, { h: 'Jml', w: 0.8, a: 'right' }],
      [
        ['Owner', rpFmt(ks.OWNER.tunai), rpFmt(ks.OWNER.qris), rpFmt(ks.OWNER.total), String(ks.OWNER.count)],
        ['Kapster', rpFmt(ks.KAPSTER.tunai), rpFmt(ks.KAPSTER.qris), rpFmt(ks.KAPSTER.total), String(ks.KAPSTER.count)],
        ['Umum (kebutuhan toko)', rpFmt(ks.UMUM.tunai), rpFmt(ks.UMUM.qris), rpFmt(ks.UMUM.total), String(ks.UMUM.count)],
        { cells: ['Total', rpFmt(ks.OWNER.tunai + ks.KAPSTER.tunai + ks.UMUM.tunai), rpFmt(ks.OWNER.qris + ks.KAPSTER.qris + ks.UMUM.qris), rpFmt(k.exp), String(ks.OWNER.count + ks.KAPSTER.count + ks.UMUM.count)], bold: true, fill: C.goldLt },
      ]
    );
  }

  // ---------- Per kapster ----------
  if (data.kapster && data.kapster.length) {
    section('Performa Kapster', p ? 'kolom terakhir = perubahan omset vs periode sebelumnya' : '');
    const rows = data.kapster.map(q => {
      const d = q.dOmset;
      const col = !d || d.dir === 'flat' ? C.mute : d.dir === 'up' ? C.green : C.red;
      return { cells: [q.name, String(q.count), rpFmt(q.omset), q.ratio || '-', rpFmt(q.share || 0), rpFmt(q.expTotal), p ? (d ? pctText(d) : '-') : ''], colors: [C.ink, C.ink, C.ink, C.mute, C.ink, C.ink, col] };
    });
    const sum = (key) => data.kapster.reduce((a, q) => a + q[key], 0);
    rows.push({ cells: ['Total', String(sum('count')), rpFmt(sum('omset')), '', rpFmt(sum('share')), rpFmt(sum('expTotal')), ''], bold: true, fill: C.goldLt });
    table(
      [{ h: 'Kapster', w: 1.8 }, { h: 'Kepala', w: 0.9, a: 'right' }, { h: 'Omset', w: 2, a: 'right' }, { h: 'Skema', w: 1, a: 'right' }, { h: 'Gaji (bagi hasil)', w: 2.1, a: 'right' }, { h: 'Pengeluaran', w: 1.9, a: 'right' }, { h: p ? '% omset' : '', w: 1.1, a: 'right' }],
      rows
    );
  }

  // ---------- Layanan terlaris ----------
  if (data.layanan && data.layanan.length) {
    section('Layanan Terlaris');
    table(
      [{ h: 'Layanan', w: 4 }, { h: 'Jumlah', w: 1, a: 'right' }, { h: 'Omset', w: 2, a: 'right' }],
      data.layanan.map(q => [q.name, String(q.count), rpFmt(q.omset)])
    );
  }

  // ---------- Voucher ----------
  if (data.voucher && data.voucher.count > 0) {
    section('Voucher Pelanggan');
    table([{ h: 'Keterangan', w: 4 }, { h: 'Jumlah', w: 1, a: 'right' }, { h: 'Nilai', w: 2, a: 'right' }], [['Voucher dipakai', String(data.voucher.count), rpFmt(data.voucher.total)]]);
  }

  // ---------- Footer semua halaman ----------
  pages.forEach((pg, i) => {
    pg.drawLine({ start: { x: M, y: M - 2 }, end: { x: A4[0] - M, y: M - 2 }, thickness: 0.5, color: C.line });
    pg.drawText(safe(`${data.shopName || 'GC Barber'}  -  Laporan otomatis dari aplikasi kasir`), { x: M, y: M - 14, size: 7.5, font: f, color: C.mute });
    const t = `Halaman ${i + 1} / ${pages.length}`;
    pg.drawText(t, { x: A4[0] - M - f.widthOfTextAtSize(t, 7.5), y: M - 14, size: 7.5, font: f, color: C.mute });
  });

  return doc.save();
}
