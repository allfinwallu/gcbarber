import React, { useState, useRef, useEffect } from 'react';
import { Bot, Mic, Send, X } from 'lucide-react';
import { supabase } from './supabaseClient';

// Chat AI GC Barber.
// - Kapster: hanya Rina (kasir), tanpa PIN.
// - Owner: Rina, Pak Budi, Bima, Sari (memakai PIN owner yang sudah terverifikasi).
// Semua pencatatan lewat tahap KONFIRMASI dulu sebelum disimpan.

const AGENTS_UI = [
  { key: 'rina', label: 'Rina', desc: 'Catat transaksi', hint: 'Contoh: fastcut molan 25 ribu qris' },
  { key: 'budi', label: 'Pak Budi', desc: 'Pengeluaran & laporan', hint: 'Contoh: beli pomade 50 ribu / rekap hari ini' },
  { key: 'bima', label: 'Bima', desc: 'Cek riwayat', hint: 'Contoh: siapa saja yang sudah dicukur hari ini' },
  { key: 'sari', label: 'Sari', desc: 'Layanan & harga', hint: 'Contoh: daftar harga layanan' },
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

export default function AiChat({ role, pin, me, onSaved }) {
  const isOwner = role === 'owner';
  const agents = isOwner ? AGENTS_UI : AGENTS_UI.slice(0, 1);

  const [open, setOpen] = useState(false);
  const [agent, setAgent] = useState('rina');
  const [text, setText] = useState('');
  const [msgs, setMsgs] = useState([]);
  const [pending, setPending] = useState(null); // { actions, labels, token }
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const endRef = useRef(null);

  const SR = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
  const current = AGENTS_UI.find((a) => a.key === agent) || AGENTS_UI[0];

  useEffect(() => {
    if (endRef.current) endRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [msgs, pending, loading, open]);

  const addMsg = (from, t, ok = true) => setMsgs((m) => [...m, { from, text: t, ok }]);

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

  const send = async () => {
    const t = text.trim();
    if (!t || loading) return;
    addMsg('user', t);
    setText('');
    setPending(null);
    setLoading(true);
    try {
      const d = await call({ agent, pin: agent === 'rina' ? undefined : pin, me, text: t });
      addMsg('ai', d.reply || 'Maaf, tidak ada jawaban.', d.ok !== false);
      if (d.pending && d.pending.length) {
        setPending({ actions: d.pending, labels: d.labels || [], token: newToken() });
      }
    } catch (e) {
      addMsg('ai', 'Tidak bisa terhubung. Cek internet lalu coba lagi.', false);
    } finally {
      setLoading(false);
    }
  };

  const confirm = async () => {
    if (!pending || loading) return;
    setLoading(true);
    try {
      const d = await call({
        agent,
        pin: agent === 'rina' ? undefined : pin,
        me,
        confirm: true,
        pending: pending.actions,
        token: pending.token,
      });
      addMsg('ai', d.reply || 'Selesai.', d.ok !== false);
      if (d.wrote && onSaved) onSaved();
      if (d.ok !== false) setPending(null);
    } catch (e) {
      // pending dipertahankan; menekan Konfirmasi lagi aman (tidak membuat data ganda)
      addMsg('ai', 'Tidak bisa terhubung. Tekan Konfirmasi lagi setelah internet kembali.', false);
    } finally {
      setLoading(false);
    }
  };

  const cancel = () => {
    setPending(null);
    addMsg('ai', 'Dibatalkan. Tidak ada yang disimpan.');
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

  const pickAgent = (k) => {
    setAgent(k);
    setPending(null);
  };

  return (
    <>
      <button
        onClick={() => setOpen((v) => !v)}
        aria-label="Asisten AI"
        className="fixed left-4 bottom-24 z-[60] w-11 h-11 rounded-full bg-sky-500 text-black shadow-xl flex items-center justify-center"
      >
        {open ? <X size={22} /> : <Bot size={22} />}
      </button>

      {open && (
        <div className="fixed left-4 bottom-40 z-[60] w-[calc(100vw-2rem)] max-w-sm max-h-[70vh] bg-[#141414] border border-[#262626] rounded-2xl p-3 shadow-2xl flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <p className="text-sm font-black text-white">{current.label} <span className="text-[10px] font-semibold text-neutral-400">({current.desc})</span></p>
            <button onClick={() => setOpen(false)} className="text-neutral-400" aria-label="Tutup"><X size={18} /></button>
          </div>

          {isOwner && (
            <div className="flex gap-1 overflow-x-auto">
              {agents.map((a) => (
                <button
                  key={a.key}
                  onClick={() => pickAgent(a.key)}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap ${agent === a.key ? 'bg-sky-500 text-black' : 'bg-black text-neutral-300 border border-neutral-700'}`}
                >
                  {a.label}
                </button>
              ))}
            </div>
          )}

          <div className="flex-1 min-h-[8rem] max-h-[40vh] overflow-y-auto space-y-2 pr-1">
            {msgs.length === 0 && (
              <p className="text-[11px] text-neutral-500">{current.hint}</p>
            )}
            {msgs.map((m, i) => (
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
            {loading && <p className="text-[11px] text-neutral-500">Sebentar ya...</p>}
            <div ref={endRef} />
          </div>

          {pending && (
            <div className="bg-black border border-amber-500/40 rounded-xl p-2 space-y-2">
              <p className="text-[11px] font-bold text-amber-400">Cek dulu sebelum disimpan:</p>
              <ul className="text-[11px] text-neutral-200 list-disc pl-4 space-y-0.5">
                {pending.labels.map((l, i) => <li key={i}>{l}</li>)}
              </ul>
              <div className="flex gap-2">
                <button
                  onClick={confirm}
                  disabled={loading}
                  className="flex-1 py-2 rounded-xl bg-emerald-500 text-black text-xs font-bold disabled:opacity-60"
                >Konfirmasi</button>
                <button
                  onClick={cancel}
                  disabled={loading}
                  className="flex-1 py-2 rounded-xl bg-neutral-700 text-white text-xs font-bold disabled:opacity-60"
                >Batal</button>
              </div>
            </div>
          )}

          <div className="flex items-center gap-1.5">
            {SR && (
              <button
                onClick={startMic}
                aria-label="Bicara"
                className={`w-9 h-9 shrink-0 rounded-xl flex items-center justify-center ${listening ? 'bg-red-500 text-white' : 'bg-black border border-neutral-700 text-neutral-300'}`}
              >
                <Mic size={16} />
              </button>
            )}
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') send(); }}
              maxLength={300}
              placeholder="Ketik atau bicara..."
              className="flex-1 min-w-0 bg-black border border-neutral-700 rounded-xl px-3 py-2 text-xs text-white outline-none"
            />
            <button
              onClick={send}
              disabled={loading || !text.trim()}
              aria-label="Kirim"
              className="w-9 h-9 shrink-0 rounded-xl bg-sky-500 text-black flex items-center justify-center disabled:opacity-50"
            >
              <Send size={16} />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
