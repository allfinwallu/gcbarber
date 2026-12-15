import React, { useState, useRef, useEffect } from 'react';
import { MessageCircle, Send, X } from 'lucide-react';
import { supabase } from './supabaseClient';

// Chat grup bersama GC Barber (owner, kasir, kapster dalam satu ruang).
// - Pesan disimpan di tabel `chat_messages` dan masuk realtime ke semua perangkat yang sedang terbuka.
// - Pesan masuk dari orang lain: bunyi "ting", getar, banner di atas layar, dan titik merah di ikon.
// - Pesan yang terlewat saat aplikasi tertutup tampil sebagai angka di ikon begitu aplikasi dibuka lagi.

const BASE = import.meta.env.BASE_URL || '/';
const K_SEEN = 'gc_chat_last_seen';
const MAX_LEN = 500;

const baca = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const tulis = (k, v) => { try { localStorage.setItem(k, String(v)); } catch (e) {} };

const WARNA = ['text-sky-400', 'text-amber-400', 'text-emerald-400', 'text-pink-400', 'text-violet-400', 'text-orange-400', 'text-cyan-400'];
const warnaNama = (n) => {
  let h = 0;
  for (const c of String(n || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return WARNA[h % WARNA.length];
};
const jam = (iso) => {
  try { return new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; }
};

function bunyiTing() {
  try {
    const a = new Audio(BASE + 'sounds/ting.wav');
    a.play().catch(() => {});
  } catch (e) {}
  try { if (navigator.vibrate) navigator.vibrate([120, 60, 120]); } catch (e) {}
}

export default function GroupChat({ me, hideButton = false }) {
  const nama = String(me || 'owner').trim().toLowerCase();
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState('');
  const [unread, setUnread] = useState(0);
  const [toast, setToast] = useState(null);
  const [sending, setSending] = useState(false);
  const openRef = useRef(false);
  const namaRef = useRef(nama);
  const endRef = useRef(null);
  const toastTimer = useRef(null);

  useEffect(() => { openRef.current = open; }, [open]);
  useEffect(() => { namaRef.current = nama; }, [nama]);

  const tandaiDibaca = (list) => {
    const last = list.length ? list[list.length - 1].id : 0;
    if (last) tulis(K_SEEN, last);
    setUnread(0);
  };

  // Muat 60 pesan terakhir + hitung pesan yang terlewat
  useEffect(() => {
    let batal = false;
    (async () => {
      const { data, error } = await supabase
        .from('chat_messages').select('*').order('id', { ascending: false }).limit(60);
      if (batal || error || !data) return;
      const list = data.reverse();
      setMsgs(list);
      const seen = Number(baca(K_SEEN) || 0);
      const baru = list.filter((m) => m.id > seen && m.sender !== namaRef.current).length;
      if (seen === 0 && list.length) tulis(K_SEEN, list[list.length - 1].id); // pemasangan pertama: jangan hitung riwayat lama
      else setUnread(baru);
    })();
    return () => { batal = true; };
  }, []);

  // Pesan baru secara realtime
  useEffect(() => {
    const ch = supabase.channel('public:chat_messages')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, (payload) => {
        const m = payload.new;
        if (!m) return;
        setMsgs((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m].slice(-100)));
        if (m.sender === namaRef.current) return;
        if (openRef.current && !document.hidden) { tulis(K_SEEN, m.id); return; }
        setUnread((u) => u + 1);
        bunyiTing();
        setToast(m);
        clearTimeout(toastTimer.current);
        toastTimer.current = setTimeout(() => setToast(null), 5000);
        try {
          if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
            new Notification(`Chat GC Barber — ${String(m.sender).toUpperCase()}`, { body: m.body });
          }
        } catch (e) {}
      })
      .subscribe();
    return () => { clearTimeout(toastTimer.current); supabase.removeChannel(ch); };
  }, []);

  useEffect(() => {
    if (open) {
      tandaiDibaca(msgs);
      setToast(null);
      endRef.current?.scrollIntoView({ block: 'end' });
    }
    // eslint-disable-next-line
  }, [open, msgs.length]);

  const kirim = async () => {
    const body = text.trim().slice(0, MAX_LEN);
    if (!body || sending) return;
    setSending(true);
    const { data, error } = await supabase
      .from('chat_messages').insert({ sender: nama, body }).select().single();
    setSending(false);
    if (error) { alert('Pesan gagal terkirim: ' + (error.message || 'tidak diketahui') + (error.code ? ' (' + error.code + ')' : '')); return; }
    setText('');
    if (data) setMsgs((prev) => (prev.some((x) => x.id === data.id) ? prev : [...prev, data]));
  };

  const bukaChat = () => {
    setOpen((v) => !v);
    try {
      if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
    } catch (e) {}
  };

  return (
    <>
      {toast && (
        <button
          onClick={() => { setOpen(true); setToast(null); }}
          className="fixed top-3 left-3 right-3 max-w-sm mx-auto z-[90] bg-card border border-sky-500 rounded-2xl px-4 py-3 shadow-2xl text-left"
        >
          <p className="text-[11px] font-black text-sky-400 uppercase">💬 {toast.sender}</p>
          <p className="text-sm text-white truncate">{toast.body}</p>
        </button>
      )}

      {!hideButton && (
        <button
          onClick={bukaChat}
          aria-label="Chat grup"
          className="fixed right-4 bottom-[12.5rem] z-[60] w-12 h-12 rounded-full bg-card border-2 border-emerald-500 shadow-xl flex items-center justify-center text-emerald-400"
        >
          {open ? <X size={22} /> : <MessageCircle size={22} />}
          {!open && unread > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1 rounded-full bg-red-500 text-white text-[11px] font-black flex items-center justify-center border-2 border-white">
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </button>
      )}

      {open && !hideButton && (
        <div
          className="fixed right-4 bottom-[16rem] z-[60] w-[calc(100vw-2rem)] max-w-sm bg-card border border-line rounded-2xl shadow-2xl flex flex-col overflow-hidden"
          style={{ height: 'min(420px, calc(100dvh - 18rem))' }}
        >
          <div className="px-4 py-2.5 border-b border-line flex items-center justify-between">
            <p className="text-sm font-black text-white">Chat Grup GC Barber</p>
            <button onClick={() => setOpen(false)} aria-label="Tutup chat" className="text-neutral-400"><X size={18} /></button>
          </div>

          <div className="flex-1 overflow-y-auto px-3 py-2 space-y-2">
            {msgs.length === 0 && <p className="text-center text-xs text-neutral-500 mt-6">Belum ada pesan. Mulai obrolan!</p>}
            {msgs.map((m) => {
              const saya = m.sender === nama;
              return (
                <div key={m.id} className={`flex ${saya ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[80%] rounded-2xl px-3 py-1.5 ${saya ? 'bg-emerald-600/30 border border-emerald-600/40' : 'bg-inner border border-neutral-800'}`}>
                    {!saya && <p className={`text-[10px] font-black uppercase ${warnaNama(m.sender)}`}>{m.sender}</p>}
                    <p className="text-sm text-white whitespace-pre-wrap break-words">{m.body}</p>
                    <p className="text-[9px] text-neutral-500 text-right">{jam(m.created_at)}</p>
                  </div>
                </div>
              );
            })}
            <div ref={endRef} />
          </div>

          <div className="p-2 border-t border-line flex gap-2">
            <input
              value={text}
              maxLength={MAX_LEN}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') kirim(); }}
              placeholder="Tulis pesan…"
              className="flex-1 bg-inner border border-neutral-800 rounded-xl px-3 py-2 text-sm text-white outline-none"
            />
            <button onClick={kirim} disabled={sending || !text.trim()} aria-label="Kirim" className="w-10 h-10 rounded-xl bg-emerald-500 text-black flex items-center justify-center disabled:opacity-40">
              <Send size={18} />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
