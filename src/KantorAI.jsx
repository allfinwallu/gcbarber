import React, { useState, useRef, useEffect } from 'react';
import { Mic, Send, X, Lock, ZoomIn, ZoomOut } from 'lucide-react';
import { supabase } from './supabaseClient';
import { createOffice } from './officeEngine';
import { createDirector, getScheduleStatus } from './officeScenes';
import { localAnswer, todayStats, rp } from './officeBrain';
import { diskusiKeuangan } from './keuangan';
import { periodeAnswer } from './periodeAI';
import Jawaban from './Jawaban';

// Kantor AI GC Barber — kantor 3D isometrik yang hidup.
// - Kapster asli menginput di aplikasi → Molan/Allfin (AI) memotong pelanggan → lapor Rina → Rina lapor Pak Budi → papan laporan.
// - Rina: penghasilan & bagi hasil kapster per periode. Pak Budi: detail pengeluaran (alasan, jumlah, siapa) + hitungan tabungan (setoran, pengambilan, saldo, target).
// - Pertanyaan yang tidak dikenali (mis. catat transaksi) tetap lewat Edge Function kantor-ai + tahap Konfirmasi.
// - Kapster hanya bisa chat dengan Rina. Owner bisa semua.

const AGENTS = [
  { key: 'rina', label: 'Rina', role: 'Kasir', hint: 'Contoh: penghasilan molan tanggal 1 sampai 4 desember',
    quick: ['Penghasilan hari ini', 'Bagi hasil minggu ini', 'Penghasilan bulan ini', 'Pendapatan bersih hari ini'] },
  { key: 'budi', label: 'Pak Budi', role: 'Akuntan', hint: 'Contoh: detail pengeluaran bulan ini / tabungan bulan ini',
    quick: ['Detail pengeluaran hari ini', 'Pengeluaran bulan ini', 'Rekap minggu ini', 'Tabungan bulan ini', 'Pengambilan tabungan', 'Saldo tabungan', 'Pendapatan bersih hari ini'] },
  { key: 'bima', label: 'Bima', role: 'Admin', hint: 'Contoh: siapa saja yang sudah dicukur hari ini', quick: ['Siapa saja yang dicukur hari ini', 'Pendapatan bersih hari ini'] },
  { key: 'sari', label: 'Sari', role: 'Layanan', hint: 'Contoh: daftar harga layanan', quick: ['Daftar harga layanan', 'Pendapatan bersih hari ini'] },
];

const BARBERS = [{ key: 'molan', label: 'Molan' }, { key: 'allfin', label: 'Allfin' }];
const OFF_LS = 'gc_kantor_off_v1';
// Status OFF kapster disimpan per hari (otomatis kembali aktif besok).
const loadOff = (day) => {
  try {
    const v = JSON.parse(localStorage.getItem(OFF_LS) || 'null');
    if (v && v.d === day && Array.isArray(v.keys)) return v.keys.filter((k) => k === 'molan' || k === 'allfin');
  } catch (_) { /* abaikan */ }
  return [];
};
const saveOff = (day, keys) => { try { localStorage.setItem(OFF_LS, JSON.stringify({ d: day, keys })); } catch (_) { /* abaikan */ } };

const Q_LS = 'gc_kantor_q_v1';
const Q_MODES = [['auto', 'Auto'], ['lite', 'Hemat'], ['hd', 'HD']];
const loadQ = () => { try { const v = localStorage.getItem(Q_LS); return Q_MODES.some((m) => m[0] === v) ? v : 'auto'; } catch (_) { return 'auto'; } };

const newToken = () =>
  typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : 't' + Date.now() + Math.random().toString(36).slice(2, 10);
const fnUrl = () => {
  const base = supabase.supabaseUrl || (supabase.rest && supabase.rest.url ? supabase.rest.url.replace('/rest/v1', '') : '');
  return base ? `${base}/functions/v1/kantor-ai` : '';
};
const fnKey = () => supabase.supabaseKey || (supabase.rest && supabase.rest.headers ? supabase.rest.headers.apikey : '') || '';

// Ikon kecil animasi untuk tombol melayang (miniatur kantor isometrik).
export function OfficeIcon({ pulse }) {
  return (
    <svg viewBox="0 0 48 48" width="30" height="30" aria-hidden="true">
      <style>{`
        @keyframes oi-walk{0%{transform:translate(-9px,5px)}45%{transform:translate(3px,-1px)}55%{transform:translate(3px,-1px)}100%{transform:translate(-9px,5px)}}
        @keyframes oi-blink{0%,100%{opacity:1}50%{opacity:.3}}
        .oi-w{animation:oi-walk 5s ease-in-out infinite}.oi-b{animation:oi-blink 1.6s infinite}
        @media (prefers-reduced-motion:reduce){.oi-w,.oi-b{animation:none}}
      `}</style>
      <polygon points="24,44 6,34 24,24 42,34" fill="#e7dfcf" stroke="#1c1917" strokeWidth="1.5" strokeLinejoin="round" />
      <polygon points="6,34 6,16 24,6 24,24" fill="#2c374e" stroke="#1c1917" strokeWidth="1.5" strokeLinejoin="round" />
      <polygon points="24,24 24,6 42,16 42,34" fill="#3a4864" stroke="#1c1917" strokeWidth="1.5" strokeLinejoin="round" />
      <rect x="29" y="14" width="8" height="5" rx="1" fill="#fbbf24" className="oi-b" />
      <rect x="10" y="20" width="5" height="7" rx="1" fill="#bae6fd" />
      <rect x="29" y="28" width="7" height="4" fill="#7f1d1d" />
      <g className="oi-w"><rect x="22" y="27" width="4" height="6" rx="1" fill="#38bdf8" stroke="#1c1917" strokeWidth="1" /><circle cx="24" cy="25.5" r="2.4" fill="#e0ac82" stroke="#1c1917" strokeWidth="1" /></g>
      {pulse && <circle cx="40" cy="8" r="5" fill="#ef4444" stroke="#fff" strokeWidth="1.5" />}
    </svg>
  );
}

export default function KantorAI({ role, pin, me, onSaved, onClose, transactions = [], expenses = [], savings = [], employees = [], canView = false, todayStr, events = [], consume }) {
  const isOwner = role === 'owner';
  const SR = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;

  const canvasRef = useRef(null);
  const officeRef = useRef(null);
  const directorRef = useRef(null);
  const [agent, setAgent] = useState(null);
  const [text, setText] = useState('');
  const [msgs, setMsgs] = useState({});
  const [pendings, setPendings] = useState({});
  const [loadingKey, setLoadingKey] = useState(null);
  const [listening, setListening] = useState(false);
  const [toast, setToast] = useState('');
  const [zoom, setZoom] = useState(1);
  const [feed, setFeed] = useState([]);
  const endRef = useRef(null);
  const toastRef = useRef(null);

  // data terbaru untuk adegan & jawaban (tanpa membuat ulang kantor)
  const dataRef = useRef({});
  const memoRef = useRef({}); // periode diskusi keuangan terakhir
  dataRef.current = { transactions, expenses, savings, employees, today: todayStr, role, me, canView };
  const pickRef = useRef(null);

  const current = AGENTS.find((a) => a.key === agent) || null;
  const list = (agent && msgs[agent]) || [];
  const pending = (agent && pendings[agent]) || null;
  const loading = loadingKey !== null;
  const stats = todayStats(transactions, expenses, todayStr);
  const savTotal = (savings || []).reduce((acc, x) => acc + (Number(x.amount) || 0), 0);
  const savPct = Math.min(100, (savTotal / 10000000) * 100);
  const [quality, setQuality] = useState(loadQ);
  const qualityInit = useRef(quality);
  const cycleQuality = () => {
    const i = Q_MODES.findIndex((m) => m[0] === quality);
    const next = Q_MODES[(i + 1) % Q_MODES.length][0];
    setQuality(next);
    try { localStorage.setItem(Q_LS, next); } catch (_) { /* abaikan */ }
    if (officeRef.current && officeRef.current.setQuality) officeRef.current.setQuality(next);
    showToast(next === 'lite' ? 'Mode Hemat: paling lancar untuk HP biasa.' : next === 'hd' ? 'Mode HD: paling tajam (butuh HP kencang).' : 'Mode Auto: menyesuaikan sendiri.');
  };
  // Status OFF kapster dibagikan lewat Supabase (tabel kapster_off) supaya semua perangkat melihat hal yang sama.
  // localStorage hanya cadangan tampilan awal / saat tabel belum ada atau sedang offline.
  const [offKeys, setOffKeys] = useState(() => loadOff(todayStr));
  const offInit = useRef(offKeys);
  const appliedOff = useRef(new Set(offKeys));
  const applyOff = (next) => {
    const dir = directorRef.current;
    BARBERS.forEach(({ key }) => {
      const want = next.includes(key);
      if (want !== appliedOff.current.has(key)) {
        if (dir) dir.setBarberOff(key, want);
        if (want) appliedOff.current.add(key); else appliedOff.current.delete(key);
      }
    });
    setOffKeys(next);
    saveOff(todayStr, next);
  };
  const toggleOff = async (key) => {
    const mine = (me || '').toLowerCase() === key;
    if (!(isOwner || mine)) { showToast('Hanya Owner atau kapster yang bersangkutan yang bisa mengatur Off.'); return; }
    const goOff = !offKeys.includes(key);
    const next = goOff ? [...offKeys, key] : offKeys.filter((k) => k !== key);
    applyOff(next);   // langsung terlihat di perangkat ini
    try {
      const { error } = await supabase.from('kapster_off').upsert(
        [{ day: todayStr, barber: key, is_off: goOff, updated_by: (me || role || '').toString().slice(0, 40), updated_at: new Date().toISOString() }],
        { onConflict: 'day,barber' }
      );
      if (error) throw error;
    } catch (e) {
      console.error('kapster_off upsert gagal:', e);
      const why = (e && (e.message || e.details || e.hint || e.code)) ? String(e.message || e.details || e.hint || e.code).slice(0, 140) : 'tidak diketahui';
      showToast('Off tersimpan di perangkat ini saja, perangkat lain belum ikut. Penyebab: ' + why);
    }
  };
  // ambil status hari ini + dengarkan perubahan dari perangkat lain
  useEffect(() => {
    let dead = false;
    const refresh = async () => {
      try {
        const { data, error } = await supabase.from('kapster_off').select('barber,is_off').eq('day', todayStr);
        if (error || dead || !Array.isArray(data)) return;
        applyOff(data.filter((r) => r.is_off && (r.barber === 'molan' || r.barber === 'allfin')).map((r) => r.barber));
      } catch (_) { /* tabel belum ada: pakai cadangan lokal */ }
    };
    refresh();
    let ch = null;
    try {
      ch = supabase.channel('public:kapster_off')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'kapster_off' }, (payload) => {
          const row = payload.new && payload.new.day ? payload.new : payload.old;
          if (row && row.day && row.day !== todayStr) return;
          refresh();
        })
        .subscribe();
    } catch (_) { /* abaikan */ }
    const onVis = () => { if (document.visibilityState === 'visible') refresh(); };   // HP baru dibuka kembali: sinkron ulang
    document.addEventListener('visibilitychange', onVis);
    return () => { dead = true; document.removeEventListener('visibilitychange', onVis); if (ch) { try { supabase.removeChannel(ch); } catch (_) { /* abaikan */ } } };
  }, [todayStr]); // eslint-disable-line
  const [schedMode, setSchedMode] = useState('auto');
  const [schedLabel, setSchedLabel] = useState(() => getScheduleStatus('auto').label);
  useEffect(() => {
    setSchedLabel(getScheduleStatus(schedMode).label);
    const id = setInterval(() => setSchedLabel(getScheduleStatus(schedMode).label), 20000);
    return () => clearInterval(id);
  }, [schedMode]);
  const changeSchedMode = (mode) => {
    setSchedMode(mode);
    if (directorRef.current) {
      const st = directorRef.current.setScheduleMode(mode);
      setSchedLabel(st.label);
    }
  };

  // ---- bangun kantor 3D sekali ----
  useEffect(() => {
    const office = createOffice(canvasRef.current);
    officeRef.current = office;
    if (office.setQuality && qualityInit.current !== 'auto') office.setQuality(qualityInit.current);
    const dir = createDirector(office, () => dataRef.current, (t) => setFeed((f) => [t, ...f].slice(0, 3)));
    directorRef.current = dir;
    offInit.current.forEach((k) => dir.setBarberOff(k, true));   // kapster yang sudah di-OFF hari ini langsung tidur
    office.onPick((a) => pickRef.current && pickRef.current(a));
    if (office.onZoom) office.onZoom((z) => setZoom(z));   // cubit/lepas jari ikut memperbarui tombol zoom
    return () => { dir.stop(); office.destroy(); officeRef.current = null; directorRef.current = null; };
  }, []);

  // ---- kejadian nyata dari input aplikasi ----
  useEffect(() => {
    if (!events.length || !directorRef.current) return;
    // Semua kejadian diproses (antrean & batas paralel diatur di sutradara), bukan hanya 4 terakhir,
    // supaya tidak ada input yang dikonsumsi tetapi tidak pernah dianimasikan.
    const batch = events.slice();
    if (consume) consume(batch.map((e) => e.key));
    batch.forEach((ev) => directorRef.current.handleEvent(ev));
  }, [events]); // eslint-disable-line

  // papan laporan mengikuti data terbaru bila tidak sedang ada adegan
  useEffect(() => { if (directorRef.current && !events.length) directorRef.current.syncBoard(false); }, [transactions, expenses, savings]); // eslint-disable-line

  useEffect(() => { if (endRef.current) endRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [msgs, pendings, loadingKey, agent]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { if (agent) setAgent(null); else onClose && onClose(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [agent, onClose]);
  useEffect(() => () => { if (toastRef.current) clearTimeout(toastRef.current); }, []);

  const addMsg = (ag, from, t, ok = true) => setMsgs((m) => ({ ...m, [ag]: [...(m[ag] || []), { from, text: t, ok }] }));
  const setPend = (ag, v) => setPendings((p) => ({ ...p, [ag]: v }));
  const showToast = (t) => {
    setToast(t);
    if (toastRef.current) clearTimeout(toastRef.current);
    toastRef.current = setTimeout(() => setToast(''), 2800);
  };

  const call = async (payload) => {
    const url = fnUrl();
    if (!url) throw new Error('config');
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: fnKey() }, body: JSON.stringify(payload) });
    return await res.json();
  };

  const pick = (a) => {
    const key = a.key || a;
    if (key === 'molan' || key === 'allfin') {
      const d = dataRef.current;
      const allowed = isOwner || d.canView || (d.me || '').toLowerCase() === key;
      const actor = officeRef.current && officeRef.current.A[key];
      if (actor) {
        if (allowed) {
          const n = d.transactions.filter((t) => (t.employee || '').toLowerCase() === key && String(t.date).slice(0, 10) === d.today).length;
          actor.say(n ? `Hari ini ${n} kepala, semangat! ✂️` : 'Belum ada kepala hari ini, ayo!', 2.4);
        } else actor.say('Halo! Siap melayani ✂️', 2);
      }
      return;
    }
    const ag = AGENTS.find((x) => x.key === key);
    if (!ag) return;
    if (!(isOwner || key === 'rina')) { showToast(`${ag.label} khusus Owner. Masuk sebagai Owner untuk membuka.`); return; }
    setAgent(key);
    if (directorRef.current) directorRef.current.summonToDesk(key);
  };
  pickRef.current = pick;

  const send = async (override) => {
    const t = (typeof override === 'string' ? override : text).trim();
    if (!t || loading || !agent) return;
    const ag = agent;
    addMsg(ag, 'user', t);
    setText('');
    setPend(ag, null);
    setLoadingKey(ag);
    const dir = directorRef.current;
    let checkedRes;
    // Jawaban tidak boleh menunggu animasi lebih dari 12 detik (mis. Rina sedang sibuk atau adegan macet).
    const checked = Promise.race([
      new Promise((r) => { checkedRes = r; }),
      new Promise((r) => setTimeout(r, 12000)),
    ]);
    if (dir) dir.ask(ag, () => checkedRes()); else checkedRes();
    try {
      const d = dataRef.current;
      const ctx = { transactions: d.transactions, expenses: d.expenses, savings: d.savings, employees: d.employees, today: d.today, role: d.role, me: d.me, canView: d.canView };
      const local = periodeAnswer(ag, t, ctx, memoRef.current) || diskusiKeuangan(ag, t, ctx, memoRef.current) || localAnswer(ag, t, ctx);
      if (local) {
        await checked;
        addMsg(ag, 'ai', local.text, local.ok !== false);
      } else {
        const [res] = await Promise.all([
          call({ agent: ag, pin: ag === 'rina' ? undefined : pin, me, text: t }).catch(() => null),
          checked,
        ]);
        if (!res) addMsg(ag, 'ai', 'Tidak bisa terhubung. Cek internet lalu coba lagi.', false);
        else {
          addMsg(ag, 'ai', res.reply || 'Maaf, tidak ada jawaban.', res.ok !== false);
          if (res.pending && res.pending.length) setPend(ag, { actions: res.pending, labels: res.labels || [], token: newToken() });
        }
      }
    } finally {
      setLoadingKey(null);
    }
  };

  const confirm = async () => {
    if (!pending || loading || !agent) return;
    const ag = agent, p = pending;
    setLoadingKey(ag);
    try {
      const d = await call({ agent: ag, pin: ag === 'rina' ? undefined : pin, me, confirm: true, pending: p.actions, token: p.token });
      addMsg(ag, 'ai', d.reply || 'Selesai.', d.ok !== false);
      if (d.wrote && onSaved) onSaved();
      if (d.ok !== false) setPend(ag, null);
    } catch (e) {
      addMsg(ag, 'ai', 'Tidak bisa terhubung. Tekan Konfirmasi lagi setelah internet kembali.', false);
    } finally {
      setLoadingKey(null);
    }
  };
  const cancel = () => { if (!agent) return; setPend(agent, null); addMsg(agent, 'ai', 'Dibatalkan. Tidak ada yang disimpan.'); };

  const startMic = () => {
    if (!SR || listening) return;
    const r = new SR();
    r.lang = 'id-ID'; r.interimResults = false;
    r.onresult = (e) => setText(e.results[0][0].transcript);
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    setListening(true);
    try { r.start(); } catch (e) { setListening(false); }
  };

  const cycleZoom = (dir) => {
    const steps = [1, 1.7, 2.5];
    let cur = 0; steps.forEach((v, n) => { if (Math.abs(v - zoom) < Math.abs(steps[cur] - zoom)) cur = n; });   // langkah terdekat (zoom bisa hasil cubit)
    const i = Math.max(0, Math.min(steps.length - 1, cur + dir));
    setZoom(steps[i]);
    if (officeRef.current) officeRef.current.setZoom(steps[i]);
  };

  return (
    <div className="fixed inset-0 z-[80] bg-[#0b0d12] flex flex-col" role="dialog" aria-label="Kantor AI">
      <div className="shrink-0 flex items-center justify-between px-3 py-2 border-b border-line bg-card">
        <div className="min-w-0">
          <p className="text-sm font-black text-white flex items-center gap-2">
            Kantor GC Barber
            <span className="inline-flex items-center gap-1 text-[9px] font-bold text-emerald-400"><span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />LIVE</span>
          </p>
          <p className="text-[10px] text-neutral-400 truncate">
            {isOwner ? 'Ketuk Rina, Pak Budi, Bima, atau Sari untuk bertanya.' : 'Ketuk Rina untuk bertanya. Input di aplikasi langsung dikerjakan Molan & Allfin.'}
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button onClick={cycleQuality} aria-label="Kualitas grafik" className="h-8 px-2 rounded-lg bg-inner border border-neutral-700 text-[10px] font-bold text-neutral-300">{(Q_MODES.find((m) => m[0] === quality) || Q_MODES[0])[1]}</button>
          <button onClick={() => cycleZoom(-1)} disabled={zoom <= 1} aria-label="Perkecil" className="w-8 h-8 rounded-lg bg-inner border border-neutral-700 text-neutral-300 flex items-center justify-center disabled:opacity-40"><ZoomOut size={16} /></button>
          <button onClick={() => cycleZoom(1)} disabled={zoom >= 2.5} aria-label="Perbesar" className="w-8 h-8 rounded-lg bg-inner border border-neutral-700 text-neutral-300 flex items-center justify-center disabled:opacity-40"><ZoomIn size={16} /></button>
          <button onClick={onClose} aria-label="Tutup kantor" className="w-8 h-8 rounded-lg bg-inner border border-neutral-700 text-neutral-300 flex items-center justify-center"><X size={18} /></button>
        </div>
      </div>

      <div className="relative flex-1 min-h-[200px]" style={{ background: 'radial-gradient(ellipse at 50% 35%, #1b2234 0%, #0b0d12 75%)' }}>
        <canvas ref={canvasRef} className="absolute inset-0 w-full h-full touch-none" style={{ touchAction: 'none' }} aria-label="Kantor 3D GC Barber" />
        <div className="absolute left-2 top-2 right-2 flex flex-wrap gap-1.5 text-[10px] font-bold pointer-events-none">
          <span className="px-2 py-1 rounded-lg bg-black/70 text-emerald-300 border border-emerald-500/30">Masuk {rp(stats.income)}</span>
          <span className="px-2 py-1 rounded-lg bg-black/70 text-rose-300 border border-rose-500/30">Keluar {rp(stats.expense)}</span>
          <span className="px-2 py-1 rounded-lg bg-black/70 text-amber-300 border border-amber-500/30">{stats.heads} kepala</span>
          <span className="px-2 py-1 rounded-lg bg-black/70 text-cyan-300 border border-cyan-500/30">Nabung {rp(savTotal)} / 10jt ({savPct.toFixed(1)}%)</span>
          <span className="px-2 py-1 rounded-lg bg-black/70 text-violet-200 border border-violet-500/30">{schedLabel}</span>
        </div>
        {feed.length > 0 && (
          <div className="absolute left-2 right-2 bottom-2 space-y-1 pointer-events-none">
            {feed.map((f, i) => (
              <p key={f + i} className="text-[10px] text-neutral-200 bg-black/65 rounded-md px-2 py-1 truncate" style={{ opacity: 1 - i * 0.3 }}>{f}</p>
            ))}
          </div>
        )}
        {toast && (
          <div className="absolute left-1/2 -translate-x-1/2 top-10 max-w-[90%] px-3 py-2 rounded-xl bg-neutral-900 border border-amber-500/40 text-[11px] text-amber-300 text-center">{toast}</div>
        )}
      </div>

      <div className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 bg-[#0f1117] border-t border-line overflow-x-auto">
        <span className="shrink-0 text-[10px] font-bold text-neutral-400 mr-1">Kapster:</span>
        {BARBERS.map((b) => {
          const off = offKeys.includes(b.key);
          const can = isOwner || (me || '').toLowerCase() === b.key;
          return (
            <button
              key={b.key}
              onClick={() => toggleOff(b.key)}
              aria-pressed={off}
              aria-label={`${b.label} ${off ? 'Off, ketuk untuk masuk' : 'Aktif, ketuk untuk Off'}`}
              className={`shrink-0 px-2.5 py-1 rounded-full text-[10px] font-bold border transition ${off ? 'bg-indigo-500 text-white border-indigo-300' : 'bg-inner text-emerald-300 border-emerald-700'} ${can ? '' : 'opacity-50'}`}
            >
              {off ? `😴 ${b.label} OFF` : `✂️ ${b.label} Aktif`}
            </button>
          );
        })}
      </div>

      <div className="shrink-0 flex items-center gap-1 px-3 py-1.5 bg-[#0f1117] border-t border-line overflow-x-auto">
        <span className="shrink-0 text-[10px] font-bold text-neutral-400 mr-1">Jadwal 3D:</span>
        {[
          ['auto', '🕒 Auto WIB'],
          ['work', '✂️ Kerja'],
          ['pray', '🕌 Sholat'],
          ['jumatan', '🕌 Jumatan'],
          ['game', '🎮 Main Game'],
          ['sleep', '🌙 Tidur'],
        ].map(([k, lbl]) => (
          <button
            key={k}
            onClick={() => changeSchedMode(k)}
            className={`shrink-0 px-2.5 py-1 rounded-full text-[10px] font-bold border transition ${schedMode === k ? 'bg-amber-500 text-black border-amber-400' : 'bg-inner text-neutral-300 border-neutral-800 hover:border-neutral-600'}`}
          >
            {lbl}
          </button>
        ))}
      </div>

      <div className="shrink-0 flex gap-1.5 px-3 py-2 bg-card border-t border-line overflow-x-auto">
        {AGENTS.map((a) => {
          const locked = !(isOwner || a.key === 'rina');
          return (
            <button key={a.key} onClick={() => pick(a)}
              className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-bold border flex items-center gap-1 ${agent === a.key ? 'bg-sky-500 text-black border-sky-400' : locked ? 'bg-inner text-neutral-500 border-neutral-800' : 'bg-inner text-neutral-200 border-neutral-700'}`}>
              {locked && <Lock size={10} />}{a.label}<span className="font-medium opacity-70">· {a.role}</span>
            </button>
          );
        })}
      </div>

      {current && (
        <div className="shrink-0 max-h-[46vh] bg-card border-t border-line p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <p className="text-sm font-black text-white">{current.label} <span className="text-[10px] font-semibold text-neutral-400">({current.role})</span></p>
            <button onClick={() => setAgent(null)} className="text-neutral-400" aria-label="Tutup chat"><X size={18} /></button>
          </div>
          <div className="flex-1 min-h-[5rem] max-h-[28vh] overflow-y-auto space-y-2 pr-1">
            {list.length === 0 && (
              <div className="space-y-2">
                <p className="text-[11px] text-neutral-500">{current.hint}</p>
                <div className="flex flex-wrap gap-1.5">
                  {current.quick.map((q) => (
                    <button key={q} onClick={() => send(q)} disabled={loading} className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-inner border border-neutral-700 text-sky-300 disabled:opacity-50">{q}</button>
                  ))}
                </div>
              </div>
            )}
            {list.map((m, i) => (
              <div key={i} className={`flex ${m.from === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[92%] px-3 py-2 rounded-2xl text-xs whitespace-pre-wrap break-words ${m.from === 'user' ? 'bg-sky-500 text-black' : m.ok === false ? 'bg-red-950 text-red-200 border border-red-900' : 'bg-inner text-neutral-200 border border-neutral-800'}`}>{m.from === 'user' ? m.text : <Jawaban text={m.text} />}</div>
              </div>
            ))}
            {loadingKey === agent && <p className="text-[11px] text-neutral-500">{current.label} sedang mengecek…</p>}
            <div ref={endRef} />
          </div>

          {pending && (
            <div className="bg-inner border border-amber-500/40 rounded-xl p-2 space-y-2">
              <p className="text-[11px] font-bold text-amber-400">Cek dulu sebelum disimpan:</p>
              <ul className="text-[11px] text-neutral-200 list-disc pl-4 space-y-0.5">{pending.labels.map((l, i) => <li key={i}>{l}</li>)}</ul>
              <div className="flex gap-2">
                <button onClick={confirm} disabled={loading} className="flex-1 py-2 rounded-xl bg-emerald-500 text-black text-xs font-bold disabled:opacity-60">Konfirmasi</button>
                <button onClick={cancel} disabled={loading} className="flex-1 py-2 rounded-xl bg-neutral-700 text-white text-xs font-bold disabled:opacity-60">Batal</button>
              </div>
            </div>
          )}

          <div className="flex items-center gap-1.5">
            {SR && (
              <button onClick={startMic} aria-label="Bicara" className={`w-9 h-9 shrink-0 rounded-xl flex items-center justify-center ${listening ? 'bg-red-500 text-white' : 'bg-inner border border-neutral-700 text-neutral-300'}`}><Mic size={16} /></button>
            )}
            <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') send(); }} maxLength={300}
              placeholder="Ketik atau bicara..." className="flex-1 min-w-0 bg-inner border border-neutral-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-sky-500" />
            <button onClick={() => send()} disabled={loading || !text.trim()} aria-label="Kirim" className="w-9 h-9 shrink-0 rounded-xl bg-sky-500 text-black flex items-center justify-center disabled:opacity-50"><Send size={16} /></button>
          </div>
        </div>
      )}
    </div>
  );
}
