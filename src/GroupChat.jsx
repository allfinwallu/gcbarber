import React, { useState, useRef, useEffect } from 'react';
import { MessageCircle, Send, X, Bell, BellRing } from 'lucide-react';
import { supabase } from './supabaseClient';
import { QrisListener, isNative } from './qrisBridge';
import { bunyiChat, umumkanTransaksi } from './suaraKasir.js';

// Chat grup bersama GC Barber (owner, kasir, kapster dalam satu ruang).
// - Pesan disimpan di tabel `chat_messages` dan masuk realtime ke semua perangkat yang sedang terbuka.
// - Pesan masuk dari orang lain: bunyi "ting", getar, banner di atas layar, dan titik merah di ikon.
// - Pesan yang terlewat saat aplikasi tertutup tampil sebagai angka di ikon begitu aplikasi dibuka lagi.
// - Notifikasi saat aplikasi tertutup / HP tidur:
//     * Web / PWA (Vercel): Web Push (service worker + Edge Function `kirim-push-chat`).
//     * APK Android: dikerjakan service Android (QrisForegroundService), di sini cukup memberi tahu nama pengguna.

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

// Kunci publik VAPID (aman dibuka). Bisa ditimpa lewat env Vercel: VITE_VAPID_PUBLIC_KEY
const VAPID_PUBLIC = import.meta.env.VITE_VAPID_PUBLIC_KEY || 'BLEof1dbwNwLXpe8LVra8btOMMGcd-K-shrzSbjQDnEnAiqihEBHel0yudvrEl9WkDzboob6rGTcC7NWH8vg19s';

const keBytes = (b64) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => !!(navigator.standalone || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches));

// Status notifikasi push web: 'native' | 'perlu-pasang' | 'tidak-didukung' | 'belum' | 'ditolak' | 'aktif'
function statusPushAwal() {
  try {
    if (isNative) return 'native';
    if (!VAPID_PUBLIC) return 'tidak-didukung';
    if (isIOS() && !isStandalone()) return 'perlu-pasang';
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'tidak-didukung';
    if (Notification.permission === 'denied') return 'ditolak';
    return Notification.permission === 'granted' ? 'aktif' : 'belum';
  } catch (e) { return 'tidak-didukung'; }
}

// Daftarkan perangkat ini ke server supaya dapat push saat aplikasi tertutup
async function daftarkanPush(who) {
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keBytes(VAPID_PUBLIC) });
  }
  const j = sub.toJSON();
  const { error } = await supabase.rpc('save_push_subscription', {
    p_endpoint: j.endpoint, p_p256dh: j.keys?.p256dh, p_auth: j.keys?.auth,
    p_who: who, p_ua: navigator.userAgent,
  });
  if (error) throw error;
}

function bunyiTing() {
  bunyiChat();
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
  const [pushStatus, setPushStatus] = useState(statusPushAwal);
  const [pushPesan, setPushPesan] = useState('');
  const openRef = useRef(false);
  const namaRef = useRef(nama);
  const endRef = useRef(null);
  const toastTimer = useRef(null);

  useEffect(() => { openRef.current = open; }, [open]);
  useEffect(() => { namaRef.current = nama; }, [nama]);

  // Pengumuman suara "transaksi selesai" di web/PWA/iPad (di APK dikerjakan service Android)
  useEffect(() => {
    if (isNative) return;
    const ch = supabase.channel('suara:transactions')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'transactions' }, (payload) => {
        try { umumkanTransaksi(payload.new); } catch (e) {}
      })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, []);

  // APK: beri tahu service Android siapa pengguna perangkat ini (supaya pesan sendiri tidak dibunyikan)
  useEffect(() => {
    if (!isNative) return;
    try { QrisListener.setChatUser({ name: nama }).catch(() => {}); } catch (e) {}
  }, [nama]);

  // Web/PWA: kalau izin sudah diberikan, pastikan perangkat ini terdaftar (dan nama pengguna terbaru tersimpan)
  useEffect(() => {
    if (pushStatus !== 'aktif') return;
    daftarkanPush(nama).catch((e) => console.log('daftar push gagal', e));
    // eslint-disable-next-line
  }, [pushStatus, nama]);

  const aktifkanPush = async () => {
    setPushPesan('');
    try {
      const izin = await Notification.requestPermission();
      if (izin !== 'granted') { setPushStatus(izin === 'denied' ? 'ditolak' : 'belum'); return; }
      await daftarkanPush(nama);
      setPushStatus('aktif');
    } catch (e) {
      const m = (e && (e.message || e.code)) ? String(e.message || e.code) : 'tidak diketahui';
      setPushPesan('Gagal mengaktifkan notifikasi: ' + m);
    }
  };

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
    if (error) {
      const petunjuk = error.code === '42501' ? '\n\nIzin tabel chat belum diatur. Jalankan file migrasi-chat.sql di Supabase (SQL Editor).' : '';
      alert('Pesan gagal terkirim: ' + (error.message || 'tidak diketahui') + (error.code ? ' (' + error.code + ')' : '') + petunjuk);
      return;
    }
    setText('');
    if (data) setMsgs((prev) => (prev.some((x) => x.id === data.id) ? prev : [...prev, data]));
  };

  const bukaChat = () => {
    setOpen((v) => !v);
    try {
      if ('Notification' in window && Notification.permission === 'default' && !isNative && pushStatus !== 'perlu-pasang') {
        Notification.requestPermission().then((izin) => {
          if (izin === 'granted') setPushStatus(statusPushAwal());
          else if (izin === 'denied') setPushStatus('ditolak');
        }).catch(() => {});
      }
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

          {pushStatus === 'belum' && (
            <button onClick={aktifkanPush} className="mx-3 mt-2 px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-600/40 text-emerald-300 text-xs font-bold flex items-center gap-2 text-left">
              <Bell size={16} className="shrink-0" /> Aktifkan notifikasi — bunyi walau aplikasi tertutup / HP tidur
            </button>
          )}
          {pushStatus === 'aktif' && (
            <p className="mx-3 mt-2 text-[10px] text-emerald-400 flex items-center gap-1"><BellRing size={12} /> Notifikasi aktif di perangkat ini</p>
          )}
          {pushStatus === 'perlu-pasang' && (
            <p className="mx-3 mt-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-600/30 text-amber-300 text-[11px]">
              Agar dapat notifikasi di iPhone/iPad: ketuk tombol Bagikan → <b>Tambah ke Layar Utama</b>, lalu buka aplikasi dari ikon di layar utama.
            </p>
          )}
          {pushStatus === 'ditolak' && (
            <p className="mx-3 mt-2 px-3 py-2 rounded-xl bg-red-500/10 border border-red-600/30 text-red-300 text-[11px]">
              Notifikasi diblokir. Aktifkan lagi lewat pengaturan browser / aplikasi untuk situs ini.
            </p>
          )}
          {pushPesan && <p className="mx-3 mt-2 text-[11px] text-red-400">{pushPesan}</p>}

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
