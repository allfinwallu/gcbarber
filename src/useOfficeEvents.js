import { useEffect, useRef, useState, useCallback } from 'react';

// Mengamati transaksi, pengeluaran, voucher, dan tabungan baru (yang diinput di aplikasi)
// dan mengantrekannya sebagai "kejadian" untuk Kantor AI 3D. Hanya MEMBACA data, tidak menulis apa pun.
// Baris yang dibuat > 10 menit lalu dianggap data lama (tidak dianimasikan).
const WINDOW_MS = 10 * 60 * 1000;
const keyOf = (r) => r.client_id || 'id' + r.id;
const isVoucherDesc = (d) => /^\[[^\]]*\]\s*VOUCHER PELANGGAN/i.test(d || '');
const voucherQtyOf = (d) => parseInt((/VOUCHER PELANGGAN\s*(\d+)x/i.exec(d || '') || [])[1], 10) || 1;
const voucherNoteOf = (d) => (d || '').replace(/^\[[^\]]*\]\s*VOUCHER PELANGGAN\s*\d*x?\s*-?\s*/i, '').trim();

export function useOfficeEvents(transactions = [], expenses = [], savings = []) {
  const seen = useRef(new Set());
  const [events, setEvents] = useState([]);

  useEffect(() => {
    const now = Date.now();
    const fresh = [];
    const scan = (rows, kind) => {
      if (!Array.isArray(rows)) return;
      for (const r of rows) {
        if (!r) continue;
        const k = kind + ':' + keyOf(r);
        if (seen.current.has(k)) continue;
        seen.current.add(k);
        const ts = r.created_at ? Date.parse(r.created_at) : r._pending ? now : 0;
        if (!ts || now - ts > WINDOW_MS) continue;

        if (kind === 'tx') {
          fresh.push({
            key: k, kind: 'tx', ts,
            employee: String(r.employee || '').toLowerCase(),
            customer: r.customer || 'Walk-in',
            service: r.service || 'Layanan',
            amount: Number(r.amount) || 0,
            method: r.payment_method === 'QRIS' ? 'QRIS' : 'Tunai',
            time: r.transaction_time || '',
          });
        } else if (kind === 'exp') {
          const desc = r.description || '';
          const m = /^\[([^\]|]+)(\|[^\]]*)?\]\s*(.*)$/.exec(desc);
          const spender = m ? m[1].trim().toUpperCase() : 'OWNER';
          if (isVoucherDesc(desc)) {
            fresh.push({
              key: k, kind: 'voucher', ts,
              spender,
              qty: voucherQtyOf(desc),
              note: voucherNoteOf(desc),
              amount: Number(r.amount) || 0,
              time: r.expense_time || '',
            });
          } else {
            fresh.push({
              key: k, kind: 'exp', ts,
              spender,
              reason: (m ? m[3] : desc) || 'Pengeluaran',
              amount: Number(r.amount) || 0,
              method: /\|QRIS\]/i.test(desc) ? 'QRIS' : 'Tunai',
              time: r.expense_time || '',
            });
          }
        } else if (kind === 'saving') {
          const amt = Number(r.amount) || 0;
          if (!amt) continue;
          fresh.push({
            key: k, kind: 'saving', ts,
            saver: String(r.saver_name || 'UMUM').trim(),
            amount: amt,
            isWithdraw: amt < 0,
            date: r.date || '',
          });
        }
      }
    };
    scan(transactions, 'tx');
    scan(expenses, 'exp');
    scan(savings, 'saving');
    if (fresh.length) {
      fresh.sort((a, b) => a.ts - b.ts);
      setEvents((prev) => [...prev, ...fresh].slice(-10));
    }
  }, [transactions, expenses, savings]);

  const consume = useCallback((keys) => {
    const s = new Set(keys);
    setEvents((prev) => (prev.some((e) => s.has(e.key)) ? prev.filter((e) => !s.has(e.key)) : prev));
  }, []);

  return { events, consume };
}
