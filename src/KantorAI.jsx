import React, { useState, useRef, useEffect } from 'react';
import { Mic, Send, X } from 'lucide-react';
import { supabase } from './supabaseClient';

// Layar kantor AI GC Barber (2D dari atas).
// - Kapster: hanya Rina yang bisa diketuk. Tiga lainnya terkunci.
// - Owner: semua agen terbuka (memakai PIN owner yang sudah terverifikasi).
// Chat memakai Edge Function kantor-ai yang sama dengan AiChat, lengkap dengan tahap Konfirmasi.

const AGENTS = [
  { key: 'rina', label: 'Rina', role: 'Kasir', desc: 'Catat transaksi', hint: 'Contoh: fastcut molan 25 ribu qris',
    cx: 95, top: 90, shirt: '#38bdf8', hair: '#1f1410', skin: '#e0ac82', style: 'long', dur: 5.2, delay: 0 },
  { key: 'budi', label: 'Pak Budi', role: 'Akuntan', desc: 'Pengeluaran & laporan', hint: 'Contoh: beli pomade 50 ribu / rekap hari ini',
    cx: 265, top: 90, shirt: '#818cf8', hair: '#a3a3a3', skin: '#c68e63', style: 'short', dur: 6.4, delay: -1.5 },
  { key: 'bima', label: 'Bima', role: 'Admin', desc: 'Cek riwayat', hint: 'Contoh: siapa saja yang sudah dicukur hari ini',
    cx: 95, top: 270, shirt: '#34d399', hair: '#111111', skin: '#d9a074', style: 'short', dur: 4.8, delay: -2.8 },
  { key: 'sari', label: 'Sari', role: 'Manajer layanan', desc: 'Layanan & harga', hint: 'Contoh: daftar harga layanan',
    cx: 265, top: 270, shirt: '#f59e0b', hair: '#3b2418', skin: '#e8b894', style: 'bun', dur: 5.8, delay: -0.8 },
];

const newToken = () =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : 't' + Date.now() + Math.random().toString(36).slice(2, 10);

const fnUrl = () => {
  const base = supabase.supabaseUrl || (supabase.rest && supabase.rest.url ? supabase.rest.url.replace('/rest/v1', '') : '');
  return base ? `${base}/functions/v1/kantor-ai` : '';
};
const fnKey = () => supabase.supabaseKey || (supabase.rest && supabase.rest.headers ? supabase.rest.headers.apikey : '') || '';

const CSS = `
.ko-box{transform-box:fill-box;transform-origin:center}
@keyframes ko-breathe{0%,100%{transform:scale(1)}50%{transform:scale(1.04)}}
@keyframes ko-sway{0%,100%{transform:rotate(-6deg)}50%{transform:rotate(6deg)}}
@keyframes ko-nod{0%,100%{transform:translateY(0)}50%{transform:translateY(1.4px)}}
@keyframes ko-tap{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}
@keyframes ko-steam{0%{opacity:0;transform:translateY(0)}30%{opacity:.7}100%{opacity:0;transform:translateY(-11px)}}
@keyframes ko-dot{0%,80%,100%{opacity:.25}40%{opacity:1}}
@keyframes ko-glow{0%,100%{opacity:.25}50%{opacity:.5}}
.ko-locked{filter:grayscale(1) brightness(.65)}
@media (prefers-reduced-motion:reduce){.ko-anim{animation:none!important}}
.ko-hit:focus-visible rect.ko-ring{stroke:#38bdf8;stroke-width:2;fill:#38bdf8;fill-opacity:.08}
`;

function Person({ a, thinking }) {
  const hands = thinking
    ? { l: [-8, -38], r: [8, -38] }
    : { l: [-14, -4], r: [14, -4] };
  return (
    <g transform={`translate(${a.cx} ${a.top + 80})`}>
      {/* kursi */}
      <circle cx="0" cy="14" r="25" fill="#1a1a1a" stroke="#2c2c2c" strokeWidth="1.5" />
      <g className="ko-box ko-anim" style={{ animation: `ko-breathe ${a.dur}s ease-in-out ${a.delay}s infinite` }}>
        {/* lengan */}
        <line x1="-17" y1="11" x2={hands.l[0]} y2={hands.l[1]} stroke={a.shirt} strokeWidth="7" strokeLinecap="round" />
        <line x1="17" y1="11" x2={hands.r[0]} y2={hands.r[1]} stroke={a.shirt} strokeWidth="7" strokeLinecap="round" />
        {/* bahu */}
        <ellipse cx="0" cy="14" rx="21" ry="11" fill={a.shirt} />
        {a.style === 'long' && <ellipse cx="0" cy="9" rx="13" ry="15" fill={a.hair} />}
      </g>
      {/* tangan */}
      {[hands.l, hands.r].map((h, i) => (
        <g key={i} className="ko-box ko-anim"
          style={thinking ? { animation: `ko-tap .36s ease-in-out ${i * 0.18}s infinite` } : undefined}>
          <circle cx={h[0]} cy={h[1]} r="3.6" fill={a.skin} />
        </g>
      ))}
      {/* kepala */}
      <g className="ko-box ko-anim"
        style={{ animation: thinking ? `ko-nod .9s ease-in-out infinite` : `ko-sway ${a.dur}s ease-in-out ${a.delay}s infinite` }}>
        <circle cx="-10.5" cy="0" r="2.6" fill={a.skin} />
        <circle cx="10.5" cy="0" r="2.6" fill={a.skin} />
        <circle cx="0" cy="0" r="11" fill={a.skin} />
        <circle cx="0" cy="-0.5" r="10.6" fill={a.hair} />
        {a.style === 'bun' && <circle cx="0" cy="9" r="5.2" fill={a.hair} />}
        <path d="M-5 -6 Q0 -9 5 -6" stroke="#ffffff" strokeOpacity=".18" strokeWidth="1.5" fill="none" strokeLinecap="round" />
      </g>
    </g>
  );
}

function Desk({ a, thinking }) {
  const { cx, top } = a;
  return (
    <g>
      <rect x={cx - 60} y={top} width="120" height="58" rx="6" fill="#2a2118" stroke="#3d3025" strokeWidth="1.5" />
      {/* cahaya layar */}
      <polygon points={`${cx - 20},${top + 19} ${cx + 20},${top + 19} ${cx + 32},${top + 50} ${cx - 32},${top + 50}`}
        fill="#38bdf8" opacity={thinking ? 0.35 : 0.08}
        className="ko-anim" style={thinking ? { animation: 'ko-glow 1.2s ease-in-out infinite' } : undefined} />
      {/* monitor */}
      <rect x={cx - 24} y={top + 9} width="48" height="10" rx="2" fill="#0b0b0b" stroke="#3a3a3a" />
      <rect x={cx - 21} y={top + 11} width="42" height="4" rx="1" fill={thinking ? '#38bdf8' : '#1d2f3a'} />
      {/* keyboard */}
      <rect x={cx - 19} y={top + 34} width="38" height="10" rx="2" fill="#161616" stroke="#333" />
      {/* kertas */}
      <rect x={cx - 54} y={top + 28} width="16" height="21" rx="1" fill="#d4d4d4" opacity=".85" transform={`rotate(-8 ${cx - 46} ${top + 38})`} />
      {/* kopi */}
      <circle cx={cx + 44} cy={top + 34} r="5.5" fill="#e5e5e5" />
      <circle cx={cx + 44} cy={top + 34} r="3.8" fill="#5a3a22" />
      {[0, 1].map((i) => (
        <circle key={i} cx={cx + 43 + i * 2.5} cy={top + 28} r="1.6" fill="#ffffff"
          className="ko-anim" style={{ animation: `ko-steam 2.6s ease-out ${i * 1.3}s infinite` }} />
      ))}
    </g>
  );
}

function Tag({ a, locked }) {
  const { cx, top } = a;
  const y = top + 124;
  return (
    <g>
      <rect x={cx - 46} y={y} width="92" height="26" rx="13" fill="#141414" stroke="#2d2d2d" />
      <text x={cx} y={y + 11.5} textAnchor="middle" fontSize="10.5" fontWeight="800" fill={locked ? '#737373' : '#fafafa'}>{a.label}</text>
      <text x={cx} y={y + 21} textAnchor="middle" fontSize="7.5" fill={locked ? '#525252' : a.shirt}>{a.role}</text>
      {locked && (
        <g transform={`translate(${cx - 40} ${y + 7})`}>
          <rect x="0" y="5" width="9" height="7" rx="1.5" fill="#a3a3a3" />
          <path d="M2 5 V3.2 a2.5 2.5 0 0 1 5 0 V5" fill="none" stroke="#a3a3a3" strokeWidth="1.4" />
        </g>
      )}
    </g>
  );
}

function ThinkBubble({ a }) {
  const x = a.cx + 28, y = a.top + 56;
  return (
    <g>
      <rect x={x} y={y} width="34" height="16" rx="8" fill="#fafafa" />
      <path d={`M${x + 3} ${y + 13} l-5 6 l9 -3 z`} fill="#fafafa" />
      {[0, 1, 2].map((i) => (
        <circle key={i} cx={x + 10 + i * 7} cy={y + 8} r="2" fill="#171717"
          className="ko-anim" style={{ animation: `ko-dot 1.1s ease-in-out ${i * 0.18}s infinite` }} />
      ))}
    </g>
  );
}

function Scene({ activeKey, loadingKey, isOwner, onPick }) {
  return (
    <svg viewBox="0 0 360 424" className="w-full h-full" preserveAspectRatio="xMidYMid meet" role="group" aria-label="Kantor AI GC Barber">
      <defs>
        <pattern id="ko-tiles" width="30" height="30" patternUnits="userSpaceOnUse">
          <rect width="30" height="30" fill="#101010" />
          <path d="M30 0H0V30" fill="none" stroke="#1a1a1a" strokeWidth="1" />
        </pattern>
      </defs>
      <rect width="360" height="424" fill="url(#ko-tiles)" />
      {/* dinding */}
      <rect width="360" height="44" fill="#181818" />
      <rect y="44" width="360" height="3" fill="#262626" />
      <text x="18" y="29" fontSize="15" fontWeight="900" fill="#f59e0b" letterSpacing="1">GC BARBER</text>
      <g transform="translate(300 8)">
        <rect width="14" height="28" rx="7" fill="#fafafa" />
        {[4, 11, 18].map((y) => <path key={y} d={`M0 ${y} L14 ${y + 6}`} stroke="#ef4444" strokeWidth="3" />)}
        <rect width="14" height="28" rx="7" fill="none" stroke="#404040" />
      </g>
      {/* karpet lorong + tanaman */}
      <rect x="164" y="60" width="32" height="352" rx="6" fill="#171717" />
      <g transform="translate(180 218)">
        <circle r="13" fill="#3b2a1a" />
        {[0, 72, 144, 216, 288].map((d) => (
          <ellipse key={d} cx="0" cy="-8" rx="4" ry="9" fill="#166534" transform={`rotate(${d})`} />
        ))}
      </g>

      {AGENTS.map((a) => {
        const locked = !(isOwner || a.key === 'rina');
        const thinking = loadingKey === a.key;
        const active = activeKey === a.key;
        return (
          <g key={a.key} className="ko-hit" role="button" tabIndex={0} style={{ cursor: 'pointer', outline: 'none' }}
            aria-label={locked ? `${a.label}, terkunci, khusus Owner` : `Chat dengan ${a.label}, ${a.role}`}
            onClick={() => onPick(a)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(a); } }}>
            <rect className="ko-ring" x={a.cx - 68} y={a.top - 6} width="136" height="158" rx="14"
              fill={active ? '#38bdf8' : 'transparent'} fillOpacity={active ? 0.07 : 0}
              stroke={active ? '#38bdf8' : 'transparent'} strokeWidth="1.5" />
            <g className={locked ? 'ko-locked' : ''}>
              <Desk a={a} thinking={thinking} />
              <Person a={a} thinking={thinking} />
            </g>
            <Tag a={a} locked={locked} />
            {thinking && <ThinkBubble a={a} />}
          </g>
        );
      })}
    </svg>
  );
}

export default function KantorAI({ role, pin, me, onSaved, onClose }) {
  const isOwner = role === 'owner';
  const SR = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;

  const [agent, setAgent] = useState(null);
  const [text, setText] = useState('');
  const [msgs, setMsgs] = useState({});        // { [agentKey]: [{from, text, ok}] }
  const [pendings, setPendings] = useState({}); // { [agentKey]: { actions, labels, token } }
  const [loadingKey, setLoadingKey] = useState(null);
  const [listening, setListening] = useState(false);
  const [toast, setToast] = useState('');
  const endRef = useRef(null);
  const toastRef = useRef(null);

  const current = AGENTS.find((a) => a.key === agent) || null;
  const list = (agent && msgs[agent]) || [];
  const pending = (agent && pendings[agent]) || null;
  const loading = loadingKey !== null;

  useEffect(() => {
    if (endRef.current) endRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [msgs, pendings, loadingKey, agent]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { if (agent) setAgent(null); else onClose && onClose(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [agent, onClose]);

  useEffect(() => () => { if (toastRef.current) clearTimeout(toastRef.current); }, []);

  const addMsg = (ag, from, t, ok = true) =>
    setMsgs((m) => ({ ...m, [ag]: [...(m[ag] || []), { from, text: t, ok }] }));
  const setPend = (ag, v) => setPendings((p) => ({ ...p, [ag]: v }));

  const call = async (payload) => {
    const url = fnUrl();
    if (!url) throw new Error('config');
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: fnKey() },
      body: JSON.stringify(payload),
    });
    return await res.json();
  };

  const pick = (a) => {
    if (!(isOwner || a.key === 'rina')) {
      setToast(`${a.label} khusus Owner. Masuk sebagai Owner untuk membuka.`);
      if (toastRef.current) clearTimeout(toastRef.current);
      toastRef.current = setTimeout(() => setToast(''), 2600);
      return;
    }
    setAgent(a.key);
  };

  const send = async () => {
    const t = text.trim();
    if (!t || loading || !agent) return;
    const ag = agent;
    addMsg(ag, 'user', t);
    setText('');
    setPend(ag, null);
    setLoadingKey(ag);
    try {
      const d = await call({ agent: ag, pin: ag === 'rina' ? undefined : pin, me, text: t });
      addMsg(ag, 'ai', d.reply || 'Maaf, tidak ada jawaban.', d.ok !== false);
      if (d.pending && d.pending.length) {
        setPend(ag, { actions: d.pending, labels: d.labels || [], token: newToken() });
      }
    } catch (e) {
      addMsg(ag, 'ai', 'Tidak bisa terhubung. Cek internet lalu coba lagi.', false);
    } finally {
      setLoadingKey(null);
    }
  };

  const confirm = async () => {
    if (!pending || loading || !agent) return;
    const ag = agent;
    const p = pending;
    setLoadingKey(ag);
    try {
      const d = await call({
        agent: ag,
        pin: ag === 'rina' ? undefined : pin,
        me,
        confirm: true,
        pending: p.actions,
        token: p.token,
      });
      addMsg(ag, 'ai', d.reply || 'Selesai.', d.ok !== false);
      if (d.wrote && onSaved) onSaved();
      if (d.ok !== false) setPend(ag, null);
    } catch (e) {
      // pending dipertahankan; menekan Konfirmasi lagi aman (tidak membuat data ganda)
      addMsg(ag, 'ai', 'Tidak bisa terhubung. Tekan Konfirmasi lagi setelah internet kembali.', false);
    } finally {
      setLoadingKey(null);
    }
  };

  const cancel = () => {
    if (!agent) return;
    setPend(agent, null);
    addMsg(agent, 'ai', 'Dibatalkan. Tidak ada yang disimpan.');
  };

  const startMic = () => {
    if (!SR || listening) return;
    const r = new SR();
    r.lang = 'id-ID';
    r.interimResults = false;
    r.onresult = (e) => setText(e.results[0][0].transcript);
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    setListening(true);
    try { r.start(); } catch (e) { setListening(false); }
  };

  return (
    <div className="fixed inset-0 z-[80] bg-black flex flex-col" role="dialog" aria-label="Kantor AI">
      <style>{CSS}</style>

      <div className="shrink-0 flex items-center justify-between px-4 py-3 border-b border-[#262626] bg-[#141414]">
        <div>
          <p className="text-sm font-black text-white">Kantor AI</p>
          <p className="text-[11px] text-neutral-400">
            {isOwner ? 'Ketuk karyawan untuk mulai chat.' : 'Kapster hanya bisa chat dengan Rina.'}
          </p>
        </div>
        <button onClick={onClose} aria-label="Tutup kantor" className="w-9 h-9 rounded-xl bg-black border border-neutral-700 text-neutral-300 flex items-center justify-center">
          <X size={18} />
        </button>
      </div>

      <div className="relative flex-1 min-h-0">
        <Scene activeKey={agent} loadingKey={loadingKey} isOwner={isOwner} onPick={pick} />
        {toast && (
          <div className="absolute left-1/2 -translate-x-1/2 bottom-3 max-w-[90%] px-3 py-2 rounded-xl bg-neutral-900 border border-amber-500/40 text-[11px] text-amber-300 text-center">
            {toast}
          </div>
        )}
      </div>

      {current && (
        <div className="shrink-0 max-h-[52vh] bg-[#141414] border-t border-[#262626] p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <p className="text-sm font-black text-white">
              {current.label} <span className="text-[10px] font-semibold text-neutral-400">({current.desc})</span>
            </p>
            <button onClick={() => setAgent(null)} className="text-neutral-400" aria-label="Tutup chat"><X size={18} /></button>
          </div>

          <div className="flex-1 min-h-[6rem] max-h-[28vh] overflow-y-auto space-y-2 pr-1">
            {list.length === 0 && <p className="text-[11px] text-neutral-500">{current.hint}</p>}
            {list.map((m, i) => (
              <div key={i} className={`flex ${m.from === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[85%] px-3 py-2 rounded-2xl text-xs ${
                    m.from === 'user'
                      ? 'bg-sky-500 text-black'
                      : m.ok === false
                      ? 'bg-red-950 text-red-200 border border-red-900'
                      : 'bg-black text-neutral-200 border border-neutral-800'
                  }`}
                >
                  {m.text}
                </div>
              </div>
            ))}
            {loadingKey === agent && <p className="text-[11px] text-neutral-500">{current.label} sedang mengetik...</p>}
            <div ref={endRef} />
          </div>

          {pending && (
            <div className="bg-black border border-amber-500/40 rounded-xl p-2 space-y-2">
              <p className="text-[11px] font-bold text-amber-400">Cek dulu sebelum disimpan:</p>
              <ul className="text-[11px] text-neutral-200 list-disc pl-4 space-y-0.5">
                {pending.labels.map((l, i) => <li key={i}>{l}</li>)}
              </ul>
              <div className="flex gap-2">
                <button onClick={confirm} disabled={loading}
                  className="flex-1 py-2 rounded-xl bg-emerald-500 text-black text-xs font-bold disabled:opacity-60">Konfirmasi</button>
                <button onClick={cancel} disabled={loading}
                  className="flex-1 py-2 rounded-xl bg-neutral-700 text-white text-xs font-bold disabled:opacity-60">Batal</button>
              </div>
            </div>
          )}

          <div className="flex items-center gap-1.5">
            {SR && (
              <button onClick={startMic} aria-label="Bicara"
                className={`w-9 h-9 shrink-0 rounded-xl flex items-center justify-center ${listening ? 'bg-red-500 text-white' : 'bg-black border border-neutral-700 text-neutral-300'}`}>
                <Mic size={16} />
              </button>
            )}
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') send(); }}
              maxLength={300}
              placeholder="Ketik atau bicara..."
              className="flex-1 min-w-0 bg-black border border-neutral-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-sky-500"
            />
            <button onClick={send} disabled={loading || !text.trim()} aria-label="Kirim"
              className="w-9 h-9 shrink-0 rounded-xl bg-sky-500 text-black flex items-center justify-center disabled:opacity-50">
              <Send size={16} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
