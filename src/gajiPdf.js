// PDF "Total Gaji Kapster": ringkasan gaji (bagi hasil) + jumlah layanan per kapster
// untuk rentang tanggal yang dipilih. Memakai pdf-lib, font bawaan Helvetica.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const A4 = [595.28, 841.89];
const M = 36;
const W = A4[0] - M * 2;
const C = {
  ink: rgb(0.1, 0.11, 0.13), mute: rgb(0.42, 0.45, 0.5), line: rgb(0.86, 0.88, 0.9),
  head: rgb(0.07, 0.13, 0.11), gold: rgb(0.83, 0.62, 0.1), goldLt: rgb(0.99, 0.95, 0.82),
  zebra: rgb(0.97, 0.97, 0.96), green: rgb(0.07, 0.6, 0.38), blue: rgb(0.2, 0.4, 0.75), white: rgb(1, 1, 1),
};
const safe = (s) => String(s ?? '').replace(/[^\x20-\x7E\u00A0-\u00FF\u2013\u2014\u2022\u2018\u2019\u201C\u201D]/g, '').replace(/\s+/g, ' ').trim();
const rp = (v) => { const n = Math.round(Number(v) || 0); return (n < 0 ? '-' : '') + 'Rp ' + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };

// data: { shopName, periodLabel, periodName, days, generatedAt, logoBytes,
//         kapster: [{ name, ratio, count, omset, gaji, services:{nama:jumlah}, addons:{nama:jumlah} }] }
export async function buatGajiPdf(data) {
  const doc = await PDFDocument.create();
  doc.setTitle('Total Gaji Kapster'); doc.setAuthor(safe(data.shopName || 'GC Barber')); doc.setCreator('GC Barber POS');
  const f = await doc.embedFont(StandardFonts.Helvetica), fb = await doc.embedFont(StandardFonts.HelveticaBold);
  let logo = null;
  if (data.logoBytes) { try { logo = await doc.embedJpg(data.logoBytes); } catch (e) { try { logo = await doc.embedPng(data.logoBytes); } catch (e2) { logo = null; } } }

  let page, y; const pages = [];
  const tw = (t, size, bold) => (bold ? fb : f).widthOfTextAtSize(safe(t), size);
  const fit = (t, size, maxW, bold) => { let s = safe(t); if (tw(s, size, bold) <= maxW) return s; while (s.length > 1 && tw(s + '...', size, bold) > maxW) s = s.slice(0, -1); return s + '...'; };
  const text = (t, x, yy, { size = 9, bold = false, color = C.ink, align = 'left', maxW } = {}) => {
    const s = maxW ? fit(t, size, maxW, bold) : safe(t); const w = tw(s, size, bold);
    page.drawText(s, { x: align === 'right' ? x - w : align === 'center' ? x - w / 2 : x, y: yy, size, font: bold ? fb : f, color });
  };
  const newPage = () => {
    page = doc.addPage(A4); pages.push(page); y = A4[1] - M;
    if (pages.length > 1) {
      page.drawRectangle({ x: 0, y: A4[1] - 26, width: A4[0], height: 26, color: C.head });
      text(`${data.shopName || 'GC Barber'}  |  Total Gaji Kapster`, M, A4[1] - 17, { size: 8.5, bold: true, color: C.white });
      text(data.periodLabel, A4[0] - M, A4[1] - 17, { size: 8.5, color: C.goldLt, align: 'right' });
      y = A4[1] - 50;
    }
  };
  const need = (h) => { if (y - h < M + 22) newPage(); };
  const section = (title, sub) => {
    need(44);
    page.drawRectangle({ x: M, y: y - 3, width: 3, height: 15, color: C.gold });
    text(title, M + 9, y, { size: 11.5, bold: true });
    if (sub) text(sub, A4[0] - M, y, { size: 8, color: C.mute, align: 'right' });
    y -= 20;
  };
  const table = (cols, rows, { rowH = 18, size = 8.5 } = {}) => {
    const tot = cols.reduce((a, c) => a + c.w, 0); const xs = []; let acc = M;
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
        text(cell, c.a === 'right' ? xs[i] + cw[i] - 6 : xs[i] + 6, y, { size, bold: !!row.bold, color: (row.colors && row.colors[i]) || C.ink, align: c.a === 'right' ? 'right' : 'left', maxW: cw[i] - 12 });
      });
      y -= rowH;
    });
    page.drawLine({ start: { x: M, y: y + rowH - 5 }, end: { x: M + W, y: y + rowH - 5 }, thickness: 0.6, color: C.line });
    y -= 10;
  };

  // ---------- Kop ----------
  newPage();
  page.drawRectangle({ x: 0, y: A4[1] - 96, width: A4[0], height: 96, color: C.head });
  page.drawRectangle({ x: 0, y: A4[1] - 99, width: A4[0], height: 3, color: C.gold });
  let tx0 = M;
  if (logo) { const s = 58 / Math.max(logo.width, logo.height); page.drawImage(logo, { x: M, y: A4[1] - 78, width: logo.width * s, height: logo.height * s }); tx0 = M + logo.width * s + 14; }
  text(data.shopName || 'GC Barber', tx0, A4[1] - 40, { size: 20, bold: true, color: C.white });
  text('Total Gaji Kapster', tx0, A4[1] - 58, { size: 11, color: C.goldLt });
  text(`${data.periodName}  |  ${data.periodLabel}${data.days ? `  (${data.days} hari)` : ''}`, tx0, A4[1] - 76, { size: 9, color: rgb(0.8, 0.85, 0.82) });
  text('Dicetak', A4[0] - M, A4[1] - 40, { size: 7.5, color: rgb(0.7, 0.75, 0.72), align: 'right' });
  text(data.generatedAt, A4[0] - M, A4[1] - 52, { size: 9, bold: true, color: C.white, align: 'right' });
  y = A4[1] - 126;

  const ks = data.kapster;
  const totKepala = ks.reduce((a, k) => a + k.count, 0), totOmset = ks.reduce((a, k) => a + k.omset, 0), totGaji = ks.reduce((a, k) => a + k.gaji, 0);

  // ---------- Kartu ringkas ----------
  const kp = [
    { l: 'TOTAL KEPALA', v: totKepala + ' kepala', c: C.green },
    { l: 'TOTAL OMSET', v: rp(totOmset), c: C.gold },
    { l: 'TOTAL GAJI KAPSTER', v: rp(totGaji), c: C.blue },
    { l: 'JUMLAH KAPSTER', v: ks.length + ' orang', c: C.mute },
  ];
  const gap = 8, bw = (W - gap * 3) / 4, bh = 50;
  kp.forEach((q, i) => {
    const x = M + i * (bw + gap);
    page.drawRectangle({ x, y: y - bh + 12, width: bw, height: bh, color: C.white, borderColor: C.line, borderWidth: 0.8 });
    page.drawRectangle({ x, y: y - bh + 12, width: 3, height: bh, color: q.c });
    text(q.l, x + 10, y, { size: 7, bold: true, color: C.mute });
    text(q.v, x + 10, y - 19, { size: q.v.length > 13 ? 10.5 : 13, bold: true, maxW: bw - 16 });
  });
  y -= bh + 16;

  // ---------- Tabel gaji ----------
  section('Ringkasan Gaji per Kapster', 'gaji = omset x skema bagi hasil');
  table(
    [{ h: 'Kapster', w: 2 }, { h: 'Skema', w: 1, a: 'right' }, { h: 'Kepala', w: 1, a: 'right' }, { h: 'Omset', w: 2.2, a: 'right' }, { h: 'Gaji (bagi hasil)', w: 2.4, a: 'right' }],
    [
      ...ks.map(k => ({ cells: [k.name, k.ratio || '-', String(k.count), rp(k.omset), rp(k.gaji)], colors: [C.ink, C.mute, C.ink, C.ink, C.green] })),
      { cells: ['TOTAL', '', String(totKepala), rp(totOmset), rp(totGaji)], bold: true, fill: C.goldLt },
    ]
  );
  text('Catatan: potongan kasbon dan uang makan dihitung terpisah di slip gaji masing-masing kapster.', M, y + 2, { size: 7.5, color: C.mute });
  y -= 18;

  // ---------- Total layanan semua kapster ----------
  const sumMap = (key) => { const m = {}; ks.forEach(k => Object.entries(k[key] || {}).forEach(([n, q]) => { m[n] = (m[n] || 0) + q; })); return m; };
  const rowsOf = (svc, add) => [
    ...Object.entries(svc).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([n, q]) => [n, 'Layanan', String(q)]),
    ...Object.entries(add).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([n, q]) => [n, 'Tambahan', String(q)]),
  ];
  const lcols = [{ h: 'Layanan', w: 4 }, { h: 'Jenis', w: 1.5 }, { h: 'Jumlah', w: 1.2, a: 'right' }];
  const allSvc = sumMap('services'), allAdd = sumMap('addons');
  const allRows = rowsOf(allSvc, allAdd);
  section('Total Jumlah Layanan (semua kapster)', `${Object.values(allSvc).reduce((a, b) => a + b, 0)} layanan utama`);
  if (allRows.length) table(lcols, allRows); else { text('Belum ada transaksi pada periode ini.', M, y, { size: 9, color: C.mute }); y -= 24; }

  // ---------- Layanan per kapster ----------
  ks.forEach(k => {
    const r = rowsOf(k.services || {}, k.addons || {});
    section(`${k.name}`, `${k.count} kepala  |  omset ${rp(k.omset)}  |  gaji ${rp(k.gaji)}`);
    if (r.length) table(lcols, r); else { text('Tidak ada transaksi pada periode ini.', M, y, { size: 9, color: C.mute }); y -= 24; }
  });

  // ---------- Footer ----------
  pages.forEach((pg, i) => {
    pg.drawLine({ start: { x: M, y: M - 2 }, end: { x: A4[0] - M, y: M - 2 }, thickness: 0.5, color: C.line });
    pg.drawText(safe(`${data.shopName || 'GC Barber'}  -  Laporan gaji kapster otomatis dari aplikasi kasir`), { x: M, y: M - 14, size: 7.5, font: f, color: C.mute });
    const t = `Halaman ${i + 1} / ${pages.length}`;
    pg.drawText(t, { x: A4[0] - M - f.widthOfTextAtSize(t, 7.5), y: M - 14, size: 7.5, font: f, color: C.mute });
  });
  return doc.save();
}
