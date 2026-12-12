import React, { useState, useEffect, useRef, useCallback } from 'react';
import { UserPlus, Play, CheckCircle, X, RefreshCw, Users, Scissors } from 'lucide-react';

// Menu khusus pelanggan walk-in (datang langsung ke toko).
// Jumlah antrian tampil otomatis di halaman booking pelanggan (tanpa nama).
const menitAntara = (a, b) => (a && b ? Math.max(0, Math.round((new Date(b) - new Date(a)) / 60000)) : null);
const fmtMenit = (m) => (m == null ? '-' : m < 60 ? `${m} menit` : `${Math.floor(m / 60)} jam ${m % 60} menit`);
const jam = (iso) => {
  try { return new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; }
};

export default function WalkinPanel({ supabase, employees = [], defaultEmployee = '', alert }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [pick, setPick] = useState(defaultEmployee || '');
  const alive = useRef(true);
  const hasDur = useRef(true);
  const [, tick] = useState(0);

  const aktif = employees.filter(e => e.active);

  const load = useCallback(async () => {
    const q = (cols) => supabase
      .from('walkin_queue')
      .select(cols)
      .gte('created_at', new Date(Date.now() - 36 * 3600 * 1000).toISOString())
      .order('id', { ascending: true });
    let { data, error } = await q('id,customer,employee,status,created_at,day,started_at,finished_at');
    if (error && /started_at|finished_at|42703/.test((error.code || '') + (error.message || ''))) {
      hasDur.current = false; // kolom durasi belum ada: pakai mode lama
      ({ data, error } = await q('id,customer,employee,status,created_at,day'));
    } else if (!error) { hasDur.current = true; }
    if (!alive.current) return;
    setLoading(false);
    if (error) { setMissing(true); setErrMsg([error.code, error.message].filter(Boolean).join(' - ')); return; }
    setMissing(false);
    // hanya antrian hari ini (zona waktu Jakarta)
    const today = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
    setRows((data || []).filter(r => r.day === today));
  }, [supabase]);

  useEffect(() => {
    alive.current = true;
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 10000);
    const t2 = setInterval(() => tick(n => n + 1), 30000); // segarkan hitungan menit
    return () => { alive.current = false; clearInterval(t); clearInterval(t2); };
  }, [load]);

  const tambah = async () => {
    if (busy) return;
    setBusy(true);
    const { error } = await supabase.from('walkin_queue').insert([{
      customer: name.trim() || 'Walk-in',
      employee: pick ? pick.toLowerCase() : null,
    }]);
    setBusy(false);
    if (error) { alert('Gagal menambah antrian walk-in: ' + (error.message || 'cek koneksi')); return; }
    setName('');
    alert('✓ Antrian walk-in ditambahkan');
    load();
  };

  const ubah = async (id, status) => {
    if (busy) return;
    setBusy(true);
    const nowIso = new Date().toISOString();
    const patch = { status, updated_at: nowIso };
    if (hasDur.current) {
      const cur = rows.find(r => r.id === id) || {};
      if (status === 'serving') patch.started_at = nowIso;
      if (status === 'done') { patch.finished_at = nowIso; if (!cur.started_at) patch.started_at = nowIso; }
    }
    const { error } = await supabase.from('walkin_queue').update(patch).eq('id', id);
    setBusy(false);
    if (error) { alert('Gagal mengubah status: ' + (error.message || 'cek koneksi')); return; }
    load();
  };

  const waiting = rows.filter(r => r.status === 'waiting');
  const serving = rows.filter(r => r.status === 'serving');
  const done = rows.filter(r => r.status === 'done');
  const aktifList = [...serving, ...waiting];
  const durs = done.map(r => menitAntara(r.started_at, r.finished_at)).filter(m => m != null && m > 0);
  const rata = durs.length ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : null;

  if (missing) {
    return (
      <div className="bg-card border border-red-500/30 rounded-2xl p-5 space-y-2">
        <h3 className="text-sm font-bold text-red-400">Antrian walk-in belum aktif</h3>
        <p className="text-xs text-neutral-400">
          Tabel antrian belum ada di database. Jalankan file <b className="text-white">migrasi-walkin.sql</b> di
          Supabase (SQL Editor), lalu tarik layar untuk menyegarkan.
        </p>
        {errMsg && <p className="text-[11px] text-red-300 break-words">Detail error: {errMsg}</p>}
        <button onClick={load} className="text-xs font-bold text-amber-400 underline">Coba lagi</button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-4">
        <div className="flex justify-between items-center">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <Users size={16} className="text-amber-400" /> Pelanggan Walk-in
          </h2>
          <button onClick={load} className="p-2 rounded-lg bg-inner border border-neutral-800 text-neutral-400" aria-label="Segarkan">
            <RefreshCw size={14} />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="bg-inner border border-neutral-800 rounded-xl py-2">
            <p className="text-lg font-black text-amber-400">{waiting.length}</p>
            <p className="text-[10px] text-neutral-400 font-bold">MENUNGGU</p>
          </div>
          <div className="bg-inner border border-neutral-800 rounded-xl py-2">
            <p className="text-lg font-black text-sky-400">{serving.length}</p>
            <p className="text-[10px] text-neutral-400 font-bold">DILAYANI</p>
          </div>
          <div className="bg-inner border border-neutral-800 rounded-xl py-2">
            <p className="text-lg font-black text-emerald-400">{done.length}</p>
            <p className="text-[10px] text-neutral-400 font-bold">SELESAI</p>
          </div>
        </div>

        <div className="space-y-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nama pelanggan (boleh kosong)"
            className="w-full bg-inner border border-neutral-800 p-3 rounded-xl text-white text-sm outline-none"
          />
          <select
            value={pick}
            onChange={(e) => setPick(e.target.value)}
            className="w-full bg-inner border border-neutral-800 p-3 rounded-xl text-white text-sm outline-none uppercase"
          >
            <option value="">Siapa saja (kapster bebas)</option>
            {aktif.map(e => <option key={e.name} value={e.name}>{e.name}</option>)}
          </select>
          <button
            onClick={tambah}
            disabled={busy}
            className="w-full py-3 rounded-xl bg-amber-500 text-black font-black text-sm flex items-center justify-center gap-2 disabled:opacity-60"
          >
            <UserPlus size={16} /> Tambah ke Antrian
          </button>
        </div>
        <p className="text-[11px] text-neutral-500">
          Jumlah antrian walk-in otomatis terlihat oleh pelanggan booking di halaman booking (tanpa nama).
        </p>
      </div>

      <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-3">
        <h3 className="text-sm font-bold text-white flex items-center gap-2">
          <Scissors size={14} className="text-amber-400" /> Antrian Hari Ini
        </h3>
        {loading && <p className="text-xs text-neutral-500">Memuat...</p>}
        {!loading && aktifList.length === 0 && <p className="text-xs text-neutral-500">Tidak ada antrian walk-in saat ini.</p>}
        {aktifList.map((r, i) => (
          <div key={r.id} className="bg-inner border border-neutral-800 rounded-xl p-3 space-y-2">
            <div className="flex justify-between items-start gap-2">
              <div className="min-w-0">
                <p className="text-sm font-bold text-white truncate">
                  {r.status === 'waiting' ? `#${i - serving.length + 1} ` : ''}{r.customer}
                </p>
                <p className="text-[11px] text-neutral-400">
                  {r.employee ? <span className="uppercase">{r.employee}</span> : 'Siapa saja'} • masuk {jam(r.created_at)}
                  {r.status === 'serving' && r.started_at ? <span className="text-sky-400 font-bold"> • mulai {jam(r.started_at)} • {fmtMenit(menitAntara(r.started_at, new Date().toISOString()))}</span> : null}
                </p>
              </div>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${r.status === 'serving' ? 'bg-sky-500/20 text-sky-400' : 'bg-amber-500/20 text-amber-400'}`}>
                {r.status === 'serving' ? 'DILAYANI' : 'MENUNGGU'}
              </span>
            </div>
            <div className="flex gap-2">
              {r.status === 'waiting' && (
                <button onClick={() => ubah(r.id, 'serving')} disabled={busy}
                  className="flex-1 py-2 rounded-lg bg-sky-500 text-black text-xs font-bold flex items-center justify-center gap-1 disabled:opacity-60">
                  <Play size={12} /> Mulai
                </button>
              )}
              {r.status === 'serving' && (
                <button onClick={() => ubah(r.id, 'done')} disabled={busy}
                  className="flex-1 py-2 rounded-lg bg-emerald-500 text-black text-xs font-bold flex items-center justify-center gap-1 disabled:opacity-60">
                  <CheckCircle size={12} /> Selesai
                </button>
              )}
              <button
                onClick={() => { if (window.confirm('Batalkan antrian ' + r.customer + '?')) ubah(r.id, 'cancel'); }}
                disabled={busy}
                className="px-4 py-2 rounded-lg bg-red-500/20 text-red-400 text-xs font-bold flex items-center justify-center gap-1 disabled:opacity-60">
                <X size={12} /> Batal
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-3">
        <div className="flex justify-between items-center">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <CheckCircle size={14} className="text-emerald-400" /> Selesai Hari Ini
          </h3>
          {rata != null && <span className="text-[11px] font-bold text-emerald-400 bg-emerald-500/10 px-3 py-1 rounded-full">Rata-rata {fmtMenit(rata)}</span>}
        </div>
        {done.length === 0 && <p className="text-xs text-neutral-500">Belum ada walk-in yang selesai.</p>}
        {[...done].reverse().map(r => {
          const m = menitAntara(r.started_at, r.finished_at);
          return (
            <div key={r.id} className="bg-inner border border-neutral-800 rounded-xl p-3 flex justify-between items-center gap-2">
              <div className="min-w-0">
                <p className="text-sm font-bold text-white truncate">{r.customer}</p>
                <p className="text-[11px] text-neutral-400">
                  {r.employee ? <span className="uppercase">{r.employee}</span> : 'Siapa saja'}
                  {r.started_at ? ` • ${jam(r.started_at)} - ${jam(r.finished_at)}` : ''}
                </p>
              </div>
              <span className="text-xs font-black text-emerald-400 whitespace-nowrap">{m != null ? fmtMenit(m) : '-'}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
