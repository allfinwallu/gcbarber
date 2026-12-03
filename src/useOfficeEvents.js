import { useEffect, useRef, useState, useCallback } from 'react';

// Mengamati transaksi/pengeluaran baru (yang diinput kapster di aplikasi) dan mengantrekannya
// sebagai "kejadian" untuk Kantor AI. Hanya MEMBACA data, tidak menulis apa pun.
// Baris yang dibuat > 10 menit lalu dianggap data lama (tidak dianimasikan).
const WINDOW_MS = 10 * 60 * 1000;
const keyOf = (r) => r.client_id || 'id' + r.id;

export function useOfficeEvents(transactions, expenses) {
  const seen = useRef(new Set());
  const [events, setEvents] = useState([]);

  useEffect(() => {
    const now = Date.now();
    const fresh = [];
    const scan = (rows, kind) => {
      for (const r of rows) {
        const k = kind + ':' + keyOf(r);
        if (seen.current.has(k)) continue;
        seen.current.add(k);
        const ts = r.created_at ? Date.parse(r.created_at) : r._pending ? now : 0;
        if (!ts || now - ts > WINDOW_MS) continue;
        if (kind === 'tx') {
          fresh.push({ key: k, kind, ts, employee: String(r.employee || '').toLowerCase(), customer: r.customer || 'Walk-in', service: r.service || 'Layanan', amount: Number(r.amount) || 0, method: r.payment_method === 'QRIS' ? 'QRIS' : 'Tunai', time: r.transaction_time || '' });
        } else {
          const m = /^\[([^\]|]+)(\|[^\]]*)?\]\s*(.*)$/.exec(r.description || '');
          fresh.push({ key: k, kind, ts, spender: m ? m[1].trim().toUpperCase() : 'OWNER', reason: (m ? m[3] : r.description) || 'Pengeluaran', amount: Number(r.amount) || 0, method: /\|QRIS\]/i.test(r.description || '') ? 'QRIS' : 'Tunai', time: r.expense_time || '' });
        }
      }
    };
    scan(transactions, 'tx');
    scan(expenses, 'exp');
    if (fresh.length) {
      fresh.sort((a, b) => a.ts - b.ts);
      setEvents((prev) => [...prev, ...fresh].slice(-8));
    }
  }, [transactions, expenses]);

  const consume = useCallback((keys) => {
    const s = new Set(keys);
    setEvents((prev) => (prev.some((e) => s.has(e.key)) ? prev.filter((e) => !s.has(e.key)) : prev));
  }, []);

  return { events, consume };
}
