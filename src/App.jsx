import React, { useState, useEffect, useRef } from 'react';
import { 
  Bot, Scissors, Users, DollarSign, Calendar, FileText, Settings, 
  LogOut, Plus, Minus, Trash2, Edit2, CheckCircle, Share2, Upload, 
  Shield, UserCheck, ShieldAlert, ShoppingBag, ArrowDownRight, Printer, RefreshCw, Wallet, Download, AlertCircle, FileSpreadsheet, TrendingUp, CreditCard, Banknote, ChevronDown, ChevronUp, Receipt, HelpCircle, Phone, Lock, Eye, EyeOff, Calculator, Ticket, Palette, Check
} from 'lucide-react';
import { supabase } from './supabaseClient';
import KantorAI, { OfficeIcon } from './KantorAI';
import GroupChat from './GroupChat';
import { useOfficeEvents } from './useOfficeEvents';
import QrisPanel from './QrisPanel';
import WalkinPanel from './WalkinPanel';
import * as XLSX from 'xlsx';
import { buatLaporanPdf } from './laporanPdf';
import { buatGajiPdf } from './gajiPdf';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { diffDays, prevRangeOf, summarizeRange, omsetPerKapster, delta, buildTrend, topLayanan, labelRentang } from './laporanUtil';

// ---- Mode offline: antrean kirim + cache data di HP ----
const QUEUE_KEY = 'gc_offline_queue_v1';
const CACHE_KEY = 'gc_data_cache_v1';
const loadQueue = () => { try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); } catch (e) { return []; } };
const loadCache = () => { try { return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}'); } catch (e) { return {}; } };
const saveCache = (obj) => { try { localStorage.setItem(CACHE_KEY, JSON.stringify({ ...loadCache(), ...obj, ts: Date.now() })); } catch (e) {} };
const newQid = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : 'q' + Date.now() + Math.random().toString(36).slice(2, 10));
// Tanggal "hari ini" menurut WIB (Asia/Jakarta), bukan UTC: jam 00.00-07.00 WIB tidak lagi dianggap kemarin.
const wibDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

// ---- Tampilan / background (disimpan di server supaya sama di semua perangkat) ----
const BG_KEY = 'gc_bg_v1';
const BG_DEFAULT = { mode: 'default', color: '#0b1f1a', imageVer: 0, dim: 45, card: 'solid' };
const BG_COLORS = [
  { n: 'Hitam', c: '#000000' }, { n: 'Hijau Tua', c: '#0b1f1a' }, { n: 'Biru Malam', c: '#0b1530' },
  { n: 'Marun', c: '#2a0d12' }, { n: 'Cokelat', c: '#241609' }, { n: 'Abu Tua', c: '#1c1c1e' }, { n: 'Ungu Tua', c: '#1c0f2e' },
];
const BG_CARD_ALPHA = { solid: 1, soft: 0.72, glass: 0.42 };
const BG_INNER_ALPHA = { solid: 1, soft: 0.65, glass: 0.38 };
const loadBg = () => { try { return JSON.parse(localStorage.getItem(BG_KEY) || '{}'); } catch (e) { return {}; } };
const saveBgLocal = (o) => { try { localStorage.setItem(BG_KEY, JSON.stringify({ ...loadBg(), ...o })); } catch (e) {} };
const isLightColor = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return false;
  const n = parseInt(m[1], 16); const r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.5;
};
// Foto dari galeri diperkecil & dikompres dulu (maks ~450 KB) supaya ringan dikirim ke semua HP.
const fileToBgDataUrl = (file) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    try {
      const k0 = Math.min(1, 1600 / Math.max(img.width, img.height));
      let out = '';
      for (const mul of [1, 0.8, 0.65, 0.5]) {
        const w = Math.max(1, Math.round(img.width * k0 * mul)), h = Math.max(1, Math.round(img.height * k0 * mul));
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        for (const q of [0.78, 0.68, 0.58, 0.48]) { out = cv.toDataURL('image/jpeg', q); if (out.length <= 450000) { URL.revokeObjectURL(url); return resolve(out); } }
      }
      URL.revokeObjectURL(url); resolve(out);
    } catch (e) { URL.revokeObjectURL(url); reject(e); }
  };
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Gambar tidak bisa dibaca')); };
  img.src = url;
});
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ---- TEMA WARNA (10 pilihan, tersimpan per perangkat: tiap kapster/owner bebas memilih di HP-nya sendiri) ----
const THEME_KEY = 'gc_theme_v1';
const hex2rgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const rgb2hex = (a) => '#' + a.map(v => v.toString(16).padStart(2, '0')).join('');
const mixRgb = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const hsl2rgb = (h, sat, l) => {
  const s1 = sat / 100, l1 = l / 100, k = (n) => (n + h / 30) % 12, a = s1 * Math.min(l1, 1 - l1);
  const f = (n) => l1 - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
};
const mkTheme = (id, nama, emoji, aksenHex, hue, sat) => {
  const a = hex2rgb(aksenHex), W = [255, 255, 255], K = [0, 0, 0];
  const S = (l, m = 1) => hsl2rgb(hue, Math.min(100, sat * m), l);
  const j = (v) => v.join(' ');
  const bg = S(4);
  return {
    id, nama, emoji, aksen: aksenHex, bg: rgb2hex(bg),
    vars: {
      '--ac-100': j(mixRgb(a, W, 0.85)), '--ac-300': j(mixRgb(a, W, 0.45)), '--ac-400': j(mixRgb(a, W, 0.2)), '--ac-500': j(a), '--ac-600': j(mixRgb(a, K, 0.2)),
      '--c-gold': j(a), '--c-goldlt': j(mixRgb(a, W, 0.7)),
      '--c-hfrom': j(S(14, 1.5)), '--c-hto': j(S(4)),
      '--c-card': j(S(8)), '--c-inner': j(S(3)), '--c-line': j(S(16)),
      '--c-n700': j(S(26)), '--c-n800': j(S(16)), '--c-n900': j(S(11)),
    },
  };
};
const THEMES = [
  // Emas Klasik = tampilan asli aplikasi (tidak berubah)
  { id: 'emas', nama: 'Emas Klasik', emoji: '👑', aksen: '#f59e0b', bg: '#000000', vars: {
    '--ac-100': '254 243 199', '--ac-300': '252 211 77', '--ac-400': '251 191 36', '--ac-500': '245 158 11', '--ac-600': '217 119 6',
    '--c-gold': '212 175 55', '--c-goldlt': '243 227 176', '--c-hfrom': '11 31 26', '--c-hto': '10 10 10',
    '--c-card': '20 20 20', '--c-inner': '0 0 0', '--c-line': '38 38 38', '--c-n700': '64 64 64', '--c-n800': '38 38 38', '--c-n900': '23 23 23' } },
  mkTheme('zamrud', 'Hijau Zamrud', '🌿', '#10b981', 160, 32),
  mkTheme('samudra', 'Biru Samudra', '🌊', '#3b82f6', 218, 38),
  mkTheme('royal', 'Ungu Royal', '🔮', '#8b5cf6', 262, 34),
  mkTheme('ruby', 'Merah Ruby', '🌹', '#f43f5e', 348, 32),
  mkTheme('senja', 'Oranye Senja', '🌅', '#f97316', 22, 34),
  mkTheme('sakura', 'Pink Sakura', '🌸', '#ec4899', 328, 30),
  mkTheme('neon', 'Cyan Neon', '⚡', '#22d3ee', 192, 48),
  mkTheme('kopi', 'Cokelat Kopi', '☕', '#d19a66', 28, 26),
  mkTheme('perak', 'Perak Monokrom', '🪙', '#cbd5e1', 215, 6),
];
const getTheme = (id) => THEMES.find(t => t.id === id) || THEMES[0];
const loadThemeId = () => { try { return localStorage.getItem(THEME_KEY) || 'emas'; } catch (e) { return 'emas'; } };

// ---- TEMA KARTU (tata letak kartu, per perangkat). Gaya ada di src/cardThemes.css ----
const CARD_KEY = 'gc_card_v1';
const CARD_STYLES = [
  { id: 'polos', nama: 'Polos', emoji: '▭', ket: 'Tampilan asli' },
  { id: 'emas', nama: 'Bingkai Emas', emoji: '✦', ket: 'Garis ganda emas' },
  { id: 'tiang', nama: 'Tiang Barber', emoji: '💈', ket: 'Garis merah-putih-biru' },
  { id: 'gunting', nama: 'Garis Gunting', emoji: '✂', ket: 'Garis putus-putus' },
  { id: 'karakter', nama: 'Karakter di Garis', emoji: '🧍', ket: 'Tim berdiri di kartu' },
  { id: 'sudut', nama: 'Karakter Sudut', emoji: '🧑', ket: 'Karakter samar di pojok' },
  { id: 'struk', nama: 'Struk Kasir', emoji: '🧾', ket: 'Huruf mesin kasir' },
];
const loadCardId = () => { try { const v = localStorage.getItem(CARD_KEY) || 'polos'; return CARD_STYLES.some(c => c.id === v) ? v : 'polos'; } catch (e) { return 'polos'; } };

function CardThemePicker({ cardId, onPick }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      {CARD_STYLES.map(c => {
        const on = c.id === cardId;
        return (
          <button key={c.id} type="button" onClick={() => onPick(c.id)} aria-pressed={on}
            className="text-left rounded-2xl p-2 border-2 transition active:scale-95 overflow-visible"
            style={{ background: 'rgb(var(--c-inner))', borderColor: on ? 'rgb(var(--ac-500))' : 'rgb(var(--c-line))' }}>
            <div className={`gcs-base ${c.id === 'polos' ? '' : 'gcs-' + c.id}`} style={{ marginTop: c.id === 'karakter' ? 42 : 4, minHeight: 54 }}>
              <div className="h-2 w-2/3 rounded" style={{ background: 'rgb(var(--ac-500))' }} />
              <div className="h-1.5 w-1/2 rounded mt-2" style={{ background: 'rgb(var(--c-n700))' }} />
              <div className="h-1.5 w-2/5 rounded mt-1.5" style={{ background: 'rgb(var(--c-n700))' }} />
            </div>
            <div className="mt-2 px-1">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-bold text-white truncate">{c.emoji} {c.nama}</span>
                {on && <Check size={14} style={{ color: 'rgb(var(--ac-400))' }} />}
              </div>
              <p className="text-[10px] text-neutral-400 truncate">{c.ket}</p>
            </div>
          </button>
        );
      })}
    </div>
  );
}

// Pemilih tema (dipakai di tab Tema kapster dan jendela tema di header)
function ThemePicker({ themeId, onPick }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      {THEMES.map(t => {
        const on = t.id === themeId;
        const v = (k) => `rgb(${t.vars[k].split(' ').join(',')})`;
        return (
          <button key={t.id} type="button" onClick={() => onPick(t.id)} aria-pressed={on}
            className="text-left rounded-2xl p-2 border-2 transition active:scale-95"
            style={{ background: v('--c-card'), borderColor: on ? v('--ac-500') : v('--c-line') }}>
            <div className="rounded-xl overflow-hidden border" style={{ background: t.bg, borderColor: v('--c-line') }}>
              <div className="h-4" style={{ background: `linear-gradient(to bottom, ${v('--c-hfrom')}, ${v('--c-hto')})`, borderBottom: `2px solid ${v('--c-gold')}` }} />
              <div className="p-1.5 space-y-1">
                <div className="h-3 rounded" style={{ background: v('--c-card'), border: `1px solid ${v('--c-line')}` }} />
                <div className="flex gap-1">
                  <div className="h-3 flex-1 rounded" style={{ background: v('--ac-500') }} />
                  <div className="h-3 flex-1 rounded" style={{ background: v('--c-n800') }} />
                </div>
              </div>
            </div>
            <div className="flex items-center justify-between gap-1 mt-2 px-1">
              <span className="text-[11px] font-bold text-white truncate">{t.emoji} {t.nama}</span>
              {on && <Check size={14} style={{ color: v('--ac-400') }} />}
            </div>
          </button>
        );
      })}
    </div>
  );
}

// Kolom nominal uang: otomatis memberi titik ribuan saat mengetik (2000 -> 2.000).
// Mode terkontrol (ada value): value berisi angka saja, onChange menerima e.target.value berisi angka saja.
// Mode biasa (di dalam form): isi kolom tampil berformat, baca dengan angkaDariInput().
const digitsOnly = (v) => String(v ?? '').replace(/\D/g, '');
const fmtThousand = (v) => { const d = digitsOnly(v); return d ? d.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : ''; };
const angkaDariInput = (v) => parseFloat(digitsOnly(v)) || 0;
function MoneyInput({ value, onChange, ...props }) {
  const controlled = value !== undefined;
  return (
    <input
      {...props}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      {...(controlled ? { value: fmtThousand(value) } : {})}
      onChange={(e) => {
        if (controlled) { if (onChange) onChange({ target: { value: digitsOnly(e.target.value) } }); }
        else { e.target.value = fmtThousand(e.target.value); }
      }}
    />
  );
}
// ---- PERIODE LAPORAN: satu aturan untuk semua tab, Excel, dan WhatsApp ----
// Harian   = tanggal acuan itu saja.
// Mingguan = 7 hari TERAKHIR berakhir di tanggal acuan (acuan - 6 hari s/d acuan). Acuan bawaan = hari ini.
// Bulanan  = tanggal 1 s/d akhir bulan dari tanggal acuan.
// Dihitung murni dari teks "YYYY-MM-DD" (tanpa zona waktu) supaya tidak bergeser di HP mana pun.
const dayShift = (str, n) => { const [y, m, d] = str.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
// "Atur" = rentang bebas: dari tanggal ... sampai tanggal ... (diisi pengguna). Nilainya diisi App di setiap render
// lewat CUSTOM_RANGE supaya semua tab, Excel, dan WhatsApp memakai rentang yang sama. Harian/Mingguan/Bulanan tidak berubah.
const RANGE_KEY = 'gc_range_v1';
const CUSTOM_RANGE = { start: '', end: '' };
const periodRange = (type, ref) => {
  if (type === 'atur') {
    const a = CUSTOM_RANGE.start || ref, b = CUSTOM_RANGE.end || ref;
    return a <= b ? { start: a, end: b } : { start: b, end: a };
  }
  if (type === 'harian') return { start: ref, end: ref };
  if (type === 'mingguan') return { start: dayShift(ref, -6), end: ref };
  if (type === 'bulanan') {
    const [y, m] = ref.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const mm = String(m).padStart(2, '0');
    return { start: `${y}-${mm}-01`, end: `${y}-${mm}-${String(last).padStart(2, '0')}` };
  }
  return { start: '0000-01-01', end: '9999-12-31' };
};
const inPeriod = (dateStr, type, ref) => {
  if (!dateStr) return false;
  const { start, end } = periodRange(type, ref);
  const d = String(dateStr).slice(0, 10);
  return d >= start && d <= end;
};
const BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const fmtTgl = (s, withYear = true) => { const [y, m, d] = String(s).split('-').map(Number); return `${d} ${BLN[m - 1]}${withYear ? ' ' + y : ''}`; };
const PERIOD_NAME = { harian: 'Harian', mingguan: 'Mingguan', bulanan: 'Bulanan', semua: 'Semua', atur: 'Rentang' };
const periodName = (t) => PERIOD_NAME[t] || t;
const pn = (t) => (t === 'atur' ? 'rentang tanggal' : t); // untuk judul: "Kas (rentang tanggal)"
const PERIOD_BTN = { harian: 'Harian', mingguan: 'Mingguan', bulanan: 'Bulanan', atur: '📅 Atur', semua: 'Semua' };
const withAtur = (list, sel) => (sel === 'atur' ? [...list, 'atur'] : list);
const periodLabel = (type, ref) => {
  if (type === 'semua') return 'Semua data';
  const { start, end } = periodRange(type, ref);
  if (start === end) return fmtTgl(start);
  return start.slice(0, 4) === end.slice(0, 4) ? `${fmtTgl(start, false)} – ${fmtTgl(end)}` : `${fmtTgl(start)} – ${fmtTgl(end)}`;
};

// Error jaringan / server sibuk = coba lagi nanti. Error lain (ditolak server) = tandai gagal.
// Voucher disimpan sebagai pengeluaran tunai berawalan "[NAMA] VOUCHER PELANGGAN 3x - catatan".
const isVoucherDesc = (d) => /^\[[^\]]*\]\s*VOUCHER PELANGGAN/i.test(d || '');
const voucherQtyOf = (d) => parseInt((/VOUCHER PELANGGAN\s*(\d+)x/i.exec(d || '') || [])[1], 10) || 1;
const voucherNoteOf = (d) => (d || '').replace(/^\[[^\]]*\]\s*VOUCHER PELANGGAN\s*\d*x?\s*-?\s*/i, '').trim();
const isRetryable = (res) => {
  const msg = String(res?.error?.message || '');
  const st = res?.status;
  return (typeof navigator !== 'undefined' && navigator.onLine === false) || st === 0 || st >= 500 || st === 408 || st === 429 || /failed to fetch|network|load failed|timeout|fetch/i.test(msg);
};

export default function App() {
  const [role, setRole] = useState('karyawan'); // langsung masuk dashboard kapster; owner lewat tombol di header + PIN
  const [showOwnerPin, setShowOwnerPin] = useState(false);
  // Background: bgSaved = yang berlaku di semua perangkat; bgDraft = pratinjau saat owner sedang mengedit
  const [bgSaved, setBgSaved] = useState(() => ({ ...BG_DEFAULT, ...(loadBg().config || {}) }));
  const [bgImageSaved, setBgImageSaved] = useState(() => loadBg().image || '');
  const [bgDraft, setBgDraft] = useState(null);
  const [bgBusy, setBgBusy] = useState(false);

  // ---- Notifikasi di layar (pengganti kotak alert bawaan browser) ----
  // Semua pemanggilan alert(...) di komponen ini otomatis memakai notifikasi ini.
  const [toasts, setToasts] = useState([]);
  const [showQris, setShowQris] = useState(false); // jendela pengaturan QRIS (tombol ⚙️ di header)
  const toastSeq = useRef(0);
  const dismissToast = (id) => setToasts(list => list.filter(t => t.id !== id));
  const alert = (msg) => {
    const text = String(msg ?? '');
    const isError = /gagal|ditolak|salah|tidak bisa|belum bisa|belum ada|menolak|tidak valid|mohon|harus|melebihi|offline|sudah ada|minimal|dibatalkan|belum mendukung|pilih/i.test(text);
    const isSuccess = !isError && /^✓|berhasil|tersimpan|disalin|diperbarui/i.test(text);
    const sticky = /SQL/.test(text) || text.length > 160; // petunjuk panjang (mis. SQL) tetap tampil sampai diketuk
    const id = ++toastSeq.current;
    const type = isError ? 'error' : isSuccess ? 'success' : 'info';
    setToasts(list => [...list.filter(t => t.text !== text), { id, text, type }].slice(-3));
    if (!sticky) setTimeout(() => setToasts(list => list.filter(t => t.id !== id)), isError ? 9000 : 3500);
  };

  const [activeTab, setActiveTab] = useState('pos'); // owner bottom nav: 'pos' (Hari Ini), 'kas' (Kas), 'gaji' (Gaji), 'recap' (Rekap), 'setting' (Setting)
  const [ownerPinInput, setOwnerPinInput] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  
  // PIN owner TIDAK disimpan di kode/HP: dicek & diganti di server (Supabase) lewat fungsi verify_owner_pin / change_owner_pin.
  const [verifiedPin, setVerifiedPin] = useState('');
  const [pinChecking, setPinChecking] = useState(false);
  const logo = '/logo_baru.jpg';

  const [services, setServices] = useState([]);
  const [employees, setEmployees] = useState([
    { name: 'allfin', ratio: '100/0', baseSalary: 0, active: true, ownerRole: true },
    { name: 'molan', ratio: '60/40', baseSalary: 0, active: true, ownerRole: true }
  ]);
  const [transactionsSrv, setTransactions] = useState([]);
  const [expensesSrv, setExpenses] = useState([]);
  const [savingsSrv, setSavings] = useState([]);

  // Antrean offline (disimpan di HP): data yang belum terkirim tetap tampil di laporan
  const [offlineQueue, setOfflineQueue] = useState(loadQueue);
  const queueRef = useRef(offlineQueue);
  const flushingRef = useRef(false);
  const [isOnline, setIsOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [showQueuePanel, setShowQueuePanel] = useState(false);
  const [flushingUi, setFlushingUi] = useState(false);
  const pendingRows = (table, srv) => {
    const have = new Set(srv.map(x => x.client_id).filter(Boolean));
    return offlineQueue
      .filter(q => q.table === table && !have.has(q.qid))
      .map(q => ({ ...q.row, id: 'local-' + q.qid, client_id: q.qid, _pending: true, _failed: q.failed || null }))
      .reverse();
  };
  const transactions = [...pendingRows('transactions', transactionsSrv), ...transactionsSrv];
  const expenses = [...pendingRows('expenses', expensesSrv), ...expensesSrv];
  // savingsAll = setoran (nominal +) dan pengambilan tabungan oleh owner (nominal -).
  // `savings` hanya setoran, dipakai untuk rekap harian / laci kapster. Pengambilan hanya mengurangi TOTAL TERKUMPUL.
  const savingsAll = [...pendingRows('savings', savingsSrv), ...savingsSrv];
  const savings = savingsAll.filter(s => Number(s.amount) > 0);
  // Kantor AI 3D: mengamati input baru (transaksi/pengeluaran) untuk dianimasikan. Hanya membaca data.
  const { events: officeEvents, consume: consumeOfficeEvents } = useOfficeEvents(transactions, expenses, savingsAll);
  const [deletedLog, setDeletedLog] = useState([]); // log transaksi yang dihapus (tabel deleted_transactions)

  // Pengaman klik ganda: selama satu simpanan masih dikirim, tekanan berikutnya diabaikan
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const guarded = (fn) => async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true);
    try { await fn(e); } finally { busyRef.current = false; setBusy(false); }
  };

  // Kalkulator (tombol melayang, tersedia untuk owner & kapster)
  const [showCalc, setShowCalc] = useState(false);
  const [showOffice, setShowOffice] = useState(false);
  const [calcDisplay, setCalcDisplay] = useState('0');
  const [calcPrev, setCalcPrev] = useState(null);
  const [calcOp, setCalcOp] = useState(null);
  const [calcFresh, setCalcFresh] = useState(true);

  // Setting sub-view inside 'setting' tab
  const [editSvc, setEditSvc] = useState(null); // layanan yang sedang diedit: { id, name, price }
  const [savingSvc, setSavingSvc] = useState(false);
  const [settingView, setSettingView] = useState('main'); // 'main', 'kelola_barberman', 'layanan', 'whatsapp', 'keamanan'

  // Barberman visibility toggle setting
  const [canViewOtherEarnings, setCanViewOtherEarnings] = useState(false);
  const [waNumber, setWaNumber] = useState('089604194991');
  const [waInput, setWaInput] = useState('089604194991');

  // Dates
  const [todayStr, setTodayStr] = useState(() => wibDate());
  const todayRef = useRef(todayStr);
  const [selectedDate, setSelectedDate] = useState(todayStr); 
  const [transactionDate, setTransactionDate] = useState(todayStr); 

  // Rentang tanggal bebas ("Atur") untuk semua rekap. Disimpan di HP ini.
  const [customRange, setCustomRange] = useState(() => {
    try { const r = JSON.parse(localStorage.getItem(RANGE_KEY) || '{}'); if (r.start && r.end) return r; } catch (e) {}
    const t = wibDate();
    return { start: t.slice(0, 8) + '01', end: t };
  });
  CUSTOM_RANGE.start = customRange.start; CUSTOM_RANGE.end = customRange.end;
  useEffect(() => { try { localStorage.setItem(RANGE_KEY, JSON.stringify(customRange)); } catch (e) {} }, [customRange]);
  const ubahRange = (patch) => setCustomRange(r => ({ ...r, ...patch }));
  // Tombol cepat rentang: sekali ketuk mengisi "Atur" (Dari - Sampai). Menu Harian/Mingguan/Bulanan/Atur tetap ada.
  const quickRanges = () => {
    const t = todayStr, [y, m] = t.split('-').map(Number), mm = String(m).padStart(2, '0');
    const pm = m === 1 ? 12 : m - 1, py = m === 1 ? y - 1 : y, pmm = String(pm).padStart(2, '0');
    const lastPrev = new Date(Date.UTC(py, pm, 0)).getUTCDate();
    return [
      { n: 'Hari ini', s: t, e: t },
      { n: 'Kemarin', s: dayShift(t, -1), e: dayShift(t, -1) },
      { n: '7 hari', s: dayShift(t, -6), e: t },
      { n: '14 hari', s: dayShift(t, -13), e: t },
      { n: '30 hari', s: dayShift(t, -29), e: t },
      { n: 'Bulan ini', s: `${y}-${mm}-01`, e: t },
      { n: 'Bulan lalu', s: `${py}-${pmm}-01`, e: `${py}-${pmm}-${String(lastPrev).padStart(2, '0')}` },
      { n: '3 bulan', s: dayShift(t, -89), e: t },
      { n: 'Tahun ini', s: `${y}-01-01`, e: t },
    ];
  };
  const renderQuickChips = (active, setActive) => (
    <div className="space-y-1.5">
      <p className="text-[10px] font-bold text-neutral-400 uppercase">Rentang cepat</p>
      <div className="flex flex-wrap gap-1.5">
        {quickRanges().map(q => {
          const on = active === 'atur' && customRange.start === q.s && customRange.end === q.e;
          return (
            <button key={q.n} type="button"
              onClick={() => { setCustomRange({ start: q.s, end: q.e }); if (setActive) setActive('atur'); }}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition active:scale-95 ${on ? 'bg-amber-500 text-black border-amber-500' : 'bg-neutral-900 text-neutral-300 border-neutral-700'}`}>{q.n}</button>
          );
        })}
      </div>
    </div>
  );
  const renderRangeBox = (active, setActive) => (active !== 'atur' && !setActive) ? null : active !== 'atur' ? (
    <div className="bg-inner border border-neutral-800 rounded-xl p-3">{renderQuickChips(active, setActive)}</div>
  ) : (
    <div className="bg-inner border border-amber-500/40 rounded-xl p-3 space-y-2">
      {renderQuickChips(active, setActive)}
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="block text-[10px] font-bold text-neutral-400 uppercase">Dari tanggal</span>
          <input type="date" value={customRange.start} max={customRange.end || undefined} onChange={(e) => e.target.value && ubahRange({ start: e.target.value, ...(customRange.end && e.target.value > customRange.end ? { end: e.target.value } : {}) })} className="w-full bg-neutral-900 border border-neutral-700 px-2 py-2 rounded-lg text-white text-xs outline-none font-bold" />
        </label>
        <label className="space-y-1">
          <span className="block text-[10px] font-bold text-neutral-400 uppercase">Sampai tanggal</span>
          <input type="date" value={customRange.end} min={customRange.start || undefined} onChange={(e) => e.target.value && ubahRange({ end: e.target.value, ...(customRange.start && e.target.value < customRange.start ? { start: e.target.value } : {}) })} className="w-full bg-neutral-900 border border-neutral-700 px-2 py-2 rounded-lg text-white text-xs outline-none font-bold" />
        </label>
      </div>
      <p className="text-[11px] text-neutral-400">Rekap: <b className="text-amber-400">{periodLabel('atur', selectedDate)}</b> · berlaku untuk semua tab yang memilih "Atur"</p>
    </div>
  );

  // Tema warna (per perangkat)
  const [themeId, setThemeId] = useState(loadThemeId);
  const [showTheme, setShowTheme] = useState(false);
  const theme = getTheme(themeId);
  const [cardId, setCardId] = useState(loadCardId);
  const pilihKartu = (id) => { setCardId(id); try { localStorage.setItem(CARD_KEY, id); } catch (e) {} };
  useEffect(() => { document.documentElement.setAttribute('data-card', cardId); }, [cardId]);
  const pilihTema = (id) => { setThemeId(id); try { localStorage.setItem(THEME_KEY, id); } catch (e) {} };
  useEffect(() => {
    const root = document.documentElement;
    Object.entries(theme.vars).forEach(([k, v]) => root.style.setProperty(k, v));
    root.style.setProperty('--c-bg', theme.bg);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme.bg);
  }, [theme]);

  // Kalau aplikasi dibiarkan terbuka sampai lewat tengah malam (WIB), pindah otomatis ke tanggal baru.
  // Tanggal yang sengaja dipilih ke hari lain tidak diubah.
  useEffect(() => {
    const cekGantiHari = () => {
      const now = wibDate();
      const old = todayRef.current;
      if (old === now) return;
      todayRef.current = now;
      setTodayStr(now);
      setSelectedDate(d => (d === old ? now : d));
      setTransactionDate(d => (d === old ? now : d));
    };
    const id = setInterval(cekGantiHari, 30000);
    document.addEventListener('visibilitychange', cekGantiHari);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', cekGantiHari); };
  }, []);

  // Excel filter state
  const [exportRange, setExportRange] = useState('harian');
  const [backingUp, setBackingUp] = useState(false);
  // ---- Pengingat cadangan data (hanya untuk owner, disimpan di HP ini) ----
  // "Cadangan" = unduh Excel dengan periode "Semua". Pengingat muncul kalau sudah 7 hari atau lebih belum dicadangkan.
  const BACKUP_KEY = 'gc_last_backup', SNOOZE_KEY = 'gc_backup_snooze';
  const [lastBackup, setLastBackup] = useState(() => {
    try {
      const v = localStorage.getItem(BACKUP_KEY);
      if (v) return v;
      const base = wibDate();               // pemakaian pertama: hitung 7 hari dari hari ini, jangan langsung menagih
      localStorage.setItem(BACKUP_KEY, base);
      return base;
    } catch (e) { return wibDate(); }
  });
  const [backupSnooze, setBackupSnooze] = useState(() => { try { return localStorage.getItem(SNOOZE_KEY) || ''; } catch (e) { return ''; } });

  const [kasFilter, setKasFilter] = useState('harian');
  const [posFilter, setPosFilter] = useState('harian');
  const [gajiFilter, setGajiFilter] = useState('harian'); 

  // POS Form state (Posbar Style)
  const [selectedEmployee, setSelectedEmployee] = useState('allfin');
  const [serviceQty, setServiceQty] = useState({}); // { [id layanan]: jumlah }
  const [useKeramas, setUseKeramas] = useState(false);
  const [useKumis, setUseKumis] = useState(false);
  const [hairtonixQty, setHairtonixQty] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState('Tunai');
  const [customerName, setCustomerName] = useState('');

  // Expenses form state
  const [expenseDesc, setExpenseDesc] = useState('');
  const [expenseAmount, setExpenseAmount] = useState('');
  const [expenseSpender, setExpenseSpender] = useState('owner'); 
  const [expensePayment, setExpensePayment] = useState('Tunai'); // 'Tunai' | 'QRIS'
  // Voucher: pelanggan bayar pakai voucher, kapster menerima tunai Rp 10.000 per voucher dari laci.
  const VOUCHER_FEE = 10000;
  const [voucherName, setVoucherName] = useState('');
  const [voucherQty, setVoucherQty] = useState('1');
  const [voucherNote, setVoucherNote] = useState('');
  const [recapFilter, setRecapFilter] = useState('harian');
  const [showExpensesSection, setShowExpensesSection] = useState(true);

  // Kapster sub-tabs ('transaksi', 'riwayat', 'pengeluaran')
  const [employeeSubTab, setEmployeeSubTab] = useState('transaksi');

  // Salary Slip Modal state for Owner
  const [slipModalEmp, setSlipModalEmp] = useState(null);
  const [slipBon, setSlipBon] = useState('');
  const [slipMeal, setSlipMeal] = useState('');

  // Add barber modal state
  const [showAddBarberModal, setShowAddBarberModal] = useState(false);
  const [newBarberName, setNewBarberName] = useState('');
  const [newBarberRatio, setNewBarberRatio] = useState('60/40');

  useEffect(() => {
    fetchData();
    fetchSettings();
    setupRealtimeSubscriptions();
    // pengaturan disegarkan tiap 1 menit supaya perubahan dari HP owner masuk ke HP kapster
    const timer = setInterval(fetchSettings, 60000);
    return () => clearInterval(timer);
  }, []);

  // Pengaturan disimpan di Supabase: daftar kapster + skema bagi hasil di tabel `employees`,
  // toggle "lihat pendapatan" dan nomor WhatsApp di tabel `settings`. PIN ada di server (hash), tidak dibaca aplikasi.
  const fetchSettings = async () => {
    try {
      const [empRes, setRes] = await Promise.all([
        supabase.from('employees').select('name,ratio,base_salary,active').order('id', { ascending: true }),
        supabase.from('settings').select('key,value').neq('key', 'bg_image')
      ]);
      if (empRes.data && empRes.data.length > 0) {
        const emps = empRes.data.map(r => ({
          name: String(r.name).toLowerCase(),
          ratio: r.ratio || '60/40',
          baseSalary: Number(r.base_salary) || 0,
          active: r.active !== false,
          ownerRole: true
        }));
        setEmployees(emps);
        saveCache({ employees: emps });
      }
      if (setRes.data) {
        let cfgServer = null;
        setRes.data.forEach(row => {
          if (row.key === 'can_view_other_earnings') { setCanViewOtherEarnings(String(row.value) === 'true'); saveCache({ canView: String(row.value) === 'true' }); }
          if (row.key === 'wa_number' && row.value) { setWaNumber(String(row.value)); saveCache({ waNumber: String(row.value) }); }
          if (row.key === 'bg_config' && row.value && typeof row.value === 'object') { cfgServer = { ...BG_DEFAULT, ...row.value }; }
        });
        if (cfgServer) {
          setBgSaved(cfgServer);
          saveBgLocal({ config: cfgServer });
          // gambar besar hanya diunduh kalau versinya berbeda dari yang tersimpan di HP ini
          if (cfgServer.mode === 'image' && cfgServer.imageVer && cfgServer.imageVer !== loadBg().imageVer) {
            const { data: imgRow } = await supabase.from('settings').select('value').eq('key', 'bg_image').maybeSingle();
            if (imgRow && imgRow.value && imgRow.value.data) {
              setBgImageSaved(imgRow.value.data);
              saveBgLocal({ image: imgRow.value.data, imageVer: imgRow.value.ver || cfgServer.imageVer });
            }
          }
        }
      }
    } catch (e) {
      console.error('Error fetching settings:', e);
    }
  };

  // Simpan 1 pengaturan ke server. Server memeriksa PIN owner sebelum menerima perubahan.
  const saveSetting = async (key, value) => {
    try {
      const { data, error } = key === 'employees'
        ? await supabase.rpc('save_employees', {
            p_pin: verifiedPin,
            p_list: value.map(e => ({ name: e.name, ratio: e.ratio, baseSalary: e.baseSalary || 0, active: e.active !== false }))
          })
        : await supabase.rpc('save_setting', { p_pin: verifiedPin, p_key: key, p_value: value });
      if (error) { alert('Gagal menyimpan pengaturan ke server: ' + error.message); return false; }
      if (data !== true) { alert('Pengaturan ditolak server (PIN salah atau terkunci sementara). Keluar lalu masuk Owner lagi.'); return false; }
      return true;
    } catch (e) {
      alert('Gagal menyimpan pengaturan: tidak bisa terhubung ke server.');
      return false;
    }
  };

  useEffect(() => {
    if (role !== 'owner') return;
    refreshDeletedLog();
    const id = setInterval(refreshDeletedLog, 30000);
    return () => clearInterval(id);
  }, [role]);

  // Simpan salinan data di HP (60 hari terakhir) supaya aplikasi tetap bisa dibuka saat offline
  const cacheServerData = ({ svc, tx, exp, sav }) => {
    const cutoff = wibDate(new Date(Date.now() - 62 * 864e5));
    const recent = (arr) => arr.filter(x => !x.date || x.date >= cutoff);
    const o = {};
    if (svc) o.services = svc;
    if (tx) o.transactions = recent(tx);
    if (exp) o.expenses = recent(exp);
    if (sav) o.savings = sav;
    saveCache(o);
  };

  const fetchData = async () => {
    const cached = loadCache();
    if (cached.ts) {
      if (cached.services) setServices(cached.services);
      if (cached.transactions) setTransactions(cached.transactions);
      if (cached.expenses) setExpenses(cached.expenses);
      if (cached.savings) setSavings(cached.savings);
      if (cached.employees) setEmployees(cached.employees);
      if (typeof cached.canView === 'boolean') setCanViewOtherEarnings(cached.canView);
      if (cached.waNumber) setWaNumber(cached.waNumber);
      setIsLoading(false);
    } else setIsLoading(true);
    try {
      const [svcRes, txRes, expRes, savRes] = await Promise.all([
        supabase.from('services').select('*').order('created_at', { ascending: true }),
        supabase.from('transactions').select('*').order('created_at', { ascending: false }),
        supabase.from('expenses').select('*').order('created_at', { ascending: false }),
        supabase.from('savings').select('*').order('created_at', { ascending: false })
      ]);

      if (svcRes.data) setServices(svcRes.data);
      if (txRes.data) setTransactions(txRes.data);
      if (expRes.data) setExpenses(expRes.data);
      if (savRes.data) setSavings(savRes.data);
      cacheServerData({ svc: svcRes.data, tx: txRes.data, exp: expRes.data, sav: savRes.data });
    } catch (error) {
      console.error("Error fetching data:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const refreshDeletedLog = async () => {
    try {
      const { data, error } = await supabase.from('deleted_transactions').select('*').order('created_at', { ascending: false });
      if (!error && data) setDeletedLog(data);
    } catch (e) { /* tabel belum dibuat: abaikan */ }
  };

  const setupRealtimeSubscriptions = () => {
    const servicesSub = supabase.channel('public:services')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, payload => {
        if (payload.eventType === 'INSERT') setServices(prev => prev.some(x => x.id === payload.new.id) ? prev : [...prev, payload.new]);
        if (payload.eventType === 'UPDATE') setServices(prev => prev.map(s => s.id === payload.new.id ? { ...s, ...payload.new } : s));
        if (payload.eventType === 'DELETE') setServices(prev => prev.filter(s => s.id !== payload.old.id));
      }).subscribe();

    const txSub = supabase.channel('public:transactions')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'transactions' }, payload => {
        if (payload.eventType === 'INSERT') setTransactions(prev => prev.some(x => x.id === payload.new.id) ? prev : [payload.new, ...prev]);
        if (payload.eventType === 'DELETE') setTransactions(prev => prev.filter(t => t.id !== payload.old.id));
      }).subscribe();

    const expSub = supabase.channel('public:expenses')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'expenses' }, payload => {
        if (payload.eventType === 'INSERT') setExpenses(prev => prev.some(x => x.id === payload.new.id) ? prev : [payload.new, ...prev]);
        if (payload.eventType === 'DELETE') setExpenses(prev => prev.filter(e => e.id !== payload.old.id));
      }).subscribe();

    const savSub = supabase.channel('public:savings')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'savings' }, payload => {
        if (payload.eventType === 'INSERT') setSavings(prev => prev.some(x => x.id === payload.new.id) ? prev : [payload.new, ...prev]);
        if (payload.eventType === 'DELETE') setSavings(prev => prev.filter(s => s.id !== payload.old.id));
      }).subscribe();

    return () => {
      supabase.removeChannel(servicesSub);
      supabase.removeChannel(txSub);
      supabase.removeChannel(expSub);
      supabase.removeChannel(savSub);
    };
  };

  const selectedServiceList = services.filter(sv => (serviceQty[sv.id] || 0) > 0);
  const basePrice = selectedServiceList.reduce((sum, sv) => sum + sv.price * serviceQty[sv.id], 0);
  const setQty = (id, delta) => setServiceQty(q => ({ ...q, [id]: Math.max(0, (q[id] || 0) + delta) }));
  const keramasPrice = useKeramas ? 5000 : 0;
  const kumisPrice = useKumis ? 5000 : 0;
  const hairtonixPrice = hairtonixQty * 25000;
  const calculatedTotalAmount = basePrice + keramasPrice + kumisPrice + hairtonixPrice;


  const playNotif = () => {
    try {
      const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, audioCtx.currentTime); // D5
      osc.frequency.setValueAtTime(880, audioCtx.currentTime + 0.1); // A5
      gain.gain.setValueAtTime(0.3, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.00001, audioCtx.currentTime + 0.4);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.4);
    } catch(e) {
      console.log("Audio synth error", e);
    }
  };


  const handleTransactionSubmitRaw = async (e) => {
    e.preventDefault();
    playNotif();
    if (!selectedEmployee || selectedServiceList.length === 0) {
      alert('Mohon pilih kapster dan tambahkan minimal 1 layanan (tombol +) terlebih dahulu!');
      return;
    }

    let addonsList = [];
    if (useKeramas) addonsList.push('Keramas');
    if (useKumis) addonsList.push('Kumis & Jenggot');
    if (hairtonixQty > 0) addonsList.push(`Hairtonix (${hairtonixQty}x)`);
    const addonsTotal = keramasPrice + kumisPrice + hairtonixPrice;

    const currentTime = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

    // 1 baris transaksi = 1 kepala. Tambahan (keramas/kumis/hairtonix) ikut di baris pertama.
    const newTxs = [];
    selectedServiceList.forEach(sv => {
      for (let i = 0; i < serviceQty[sv.id]; i++) {
        newTxs.push({
          date: transactionDate,
          employee: selectedEmployee,
          customer: customerName || 'Walk-in',
          service: sv.name,
          amount: sv.price,
          payment_method: paymentMethod,
          transaction_time: currentTime,
        });
      }
    });
    if (addonsList.length > 0) {
      newTxs[0].service += ` + ${addonsList.join(', ')}`;
      newTxs[0].amount += addonsTotal;
    } else if (addonsTotal > 0) {
      newTxs[0].amount += addonsTotal;
    }

    const res = await sendOrQueue('transactions', newTxs);
    setServiceQty({});
    setUseKeramas(false);
    setUseKumis(false);
    setHairtonixQty(0);
    setCustomerName('');
    if (res.failedMsg) {
      alert('Transaksi belum bisa dikirim: ' + res.failedMsg + '\nData aman di antrean HP. Ketuk bar kuning di atas untuk melihat.');
    } else if (res.pending) {
      alert(`✓ Transaksi tersimpan di HP pukul ${currentTime}${newTxs.length > 1 ? ' (' + newTxs.length + ' kepala)' : ''}. Akan terkirim otomatis saat sinyal kembali.`);
    } else {
      alert(`Transaksi berhasil disimpan pada pukul ${currentTime}!${newTxs.length > 1 ? ' (' + newTxs.length + ' kepala)' : ''}`);
    }
  };

  // Catat dulu ke log (siapa, kapan, alasan), baru hapus transaksinya.
  const logAndDeleteTransaction = async (tx, reason, by) => {
    if (String(tx.id).startsWith('local-')) { dequeue(tx.client_id); return { error: null, logErr: null }; }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return { error: { message: 'Sedang offline. Menghapus data yang sudah terkirim butuh internet.' }, logErr: null };
    const logRow = {
      date: tx.date, employee: tx.employee, customer: tx.customer, service: tx.service,
      amount: tx.amount, payment_method: tx.payment_method, transaction_time: tx.transaction_time,
      reason, deleted_by: by, deleted_on: todayStr,
    };
    const { error: logErr } = await supabase.from('deleted_transactions').insert([logRow]);
    const { error } = await supabase.from('transactions').delete().eq('id', tx.id);
    if (!error) setTransactions(prev => prev.filter(t => t.id !== tx.id));
    refreshDeletedLog();
    return { error, logErr };
  };

  const handleDeleteTransaction = async (tx) => {
    if (role === 'owner') {
      const confirmDelete = window.confirm(`Owner: Yakin ingin menghapus transaksi atas nama "${tx.customer}" (${tx.service} - Rp ${tx.amount.toLocaleString()})?`);
      if (!confirmDelete) return;

      const { error, logErr } = await logAndDeleteTransaction(tx, 'Dihapus oleh owner', 'OWNER');
      if (error) alert('Gagal menghapus: ' + error.message);
      else alert('Transaksi berhasil dihapus oleh Owner.' + (logErr ? '\n(Catatan: log penghapusan belum tersimpan, jalankan SQL log dulu.)' : ''));
    } else if (role === 'karyawan') {
      const reason = prompt('Masukkan ALASAN mengapa transaksi ini harus dihapus (wajib diisi):');
      if (reason === null) return;
      if (!reason.trim()) {
        alert('Penghapusan dibatalkan. Alasan wajib diisi!');
        return;
      }

      const { error } = await logAndDeleteTransaction(tx, reason.trim(), `KAPSTER (${String(selectedEmployee || '?').toUpperCase()})`);
      if (error) alert('Gagal menghapus: ' + error.message);
      else alert(`Transaksi berhasil dihapus.\nAlasan: "${reason}"`);
    }
  };

  const handleAddExpenseRaw = async (e) => {
    e.preventDefault();
    if (!expenseDesc || !expenseAmount) return;
    
    const currentTime = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    const formattedDesc = `[${expenseSpender.toUpperCase()}${expensePayment === 'QRIS' ? '|QRIS' : ''}] ${expenseDesc}`;

    const newExp = {
      date: transactionDate,
      description: formattedDesc,
      amount: parseFloat(expenseAmount),
      expense_time: currentTime,
    };
    
    const res = await sendOrQueue('expenses', [newExp]);
    setExpenseDesc('');
    setExpenseAmount('');
    if (res.failedMsg) alert('Pengeluaran belum bisa dikirim: ' + res.failedMsg + '\nData aman di antrean HP. Ketuk bar kuning di atas untuk melihat.');
    else if (res.pending) alert(`✓ Pengeluaran tersimpan di HP pukul ${currentTime}. Akan terkirim otomatis saat sinyal kembali.`);
    else alert(`Pengeluaran berhasil dicatat pukul ${currentTime}!`);
  };

  const handleDeleteExpense = async (exp) => {
    const confirmDel = window.confirm(`Yakin ingin menghapus pengeluaran "${expText(exp)}" (Rp ${exp.amount.toLocaleString()})?`);
    if (!confirmDel) return;
    if (String(exp.id).startsWith('local-')) { dequeue(exp.client_id); return; }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { alert('Sedang offline. Menghapus data yang sudah terkirim butuh internet.'); return; }

    const { error } = await supabase.from('expenses').delete().eq('id', exp.id);
    if (error) alert('Gagal menghapus pengeluaran: ' + error.message);
    else alert('Pengeluaran berhasil dihapus.');
  };

  const refreshSavings = async () => {
    const { data } = await supabase.from('savings').select('*').order('created_at', { ascending: false });
    if (data) setSavings(data);
  };

  const handleAddSavingRaw = async (e) => {
    e.preventDefault();
    const formEl = e.target;
    const amount = angkaDariInput(formEl.savingAmount.value);
    if (!amount) return;
    
    const saverName = (formEl.savingName?.value || '').trim();
    const newSav = { date: transactionDate, amount: amount, saver_name: saverName || null };
    const res = await sendOrQueue('savings', [newSav]);
    formEl.reset();
    if (res.failedMsg) {
      if (/saver_name/i.test(res.failedMsg)) alert('Kolom nama tabungan belum ada di database.\nJalankan SQL ini sekali di Supabase (SQL Editor):\n\nalter table savings add column if not exists saver_name text;\n\nLalu ketuk bar kuning di atas > Kirim sekarang.');
      else alert('Tabungan belum bisa dikirim: ' + res.failedMsg + '\nData aman di antrean HP.');
    } else if (res.pending) alert('✓ Tabungan tersimpan di HP. Akan terkirim otomatis saat sinyal kembali.');
    else alert('Detail menabung berhasil ditambahkan!');
  };

  // Owner mengambil uang dari tabungan (darurat dll). Dicatat sebagai baris bernilai minus supaya riwayat tetap ada.
  const handleWithdrawSavingRaw = async (e) => {
    e.preventDefault();
    if (role !== 'owner') return;
    const formEl = e.target;
    const amount = angkaDariInput(formEl.withdrawAmount.value);
    if (!amount) return;
    if (amount > totalTabungan) {
      alert(`Nominal melebihi tabungan terkumpul (Rp ${totalTabungan.toLocaleString()}).`);
      return;
    }
    const reason = (formEl.withdrawReason?.value || '').trim();
    if (!window.confirm(`Ambil Rp ${amount.toLocaleString()} dari tabungan?\nTotal terkumpul akan menjadi Rp ${(totalTabungan - amount).toLocaleString()}.`)) return;
    const row = { date: transactionDate, amount: -amount, saver_name: reason ? `Diambil: ${reason}` : 'Diambil' };
    const res = await sendOrQueue('savings', [row]);
    formEl.reset();
    if (res.failedMsg) {
      if (/check|constraint|violates/i.test(res.failedMsg)) alert('Database menolak nominal minus.\nJalankan SQL ini sekali di Supabase (SQL Editor), lalu ketuk bar kuning > Kirim sekarang:\n\nalter table savings drop constraint if exists savings_amount_check;');
      else alert('Pengambilan belum bisa dikirim: ' + res.failedMsg + '\nData aman di antrean HP.');
    } else if (res.pending) alert('✓ Pengambilan tersimpan di HP. Akan terkirim otomatis saat sinyal kembali.');
    else alert('Pengambilan tabungan berhasil dicatat. Total terkumpul sudah berkurang.');
  };

  const handleDeleteSaving = async (sv) => {
    if (!window.confirm(sv.amount < 0 ? `Batalkan pengambilan tabungan Rp ${Math.abs(sv.amount).toLocaleString()} (${sv.date})? Total terkumpul akan bertambah lagi.` : `Hapus setoran tabungan Rp ${sv.amount.toLocaleString()} (${sv.date})?`)) return;
    if (String(sv.id).startsWith('local-')) { dequeue(sv.client_id); return; }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { alert('Sedang offline. Menghapus data yang sudah terkirim butuh internet.'); return; }
    const { error } = await supabase.from('savings').delete().eq('id', sv.id);
    if (error) alert('Gagal menghapus: ' + error.message);
    else await refreshSavings();
  };

  const handleTransactionSubmit = guarded(handleTransactionSubmitRaw);

  // ---- Mesin antrean offline ----
  const setQueue = (arr) => {
    queueRef.current = arr;
    setOfflineQueue(arr);
    try { localStorage.setItem(QUEUE_KEY, JSON.stringify(arr)); } catch (e) {}
  };
  const dequeue = (qid) => setQueue(queueRef.current.filter(q => q.qid !== qid));
  const markFailed = (qid, msg) => setQueue(queueRef.current.map(q => q.qid === qid ? { ...q, failed: msg } : q));

  const refreshAllData = async () => {
    try {
      const [txRes, expRes, savRes] = await Promise.all([
        supabase.from('transactions').select('*').order('created_at', { ascending: false }),
        supabase.from('expenses').select('*').order('created_at', { ascending: false }),
        supabase.from('savings').select('*').order('created_at', { ascending: false })
      ]);
      if (txRes.data) setTransactions(txRes.data);
      if (expRes.data) setExpenses(expRes.data);
      if (savRes.data) setSavings(savRes.data);
      cacheServerData({ tx: txRes.data, exp: expRes.data, sav: savRes.data });
    } catch (e) { /* abaikan, realtime / interval akan menyusul */ }
  };

  // Kirim 1 baris. client_id mencegah data tercatat ganda kalau pengiriman diulang.
  const sendRow = async (item) => {
    try {
      let r = await supabase.from(item.table).upsert([{ ...item.row, client_id: item.qid }], { onConflict: 'client_id', ignoreDuplicates: true });
      if (r.error && /client_id|ON CONFLICT/i.test(r.error.message || '')) {
        r = await supabase.from(item.table).insert([item.row]); // kolom client_id belum dibuat: kirim biasa
      }
      if (!r.error) return { ok: true };
      return { ok: false, retry: isRetryable(r), msg: r.error.message };
    } catch (e) {
      return { ok: false, retry: true, msg: String(e) };
    }
  };

  const flushQueue = async (retryFailed = false) => {
    if (flushingRef.current) return 0;
    flushingRef.current = true;
    setFlushingUi(true);
    const done = new Set();
    let sent = 0;
    try {
      while (true) {
        const item = queueRef.current.find(q => !done.has(q.qid) && (retryFailed || !q.failed));
        if (!item) break;
        done.add(item.qid);
        const res = await sendRow(item);
        if (res.ok) { dequeue(item.qid); sent++; }
        else if (res.retry) break; // jaringan bermasalah: berhenti, coba lagi nanti
        else markFailed(item.qid, res.msg);
      }
    } finally {
      flushingRef.current = false;
      setFlushingUi(false);
    }
    if (sent > 0) await refreshAllData();
    return sent;
  };

  // Simpan ke antrean HP dulu (aman walau aplikasi tertutup), lalu coba kirim.
  const sendOrQueue = async (table, rows) => {
    // Baris boleh membawa __qid (id tetap) supaya pengiriman ulang tidak membuat data ganda.
    const items = rows.map(r => { const { __qid, ...row } = r; return { qid: __qid || newQid(), table, row, createdAt: Date.now() }; });
    setQueue([...queueRef.current, ...items]);
    const qids = new Set(items.map(i => i.qid));
    await Promise.race([flushQueue(), sleep(7000)]);
    const left = queueRef.current.filter(q => qids.has(q.qid));
    const failed = left.find(q => q.failed);
    return { pending: left.length > 0 && !failed, failedMsg: failed ? failed.failed : null };
  };

  useEffect(() => {
    const goOnline = () => { setIsOnline(true); flushQueue(); fetchSettings(); };
    const goOffline = () => setIsOnline(false);
    const onVisible = () => { if (document.visibilityState === 'visible') flushQueue(); };
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    document.addEventListener('visibilitychange', onVisible);
    flushQueue();
    const timer = setInterval(() => { if (queueRef.current.some(q => !q.failed)) flushQueue(); }, 15000);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    };
  }, []);

  // Service worker: supaya aplikasi bisa dibuka tanpa internet (file public/sw.js)
  useEffect(() => {
    if (window.Capacitor?.isNativePlatform?.()) return; // di APK file sudah ada di dalam aplikasi, tidak perlu cache
    if (!('serviceWorker' in navigator) || window.location.protocol !== 'https:') return;
    navigator.serviceWorker.register('/sw.js')
      .then(() => navigator.serviceWorker.ready)
      .then(async () => {
        const cache = await caches.open('gc-barber-v1');
        const urls = performance.getEntriesByType('resource').map(r => r.name).filter(u => u.startsWith(location.origin));
        await Promise.allSettled([...new Set([location.origin + '/', ...urls])].map(u => cache.add(u)));
      })
      .catch(() => {});
  }, []);

  const queueLabel = (q) => {
    const rp = (n) => 'Rp ' + Number(n || 0).toLocaleString('id-ID');
    if (q.table === 'transactions') return `${String(q.row.employee || '').toUpperCase()} • ${q.row.service} • ${rp(q.row.amount)} (${q.row.payment_method})`;
    if (q.table === 'qris_masuk') return `QRIS masuk • ${rp(q.row.amount)} • ${q.row.received_time || ''}`;
    if (q.table === 'expenses') return `Pengeluaran • ${q.row.description} • ${rp(q.row.amount)}`;
    return `Tabungan • ${q.row.saver_name ? String(q.row.saver_name).toUpperCase() : 'Umum'} • ${rp(q.row.amount)}`;
  };

  // ---- Layar HP tetap menyala (Screen Wake Lock) ----
  const wakeLockRef = useRef(null);
  const [layarMenyala, setLayarMenyala] = useState(false);
  const layarInginMenyalaRef = useRef(false);

  const nyalakanLayar = async () => {
    layarInginMenyalaRef.current = true;
    try {
      if (!('wakeLock' in navigator)) {
        layarInginMenyalaRef.current = false;
        alert('HP/browser ini belum mendukung layar tetap menyala. Atur "Waktu layar mati" di pengaturan HP.');
        return;
      }
      const lock = await navigator.wakeLock.request('screen');
      wakeLockRef.current = lock;
      setLayarMenyala(true);
      lock.addEventListener('release', () => { if (wakeLockRef.current === lock) setLayarMenyala(false); });
    } catch (err) {
      console.log('Wake lock gagal', err);
      setLayarMenyala(false);
    }
  };

  const matikanLayar = async () => {
    layarInginMenyalaRef.current = false;
    try { await wakeLockRef.current?.release(); } catch (e) {}
    wakeLockRef.current = null;
    setLayarMenyala(false);
  };

  // Browser melepas wake lock saat aplikasi tidak tampil: minta lagi saat kembali tampil
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && layarInginMenyalaRef.current) nyalakanLayar();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  // Untuk kapster: aktif otomatis pada ketukan pertama (browser mewajibkan dipicu sentuhan), lepas saat keluar
  useEffect(() => {
    if (role !== 'karyawan') { if (layarInginMenyalaRef.current) matikanLayar(); return; }
    const onFirstTap = () => { if (!wakeLockRef.current) nyalakanLayar(); };
    window.addEventListener('pointerdown', onFirstTap, { once: true });
    return () => window.removeEventListener('pointerdown', onFirstTap);
  }, [role]);
  const handleAddExpense = guarded(handleAddExpenseRaw);

  // Laporan voucher: disimpan sebagai pengeluaran TUNAI atas nama kapster (awalan "VOUCHER PELANGGAN"),
  // sehingga otomatis mengurangi uang tunai di laci kapster itu pada tanggal tersebut.
  const handleAddVoucherRaw = async (e) => {
    e.preventDefault();
    const qty = parseInt(voucherQty, 10);
    const name = (voucherName || selectedEmployee || '').trim();
    if (!name) { alert('Pilih nama kapster dulu.'); return; }
    if (!qty || qty < 1 || qty > 50) { alert('Jumlah voucher harus 1 sampai 50.'); return; }
    const total = qty * VOUCHER_FEE;
    if (!window.confirm(`Catat ${qty} voucher atas nama ${name.toUpperCase()}?\nTunai ${name.toUpperCase()} berkurang Rp ${total.toLocaleString('id-ID')}.`)) return;
    const currentTime = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    const note = voucherNote.trim();
    const newExp = {
      date: transactionDate,
      description: `[${name.toUpperCase()}] VOUCHER PELANGGAN ${qty}x${note ? ' - ' + note : ''}`,
      amount: total,
      expense_time: currentTime,
    };
    const res = await sendOrQueue('expenses', [newExp]);
    setVoucherQty('1');
    setVoucherNote('');
    if (res.failedMsg) alert('Laporan voucher belum bisa dikirim: ' + res.failedMsg + '\nData aman di antrean HP. Ketuk bar kuning di atas untuk melihat.');
    else if (res.pending) alert(`✓ Voucher tersimpan di HP pukul ${currentTime}. Akan terkirim otomatis saat sinyal kembali.`);
    else alert(`Voucher berhasil dilaporkan pukul ${currentTime}. Tunai berkurang Rp ${total.toLocaleString('id-ID')}.`);
  };
  const handleAddVoucher = guarded(handleAddVoucherRaw);
  const handleAddSaving = guarded(handleAddSavingRaw);
  const handleWithdrawSaving = guarded(handleWithdrawSavingRaw);

  const handleAddService = async (e) => {
    e.preventDefault();
    const name = e.target.serviceName.value;
    const price = angkaDariInput(e.target.servicePrice.value);
    if (!name || !price) return;
    
    const { error } = await supabase.from('services').insert([{ name, price }]);
    if (error) alert('Gagal menambah layanan: ' + error.message);
    else {
      e.target.reset();
      alert('Layanan berhasil ditambahkan!');
    }
  };
  
  const handleDeleteService = async (id) => {
      const confirmDel = window.confirm('Yakin ingin menghapus layanan ini?');
      if (!confirmDel) return;
      const { error } = await supabase.from('services').delete().eq('id', id);
      if (error) alert('Gagal menghapus layanan: ' + error.message);
  }

  // Ubah nama / harga layanan tanpa menghapusnya. Transaksi lama tidak berubah (nama & nominalnya sudah tersimpan di transaksi).
  const handleSaveService = async () => {
    if (!editSvc || savingSvc) return;
    const name = String(editSvc.name || '').trim();
    const price = angkaDariInput(editSvc.price);
    if (!name || !price) { alert('Nama dan harga layanan harus diisi.'); return; }
    setSavingSvc(true);
    const { data, error } = await supabase.from('services').update({ name, price }).eq('id', editSvc.id).select();
    setSavingSvc(false);
    const petunjuk = '\n\nIzin edit layanan belum diatur. Jalankan file migrasi-edit-layanan.sql di Supabase (SQL Editor).';
    if (error) {
      alert('Gagal menyimpan layanan: ' + (error.message || 'tidak diketahui') + (error.code === '42501' ? petunjuk : ''));
      return;
    }
    if (!data || data.length === 0) {
      alert('Perubahan tidak tersimpan.' + petunjuk);
      return;
    }
    setServices(prev => prev.map(sv => sv.id === editSvc.id ? { ...sv, ...data[0] } : sv));
    setEditSvc(null);
  };

  const handleAddBarber = async (e) => {
    e.preventDefault();
    const name = newBarberName.trim().toLowerCase();
    if (!name) return;
    if (employees.some(emp => emp.name === name)) { alert('Nama kapster sudah ada!'); return; }
    const updated = [...employees, { name, ratio: newBarberRatio, active: true, ownerRole: false }];
    if (!(await saveSetting('employees', updated))) return;
    setEmployees(updated);
    setNewBarberName('');
    setShowAddBarberModal(false);
    alert('Kapster berhasil ditambahkan!');
  };

  const handleEditRatio = async (index) => {
    const emp = employees[index];
    const newRatio = window.prompt(`Edit skema bagi hasil untuk ${emp.name.toUpperCase()} (Contoh: 60/40, 70/30, 80/20, 100/0):`, emp.ratio);
    if (newRatio && newRatio.trim()) {
      const updated = employees.map((e, i) => (i === index ? { ...e, ratio: newRatio.trim() } : e));
      if (!(await saveSetting('employees', updated))) return;
      setEmployees(updated);
      alert(`Skema ${emp.name.toUpperCase()} berhasil diubah ke ${newRatio.trim()}!`);
    }
  };

  const toggleBarberActive = async (index) => {
    const updated = employees.map((e, i) => (i === index ? { ...e, active: !e.active } : e));
    if (!(await saveSetting('employees', updated))) return;
    setEmployees(updated);
  };

  const deleteBarber = async (index) => {
    if (employees.length <= 1) {
      alert('Minimal harus ada 1 kapster!');
      return;
    }
    const confirmDel = window.confirm(`Yakin ingin menghapus kapster "${employees[index].name}"?`);
    if (!confirmDel) return;
    const updated = employees.filter((_, i) => i !== index);
    if (!(await saveSetting('employees', updated))) return;
    setEmployees(updated);
  };

  const toggleCanViewOtherEarnings = async () => {
    const next = !canViewOtherEarnings;
    if (!(await saveSetting('can_view_other_earnings', next))) return;
    setCanViewOtherEarnings(next);
  };

  const handleSaveWaNumber = async () => {
    const val = waInput.trim();
    if (!/^[0-9+]{8,16}$/.test(val)) { alert('Nomor WhatsApp tidak valid (angka saja, 8-16 digit).'); return; }
    if (!(await saveSetting('wa_number', val))) return;
    setWaNumber(val);
    alert('Nomor WhatsApp berhasil disimpan!');
  };

  const handleChangePin = async () => {
    const input = document.getElementById('newPinInput');
    const val = input ? input.value : '';
    if (!/^[0-9]{4,6}$/.test(val)) {
      alert('PIN harus 4-6 digit angka!');
      return;
    }
    try {
      const { data, error } = await supabase.rpc('change_owner_pin', { p_old: verifiedPin, p_new: val });
      if (error || data !== true) {
        alert('PIN gagal diperbarui' + (error ? ': ' + error.message : ' (ditolak server). Keluar lalu masuk Owner lagi.'));
        return;
      }
      setVerifiedPin(val);
      alert('PIN Owner berhasil diperbarui dan tersimpan di server! Gunakan PIN baru ini untuk login berikutnya.');
      setSettingView('main');
    } catch (e) {
      alert('PIN gagal diperbarui: tidak bisa terhubung ke server.');
    }
  };

  const handleOwnerLogin = async (e) => {
    e.preventDefault();
    if (pinChecking) return;
    setPinChecking(true);
    try {
      const { data, error } = await supabase.rpc('verify_owner_pin', { p_pin: ownerPinInput });
      if (error) {
        alert('Tidak bisa memeriksa PIN: ' + error.message);
      } else if (data === true) {
        setVerifiedPin(ownerPinInput);
        setOwnerPinInput('');
        setShowOwnerPin(false);
        setShowOffice(false);
        setRole('owner');
        setActiveTab('pos');
        fetchSettings();
        return;
      } else {
        alert('PIN Salah! (5x salah = terkunci 2 menit)');
        setOwnerPinInput('');
      }
    } catch (err) {
      alert('Tidak bisa terhubung ke server. Cek internet lalu coba lagi.');
    } finally {
      setPinChecking(false);
    }
  };

  // ---- Laporan lengkap untuk Excel & WhatsApp (periode: harian / mingguan / bulanan / semua) ----
  const inRangeByDate = (dateStr, range) => inPeriod(dateStr, range, selectedDate);

  const buildReport = (range) => {
    const tx = transactions.filter(t => inRangeByDate(t.date, range));
    const exp = expenses.filter(e => inRangeByDate(e.date, range));
    const sav = savings.filter(x => inRangeByDate(x.date, range));
    const sum = (arr) => arr.reduce((a, x) => a + x.amount, 0);
    const inT = sum(tx.filter(t => t.payment_method !== 'QRIS')), inQ = sum(tx.filter(t => t.payment_method === 'QRIS'));
    const outT = sum(exp.filter(e => expMethod(e) === 'Tunai')), outQ = sum(exp.filter(e => expMethod(e) === 'QRIS'));
    // Pengeluaran dikelompokkan: OWNER, KAPSTER (semua nama kapster), UMUM (kebutuhan toko)
    const grp = (list) => ({ tunai: sum(list.filter(e => expMethod(e) === 'Tunai')), qris: sum(list.filter(e => expMethod(e) === 'QRIS')), total: sum(list), count: list.length });
    const kel = {
      OWNER: grp(exp.filter(e => expGroup(e) === 'OWNER')),
      KAPSTER: grp(exp.filter(e => expGroup(e) === 'KAPSTER')),
      UMUM: grp(exp.filter(e => expGroup(e) === 'UMUM')),
    };
    const orangMap = {};
    exp.forEach(e => { const n = expSpender(e); (orangMap[n] = orangMap[n] || []).push(e); });
    const perOrang = Object.entries(orangMap).map(([name, list]) => ({ name, kelompok: expGroup(list[0]), ...grp(list) })).sort((a, b) => b.total - a.total);
    const outOwner = kel.OWNER.total, outKapster = kel.KAPSTER.total, outUmum = kel.UMUM.total;
    const tabungan = sum(sav);
    const vExp = exp.filter(e => isVoucherDesc(e.description));
    const voucherCount = vExp.reduce((a, e) => a + voucherQtyOf(e.description), 0);
    const voucherTotal = sum(vExp);

    const names = [...employees.map(e => e.name)];
    tx.forEach(t => { if (t.employee && !names.some(n => n.toLowerCase() === t.employee.toLowerCase())) names.push(t.employee); });
    const perKapster = names.map(name => {
      const emp = employees.find(e => e.name.toLowerCase() === name.toLowerCase());
      const etx = tx.filter(t => (t.employee || '').toLowerCase() === name.toLowerCase());
      const eexp = exp.filter(e => expSpender(e) === name.toUpperCase());
      const evou = eexp.filter(e => isVoucherDesc(e.description));
      const vCount = evou.reduce((a, e) => a + voucherQtyOf(e.description), 0), vTotal = sum(evou);
      const services = {}, addons = {};
      etx.forEach(t => {
        const parts = (t.service || '').split('+');
        const main = parts[0].trim();
        if (main) services[main] = (services[main] || 0) + 1;
        parts.slice(1).join(',').split(',').map(x => x.trim()).filter(Boolean).forEach(ad => {
          const m = /^(.*?)\s*\((\d+)x\)$/.exec(ad);
          const nm = m ? m[1].trim() : ad; const q = m ? parseInt(m[2], 10) : 1;
          addons[nm] = (addons[nm] || 0) + q;
        });
      });
      const tunai = sum(etx.filter(t => t.payment_method !== 'QRIS')), qris = sum(etx.filter(t => t.payment_method === 'QRIS'));
      const expTunai = sum(eexp.filter(e => expMethod(e) === 'Tunai')), expQris = sum(eexp.filter(e => expMethod(e) === 'QRIS'));
      const ratio = emp ? emp.ratio : '-';
      const pct = emp ? (parseFloat((emp.ratio || '').split('/')[0]) || 60) : 0;
      return { name, count: etx.length, services, addons, tunai, qris, omset: tunai + qris, expTunai, expQris, expTotal: expTunai + expQris, vCount, vTotal, ratio, share: ((tunai + qris) * pct) / 100 };
    }).filter(k => k.count > 0 || k.expTotal > 0 || employees.some(e => e.name.toLowerCase() === k.name.toLowerCase() && e.active));
    // Kepala = jumlah transaksi. Gaji = bagi hasil seluruh kapster. Bersih ruko = omset - semua pengeluaran - gaji.
    const totalKepala = tx.length;
    const totalGaji = perKapster.reduce((a, k) => a + k.share, 0);
    const bersihRuko = inT + inQ - (outT + outQ) - totalGaji;
    return { tx, exp, sav, inT, inQ, outT, outQ, outOwner, outKapster, outUmum, kel, perOrang, tabungan, voucherCount, voucherTotal, vExp, perKapster, totalKepala, totalGaji, bersihRuko };
  };

  const fmtCounts = (obj, plus) => Object.entries(obj).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).map(([n, q]) => `${plus ? '+ ' : ''}${n} ${q}x`).join(', ');

  // ---- CADANGAN LENGKAP ----
  // Membaca LANGSUNG dari server, 1000 baris per halaman (batas bawaan Supabase), tidak bergantung pada data yang sedang tampil di layar.
  // Semua tabel disimpan mentah (nama kolom sama dengan di database) sehingga bisa dipulihkan lewat Import CSV di Supabase.
  // Tanda "sudah dicadangkan" hanya dipasang bila SEMUA tabel terunduh dan jumlah barisnya cocok dengan hitungan server.
  const exportFullBackup = async () => {
    if (backingUp) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { alert('Sedang offline. Cadangan lengkap butuh internet.'); return; }
    setBackingUp(true);
    const PAGE = 1000;
    const TABLES = [
      { table: 'transactions', order: ['id', 'created_at'] },
      { table: 'expenses', order: ['id', 'created_at'] },
      { table: 'savings', order: ['id', 'created_at'] },
      { table: 'services', order: ['id', 'created_at'] },
      { table: 'employees', order: ['id', 'name'] },
      { table: 'deleted_transactions', order: ['id', 'created_at'] },
      { table: 'qris_masuk', order: ['id', 'created_at'] },
      { table: 'settings', order: ['key'], skipKey: 'bg_image' }, // gambar latar (besar) tidak ikut
    ];
    const fetchAll = async ({ table, order, skipKey }) => {
      let lastErr = null;
      for (const col of order) {
        let rows = [], failed = false;
        for (let from = 0; ; from += PAGE) {
          let q = supabase.from(table).select('*');
          if (skipKey) q = q.neq('key', skipKey);
          const { data, error } = await q.order(col, { ascending: true }).range(from, from + PAGE - 1);
          if (error) { lastErr = error; failed = true; break; }
          rows = rows.concat(data || []);
          if (!data || data.length < PAGE) break;
        }
        if (!failed) {
          let cq = supabase.from(table).select('*', { count: 'exact', head: true });
          if (skipKey) cq = cq.neq('key', skipKey);
          const { count } = await cq;
          return { rows, count: typeof count === 'number' ? count : null };
        }
      }
      throw new Error((lastErr && lastErr.message) || 'gagal membaca');
    };
    const flat = (rows) => rows.map((r) => {
      const o = {};
      Object.keys(r).forEach((k) => {
        let v = r[k];
        if (v !== null && typeof v === 'object') v = JSON.stringify(v);
        if (typeof v === 'string' && v.length > 32000) v = v.slice(0, 32000);
        o[k] = v;
      });
      return o;
    });
    try {
      const wb = XLSX.utils.book_new();
      const info = [{ Tabel: 'WAKTU CADANGAN (WIB)', Baris: new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }), Status: '' }];
      const problems = [];
      for (const t of TABLES) {
        try {
          const { rows, count } = await fetchAll(t);
          const match = count === null || count === rows.length;
          if (!match) problems.push(`${t.table}: terunduh ${rows.length} dari ${count} baris`);
          XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.length ? flat(rows) : [{ info: '(tabel kosong)' }]), t.table);
          info.push({ Tabel: t.table, Baris: rows.length, Status: match ? 'OK' : `TIDAK LENGKAP (server: ${count})` });
        } catch (e) {
          problems.push(`${t.table}: ${e.message}`);
          info.push({ Tabel: t.table, Baris: 0, Status: 'GAGAL: ' + e.message });
        }
      }
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(info), 'INFO');
      wb.SheetNames = ['INFO', ...wb.SheetNames.filter((n) => n !== 'INFO')];
      const d = wibDate();
      XLSX.writeFile(wb, `Cadangan_Lengkap_GCBangAll_${d}.xlsx`);
      if (problems.length === 0) {
        try { localStorage.setItem(BACKUP_KEY, d); localStorage.removeItem(SNOOZE_KEY); } catch (e) {}
        setLastBackup(d); setBackupSnooze('');
        alert('Cadangan LENGKAP berhasil diunduh (semua tabel, semua baris). Simpan file Excel-nya di tempat aman (Google Drive / kirim ke email sendiri).');
      } else {
        alert('Cadangan BELUM lengkap, jadi belum ditandai selesai:\n• ' + problems.join('\n• ') + '\n\nCoba lagi saat sinyal bagus. Sheet INFO di file menjelaskan detailnya.');
      }
    } catch (e) {
      alert('Gagal membuat cadangan: ' + (e && e.message ? e.message : e));
    } finally {
      setBackingUp(false);
    }
  };

  const exportToExcel = (rangeArg) => {
    const range = typeof rangeArg === 'string' ? rangeArg : exportRange;
    const r = buildReport(range);
    const totalIn = r.inT + r.inQ, totalOut = r.outT + r.outQ;
    const periodText = `${range === 'semua' ? 'Semua data' : periodName(range)} • ${periodLabel(range, selectedDate)}`;

    // Sheet 1: Ringkasan (tunai & QRIS dipisah)
    const ringkasan = [
      { "Keterangan": "LAPORAN REKAP GC BANG ALL", "Tunai": '', "QRIS": '', "Total": '' },
      { "Keterangan": `Periode: ${periodText}`, "Tunai": '', "QRIS": '', "Total": '' },
      {},
      { "Keterangan": "Pendapatan (omset)", "Tunai": r.inT, "QRIS": r.inQ, "Total": totalIn },
      { "Keterangan": "Pengeluaran", "Tunai": r.outT, "QRIS": r.outQ, "Total": totalOut },
      { "Keterangan": "PENDAPATAN BERSIH (omset - pengeluaran, sebelum gaji)", "Tunai": r.inT - r.outT, "QRIS": r.inQ - r.outQ, "Total": totalIn - totalOut },
      { "Keterangan": "Gaji / bagi hasil seluruh kapster", "Tunai": '', "QRIS": '', "Total": r.totalGaji },
      { "Keterangan": "PENDAPATAN BERSIH RUKO (setelah pengeluaran & gaji)", "Tunai": '', "QRIS": '', "Total": r.bersihRuko },
      { "Keterangan": "TOTAL KEPALA DIPOTONG", "Tunai": '', "QRIS": '', "Total": r.totalKepala },
      {},
      { "Keterangan": "  Pengeluaran Owner", "Tunai": r.kel.OWNER.tunai, "QRIS": r.kel.OWNER.qris, "Total": r.kel.OWNER.total },
      { "Keterangan": "  Pengeluaran Kapster (semua kapster)", "Tunai": r.kel.KAPSTER.tunai, "QRIS": r.kel.KAPSTER.qris, "Total": r.kel.KAPSTER.total },
      { "Keterangan": "  Pengeluaran Operasional Toko", "Tunai": r.kel.UMUM.tunai, "QRIS": r.kel.UMUM.qris, "Total": r.kel.UMUM.total },
      { "Keterangan": "Voucher pelanggan (jumlah voucher)", "Tunai": '', "QRIS": '', "Total": r.voucherCount },
      { "Keterangan": "Voucher pelanggan (total tunai, sudah termasuk di Pengeluaran)", "Tunai": r.voucherTotal, "QRIS": '', "Total": r.voucherTotal },
      {},
      { "Keterangan": "Tabungan Ruko (setoran periode ini)", "Tunai": '', "QRIS": '', "Total": r.tabungan },
      { "Keterangan": "Sisa Tunai (tunai - pengeluaran tunai - tabungan)", "Tunai": r.inT - r.outT - r.tabungan, "QRIS": '', "Total": '' },
      { "Keterangan": "Jumlah transaksi (kepala)", "Tunai": '', "QRIS": '', "Total": r.tx.length },
    ];
    const wsRingkasan = XLSX.utils.json_to_sheet(ringkasan);
    wsRingkasan['!cols'] = [{ wch: 64 }, { wch: 16 }, { wch: 16 }, { wch: 18 }];

    // Sheet 2: Per Kapster
    const perK = r.perKapster.map(k => ({
      "Kapster": k.name.toUpperCase(),
      "Jumlah Kepala": k.count,
      "Rincian Layanan": fmtCounts(k.services) || '-',
      "Tambahan": fmtCounts(k.addons) || '-',
      "Pendapatan Tunai": k.tunai,
      "Pendapatan QRIS": k.qris,
      "Total Omset": k.omset,
      "Pengeluaran Tunai": k.expTunai,
      "Pengeluaran QRIS": k.expQris,
      "Total Pengeluaran": k.expTotal,
      "Voucher (jumlah)": k.vCount,
      "Voucher (Rp, termasuk di pengeluaran)": k.vTotal,
      "Bersih": k.omset - k.expTotal,
      "Skema": k.ratio,
      "Estimasi Bagi Hasil": k.share,
    }));
    perK.push({});
    perK.push({
      "Kapster": "TOTAL", "Jumlah Kepala": r.tx.length, "Pendapatan Tunai": r.inT, "Pendapatan QRIS": r.inQ, "Total Omset": totalIn,
      "Pengeluaran Tunai": r.perKapster.reduce((a, k) => a + k.expTunai, 0), "Pengeluaran QRIS": r.perKapster.reduce((a, k) => a + k.expQris, 0),
      "Total Pengeluaran": r.perKapster.reduce((a, k) => a + k.expTotal, 0),
      "Voucher (jumlah)": r.voucherCount, "Voucher (Rp, termasuk di pengeluaran)": r.voucherTotal,
    });
    const wsPerK = XLSX.utils.json_to_sheet(perK);
    wsPerK['!cols'] = [{ wch: 14 }, { wch: 14 }, { wch: 40 }, { wch: 30 }, ...Array(11).fill({ wch: 18 })];

    // Sheet 3: Rincian Layanan (kapster x layanan x jumlah)
    const layanan = [];
    r.perKapster.forEach(k => {
      Object.entries(k.services).forEach(([n, q]) => layanan.push({ "Kapster": k.name.toUpperCase(), "Layanan": n, "Jumlah": q }));
      Object.entries(k.addons).forEach(([n, q]) => layanan.push({ "Kapster": k.name.toUpperCase(), "Layanan": `+ ${n} (tambahan)`, "Jumlah": q }));
    });
    const wsLayanan = XLSX.utils.json_to_sheet(layanan.length ? layanan : [{ "Kapster": '-', "Layanan": '-', "Jumlah": 0 }]);
    wsLayanan['!cols'] = [{ wch: 14 }, { wch: 34 }, { wch: 10 }];

    // Sheet 4 & 5: Transaksi dan Pengeluaran (seperti sebelumnya)
    const txData = r.tx.map(t => ({
      "Tanggal": t.date, "Jam": t.transaction_time || '-', "Kapster": t.employee, "Pelanggan": t.customer,
      "Layanan": t.service, "Nominal": t.amount, "Pembayaran": t.payment_method
    }));
    txData.push({});
    txData.push({ "Tanggal": "TOTAL OMSET", "Nominal": totalIn });
    txData.push({ "Tanggal": "TOTAL PENGELUARAN", "Nominal": totalOut });
    txData.push({ "Tanggal": "PENDAPATAN BERSIH", "Nominal": totalIn - totalOut });

    const KEL_LABEL = { OWNER: 'Owner', KAPSTER: 'Kapster', UMUM: 'Operasional Toko' };
    const expSorted = [...r.exp].sort((x, y) => (x.date || '').localeCompare(y.date || '') || (x.expense_time || '').localeCompare(y.expense_time || ''));
    const expData = expSorted.map(e => ({
      "Tanggal": e.date, "Jam": e.expense_time || '-', "Kelompok": KEL_LABEL[expGroup(e)], "Oleh": expSpender(e),
      "Keterangan": expReason(e), "Metode": expMethod(e), "Nominal": e.amount
    }));
    expData.push({});
    ['OWNER', 'KAPSTER', 'UMUM'].forEach(k => expData.push({ "Tanggal": `SUBTOTAL ${KEL_LABEL[k].toUpperCase()}`, "Nominal": r.kel[k].total }));
    expData.push({ "Tanggal": "TOTAL PENGELUARAN", "Nominal": totalOut });
    const wsExp = XLSX.utils.json_to_sheet(expData);
    wsExp['!cols'] = [{ wch: 20 }, { wch: 8 }, { wch: 11 }, { wch: 14 }, { wch: 40 }, { wch: 9 }, { wch: 16 }];

    // Sheet "Rekap Pengeluaran": total pengeluaran Owner, Kapster, Umum + perbandingan harian / mingguan / bulanan
    const rk = [];
    rk.push(['REKAP TOTAL PENGELUARAN — OWNER, KAPSTER & OPERASIONAL TOKO']);
    rk.push(['Periode', periodText]);
    rk.push([]);
    rk.push(['Kelompok', 'Oleh', 'Jumlah Item', 'Tunai', 'QRIS', 'Total']);
    ['OWNER', 'KAPSTER', 'UMUM'].forEach(k => {
      const orang = r.perOrang.filter(o => o.kelompok === k);
      orang.forEach(o => rk.push([KEL_LABEL[k], o.name, o.count, o.tunai, o.qris, o.total]));
      if (orang.length === 0) rk.push([KEL_LABEL[k], '-', 0, 0, 0, 0]);
      rk.push([`Subtotal ${KEL_LABEL[k]}`, '', r.kel[k].count, r.kel[k].tunai, r.kel[k].qris, r.kel[k].total]);
      rk.push([]);
    });
    rk.push(['TOTAL SEMUA PENGELUARAN', '', r.exp.length, r.outT, r.outQ, totalOut]);
    rk.push([]);
    rk.push([`PERBANDINGAN PERIODE (acuan ${fmtTgl(selectedDate)})`]);
    rk.push(['Periode', 'Rentang tanggal', 'Owner', 'Kapster', 'Operasional Toko', 'Total']);
    withAtur(['harian', 'mingguan', 'bulanan'], range).forEach(pr => {
      const x = expSplit(pr, selectedDate);
      rk.push([periodName(pr), periodLabel(pr, selectedDate), x.owner, x.kapster, x.umum, x.total]);
    });
    const wsRekapExp = XLSX.utils.aoa_to_sheet(rk);
    wsRekapExp['!cols'] = [{ wch: 28 }, { wch: 26 }, { wch: 14 }, { wch: 16 }, { wch: 16 }, { wch: 18 }];

    const vouData = r.vExp.map(e => ({
      "Tanggal": e.date, "Jam": e.expense_time || '-', "Kapster": expSpender(e), "Jumlah Voucher": voucherQtyOf(e.description),
      "Catatan": voucherNoteOf(e.description) || '-', "Nominal (tunai)": e.amount
    }));
    if (vouData.length === 0) vouData.push({ "Tanggal": '-', "Jam": '-', "Kapster": '-', "Jumlah Voucher": 0, "Catatan": 'Tidak ada voucher pada periode ini', "Nominal (tunai)": 0 });
    else { vouData.push({}); vouData.push({ "Tanggal": "TOTAL VOUCHER", "Jumlah Voucher": r.voucherCount, "Nominal (tunai)": r.voucherTotal }); }
    const wsVou = XLSX.utils.json_to_sheet(vouData);
    wsVou['!cols'] = [{ wch: 16 }, { wch: 8 }, { wch: 14 }, { wch: 16 }, { wch: 36 }, { wch: 16 }];

    const savData = r.sav.map(x => ({ "Tanggal": x.date, "Nama": x.saver_name || "Umum", "Nominal": x.amount }));
    savData.push({});
    savData.push({ "Tanggal": "TOTAL SETORAN PERIODE", "Nominal": r.tabungan });
    savData.push({ "Tanggal": "TOTAL TERKUMPUL (SEMUA)", "Nominal": totalTabungan });
    savData.push({ "Tanggal": "TARGET", "Nominal": targetTabungan });

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, wsRingkasan, "Ringkasan");
    XLSX.utils.book_append_sheet(wb, wsRekapExp, "Rekap Pengeluaran");
    XLSX.utils.book_append_sheet(wb, wsPerK, "Per Kapster");
    XLSX.utils.book_append_sheet(wb, wsLayanan, "Rincian Layanan");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(txData), "Transaksi");
    XLSX.utils.book_append_sheet(wb, wsExp, "Pengeluaran");
    XLSX.utils.book_append_sheet(wb, wsVou, "Voucher");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(savData), "Tabungan");

    // Angka tampil dengan pemisah ribuan di semua sheet
    Object.values(wb.Sheets).forEach(ws => Object.keys(ws).forEach(k => { if (k[0] !== '!' && ws[k].t === 'n') ws[k].z = '#,##0'; }));
    const rg = range === 'semua' ? { start: 'semua', end: selectedDate } : periodRange(range, selectedDate);
    XLSX.writeFile(wb, `Laporan_RekapGCBangAll_${range === 'atur' ? 'rentang' : range}_${rg.start === rg.end ? rg.start : rg.start + '_sd_' + rg.end}.xlsx`);
    if (range === 'semua') {
      // Ini LAPORAN (ringkasan dari data yang sedang tampil), bukan cadangan lengkap: tidak menandai "sudah dicadangkan".
      alert('Laporan semua data diunduh. Untuk CADANGAN lengkap (termasuk layanan, kapster, log hapus), pakai tombol "Cadangkan SEMUA Data".');
    }
  };

  // Simpan/bagikan PDF: di APK lewat menu bagikan HP, di browser lewat unduhan biasa
  const simpanPdf = async (bytes, fileName) => {
    const downloadWeb = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      a.download = fileName;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    };
    if (window.Capacitor?.isNativePlatform?.()) {
      // Di APK, unduhan biasa tidak tersimpan ke HP. Simpan dulu, lalu buka menu bagikan (Simpan ke File / WhatsApp / Drive, dll).
      const cap = window.Capacitor;
      if (cap.isPluginAvailable && (!cap.isPluginAvailable('Filesystem') || !cap.isPluginAvailable('Share'))) {
        alert('APK di HP ini versi lama, belum punya fitur simpan/bagikan file.\n\nSolusi: build ulang APK lewat GitHub Actions (Build APK Android), lalu install APK barunya. Setelah itu tombol PDF akan membuka menu bagikan.');
        return;
      }
      try {
        let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        const saved = await Filesystem.writeFile({ path: fileName, data: btoa(bin), directory: Directory.Cache });
        await Share.share({ title: fileName, text: 'Laporan GC Barber', url: saved.uri, dialogTitle: 'Simpan / kirim laporan PDF' });
      } catch (err) {
        const msg = String((err && err.message) || err || '');
        if (/cancel|dismiss/i.test(msg)) return; // pengguna menutup menu bagikan
        alert('PDF dibuat tetapi gagal dibagikan: ' + msg + '\n\nKalau pesan ini menyebut "not implemented", build ulang APK dulu.');
      }
    } else {
      // Browser HP/komputer: bila bisa, buka menu bagikan; kalau tidak, unduh biasa
      const file = new File([bytes], fileName, { type: 'application/pdf' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: fileName }); }
        catch (err) { if (!(err && err.name === 'AbortError')) downloadWeb(); }
      } else downloadWeb();
      alert('PDF laporan siap.');
    }
  };

  // ---- PDF laporan rapi: ringkasan, perbandingan periode, grafik tren, kas, pengeluaran, kapster ----
  const [pdfBusy, setPdfBusy] = useState(false);
  const exportToPdf = async () => {
    if (pdfBusy) return;
    setPdfBusy(true);
    try {
      const range = exportRange;
      const cmp = buildCompare(range, selectedDate);
      const rep = buildReport(range);
      const pk = cmp.pr && cmp.prev ? omsetPerKapster(transactions, cmp.pr.start, cmp.pr.end) : null;
      const kapster = rep.perKapster.filter(k => k.count > 0 || k.expTotal > 0).map(k => ({
        name: k.name, count: k.count, omset: k.omset, tunai: k.tunai, qris: k.qris, expTotal: k.expTotal, ratio: k.ratio, share: k.share,
        dOmset: pk ? delta(k.omset, (pk[k.name.toLowerCase()] || { omset: 0 }).omset) : null,
      }));
      let logoBytes = null;
      try { const r = await fetch(logo); if (r.ok) logoBytes = new Uint8Array(await r.arrayBuffer()); } catch (e) {}
      const bytes = await buatLaporanPdf({
        title: 'Laporan Keuangan', shopName: 'GC Barber',
        periodName: range === 'atur' ? 'Rentang tanggal' : range === 'semua' ? 'Semua data' : periodName(range),
        periodLabel: range === 'semua' ? labelRentang(cmp.start, cmp.end) : periodLabel(range, selectedDate),
        prevLabel: cmp.pr ? labelRentang(cmp.pr.start, cmp.pr.end) : '',
        generatedAt: new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()) + ' WIB',
        cur: cmp.cur, prev: cmp.prev, dOmset: cmp.dOmset, dExp: cmp.dExp, dNet: cmp.dNet, dCount: cmp.dCount, dAvg: cmp.dAvg, dGaji: cmp.dGaji, dRuko: cmp.dRuko,
        trend: cmp.trend, kel: rep.kel, kapster,
        layanan: topLayanan(transactions, cmp.start, cmp.end),
        voucher: { count: rep.voucherCount, total: rep.voucherTotal },
        logoBytes,
      });
      const fileName = `Laporan_GCBarber_${range === 'atur' ? 'rentang' : range}_${cmp.start === cmp.end ? cmp.start : cmp.start + '_sd_' + cmp.end}.pdf`;
      await simpanPdf(bytes, fileName);
    } catch (e) {
      alert('PDF gagal dibuat: ' + (e && e.message ? e.message : e));
    } finally { setPdfBusy(false); }
  };

  // ---- PDF Total Gaji Kapster: ringkasan gaji + jumlah layanan, mengikuti periode di tab Gaji ----
  const [gajiPdfBusy, setGajiPdfBusy] = useState(false);
  const exportGajiPdf = async () => {
    if (gajiPdfBusy) return;
    setGajiPdfBusy(true);
    try {
      const range = gajiFilter;
      const cmp = buildCompare(range, selectedDate);
      const rep = buildReport(range);
      const kapster = rep.perKapster.filter(k => k.count > 0 || employees.some(e => e.active && e.name.toLowerCase() === k.name.toLowerCase())).map(k => ({
        name: k.name, ratio: k.ratio, count: k.count, omset: k.omset, gaji: k.share, services: k.services, addons: k.addons,
      }));
      let logoBytes = null;
      try { const r = await fetch(logo); if (r.ok) logoBytes = new Uint8Array(await r.arrayBuffer()); } catch (e) {}
      const bytes = await buatGajiPdf({
        shopName: 'GC Barber',
        periodName: range === 'atur' ? 'Rentang tanggal' : range === 'semua' ? 'Semua data' : periodName(range),
        periodLabel: range === 'semua' ? labelRentang(cmp.start, cmp.end) : periodLabel(range, selectedDate),
        days: diffDays(cmp.start, cmp.end) + 1,
        generatedAt: new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()) + ' WIB',
        kapster, logoBytes,
      });
      await simpanPdf(bytes, `Gaji_Kapster_GCBarber_${cmp.start === cmp.end ? cmp.start : cmp.start + '_sd_' + cmp.end}.pdf`);
    } catch (e) {
      alert('PDF gaji gagal dibuat: ' + (e && e.message ? e.message : e));
    } finally { setGajiPdfBusy(false); }
  };

  const sendReportWA = () => {
    const r = buildReport(exportRange);
    const rp = (n) => `Rp ${Number(n).toLocaleString('id-ID')}`;
    const totalIn = r.inT + r.inQ, totalOut = r.outT + r.outQ;
    const rangeName = exportRange === 'semua' ? 'SEMUA DATA' : periodName(exportRange).toUpperCase();
    let m = `*LAPORAN ${rangeName} — REKAP GC BANG ALL*\n`;
    m += `📅 ${periodLabel(exportRange, selectedDate)}${exportRange === 'mingguan' ? ' (7 hari terakhir)' : ''}\n`;
    m += `---------------------------\n`;
    m += `💰 *PENDAPATAN*\n`;
    m += `• Tunai: ${rp(r.inT)}\n• QRIS: ${rp(r.inQ)}\n• Total: ${rp(totalIn)}\n\n`;
    m += `📉 *TOTAL PENGELUARAN: ${rp(totalOut)}*\n`;
    m += `• Tunai: ${rp(r.outT)} | QRIS: ${rp(r.outQ)}\n`;
    m += `👑 Owner: ${rp(r.kel.OWNER.total)}\n`;
    m += `✂️ Kapster: ${rp(r.kel.KAPSTER.total)}\n`;
    r.perOrang.filter(o => o.kelompok === 'KAPSTER').forEach(o => { m += `   - ${o.name}: ${rp(o.total)}\n`; });
    m += `🏪 Operasional Toko: ${rp(r.kel.UMUM.total)}\n`;
    if (exportRange === 'harian' && r.exp.length > 0) {
      m += `\n*Rincian pengeluaran:*\n`;
      const lst = [...r.exp].sort((x, y) => (x.expense_time || '').localeCompare(y.expense_time || ''));
      lst.slice(0, 15).forEach(e => { m += `- [${expSpender(e)}] ${expReason(e)}: ${rp(e.amount)}${expMethod(e) === 'QRIS' ? ' (QRIS)' : ''}\n`; });
      if (lst.length > 15) m += `- ...dan ${lst.length - 15} lainnya\n`;
    }
    m += `\n🎟️ *VOUCHER*: ${r.voucherCount} voucher = ${rp(r.voucherTotal)} (tunai, sudah termasuk pengeluaran)\n`;
    m += `---------------------------\n`;
    m += `✅ *PENDAPATAN BERSIH: ${rp(totalIn - totalOut)}* (sebelum gaji)\n`;
    m += `• Bersih Tunai: ${rp(r.inT - r.outT)}\n• Bersih QRIS: ${rp(r.inQ - r.outQ)}\n`;
    m += `---------------------------\n`;
    m += `✂️ *TOTAL KEPALA DIPOTONG: ${r.totalKepala} kepala*\n`;
    m += `💼 Gaji / bagi hasil kapster: ${rp(r.totalGaji)}\n`;
    r.perKapster.filter(k => k.share > 0).forEach(k => { m += `   - ${k.name.toUpperCase()} (${k.ratio}): ${rp(k.share)}\n`; });
    m += `🏪 *BERSIH RUKO (setelah pengeluaran & gaji): ${rp(r.bersihRuko)}*\n`;
    m += `🏦 Tabungan Ruko (setoran): ${rp(r.tabungan)}\n`;
    m += `---------------------------\n`;
    m += `*Performa Kapster (${pn(exportRange)}):*\n`;
    r.perKapster.forEach(k => {
      m += `👤 *${k.name.toUpperCase()}*: ${k.count} kepala / ${rp(k.omset)}\n`;
      const det = fmtCounts(k.services); const ad = fmtCounts(k.addons, true);
      if (det) m += `   ${det}${ad ? ', ' + ad : ''}\n`;
      m += `   Tunai ${rp(k.tunai)} | QRIS ${rp(k.qris)}\n`;
      if (k.expTotal > 0) m += `   Pengeluaran ${rp(k.expTotal)}\n`;
      if (k.vCount > 0) m += `   Voucher ${k.vCount}x = ${rp(k.vTotal)}\n`;
    });
    m += `---------------------------\n`;
    m += `📊 *Pengeluaran per periode (acuan ${fmtTgl(selectedDate)})*\n`;
    withAtur(['harian', 'mingguan', 'bulanan'], exportRange).forEach(pr => {
      const x = expSplit(pr, selectedDate);
      m += `${periodName(pr)} (${periodLabel(pr, selectedDate)}): ${rp(x.total)}\n`;
      m += `   Owner ${rp(x.owner)} | Kapster ${rp(x.kapster)} | Operasional ${rp(x.umum)}\n`;
    });

    window.open(`https://wa.me/?text=${encodeURIComponent(m)}`, '_blank');
  };

  const sendSalarySlipWA = (empObj, stats, bonVal, mealVal, netSalary) => {
    let message = `*SLIP GAJI & BAGI HASIL KAPSTER (${pn(gajiFilter).toUpperCase()})*%0A`;
    message += `🏪 REKAP GC BANG ALL%0A`;
    message += `📅 Tanggal/Periode: ${periodLabel(gajiFilter, selectedDate)}%0A`;
    message += `👤 Nama Kapster: ${empObj.name.toUpperCase()} (Skema: ${empObj.ratio})%0A`;
    message += `---------------------------%0A`;
    message += `✂️ Total Kepala: ${stats.count} Kepala%0A`;
    message += `📋 Rincian: ${stats.summary || '-'}%0A`;
    message += `💵 Total Omset: Rp ${stats.total.toLocaleString()}%0A`;
    if (bonVal > 0) message += `📉 Potongan Bon: - Rp ${bonVal.toLocaleString()}%0A`;
    if (mealVal > 0) message += `🍜 Uang Makan: + Rp ${mealVal.toLocaleString()}%0A`;
    message += `---------------------------%0A`;
    message += `💰 *TOTAL GAJI DITERIMA: Rp ${netSalary.toLocaleString()}*%0A`;
    
    const waUrl = `https://wa.me/?text=${message}`;
    window.open(waUrl, '_blank');
  };

  useEffect(() => { if (role !== 'owner') setVerifiedPin(''); }, [role]);

  const activeDateForView = role === 'owner' ? selectedDate : transactionDate;
  const todayTransactions = transactions.filter(t => t.date === activeDateForView);
  const todayExpenses = expenses.filter(e => e.date === activeDateForView);
  const totalSales = todayTransactions.reduce((sum, t) => sum + t.amount, 0);
  const totalExpenseAmount = todayExpenses.reduce((sum, e) => sum + e.amount, 0);
  const netIncome = totalSales - totalExpenseAmount;

  const totalTunai = todayTransactions.filter(t => t.payment_method === 'Tunai').reduce((sum, t) => sum + t.amount, 0);
  const totalQris = todayTransactions.filter(t => t.payment_method === 'QRIS').reduce((sum, t) => sum + t.amount, 0);

  const targetTabungan = 10000000;
  const totalTabungan = savingsAll.reduce((sum, s) => sum + s.amount, 0); // setoran dikurangi pengambilan
  const totalDiambil = savingsAll.filter(s => s.amount < 0).reduce((sum, s) => sum + Math.abs(s.amount), 0);
  const sisaTabungan = Math.max(targetTabungan - totalTabungan, 0);
  const progressTabungan = Math.min((totalTabungan / targetTabungan) * 100, 100);

  // Target tabungan ruko: Rp 10 juta sampai 28 Februari 2027, TIDAK menabung setiap hari Senin.
  const tabunganDeadline = '2027-02-28';
  const toUTC = (str) => { const [y, m, d] = str.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  const countDays = (fromStr, toStr) => {
    let total = 0, mondays = 0;
    for (let t = toUTC(fromStr); t <= toUTC(toStr); t += 86400000) {
      total++;
      if (new Date(t).getUTCDay() === 1) mondays++;
    }
    return { total: Math.max(total, 0), mondays, nonMonday: Math.max(total - mondays, 0) };
  };
  const tabDays = countDays(todayStr, tabunganDeadline); // dihitung mulai hari ini
  const remainingDays = Math.max(tabDays.nonMonday, 1);
  const targetPerDay = Math.ceil(sisaTabungan / remainingDays);
  const targetPerWeek = targetPerDay * 6;
  const tabTotalDays = countDays(todayStr.slice(0, 8) + '01', tabunganDeadline); // sejak awal bulan ini
  const todayIsMonday = new Date(toUTC(todayStr)).getUTCDay() === 1;
  const savedToday = savings.filter(x => x.date === todayStr).reduce((sum, x) => sum + x.amount, 0);

  // ---- Rekap pengeluaran owner vs kapster (dibaca dari awalan [OWNER] / [NAMA] pada keterangan) ----
  const expSpender = (e) => {
    const m = /^\[([^\]|]+)(\|[^\]]*)?\]/.exec(e.description || '');
    return m ? m[1].trim().toUpperCase() : 'OWNER';
  };
  // Metode bayar pengeluaran: awalan [NAMA|QRIS] = QRIS; selain itu (termasuk data lama) = Tunai
  const expMethod = (e) => (/^\[[^\]]*\|QRIS\]/i.test(e.description || '') ? 'QRIS' : 'Tunai');
  // Kelompok pengeluaran: OWNER / UMUM (kebutuhan toko) / KAPSTER (nama kapster mana pun)
  const expGroup = (e) => { const n = expSpender(e); return n === 'OWNER' ? 'OWNER' : n === 'UMUM' ? 'UMUM' : 'KAPSTER'; };
  const isVoucherExp = (e) => isVoucherDesc(e.description);
  const todayVoucherExps = todayExpenses.filter(isVoucherExp);
  const todayVoucherCount = todayVoucherExps.reduce((sum, e) => sum + voucherQtyOf(e.description), 0);
  const todayVoucherTotal = todayVoucherExps.reduce((sum, e) => sum + e.amount, 0);
  const expText = (e) =>(e.description || '').replace(/^\[([^\]|]+)\|QRIS\]/i, '[$1]');
  const todayExpTunai = todayExpenses.filter(e => expMethod(e) === 'Tunai').reduce((sum, e) => sum + e.amount, 0);
  const cashInDrawer = totalTunai - todayExpTunai;
  const expInRange = (e, type, refStr) => inPeriod(e.date, type, refStr);
  const txInRange = (t, type, refStr) => expInRange(t, type, refStr);
  const methodReport = (type, refStr) => {
    const tx = transactions.filter(t => txInRange(t, type, refStr));
    const ex = expenses.filter(e => expInRange(e, type, refStr));
    const sum = (arr) => arr.reduce((a, x) => a + x.amount, 0);
    const inT = sum(tx.filter(t => t.payment_method === 'Tunai')), inQ = sum(tx.filter(t => t.payment_method === 'QRIS'));
    const outT = sum(ex.filter(e => expMethod(e) === 'Tunai')), outQ = sum(ex.filter(e => expMethod(e) === 'QRIS'));
    return { inT, inQ, outT, outQ, netT: inT - outT, netQ: inQ - outQ, net: inT + inQ - outT - outQ };
  };
  // Kartu hitungan akhir uang di laci (dipakai di menu kapster & owner > Rekap)
  const renderLaciCard = (title, d) => {
    const Row = ({ l, v, c, strong, minus }) => (
      <div className={`flex justify-between text-xs ${strong ? 'pt-2 border-t border-neutral-800' : ''}`}>
        <span className={strong ? 'font-bold text-neutral-200' : 'text-neutral-400'}>{l}</span>
        <span className={`font-bold ${c || 'text-white'}`}>{minus ? '− ' : ''}Rp {v.toLocaleString()}</span>
      </div>
    );
    const laci = d.inT - d.outT - d.tab;
    return (
      <div className="bg-card border border-emerald-500/40 rounded-2xl p-5 shadow-xl space-y-2">
        <h3 className="text-sm font-bold text-emerald-400 flex items-center gap-2"><Banknote size={16} /> {title}</h3>
        <Row l="Total Pendapatan (Tunai + QRIS)" v={d.inT + d.inQ} c="text-amber-400" />
        <Row l="Pendapatan QRIS (tidak masuk laci)" v={d.inQ} c="text-sky-400" minus />
        <Row l="Total Tunai Masuk" v={d.inT} strong />
        <Row l="Pengeluaran Tunai" v={d.outT} c="text-red-400" minus />
        <Row l="Tabungan Ruko" v={d.tab} c="text-red-400" minus />
        <div className={`flex justify-between items-center rounded-xl px-4 py-3 mt-2 border ${laci >= 0 ? 'bg-emerald-500/10 border-emerald-500/40' : 'bg-red-500/10 border-red-500/40'}`}>
          <span className="text-xs font-bold text-neutral-200">UANG DI LACI (AKHIR)</span>
          <span className={`text-xl font-black ${laci >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>Rp {laci.toLocaleString()}</span>
        </div>
        <p className="text-[10px] text-neutral-500">
          Pengeluaran yang dibayar QRIS (Rp {d.outQ.toLocaleString()}) tidak mengurangi laci, tapi mengurangi saldo QRIS. Saldo QRIS = Rp {(d.inQ - d.outQ).toLocaleString()}.
        </p>
      </div>
    );
  };

  // Alasan pengeluaran = keterangan tanpa awalan [NAMA] / [NAMA|QRIS]
  const expReason = (e) => (e.description || '').replace(/^\[[^\]]*\]\s*/, '');

  // Tabel hitungan uang di laci per kapster (allfin, molan, dst) + kolom TOTAL.
  // Alur: total pendapatan (tunai + QRIS) → dikurangi pendapatan QRIS → dikurangi pengeluaran → dikurangi tabungan → uang tunai di laci.
  // Pengeluaran yang dikurangkan = pengeluaran TUNAI (yang dibayar QRIS tidak keluar dari laci).
  // Tabungan tidak dicatat per kapster, jadi hanya mengurangi di kolom TOTAL.
  const renderKapsterLaciTable = (title, type, refStr) => {
    const tx = transactions.filter(t => txInRange(t, type, refStr));
    const ex = expenses.filter(e => expInRange(e, type, refStr));
    const tab = savings.filter(x => expInRange(x, type, refStr)).reduce((sm, x) => sm + x.amount, 0);
    const sum = (arr) => arr.reduce((a, x) => a + x.amount, 0);
    const calc = (txList, exList, tabungan) => {
      const inT = sum(txList.filter(t => t.payment_method !== 'QRIS'));
      const inQ = sum(txList.filter(t => t.payment_method === 'QRIS'));
      const outT = sum(exList.filter(e => expMethod(e) === 'Tunai'));
      const outQ = sum(exList.filter(e => expMethod(e) === 'QRIS'));
      return { total: inT + inQ, inQ, outT, outQ, tabungan, laci: inT + inQ - inQ - outT - tabungan };
    };
    const allocT = allocateTabungan(savings.filter(x => expInRange(x, type, refStr)));
    const cols = employees.filter(e => e.active).map(emp => ({
      key: emp.name,
      label: emp.name.toUpperCase(),
      d: calc(
        tx.filter(t => (t.employee || '').toLowerCase() === emp.name.toLowerCase()),
        ex.filter(e => expSpender(e) === emp.name.toUpperCase()),
        (allocT.per[emp.name.toLowerCase()] || { total: 0 }).total
      ),
    }));
    const ownerEx = ex.filter(e => expSpender(e) === 'OWNER');
    if (ownerEx.length > 0) cols.push({ key: '__owner', label: 'OWNER', d: calc([], ownerEx, null) });
    const umumEx = ex.filter(e => expSpender(e) === 'UMUM');
    if (umumEx.length > 0) cols.push({ key: '__umum', label: 'OPERASIONAL', d: calc([], umumEx, null) });
    const totalD = calc(tx, ex, tab);
    cols.push({ key: '__total', label: 'TOTAL', d: totalD, isTotal: true });

    const rp = (n) => `Rp ${n.toLocaleString()}`;
    const rows = [
      { l: 'Total pendapatan (tunai + QRIS)', f: d => rp(d.total), c: 'text-amber-400' },
      { l: '− Pendapatan QRIS', f: d => `− ${rp(d.inQ)}`, c: 'text-sky-400' },
      { l: '− Pengeluaran (tunai)', f: d => `− ${rp(d.outT)}`, c: 'text-red-400' },
      { l: '− Tabungan ruko', f: d => (d.tabungan === null ? '-' : `− ${rp(d.tabungan)}`), c: 'text-red-400' },
    ];
    return (
      <div className="bg-card border border-emerald-500/40 rounded-2xl p-5 shadow-xl space-y-3">
        <h3 className="text-sm font-bold text-emerald-400 flex items-center gap-2"><Banknote size={16} /> {title}</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-neutral-400 text-right">
                <th className="py-2 text-left font-bold">Perhitungan</th>
                {cols.map(c => (
                  <th key={c.key} className={`py-2 pl-3 font-black ${c.isTotal ? 'text-amber-400' : 'text-white'}`}>{c.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.l} className="border-t border-neutral-800">
                  <td className="py-2 text-left text-neutral-400">{r.l}</td>
                  {cols.map(c => (
                    <td key={c.key} className={`py-2 pl-3 text-right font-bold whitespace-nowrap ${r.c}`}>{r.f(c.d)}</td>
                  ))}
                </tr>
              ))}
              <tr className="border-t-2 border-emerald-500/40">
                <td className="py-3 text-left font-black text-neutral-200">UANG TUNAI DI LACI</td>
                {cols.map(c => (
                  <td key={c.key} className={`py-3 pl-3 text-right font-black whitespace-nowrap ${c.d.laci >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>{rp(c.d.laci)}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <p className="text-[10px] text-neutral-500">
          Rumus: total pendapatan (tunai + QRIS) − pendapatan QRIS − pengeluaran tunai − tabungan = uang tunai di laci. Tabungan tanpa nama (Umum) dibagi rata ke semua kapster aktif. Pengeluaran yang dibayar QRIS (Rp {totalD.outQ.toLocaleString()}) tidak mengurangi laci. Kolom OWNER / OPERASIONAL muncul jika ada pengeluaran owner / operasional toko.
        </p>
      </div>
    );
  };

  const expSplit = (type, refStr) => {
    const list = expenses.filter(e => expInRange(e, type, refStr));
    const by = (g) => list.filter(e => expGroup(e) === g).reduce((sm, e) => sm + e.amount, 0);
    const owner = by('OWNER'), kapster = by('KAPSTER'), umum = by('UMUM');
    return { owner, kapster, umum, total: owner + kapster + umum };
  };

  // ---- Kalkulator ----
  const calcCompute = (a, b, op) => {
    if (op === '+') return a + b;
    if (op === '-') return a - b;
    if (op === '×') return a * b;
    if (op === '÷') return b === 0 ? NaN : a / b;
    return b;
  };
  const calcFmt = (n) => (Number.isFinite(n) ? String(parseFloat(n.toFixed(8))) : 'Error');
  // Tampilan: titik pemisah ribuan otomatis, koma untuk desimal (format Indonesia)
  const calcShow = (str) => {
    if (str === 'Error' || str === '' || str == null) return String(str ?? '');
    const s0 = String(str); const neg = s0.startsWith('-'); const body = neg ? s0.slice(1) : s0;
    const [i, d] = body.split('.');
    const ii = i.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return (neg ? '-' : '') + ii + (d !== undefined ? ',' + d : '');
  };
  const calcPress = (k) => {
    if (/^[0-9.]$/.test(k)) {
      if (calcFresh) { setCalcDisplay(k === '.' ? '0.' : k); setCalcFresh(false); }
      else if (k === '.' && calcDisplay.includes('.')) return;
      else setCalcDisplay(calcDisplay.length < 15 ? calcDisplay + k : calcDisplay);
    } else if (k === 'C') {
      setCalcDisplay('0'); setCalcPrev(null); setCalcOp(null); setCalcFresh(true);
    } else if (k === '⌫') {
      if (!calcFresh) setCalcDisplay(calcDisplay.length > 1 ? calcDisplay.slice(0, -1) : '0');
    } else if (k === '%') {
      const cur = parseFloat(calcDisplay);
      if (!Number.isFinite(cur)) return;
      // Seperti kalkulator HP: 200 + 10% = 220 (10% dari 200); 200 × 10% = 20
      const val = (calcOp === '+' || calcOp === '-') && calcPrev !== null ? (calcPrev * cur) / 100 : cur / 100;
      setCalcDisplay(calcFmt(val)); setCalcFresh(false);
    } else if (k === '=') {
      if (calcOp !== null && calcPrev !== null) {
        setCalcDisplay(calcFmt(calcCompute(calcPrev, parseFloat(calcDisplay), calcOp)));
        setCalcPrev(null); setCalcOp(null); setCalcFresh(true);
      }
    } else {
      const cur = parseFloat(calcDisplay);
      if (calcOp !== null && calcPrev !== null && !calcFresh) {
        const r = calcCompute(calcPrev, cur, calcOp);
        setCalcPrev(r); setCalcDisplay(calcFmt(r));
      } else setCalcPrev(cur);
      setCalcOp(k); setCalcFresh(true);
    }
  };

  const filterTransactionsByRange = (txList = [], dateStr, rangeType) => {
    if (!Array.isArray(txList)) return [];
    if (!['harian', 'mingguan', 'bulanan', 'atur'].includes(rangeType)) return txList;
    return txList.filter(t => t && t.date && inPeriod(t.date, rangeType, dateStr || todayStr));
  };

  const getEmployeeStatsForRange = (empName, dateStr, rangeType) => {
    const filteredTx = filterTransactionsByRange(transactions, dateStr, rangeType).filter(t => t && t.employee && t.employee.toLowerCase() === (empName || '').toLowerCase());
    const totalOmset = filteredTx.reduce((sum, t) => sum + (t.amount || 0), 0);
    
    const serviceCounts = {};
    filteredTx.forEach(t => {
      if (t && t.service) {
        const mainSrv = t.service.split('+')[0].trim();
        serviceCounts[mainSrv] = (serviceCounts[mainSrv] || 0) + 1;
      }
    });
    const serviceSummaryStr = Object.entries(serviceCounts).map(([k, v]) => `${k} ${v}`).join(' · ');

    return { count: filteredTx.length, total: totalOmset, summary: serviceSummaryStr };
  };

  const getEmployeeStatsForDate = (empName, dateStr) => {
    const empTx = transactions.filter(t => t.employee.toLowerCase() === empName.toLowerCase() && t.date === dateStr);
    const totalOmset = empTx.reduce((sum, t) => sum + t.amount, 0);
    
    const serviceCounts = {};
    empTx.forEach(t => {
      const mainSrv = t.service.split('+')[0].trim();
      serviceCounts[mainSrv] = (serviceCounts[mainSrv] || 0) + 1;
    });
    const serviceSummaryStr = Object.entries(serviceCounts).map(([k, v]) => `${k} ${v}`).join(' · ');

    return { count: empTx.length, total: totalOmset, summary: serviceSummaryStr };
  };

  // Rincian lengkap per kapster untuk satu tanggal: jumlah tiap layanan, tambahan, tunai/QRIS, pengeluaran
  const getEmployeeDetailForDate = (empName, dateStr) => {
    const empTx = transactions.filter(t => (t.employee || '').toLowerCase() === empName.toLowerCase() && t.date === dateStr);
    const services = {}, addons = {};
    let tunai = 0, qris = 0;
    empTx.forEach(t => {
      if (t.payment_method === 'QRIS') qris += t.amount; else tunai += t.amount;
      const parts = (t.service || '').split('+');
      const main = parts[0].trim();
      if (main) services[main] = (services[main] || 0) + 1;
      parts.slice(1).join(',').split(',').map(x => x.trim()).filter(Boolean).forEach(a => {
        const m = /^(.*?)\s*\((\d+)x\)$/.exec(a);
        const name = m ? m[1].trim() : a;
        const q = m ? parseInt(m[2], 10) : 1;
        addons[name] = (addons[name] || 0) + q;
      });
    });
    const empExp = expenses.filter(e => e.date === dateStr && expSpender(e) === empName.toUpperCase());
    const expTunai = empExp.filter(e => expMethod(e) === 'Tunai').reduce((sm, e) => sm + e.amount, 0);
    const expQris = empExp.filter(e => expMethod(e) === 'QRIS').reduce((sm, e) => sm + e.amount, 0);
    return { count: empTx.length, tunai, qris, services, addons, expTunai, expQris, expTotal: expTunai + expQris };
  };


  // ---- Laporan gaya struk (per kapster / total) ----
  const fmtId = (n) => Number(n || 0).toLocaleString('id-ID');
  // Tabungan atas nama kapster aktif masuk ke kapster itu; tabungan Umum (tanpa nama) dibagi rata ke semua kapster aktif
  const allocateTabungan = (savList) => {
    const act = employees.filter(e => e.active).map(e => e.name.toLowerCase());
    const named = {};
    let umum = 0;
    savList.forEach(x => {
      const n = (x.saver_name || '').toLowerCase();
      if (act.includes(n)) named[n] = (named[n] || 0) + (x.amount || 0); else umum += (x.amount || 0);
    });
    const base = act.length ? Math.floor(umum / act.length) : 0;
    const rem = act.length ? umum - base * act.length : 0;
    const per = {};
    act.forEach((n, i) => {
      const share = base + (i === act.length - 1 ? rem : 0);
      per[n] = { named: named[n] || 0, umum: share, total: (named[n] || 0) + share };
    });
    return { per, umum, leftover: act.length ? 0 : umum };
  };
  const ADDON_PRICE = { 'Keramas': 5000, 'Kumis & Jenggot': 5000, 'Hairtonix': 25000 };
  // Pecah satu baris transaksi jadi layanan utama + tambahan beserta harganya
  const parseTxPrices = (t) => {
    const parts = (t.service || '').split('+');
    const main = parts[0].trim();
    const addons = [];
    let addonTotal = 0;
    parts.slice(1).join(',').split(',').map(x => x.trim()).filter(Boolean).forEach(a => {
      const m = /^(.*?)\s*\((\d+)x\)$/.exec(a);
      const name = m ? m[1].trim() : a;
      const qty = m ? parseInt(m[2], 10) : 1;
      const price = (ADDON_PRICE[name] || 0) * qty;
      addons.push({ name, qty, price });
      addonTotal += price;
    });
    return { main, mainPrice: (t.amount || 0) - addonTotal, addons };
  };
  // Kelompokkan: nama layanan = jumlah = total harga
  const groupServiceLines = (list) => {
    const map = {};
    const add = (key, name, qty, price) => {
      if (!map[key]) map[key] = { name, qty: 0, price: 0 };
      map[key].qty += qty; map[key].price += price;
    };
    list.forEach(t => {
      const { main, mainPrice, addons } = parseTxPrices(t);
      if (main) add('s:' + main, main, 1, mainPrice);
      addons.forEach(a => add('a:' + a.name, a.name, a.qty, a.price));
    });
    return Object.values(map);
  };
  // Susun baris-baris struk. Hasil: array { t: teks, c: kelas warna, b: tebal }
  const buildReceiptLines = (title, txList, expList, savList) => {
    const sum = (arr) => arr.reduce((a, x) => a + (x.amount || 0), 0);
    const out = [];
    out.push({ t: title.toUpperCase(), c: 'text-white', b: true });
    out.push({ t: '' });
    const all = groupServiceLines(txList);
    if (all.length === 0) out.push({ t: 'Belum ada layanan.', c: 'text-neutral-500' });
    all.forEach(l => out.push({ t: `${l.name} = ${l.qty} = ${fmtId(l.price)}` }));
    const totalAll = sum(txList);
    out.push({ t: '' });
    out.push({ t: `Total = ${fmtId(totalAll)}`, c: 'text-amber-400', b: true });

    const qrisTx = txList.filter(t => t.payment_method === 'QRIS');
    const totalQris = sum(qrisTx);
    if (qrisTx.length > 0) {
      out.push({ t: '' });
      out.push({ t: `Qris = ${qrisTx.length}`, c: 'text-sky-400', b: true });
      groupServiceLines(qrisTx).forEach(l => out.push({ t: `${l.name} = ${l.qty} = ${fmtId(l.price)}`, c: 'text-sky-300' }));
      out.push({ t: `Total ${fmtId(totalQris)}`, c: 'text-sky-400', b: true });
    }
    const tunaiMasuk = totalAll - totalQris;
    out.push({ t: '' });
    out.push({ t: qrisTx.length > 0 ? `Total = ${fmtId(totalAll)} - ${fmtId(totalQris)} = ${fmtId(tunaiMasuk)}` : `Total tunai = ${fmtId(tunaiMasuk)}`, b: true });

    const expTunai = expList.filter(e => expMethod(e) === 'Tunai');
    const expQ = expList.filter(e => expMethod(e) === 'QRIS');
    if (expList.length > 0) {
      out.push({ t: '' });
      out.push({ t: 'Pengeluaran', c: 'text-red-400', b: true });
      expList.forEach(e => {
        const who = expSpender(e);
        out.push({ t: `${expReason(e) || '-'} (${who.toLowerCase()}) = ${fmtId(e.amount)}${expMethod(e) === 'QRIS' ? ' [QRIS]' : ''}`, c: 'text-red-300' });
      });
      out.push({ t: `Total pengeluaran tunai = ${fmtId(sum(expTunai))}`, c: 'text-red-400', b: true });
      if (expQ.length > 0) out.push({ t: `Pengeluaran QRIS = ${fmtId(sum(expQ))} (tidak mengurangi tunai)`, c: 'text-neutral-500' });
    }
    if (savList.length > 0) {
      out.push({ t: '' });
      out.push({ t: 'Tabungan', c: 'text-emerald-400', b: true });
      savList.forEach(sv => out.push({ t: `${sv.saver_name ? sv.saver_name.toLowerCase() : 'umum'} = ${fmtId(sv.amount)}`, c: 'text-emerald-300' }));
    }
    const outT = sum(expTunai), tab = sum(savList);
    const akhir = tunaiMasuk - outT - tab;
    let rumus = `Tunai total = ${fmtId(tunaiMasuk)}`;
    if (expTunai.length > 0) rumus += ` - pengeluaran ${fmtId(outT)}`;
    if (savList.length > 0) rumus += ` - tabungan ${fmtId(tab)}`;
    rumus += ` = ${fmtId(akhir)}`;
    out.push({ t: '' });
    out.push({ t: rumus, c: akhir >= 0 ? 'text-emerald-400' : 'text-red-400', b: true });
    return out;
  };
  const receiptForEmployee = (empName, dateStr) => {
    const tx = transactions.filter(t => (t.employee || '').toLowerCase() === empName.toLowerCase() && t.date === dateStr);
    const ex = expenses.filter(e => e.date === dateStr && expSpender(e) === empName.toUpperCase());
    const daySav = savings.filter(x => x.date === dateStr);
    const sv = daySav.filter(x => (x.saver_name || '').toLowerCase() === empName.toLowerCase());
    const share = (allocateTabungan(daySav).per[empName.toLowerCase()] || { umum: 0 }).umum;
    if (share > 0) sv.push({ saver_name: 'umum (dibagi rata)', amount: share });
    return buildReceiptLines(empName, tx, ex, sv);
  };
  const receiptForAll = (dateStr) => buildReceiptLines(
    `Total semua kapster (${dateStr})`,
    transactions.filter(t => t.date === dateStr),
    expenses.filter(e => e.date === dateStr),
    savings.filter(x => x.date === dateStr)
  );
  const copyReceipt = async (lines) => {
    const text = lines.map(l => l.t).join('\n');
    try { await navigator.clipboard.writeText(text); alert('Laporan disalin!'); }
    catch (err) { window.prompt('Salin laporan ini:', text); }
  };
  const renderReceipt = (lines) => (
    <div className="bg-card rounded-lg p-3 space-y-0.5">
      {lines.map((l, i) => l.t === ''
        ? <div key={i} className="h-2" />
        : <p key={i} className={`text-xs leading-snug ${l.b ? 'font-bold' : 'font-medium'} ${l.c || 'text-neutral-200'}`}>{l.t}</p>)}
      <button onClick={() => copyReceipt(lines)} className="mt-3 w-full py-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-[11px] font-bold text-neutral-300 transition">Salin laporan</button>
    </div>
  );

  const getWeeklyTrend = () => {
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const dateStr = dayShift(selectedDate, -i);
      const [yy, mm, dd] = dateStr.split('-').map(Number);
      const dayName = new Date(Date.UTC(yy, mm - 1, dd)).toLocaleDateString('id-ID', { weekday: 'short', timeZone: 'UTC' });
      const dayOmset = transactions.filter(t => t.date === dateStr).reduce((sum, t) => sum + t.amount, 0);
      days.push({ dayName, dateStr, omset: dayOmset });
    }
    return days;
  };
  const weeklyTrend = getWeeklyTrend();

  // ---- Perbandingan periode & tren untuk rentang terpilih (dipakai kartu Rekap dan PDF) ----
  const gajiRange = (start, end) => {
    const m = omsetPerKapster(transactions, start, end);
    return Object.entries(m).reduce((a, [nm, v]) => {
      const emp = employees.find(e => e.name.toLowerCase() === nm);
      return a + (emp ? (v.omset * (parseFloat((emp.ratio || '').split('/')[0]) || 60)) / 100 : 0);
    }, 0);
  };
  const withRuko = (x, start, end) => { const gaji = gajiRange(start, end); return { ...x, gaji, ruko: x.net - gaji }; };
  const buildCompare = (type, ref) => {
    let { start, end } = periodRange(type, ref);
    if (type === 'semua') {
      const ds = transactions.map(t => String(t.date || '').slice(0, 10)).filter(Boolean).sort();
      start = ds[0] || ref; end = ds[ds.length - 1] > ref ? ds[ds.length - 1] : ref;
    }
    const cur = withRuko(summarizeRange(transactions, expenses, start, end, expMethod), start, end);
    const pr = prevRangeOf(type, start, end);
    let prev = pr ? withRuko(summarizeRange(transactions, expenses, pr.start, pr.end, expMethod), pr.start, pr.end) : null;
    if (prev && prev.count === 0 && prev.exp === 0) prev = null; // belum ada data pembanding
    const dd = (key) => (prev ? delta(cur[key], prev[key]) : null);
    return {
      type, start, end, pr, cur, prev,
      dOmset: dd('omset'), dExp: dd('exp'), dNet: dd('net'), dCount: dd('count'), dAvg: dd('avg'), dGaji: dd('gaji'), dRuko: dd('ruko'),
      trend: buildTrend(transactions, expenses, start, end, type),
    };
  };
  const maxWeeklyOmset = Math.max(...weeklyTrend.map(w => w.omset), 100000);

  const daysSinceBackup = Math.max(0, Math.floor((new Date(todayStr) - new Date(lastBackup)) / 864e5));
  const backupDue = role === 'owner' && daysSinceBackup >= 7 && backupSnooze < todayStr;
  const tundaBackup = () => { try { localStorage.setItem(SNOOZE_KEY, todayStr); } catch (e) {} setBackupSnooze(todayStr); };

  // ---- Background: nilai yang dipakai layar + aksi owner ----
  const editingBg = role === 'owner' && activeTab === 'setting' && settingView === 'tampilan' && !!bgDraft;
  const bgCfg = editingBg ? bgDraft.config : bgSaved;
  const bgImg = editingBg ? bgDraft.image : bgImageSaved;
  const bgBaseColor = bgCfg.mode === 'color' ? bgCfg.color : theme.bg;
  const bgHasImage = bgCfg.mode === 'image' && !!bgImg;
  const bukaEditorBg = () => { setBgDraft({ config: { ...bgSaved }, image: bgImageSaved, imageChanged: false }); setSettingView('tampilan'); };
  const ubahBg = (patch) => setBgDraft(d => ({ ...d, config: { ...d.config, ...patch } }));
  const pilihGambarBg = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type || file.type.indexOf('image/') !== 0) { alert('File harus berupa gambar (JPG/PNG).'); return; }
    try {
      const data = await fileToBgDataUrl(file);
      setBgDraft(d => ({ ...d, image: data, imageChanged: true, config: { ...d.config, mode: 'image' } }));
    } catch (err) { alert('Gagal membaca gambar: ' + (err.message || err)); }
  };
  const simpanBg = async () => {
    if (!bgDraft || bgBusy) return;
    const cfg = { ...bgDraft.config };
    const image = bgDraft.image;
    if (cfg.mode === 'image' && !image) { alert('Pilih gambar dari galeri dulu.'); return; }
    setBgBusy(true);
    let serverOk = false;
    try {
      const uploadImage = cfg.mode === 'image' && (bgDraft.imageChanged || !cfg.imageVer);
      if (uploadImage) cfg.imageVer = Date.now();
      let ok = true;
      if (uploadImage) {
        const r = await supabase.rpc('save_setting', { p_pin: verifiedPin, p_key: 'bg_image', p_value: { ver: cfg.imageVer, data: image } });
        ok = !r.error && r.data === true;
      }
      if (ok) {
        const r2 = await supabase.rpc('save_setting', { p_pin: verifiedPin, p_key: 'bg_config', p_value: cfg });
        ok = !r2.error && r2.data === true;
      }
      serverOk = ok;
    } catch (err) { serverOk = false; }
    // selalu berlaku di perangkat ini; perangkat lain ikut kalau server menerima
    setBgSaved(cfg); setBgImageSaved(image);
    saveBgLocal({ config: cfg, image, imageVer: cfg.imageVer });
    setBgDraft(d => ({ ...d, config: cfg, imageChanged: serverOk ? false : d.imageChanged }));
    setBgBusy(false);
    alert(serverOk
      ? 'Tampilan berhasil disimpan untuk semua perangkat.'
      : 'Tampilan tersimpan di perangkat ini saja, karena server menolak (internet putus, PIN terkunci, atau file update-background.sql belum dijalankan di Supabase). Perangkat lain belum ikut berubah.');
  };
  useEffect(() => { document.body.style.backgroundColor = bgBaseColor; }, [bgBaseColor]);

  // Keluar dari mode Owner -> kembali ke dashboard kapster (tanpa layar menu awal)
  const keluarOwner = () => {
    setRole('karyawan');
    setActiveTab('pos');
    setEmployeeSubTab('transaksi');
    setOwnerPinInput('');
    setVerifiedPin('');
    setShowOffice(false);
    setSettingView('main');
    setBgDraft(null);
  };

  return (
    <div
      className={`min-h-screen pb-28 text-white relative isolate ${bgCfg.card !== 'solid' ? 'gc-themed' : ''} ${bgCfg.card === 'glass' ? 'gc-glass' : ''}`}
      style={{ '--gc-card-alpha': BG_CARD_ALPHA[bgCfg.card] ?? 1, '--gc-inner-alpha': BG_INNER_ALPHA[bgCfg.card] ?? 1 }}
    >
      <div
        aria-hidden="true"
        className="fixed inset-0 -z-10 pointer-events-none"
        style={{
          backgroundColor: bgBaseColor,
          ...(bgHasImage ? { backgroundImage: `url("${bgImg}")`, backgroundSize: 'cover', backgroundPosition: 'center' } : {}),
        }}
      >
        {bgHasImage && <div className="absolute inset-0" style={{ backgroundColor: `rgba(0,0,0,${(bgCfg.dim || 0) / 100})` }} />}
      </div>
      <header className="bg-gradient-to-b from-hfrom to-hto border-b-2 border-gold/60 sticky top-0 z-50 shadow-lg shadow-black/50">
        <div className="flex justify-between items-center gap-2 px-4 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <img src={logo} alt="GC Barbershop" className="w-14 h-14 shrink-0 rounded-full border-[3px] border-gold object-cover shadow-[0_0_18px_rgb(var(--c-gold)/0.35)]" />
            <div className="min-w-0">
              <h1 className="font-black text-goldlt leading-tight flex items-center gap-2 text-sm sm:text-base tracking-wide">
                <span className="truncate">GC BARBERBANG ALL</span>
                <span className="flex items-center gap-1 text-[8px] bg-emerald-500/20 text-emerald-400 px-1.5 py-0.5 rounded-full shrink-0"><div className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse"></div> Live</span>
              </h1>
              <p className="text-[10px] text-amber-500 font-bold uppercase tracking-wider">{role === 'owner' ? 'Owner Dashboard' : 'Kapster Mode'}</p>
              {isLoading && <p className="text-[9px] text-amber-500/80 animate-pulse">Menghubungkan ke database...</p>}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {role === 'karyawan' && (
              <button
                onClick={layarMenyala ? matikanLayar : nyalakanLayar}
                title={layarMenyala ? 'Layar selalu nyala' : 'Layar biasa'}
                aria-label="Layar selalu nyala"
                className={`p-2 rounded-xl transition text-sm font-bold ${layarMenyala ? 'bg-emerald-500/20 text-emerald-400' : 'bg-neutral-800 text-neutral-400'}`}
              >
                {layarMenyala ? '☀️' : '🌙'}
              </button>
            )}
            <button
              onClick={() => setShowTheme(true)}
              title="Ganti tema"
              aria-label="Ganti tema"
              className="p-2 rounded-xl bg-neutral-800 text-amber-400 hover:text-amber-300 transition"
            >
              <Palette size={16} />
            </button>
            <button
              onClick={() => setShowQris(true)}
              title="Pengaturan QRIS"
              aria-label="Pengaturan QRIS"
              className="p-2 rounded-xl bg-neutral-800 text-neutral-300 hover:text-white transition"
            >
              <Settings size={16} />
            </button>
            {role === 'owner' ? (
              <button
                onClick={keluarOwner}
                className="p-2 text-red-400 bg-red-400/10 rounded-xl hover:bg-red-400/20 transition flex items-center gap-1 text-xs font-bold"
              >
                <LogOut size={16} /> Keluar
              </button>
            ) : (
              <button
                onClick={() => { setOwnerPinInput(''); setShowOwnerPin(true); }}
                className="px-3 py-2 bg-amber-500 text-black rounded-xl hover:bg-amber-400 transition flex items-center gap-1.5 text-xs font-extrabold shadow-md shadow-amber-500/20"
              >
                <Shield size={16} /> Owner
              </button>
            )}
          </div>
        </div>
      </header>

      {toasts.length > 0 && (
        <div className="fixed top-24 left-0 right-0 z-[90] flex flex-col items-center gap-2 px-4 pointer-events-none" role="status" aria-live="polite">
          {toasts.map(t => (
            <div
              key={t.id}
              onClick={() => dismissToast(t.id)}
              className={`pointer-events-auto w-full max-w-md rounded-2xl border px-4 py-3 text-xs font-bold shadow-2xl whitespace-pre-wrap break-words select-text ${t.type === 'error' ? 'bg-red-950/95 border-red-500/50 text-red-100' : t.type === 'success' ? 'bg-emerald-950/95 border-emerald-500/50 text-emerald-100' : 'bg-[#1a1a1a]/95 border-amber-500/40 text-amber-100'}`}
            >
              {t.text}
              <span className="block mt-1 text-[10px] font-normal opacity-60">Ketuk untuk menutup</span>
            </div>
          ))}
        </div>
      )}

      {showTheme && (
        <div className="fixed inset-0 z-[85] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-4" onClick={() => setShowTheme(false)}>
          <div className="w-full max-w-md bg-card border border-line rounded-3xl p-5 space-y-4 max-h-[85vh] overflow-y-auto shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center">
              <h3 className="text-base font-extrabold text-white flex items-center gap-2"><Palette size={18} className="text-amber-400" /> Pilih Tema</h3>
              <button onClick={() => setShowTheme(false)} className="text-neutral-400 text-xs font-bold px-2 py-1">Tutup</button>
            </div>
            <ThemePicker themeId={themeId} onPick={pilihTema} />
            <div className="pt-2 border-t border-line space-y-3">
              <h4 className="text-sm font-bold text-white">Tata Letak Kartu</h4>
              <CardThemePicker cardId={cardId} onPick={pilihKartu} />
            </div>
            <p className="text-[11px] text-neutral-500 text-center">Tema tersimpan di perangkat ini. Perangkat lain tidak ikut berubah.</p>
          </div>
        </div>
      )}

      {showOwnerPin && role !== 'owner' && (
        <div className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => { if (!pinChecking) setShowOwnerPin(false); }}>
          <div className="w-full max-w-sm bg-card border border-line p-8 rounded-3xl shadow-2xl space-y-6" onClick={(e) => e.stopPropagation()}>
            <div className="text-center space-y-2">
              <ShieldAlert size={40} className="mx-auto text-amber-500" />
              <h2 className="text-2xl font-bold text-white">Verifikasi Owner</h2>
              <p className="text-sm text-neutral-400">Masukkan PIN Anda</p>
            </div>
            <form onSubmit={handleOwnerLogin} className="space-y-4">
              <input
                type="password"
                inputMode="numeric"
                autoComplete="off"
                value={ownerPinInput}
                onChange={(e) => setOwnerPinInput(e.target.value)}
                className="w-full text-center tracking-[1em] text-2xl font-bold bg-inner border border-neutral-800 rounded-2xl p-4 text-amber-500 focus:border-amber-500 outline-none"
                placeholder="••••"
                maxLength="6"
                autoFocus
              />
              <button type="submit" disabled={pinChecking} className="w-full py-4 bg-amber-500 text-black font-extrabold rounded-2xl hover:bg-amber-400 transition shadow-lg shadow-amber-500/20 text-sm disabled:opacity-60">
                {pinChecking ? 'Memeriksa...' : 'Akses Dashboard'}
              </button>
              <button type="button" onClick={() => { setShowOwnerPin(false); setOwnerPinInput(''); }} className="w-full py-4 bg-transparent text-neutral-400 font-bold rounded-2xl hover:text-white transition text-sm">
                Batal
              </button>
            </form>
          </div>
        </div>
      )}

      {(!isOnline || offlineQueue.length > 0) && (
        <button
          onClick={() => setShowQueuePanel(true)}
          className={`w-full text-left text-xs font-bold py-2 px-4 ${offlineQueue.some(q => q.failed) ? 'bg-red-500/20 text-red-300' : 'bg-amber-500/20 text-amber-300'}`}
        >
          {!isOnline ? '📡 Offline' : flushingUi ? '⏳ Mengirim' : '⏳ Menunggu sinyal'}
          {offlineQueue.length > 0
            ? ` · ${offlineQueue.length} data belum terkirim${offlineQueue.some(q => q.failed) ? ` (${offlineQueue.filter(q => q.failed).length} gagal)` : ''} · ketuk untuk lihat`
            : ' · transaksi tetap bisa dicatat'}
        </button>
      )}

      {showQueuePanel && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-end sm:items-center justify-center p-4" onClick={() => setShowQueuePanel(false)}>
          <div className="w-full max-w-md bg-card border border-line rounded-2xl p-5 space-y-3 max-h-[80vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center">
              <h3 className="text-sm font-bold text-white">Data Belum Terkirim ({offlineQueue.length})</h3>
              <button onClick={() => setShowQueuePanel(false)} className="text-neutral-400 text-xs font-bold">Tutup</button>
            </div>
            <p className="text-[11px] text-neutral-400">{isOnline ? 'Data dikirim otomatis. Kalau ada yang gagal, periksa pesannya lalu coba kirim lagi.' : 'HP sedang offline. Data tersimpan aman di HP dan dikirim otomatis saat sinyal kembali.'}</p>
            {offlineQueue.length === 0 && <p className="text-xs text-emerald-400">Semua data sudah terkirim ✓</p>}
            {offlineQueue.map(q => (
              <div key={q.qid} className="bg-inner border border-neutral-800 rounded-xl p-3 space-y-1">
                <p className="text-xs text-white font-bold">{queueLabel(q)}</p>
                <p className="text-[10px] text-neutral-500">{q.row.date}{q.row.transaction_time ? ' ' + q.row.transaction_time : ''}</p>
                {q.failed && <p className="text-[11px] text-red-400">Gagal: {q.failed}</p>}
                <button
                  onClick={() => { if (window.confirm('Buang data ini dari antrean? Data yang dibuang tidak akan terkirim.')) dequeue(q.qid); }}
                  className="text-[11px] font-bold text-red-400"
                >Buang</button>
              </div>
            ))}
            {offlineQueue.length > 0 && (
              <button
                onClick={() => flushQueue(true)}
                disabled={flushingUi}
                className="w-full py-3 bg-amber-500 text-black font-bold rounded-xl text-xs disabled:opacity-60"
              >{flushingUi ? 'Mengirim...' : 'Kirim sekarang'}</button>
            )}
          </div>
        </div>
      )}

      <main className="p-4 max-w-md sm:max-w-3xl lg:max-w-5xl mx-auto space-y-6">
        {backupDue && (
          <div className="bg-amber-500/10 border border-amber-500/40 rounded-2xl p-4 space-y-3">
            <div className="flex items-start gap-3">
              <AlertCircle size={20} className="text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-bold text-amber-300">Waktunya cadangkan data</p>
                <p className="text-[11px] text-neutral-300">Sudah {daysSinceBackup} hari sejak cadangan terakhir. Unduh Excel lengkap supaya data tetap aman kalau terjadi masalah di server.</p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button onClick={exportFullBackup} disabled={backingUp} className="py-2.5 bg-amber-500 text-black font-extrabold rounded-xl text-xs flex items-center justify-center gap-1.5 disabled:opacity-60">
                <Download size={15} /> {backingUp ? 'Mengunduh…' : 'Cadangkan sekarang'}
              </button>
              <button onClick={tundaBackup} className="py-2.5 bg-inner border border-neutral-700 text-neutral-300 font-bold rounded-xl text-xs">
                Ingatkan besok
              </button>
            </div>
          </div>
        )}

        <QrisPanel
          supabase={supabase} sendOrQueue={sendOrQueue} employee={selectedEmployee} todayStr={todayStr}
          transactions={transactionsSrv} alert={alert} tampil={showQris} isOwner={role === 'owner'} onTutup={() => setShowQris(false)}
        />

        {/* ========================================================= */}
        {/* KAPSTER / KARYAWAN VIEW                                   */}
        {/* ========================================================= */}
        {activeTab === 'pos' && role === 'karyawan' && (
          <div className="space-y-6">
            <div className="grid grid-cols-3 gap-1 bg-card p-1.5 rounded-2xl border border-line">
              <button 
                onClick={() => setEmployeeSubTab('transaksi')}
                className={`py-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1 transition ${employeeSubTab === 'transaksi' ? 'bg-white text-black shadow-lg' : 'text-neutral-400 hover:text-white'}`}
              >
                <Scissors size={14} /> Transaksi
              </button>
              <button 
                onClick={() => setEmployeeSubTab('riwayat')}
                className={`py-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1 transition ${employeeSubTab === 'riwayat' ? 'bg-white text-black shadow-lg' : 'text-neutral-400 hover:text-white'}`}
              >
                <FileText size={14} /> Riwayat
              </button>
              <button 
                onClick={() => setEmployeeSubTab('pengeluaran')}
                className={`py-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1 transition ${employeeSubTab === 'pengeluaran' ? 'bg-amber-500 text-black shadow-lg' : 'text-neutral-400 hover:text-white'}`}
              >
                <Receipt size={14} /> Pengeluaran
              </button>
              <button 
                onClick={() => setEmployeeSubTab('nabung')}
                className={`py-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1 transition ${employeeSubTab === 'nabung' ? 'bg-emerald-500 text-black shadow-lg' : 'text-neutral-400 hover:text-white'}`}
              >
                <Banknote size={14} /> Nabung
              </button>
              <button
                onClick={() => { setEmployeeSubTab('voucher'); if (!voucherName) setVoucherName(selectedEmployee); }}
                className={`py-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1 transition ${employeeSubTab === 'voucher' ? 'bg-sky-500 text-black shadow-lg' : 'text-neutral-400 hover:text-white'}`}
              >
                <Ticket size={14} /> Voucher
              </button>
              <button
                onClick={() => setEmployeeSubTab('tema')}
                className={`py-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1 transition ${employeeSubTab === 'tema' ? 'bg-amber-500 text-black shadow-lg' : 'text-neutral-400 hover:text-white'}`}
              >
                <Palette size={14} /> Tema
              </button>
              <button
                onClick={() => setEmployeeSubTab('walkin')}
                className={`col-span-3 py-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1 transition ${employeeSubTab === 'walkin' ? 'bg-emerald-500 text-black shadow-lg' : 'bg-emerald-500/10 text-emerald-400 hover:text-white'}`}
              >
                <Users size={14} /> Pelanggan Walk-in
              </button>
            </div>

            {employeeSubTab !== 'tema' && employeeSubTab !== 'walkin' && (
            <div className="bg-card border border-line rounded-2xl p-4 flex justify-between items-center">
              <span className="text-xs font-semibold text-neutral-400">Tanggal Aktif:</span>
              <input 
                type="date" 
                value={transactionDate} 
                onChange={(e) => setTransactionDate(e.target.value)} 
                className="bg-inner border border-neutral-700 px-3 py-1.5 rounded-xl text-white text-xs outline-none font-bold"
              />
            </div>
            )}

            {employeeSubTab === 'walkin' && (
              <WalkinPanel supabase={supabase} employees={employees} defaultEmployee={selectedEmployee} alert={alert} />
            )}

            {employeeSubTab === 'tema' && (
              <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-4">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2"><Palette size={16} className="text-amber-400" /> Tema Aplikasi</h3>
                  <p className="text-[11px] text-neutral-400 mt-1">Pilih tampilan yang paling nyaman. Berlaku langsung, dan hanya di perangkat ini.</p>
                </div>
                <ThemePicker themeId={themeId} onPick={pilihTema} />
                <div className="pt-3 border-t border-line space-y-3">
                  <div>
                    <h3 className="text-sm font-bold text-white">Tata Letak Kartu</h3>
                    <p className="text-[11px] text-neutral-400 mt-1">Ubah bentuk kartu: bingkai, garis, atau karakter tim. Tema warna di atas tetap berlaku.</p>
                  </div>
                  <CardThemePicker cardId={cardId} onPick={pilihKartu} />
                </div>
              </div>
            )}

            {employeeSubTab === 'transaksi' && (
              <div className="space-y-6">
                <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-4">
                  <div className="flex justify-between items-center">
                    <h2 className="text-base font-bold text-white flex items-center gap-2">Tambah Transaksi Baru</h2>
                    <span className="text-[10px] bg-emerald-500/20 text-emerald-400 px-2 py-0.5 rounded-full font-bold flex items-center gap-1">
                      <div className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse"></div> Live Kasir
                    </span>
                  </div>

                  <form onSubmit={handleTransactionSubmit} className="space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-neutral-400 mb-1">Pilih Kapster</label>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {employees.filter(e => e.active).map(emp => (
                          <button
                            key={emp.name}
                            type="button"
                            onClick={() => setSelectedEmployee(emp.name)}
                            className={`py-3 rounded-xl text-sm font-black uppercase border transition ${selectedEmployee === emp.name ? 'bg-amber-500 text-black border-amber-500 shadow-md' : 'bg-inner text-neutral-400 border-neutral-800'}`}
                          >
                            {emp.name}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-neutral-400 mb-1">Layanan Utama (tekan + untuk menambah)</label>
                      <div className="space-y-2">
                        {services.length === 0 && <p className="text-xs text-neutral-500">Belum ada layanan.</p>}
                        {services.map(srv => {
                          const q = serviceQty[srv.id] || 0;
                          return (
                            <div key={srv.id} className={`p-3 rounded-xl border flex justify-between items-center transition ${q > 0 ? 'bg-amber-500/10 border-amber-500' : 'bg-inner border-neutral-800'}`}>
                              <div>
                                <p className="text-xs font-bold text-white">{srv.name}</p>
                                <p className="text-[10px] text-neutral-400">Rp {srv.price.toLocaleString()}</p>
                              </div>
                              <div className="flex items-center gap-3">
                                <button type="button" onClick={() => setQty(srv.id, -1)} className="w-8 h-8 rounded-lg bg-neutral-900 border border-neutral-700 flex items-center justify-center font-bold text-white hover:bg-neutral-800">
                                  <Minus size={14} />
                                </button>
                                <span className="font-bold text-sm w-4 text-center">{q}</span>
                                <button type="button" onClick={() => setQty(srv.id, 1)} className="w-8 h-8 rounded-lg bg-white text-black flex items-center justify-center font-bold hover:bg-neutral-200">
                                  <Plus size={14} />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-2 pt-1">
                      <label className="block text-xs font-medium text-neutral-400">Tambahan (Opsional)</label>
                      <div 
                        onClick={() => setUseKeramas(!useKeramas)}
                        className={`p-3 rounded-xl border flex justify-between items-center cursor-pointer transition ${useKeramas ? 'bg-amber-500/10 border-amber-500 text-amber-400' : 'bg-inner border-neutral-800 text-neutral-300'}`}
                      >
                        <div className="flex items-center gap-3 text-xs font-semibold">
                          <input type="checkbox" checked={useKeramas} onChange={() => {}} className="rounded accent-amber-500 w-4 h-4" />
                          Keramas
                        </div>
                        <span className="text-xs font-bold">+Rp 5.000</span>
                      </div>

                      <div 
                        onClick={() => setUseKumis(!useKumis)}
                        className={`p-3 rounded-xl border flex justify-between items-center cursor-pointer transition ${useKumis ? 'bg-amber-500/10 border-amber-500 text-amber-400' : 'bg-inner border-neutral-800 text-neutral-300'}`}
                      >
                        <div className="flex items-center gap-3 text-xs font-semibold">
                          <input type="checkbox" checked={useKumis} onChange={() => {}} className="rounded accent-amber-500 w-4 h-4" />
                          Kumis & Jenggot
                        </div>
                        <span className="text-xs font-bold">+Rp 5.000</span>
                      </div>
                    </div>

                    <div className="p-3 bg-inner border border-neutral-800 rounded-xl space-y-2">
                      <div className="flex justify-between items-center">
                        <div>
                          <p className="text-xs font-bold text-white">Hairtonix</p>
                          <p className="text-[10px] text-neutral-400">Rp 25.000</p>
                        </div>
                        <div className="flex items-center gap-3">
                          <button 
                            type="button" 
                            onClick={() => setHairtonixQty(Math.max(0, hairtonixQty - 1))}
                            className="w-8 h-8 rounded-lg bg-neutral-900 border border-neutral-700 flex items-center justify-center font-bold text-white hover:bg-neutral-800"
                          >
                            <Minus size={14} />
                          </button>
                          <span className="font-bold text-sm w-4 text-center">{hairtonixQty}</span>
                          <button 
                            type="button" 
                            onClick={() => setHairtonixQty(hairtonixQty + 1)}
                            className="w-8 h-8 rounded-lg bg-white text-black flex items-center justify-center font-bold hover:bg-neutral-200"
                          >
                            <Plus size={14} />
                          </button>
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-neutral-400 mb-1">Nama Pelanggan (Opsional)</label>
                      <input 
                        type="text"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Contoh: Andi"
                        className="w-full bg-inner border border-neutral-800 rounded-xl p-3 text-xs text-white outline-none"
                      />
                    </div>

                    <div className="p-4 bg-inner border border-neutral-800 rounded-xl flex justify-between items-center">
                      <span className="text-xs text-neutral-400 font-semibold">Total:</span>
                      <span className="text-xl font-black text-amber-400">Rp {calculatedTotalAmount.toLocaleString()}</span>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-neutral-400 mb-1">Bayar *</label>
                      <div className="grid grid-cols-2 gap-3">
                        <button
                          type="button"
                          onClick={() => setPaymentMethod('Tunai')}
                          className={`py-3 px-2 rounded-xl text-xs font-bold border transition text-center ${paymentMethod === 'Tunai' ? 'bg-white text-black border-white shadow-md' : 'bg-inner text-neutral-400 border-neutral-800'}`}
                        >
                          <div>Tunai</div>
                          <span className="text-[9px] opacity-70 font-normal">masuk laci</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPaymentMethod('QRIS')}
                          className={`py-3 px-2 rounded-xl text-xs font-bold border transition text-center ${paymentMethod === 'QRIS' ? 'bg-white text-black border-white shadow-md' : 'bg-inner text-neutral-400 border-neutral-800'}`}
                        >
                          <div>QRIS/Transfer</div>
                          <span className="text-[9px] opacity-70 font-normal">tidak masuk laci</span>
                        </button>
                      </div>
                    </div>

                    <button type="submit" disabled={busy} className="w-full py-4 bg-amber-500 text-black font-black rounded-xl shadow-lg hover:bg-amber-400 transition text-sm uppercase tracking-wider disabled:opacity-60">
                      {busy ? 'Menyimpan...' : '✓ Catat Transaksi Selesai'}
                    </button>
                  </form>
                </div>

                {/* Hasil Kerja / Pendapatan Kapster (Otomatis Terkalkulasi untuk Kapster) */}
                <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-4">
                  <h3 className="text-sm font-bold text-white">Hasil Kerja & Pendapatan Anda Hari Ini</h3>
                  <div className="bg-inner border border-amber-500/30 rounded-xl p-4 space-y-2">
                    <p className="text-xs font-bold text-amber-400">TOTAL SEMUA KAPSTER ({activeDateForView})</p>
                    {renderReceipt(receiptForAll(activeDateForView))}
                  </div>
                  <div className="space-y-3">
                    {employees.filter(e => e.active).map(emp => {
                      const stats = getEmployeeStatsForDate(emp.name, activeDateForView);
                      const ratioParts = emp.ratio.split('/');
                      const pct = parseFloat(ratioParts[0]) || 60;
                      const myEarnings = (stats.total * pct) / 100;
                      const isMySelf = emp.name.toLowerCase() === selectedEmployee.toLowerCase();

                      if (!isMySelf && !canViewOtherEarnings) return null;

                      return (
                        <div key={emp.name} className="bg-inner border border-neutral-800 rounded-xl p-4 space-y-2">
                          <div className="flex justify-between items-center">
                            <span className="font-black text-white uppercase text-sm">{emp.name} {isMySelf && <span className="text-[10px] bg-amber-500 text-black px-1.5 py-0.5 rounded font-bold ml-1">ANDA</span>}</span>
                            <span className="text-xs font-bold text-amber-400 bg-amber-500/10 px-2.5 py-0.5 rounded-full">
                              ✂️ {stats.count} kepala
                            </span>
                          </div>
                          {renderReceipt(receiptForEmployee(emp.name, activeDateForView))}
                          <div className="flex justify-between items-center pt-2 border-t border-neutral-900 text-xs">
                            <span className="text-neutral-400">Total Omset:</span>
                            <span className="font-bold text-white">Rp {stats.total.toLocaleString()}</span>
                          </div>
                          <div className="flex justify-between items-center pt-1 text-xs">
                            <span className="text-neutral-400">Estimasi Bagi Hasil ({emp.ratio}):</span>
                            <span className="font-black text-amber-400 text-sm">Rp {myEarnings.toLocaleString()}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {renderKapsterLaciTable(`Hitungan Laci per Kapster (${activeDateForView})`, 'harian', activeDateForView)}

                {renderLaciCard(`Uang di Laci Hari Ini (${activeDateForView})`, {
                  inT: totalTunai, inQ: totalQris, outT: todayExpTunai, outQ: totalExpenseAmount - todayExpTunai,
                  tab: savings.filter(x => x.date === activeDateForView).reduce((sm, x) => sm + x.amount, 0),
                })}

                {(() => {
                  const d = activeDateForView;
                  const sum = (a) => a.reduce((x, y) => x + (y.amount || 0), 0);
                  const rp = (n) => `Rp ${fmtId(n)}`;
                  const tx = transactions.filter(t => t.date === d && t.payment_method !== 'QRIS');
                  const ex = expenses.filter(e => e.date === d && expMethod(e) === 'Tunai');
                  const sv = savings.filter(x => x.date === d);
                  const alloc = allocateTabungan(sv);
                  const rows = employees.filter(e => e.active).map(emp => {
                    const masuk = sum(tx.filter(t => (t.employee || '').toLowerCase() === emp.name.toLowerCase()));
                    const keluar = sum(ex.filter(e => expSpender(e) === emp.name.toUpperCase()));
                    const a = alloc.per[emp.name.toLowerCase()] || { named: 0, umum: 0, total: 0 };
                    return { name: emp.name, masuk, keluar, named: a.named, umum: a.umum, laci: masuk - keluar - a.total };
                  });
                  const otherIn = sum(tx) - rows.reduce((x, r) => x + r.masuk, 0);
                  const otherOut = sum(ex) - rows.reduce((x, r) => x + r.keluar, 0);
                  const total = sum(tx) - sum(ex) - sum(sv);
                  return (
                    <div className="bg-card border border-emerald-500/40 rounded-2xl p-5 shadow-xl space-y-3">
                      <h3 className="text-sm font-bold text-emerald-400 flex items-center gap-2"><Banknote size={16} /> Uang di Laci per Kapster ({d})</h3>
                      {rows.map(r => (
                        <div key={r.name} className="bg-inner border border-neutral-800 rounded-xl p-3 space-y-1">
                          <div className="flex justify-between items-center">
                            <span className="font-black text-white uppercase text-sm">{r.name}</span>
                            <span className={`font-black text-lg ${r.laci >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>{rp(r.laci)}</span>
                          </div>
                          <p className="text-[11px] text-neutral-500">
                            tunai masuk {rp(r.masuk)} − pengeluaran {rp(r.keluar)} − tabungan {rp(r.named)}{r.umum > 0 ? ` − bagian tabungan umum ${rp(r.umum)}` : ''}
                          </p>
                        </div>
                      ))}
                      {otherIn > 0 && <div className="flex justify-between text-xs"><span className="text-neutral-400">Tunai dari kapster lain</span><span className="font-bold text-white">{rp(otherIn)}</span></div>}
                      {otherOut > 0 && <div className="flex justify-between text-xs"><span className="text-neutral-400">− Pengeluaran owner / lainnya</span><span className="font-bold text-red-400">− {rp(otherOut)}</span></div>}
                      {alloc.leftover > 0 && <div className="flex justify-between text-xs"><span className="text-neutral-400">− Tabungan umum</span><span className="font-bold text-red-400">− {rp(alloc.leftover)}</span></div>}
                      <div className={`flex justify-between items-center rounded-xl px-4 py-3 border ${total >= 0 ? 'bg-emerald-500/10 border-emerald-500/40' : 'bg-red-500/10 border-red-500/40'}`}>
                        <span className="text-xs font-bold text-neutral-200">TOTAL UANG DI LACI</span>
                        <span className={`text-xl font-black ${total >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>{rp(total)}</span>
                      </div>
                      <p className="text-[10px] text-neutral-500">Tunai saja (QRIS tidak masuk laci). Tabungan atas nama kapster mengurangi laci kapster itu; tabungan Umum (tanpa nama) dibagi rata ke semua kapster aktif.</p>
                    </div>
                  );
                })()}

              </div>
            )}

            {employeeSubTab === 'riwayat' && (
              <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-4">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Trash2 size={16} className="text-red-400" /> Riwayat Transaksi & Penghapusan
                </h3>
                <div className="space-y-2">
                  {todayTransactions.length === 0 ? (
                    <p className="text-xs text-neutral-500">Belum ada transaksi pada tanggal ini.</p>
                  ) : (
                    todayTransactions.map(t => (
                      <div key={t.id} className="flex justify-between items-center p-3 bg-neutral-900 rounded-xl text-xs">
                        <div>
                          <p className="font-bold text-white uppercase">{t.employee} • <span className="text-amber-400">{t.service}</span></p>
                          <p className="text-neutral-400">Jam: {t.transaction_time || '-'} • Rp {t.amount.toLocaleString()} ({t.payment_method})</p>
                        </div>
                        <button 
                          onClick={() => handleDeleteTransaction(t)}
                          className="px-3 py-1.5 bg-red-500/20 hover:bg-red-500/30 text-red-400 rounded-lg font-bold transition"
                        >
                          Hapus
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {employeeSubTab === 'nabung' && (
              <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-5">
                <div className="flex justify-between items-center">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Banknote size={16} className="text-emerald-400" /> Nabung untuk Bayar Ruko
                  </h3>
                  <span className="text-xs font-bold text-emerald-400 bg-emerald-500/10 px-3 py-1 rounded-full">
                    Terkumpul Rp {totalTabungan.toLocaleString()}
                  </span>
                </div>
                <div className="space-y-2">
                  <div className="w-full h-3 bg-inner rounded-full overflow-hidden border border-neutral-800">
                    <div className="h-full bg-gradient-to-r from-emerald-600 to-emerald-400" style={{ width: `${progressTabungan}%` }}></div>
                  </div>
                  <p className="text-[11px] text-neutral-400">{progressTabungan.toFixed(1)}% dari target Rp {targetTabungan.toLocaleString()} (sampai 28 Feb 2027)</p>
                </div>
                <div className="bg-inner border border-neutral-800 rounded-xl p-4 space-y-1">
                  <p className="text-xs text-neutral-400">{todayIsMonday ? 'Hari ini Senin: libur nabung.' : 'Target nabung hari ini:'}</p>
                  {!todayIsMonday && <p className="text-xl font-black text-amber-400">Rp {targetPerDay.toLocaleString()}</p>}
                  <p className="text-[11px] text-neutral-500">Sudah ditabung hari ini: Rp {savedToday.toLocaleString()}</p>
                </div>
                <form onSubmit={handleAddSaving} className="space-y-3 bg-inner p-4 rounded-xl border border-neutral-800">
                  <p className="text-xs font-bold text-emerald-400">Setor Tabungan Ruko ({transactionDate})</p>
                  <select name="savingName" defaultValue="" className="w-full bg-neutral-900 border border-neutral-800 rounded-xl p-3 text-xs text-white outline-none capitalize">
                    <option value="">Umum (tanpa nama)</option>
                    {employees.map(emp => (
                      <option key={emp.name} value={emp.name}>{emp.name.toUpperCase()}</option>
                    ))}
                  </select>
                  <MoneyInput name="savingAmount" placeholder="Nominal (Rp)" className="w-full bg-inner border border-neutral-800 rounded-xl p-3 text-xs text-white outline-none" required />
                  <button type="submit" disabled={busy} className="w-full py-3 bg-emerald-500/20 text-emerald-400 font-bold rounded-xl border border-emerald-500/30 hover:bg-emerald-500/30 transition text-xs disabled:opacity-60">
                    + Simpan Tabungan
                  </button>
                </form>
                <div className="space-y-2">
                  <p className="text-xs font-bold text-neutral-400 uppercase">Riwayat Setoran</p>
                  {savings.length === 0 && <p className="text-xs text-neutral-500">Belum ada setoran.</p>}
                  {savings.slice(0, 15).map(sv => (
                    <div key={sv.id} className="flex justify-between bg-inner border border-neutral-800 rounded-xl px-3 py-2 text-xs">
                      <span className="text-neutral-400">{sv.date}{sv.saver_name && <b className="ml-2 text-white uppercase">{sv.saver_name}</b>}</span>
                      <span className="font-bold text-emerald-400">Rp {sv.amount.toLocaleString()}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {employeeSubTab === 'voucher' && (
              <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-5">
                <div className="flex justify-between items-center">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Ticket size={16} className="text-sky-400" /> Laporan Voucher
                  </h3>
                  <span className="text-xs font-bold text-sky-400 bg-sky-500/10 px-3 py-1 rounded-full">
                    {todayVoucherCount} voucher
                  </span>
                </div>
                <p className="text-[11px] text-neutral-400">
                  Isi ini kalau pelanggan membayar pakai voucher. Kapster menerima tunai Rp {VOUCHER_FEE.toLocaleString('id-ID')} per voucher, jadi uang tunai di laci kapster otomatis berkurang.
                </p>

                <form onSubmit={handleAddVoucher} className="space-y-3 bg-inner p-4 rounded-xl border border-neutral-800">
                  <p className="text-xs font-bold text-sky-400">Catat Voucher Baru ({transactionDate})</p>
                  <div>
                    <label className="block text-[11px] text-neutral-400 mb-1">Kapster yang Melayani</label>
                    <select
                      value={voucherName}
                      onChange={(e) => setVoucherName(e.target.value)}
                      className="w-full bg-neutral-900 border border-neutral-700 rounded-xl p-2.5 text-xs text-white outline-none capitalize"
                    >
                      {employees.map(emp => (
                        <option key={emp.name} value={emp.name}>{emp.name.toUpperCase()}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-neutral-400 mb-1">Jumlah Voucher</label>
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => setVoucherQty(String(Math.max(1, (parseInt(voucherQty, 10) || 1) - 1)))}
                        className="w-10 h-10 bg-neutral-900 border border-neutral-700 rounded-xl text-white font-black">−</button>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={voucherQty}
                        onChange={(e) => setVoucherQty(digitsOnly(e.target.value).slice(0, 2))}
                        className="flex-1 bg-neutral-900 border border-neutral-700 rounded-xl p-2.5 text-center text-sm font-black text-white outline-none"
                      />
                      <button type="button" onClick={() => setVoucherQty(String(Math.min(50, (parseInt(voucherQty, 10) || 0) + 1)))}
                        className="w-10 h-10 bg-neutral-900 border border-neutral-700 rounded-xl text-white font-black">+</button>
                    </div>
                  </div>
                  <input
                    type="text"
                    placeholder="Kode / keterangan voucher (boleh dikosongkan)"
                    value={voucherNote}
                    onChange={(e) => setVoucherNote(e.target.value)}
                    className="w-full bg-neutral-900 border border-neutral-700 rounded-xl p-2.5 text-xs text-white outline-none"
                  />
                  <div className="flex justify-between items-center bg-neutral-900 border border-neutral-800 rounded-xl px-3 py-2 text-xs">
                    <span className="text-neutral-400">Tunai kapster berkurang</span>
                    <b className="text-red-400">− Rp {((parseInt(voucherQty, 10) || 0) * VOUCHER_FEE).toLocaleString('id-ID')}</b>
                  </div>
                  <button type="submit" disabled={busy} className="w-full py-3 bg-sky-500/20 text-sky-400 font-bold rounded-xl border border-sky-500/30 hover:bg-sky-500/30 transition text-xs disabled:opacity-60">
                    + Simpan Laporan Voucher
                  </button>
                </form>

                <div className="space-y-3 pt-2">
                  <div className="flex justify-between items-center">
                    <h4 className="text-xs font-bold text-neutral-300">Voucher Tanggal: {transactionDate}</h4>
                    {todayVoucherTotal > 0 && <span className="text-[11px] font-bold text-red-400">Total − Rp {todayVoucherTotal.toLocaleString('id-ID')}</span>}
                  </div>
                  {todayVoucherExps.length === 0 ? (
                    <p className="text-xs text-neutral-500 py-4 text-center">Belum ada voucher pada tanggal ini.</p>
                  ) : (
                    todayVoucherExps.map(e => (
                      <div key={e.id} className="p-3.5 bg-neutral-900 rounded-xl flex justify-between items-center text-xs border border-neutral-800">
                        <div className="space-y-1">
                          <p className="font-bold text-white">{expText(e)}</p>
                          <p className="text-[10px] text-neutral-400 font-mono">Jam: {e.expense_time || '-'}</p>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-black text-red-400">- Rp {e.amount.toLocaleString('id-ID')}</span>
                          <button onClick={() => handleDeleteExpense(e)} className="p-1.5 bg-red-500/20 text-red-400 rounded-lg">
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {employeeSubTab === 'pengeluaran' && (
              <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-5">
                <div className="flex justify-between items-center">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Receipt size={16} className="text-amber-400" /> Layout Laporan Pengeluaran
                  </h3>
                  <span className="text-xs font-bold text-red-400 bg-red-500/10 px-3 py-1 rounded-full">
                    - Rp {totalExpenseAmount.toLocaleString()}
                  </span>
                </div>

                <form onSubmit={handleAddExpense} className="space-y-3 bg-inner p-4 rounded-xl border border-neutral-800">
                  <p className="text-xs font-bold text-amber-400">Catat Pengeluaran Baru</p>
                  <div>
                    <label className="block text-[11px] text-neutral-400 mb-1">Siapa yang Mengeluarkan?</label>
                    <select 
                      value={expenseSpender}
                      onChange={(e) => setExpenseSpender(e.target.value)}
                      className="w-full bg-neutral-900 border border-neutral-700 rounded-xl p-2.5 text-xs text-white outline-none capitalize"
                    >
                      <option value="owner">Owner</option>
                      <option value="umum">Operasional Toko</option>
                      {employees.map(emp => (
                        <option key={emp.name} value={emp.name}>{emp.name.toUpperCase()}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-neutral-400 mb-1">Dibayar Pakai</label>
                    <div className="grid grid-cols-2 gap-2">
                      {['Tunai', 'QRIS'].map(m => (
                        <button key={m} type="button" onClick={() => setExpensePayment(m)}
                          className={`py-2 rounded-xl text-xs font-bold border ${expensePayment === m ? 'bg-amber-500 text-black border-amber-500' : 'bg-inner text-neutral-400 border-neutral-800'}`}>{m}</button>
                      ))}
                    </div>
                  </div>
                  <input 
                    type="text" 
                    placeholder="Alasan / Keterangan Pengeluaran (Cth: Beli Klem, Listrik)"
                    value={expenseDesc}
                    onChange={(e) => setExpenseDesc(e.target.value)}
                    className="w-full bg-neutral-900 border border-neutral-700 rounded-xl p-2.5 text-xs text-white outline-none"
                    required 
                  />
                  <MoneyInput 
                    placeholder="Nominal (Rp)"
                    value={expenseAmount}
                    onChange={(e) => setExpenseAmount(e.target.value)}
                    className="w-full bg-neutral-900 border border-neutral-700 rounded-xl p-2.5 text-xs text-white outline-none"
                    required 
                  />
                  <button type="submit" disabled={busy} className="w-full py-3 bg-red-500/20 text-red-400 font-bold rounded-xl border border-red-500/30 hover:bg-red-500/30 transition text-xs disabled:opacity-60">
                    + Simpan Pengeluaran
                  </button>
                </form>

                <div className="space-y-3 pt-2">
                  <h4 className="text-xs font-bold text-neutral-300">Rincian Pengeluaran Tanggal: {transactionDate}</h4>
                  {todayExpenses.length === 0 ? (
                    <p className="text-xs text-neutral-500 py-4 text-center">Belum ada pengeluaran pada tanggal ini.</p>
                  ) : (
                    todayExpenses.map(e => (
                      <div key={e.id} className="p-3.5 bg-neutral-900 rounded-xl flex justify-between items-center text-xs border border-neutral-800">
                        <div className="space-y-1">
                          <p className="font-bold text-white">{expText(e)} {expMethod(e) === 'QRIS' && <span className="ml-1 text-[9px] bg-sky-500/20 text-sky-400 px-1.5 py-0.5 rounded-full">QRIS</span>}</p>
                          <p className="text-[10px] text-neutral-400 font-mono">Jam: {e.expense_time || '-'}</p>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-black text-red-400">- Rp {e.amount.toLocaleString()}</span>
                          <button onClick={() => handleDeleteExpense(e)} className="p-1.5 bg-red-500/20 text-red-400 rounded-lg">
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ========================================================= */}
        {/* OWNER MODE - TABS CORRESPONDING TO SCREENSHOT BOTTOM NAV  =*/}
        {/* ========================================================= */}
        {role === 'owner' && (
          <>
            {/* 1. HARI INI TAB (POS & DAILY TRANSACTIONS) */}
            {activeTab === 'pos' && (() => {
              const filteredPosTx = filterTransactionsByRange(transactions, selectedDate, posFilter);
              const totalPosSales = filteredPosTx.reduce((sum, t) => sum + t.amount, 0);

              return (
                <div className="space-y-6">
                  <WalkinPanel supabase={supabase} employees={employees} alert={alert} />
                  <div className="bg-card border border-line rounded-2xl p-5 shadow-xl flex justify-between items-center flex-wrap gap-3">
                    <h2 className="text-lg font-bold text-amber-400 flex items-center gap-2">
                      <Scissors size={18} /> Transaksi ({pn(posFilter)})
                    </h2>
                    <input type="date" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} className="bg-inner border border-neutral-800 p-2.5 rounded-xl text-white outline-none text-sm font-bold" />
                  </div>

                  {/* Period Filter Buttons for POS / Transactions */}
                  <div className="bg-card border border-line rounded-2xl p-4 shadow-xl space-y-3">
                    <p className="text-xs font-bold text-neutral-400 uppercase">Filter Periode Transaksi:</p>
                    <div className="grid grid-cols-4 gap-2">
                      {['harian', 'mingguan', 'bulanan', 'atur'].map(range => (
                        <button
                          key={PERIOD_BTN[range]}
                          type="button"
                          onClick={() => setPosFilter(range)}
                          className={`py-2.5 rounded-xl text-xs font-bold border capitalize transition ${posFilter === range ? 'bg-amber-500 text-black border-amber-500' : 'bg-inner text-neutral-400 border-neutral-800'}`}
                        >
                          {PERIOD_BTN[range]}
                        </button>
                      ))}
                    </div>
{renderRangeBox(posFilter, setPosFilter)}
                  </div>

                  <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-4">
                    <div className="flex justify-between items-center">
                      <h3 className="text-sm font-bold text-white">Daftar Transaksi ({pn(posFilter).toUpperCase()})</h3>
                      <span className="text-xs font-bold text-amber-500 bg-amber-500/10 px-3 py-1 rounded-full">
                        Rp {totalPosSales.toLocaleString()}
                      </span>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-neutral-800 text-neutral-400 font-bold">
                            <th className="py-3 px-2">NO</th>
                            <th className="py-3 px-2">TGL & JAM</th>
                            <th className="py-3 px-2">KAPSTER</th>
                            <th className="py-3 px-2">LAYANAN</th>
                            <th className="py-3 px-2">BAYAR</th>
                            <th className="py-3 px-2">NOMINAL</th>
                            <th className="py-3 px-2 text-right">AKSI</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-900">
                          {filteredPosTx.length === 0 ? (
                            <tr>
                              <td colSpan="7" className="py-6 text-center text-neutral-500">Belum ada transaksi pada periode ini.</td>
                            </tr>
                          ) : (
                            filteredPosTx.map((t, index) => (
                              <tr key={t.id} className="hover:bg-neutral-900/50">
                                <td className="py-3 px-2 font-mono text-neutral-400">{index + 1}</td>
                                <td className="py-3 px-2 font-mono text-emerald-400 font-semibold">{t.date} {t.transaction_time || ''}</td>
                                <td className="py-3 px-2 font-bold text-white uppercase">{t.employee}</td>
                                <td className="py-3 px-2 text-neutral-300">{t.service}</td>
                                <td className="py-3 px-2">
                                  <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${t.payment_method === 'Tunai' ? 'bg-amber-500/20 text-amber-400' : 'bg-blue-500/20 text-blue-400'}`}>
                                    {t.payment_method}
                                  </span>
                                </td>
                                <td className="py-3 px-2 font-black text-amber-500">Rp {t.amount.toLocaleString()}</td>
                                <td className="py-3 px-2 text-right">
                                  <button onClick={() => handleDeleteTransaction(t)} className="p-1.5 bg-red-500/20 text-red-400 rounded-lg">
                                    <Trash2 size={14} />
                                  </button>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {(() => {
                    const dl = deletedLog.filter(r => expInRange({ date: r.deleted_on }, posFilter, selectedDate));
                    return (
                      <div className="bg-card border border-red-500/30 rounded-2xl p-5 shadow-xl space-y-3">
                        <div className="flex justify-between items-center">
                          <h3 className="text-sm font-bold text-red-400 flex items-center gap-2"><Trash2 size={15} /> Transaksi Dihapus ({pn(posFilter).toUpperCase()})</h3>
                          <span className="text-xs font-bold text-red-400 bg-red-500/10 px-3 py-1 rounded-full">{dl.length} data</span>
                        </div>
                        {dl.length === 0 ? (
                          <p className="text-xs text-neutral-500">Tidak ada transaksi yang dihapus pada periode ini.</p>
                        ) : dl.map(r => (
                          <div key={r.id} className="bg-inner border border-neutral-800 rounded-xl p-3 space-y-1 text-xs">
                            <div className="flex justify-between">
                              <span className="font-bold text-white uppercase">{r.employee} • <span className="text-amber-400 normal-case">{r.service}</span></span>
                              <span className="font-black text-red-400">Rp {Number(r.amount).toLocaleString()}</span>
                            </div>
                            <p className="text-neutral-400">Transaksi: {r.date} {r.transaction_time || ''} • {r.payment_method} • Pelanggan: {r.customer || '-'}</p>
                            <p className="text-neutral-400">Dihapus: {r.deleted_on} {r.created_at ? new Date(r.created_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : ''} oleh <b className="text-white">{r.deleted_by}</b></p>
                            <p className="text-red-300">Alasan: {r.reason}</p>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              );
            })()}

            {/* 2. KAS TAB */}
            {activeTab === 'kas' && (() => {
              const kasFilteredTx = kasFilter === 'semua' ? [...transactions] : transactions.filter(t => inPeriod(t.date, kasFilter, selectedDate));
              const kasFilteredExp = kasFilter === 'semua' ? [...expenses] : expenses.filter(e => inPeriod(e.date, kasFilter, selectedDate));

              const kSales = kasFilteredTx.reduce((sum, t) => sum + t.amount, 0);
              const kTunai = kasFilteredTx.filter(t => t.payment_method === 'Tunai').reduce((sum, t) => sum + t.amount, 0);
              const kQris = kasFilteredTx.filter(t => t.payment_method === 'QRIS').reduce((sum, t) => sum + t.amount, 0);
              const kExp = kasFilteredExp.reduce((sum, e) => sum + e.amount, 0);
              const kExpTunai = kasFilteredExp.filter(e => expMethod(e) === 'Tunai').reduce((sum, e) => sum + e.amount, 0);
              const kExpQris = kExp - kExpTunai;
              const kDrawer = kTunai - kExpTunai;
              const kNet = kSales - kExp;

              return (
                <div className="space-y-6">
                  <div className="bg-card border border-line rounded-2xl p-5 shadow-xl flex justify-between items-center flex-wrap gap-3">
                    <h2 className="text-lg font-bold text-amber-400 flex items-center gap-2">
                      <Wallet size={18} /> Manajemen Kas & Pengeluaran
                    </h2>
                    <input type="date" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} className="bg-inner border border-neutral-800 p-2.5 rounded-xl text-white outline-none text-sm font-bold" />
                  </div>

                  {/* Period Filter Buttons for Kas */}
                  <div className="bg-card border border-line rounded-2xl p-4 shadow-xl space-y-3">
                    <p className="text-xs font-bold text-neutral-400 uppercase">Filter Periode Kas:</p>
                    <div className="grid grid-cols-4 gap-2">
                      {['harian', 'mingguan', 'bulanan', 'atur'].map(range => (
                        <button
                          key={PERIOD_BTN[range]}
                          type="button"
                          onClick={() => setKasFilter(range)}
                          className={`py-2.5 rounded-xl text-xs font-bold border capitalize transition ${kasFilter === range ? 'bg-amber-500 text-black border-amber-500' : 'bg-inner text-neutral-400 border-neutral-800'}`}
                        >
                          {PERIOD_BTN[range]}
                        </button>
                      ))}
                    </div>
{renderRangeBox(kasFilter, setKasFilter)}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-3">
                      <p className="text-xs text-neutral-400 font-bold uppercase">Uang Tunai di Laci ({pn(kasFilter)})</p>
                      <h3 className="text-2xl font-black text-emerald-400">Rp {kDrawer.toLocaleString()}</h3>
                      <p className="text-[11px] text-neutral-500">Tunai Masuk: Rp {kTunai.toLocaleString()} | Pengeluaran: -Rp {kExp.toLocaleString()}</p>
                    </div>
                    <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-3">
                      <p className="text-xs text-neutral-400 font-bold uppercase">Total QRIS / Transfer ({pn(kasFilter)})</p>
                      <h3 className="text-2xl font-black text-blue-400">Rp {kQris.toLocaleString()}</h3>
                      <p className="text-[11px] text-neutral-500">Tidak masuk ke laci kasir fisik</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-2">
                      <p className="text-xs text-neutral-400 font-bold">TOTAL OMSET ({pn(kasFilter).toUpperCase()})</p>
                      <h3 className="text-xl font-black text-amber-500">Rp {kSales.toLocaleString()}</h3>
                    </div>
                    <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-2">
                      <p className="text-xs text-neutral-400 font-bold">TOTAL PENGELUARAN ({pn(kasFilter).toUpperCase()})</p>
                      <h3 className="text-xl font-black text-red-400">-Rp {kExp.toLocaleString()}</h3>
                    </div>
                    <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-2">
                      <p className="text-xs text-neutral-400 font-bold">PENDAPATAN BERSIH ({pn(kasFilter).toUpperCase()})</p>
                      <h3 className="text-xl font-black text-emerald-400">Rp {kNet.toLocaleString()}</h3>
                    </div>
                  </div>

                  {/* LAPORAN PENDAPATAN BERSIH: TUNAI & QRIS DIPISAH */}
                  <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-3">
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      <TrendingUp size={16} className="text-emerald-400" /> Pendapatan Bersih Tunai & QRIS ({pn(kasFilter)})
                    </h3>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="bg-inner border border-neutral-800 rounded-xl p-3 space-y-1">
                        <p className="text-[11px] font-bold text-neutral-400 flex items-center gap-1"><Banknote size={12} /> TUNAI</p>
                        <p className="text-[11px] text-neutral-500">Masuk Rp {kTunai.toLocaleString()}</p>
                        <p className="text-[11px] text-red-400">Pengeluaran -Rp {kExpTunai.toLocaleString()}</p>
                        <p className="text-base font-black text-emerald-400">Rp {(kTunai - kExpTunai).toLocaleString()}</p>
                      </div>
                      <div className="bg-inner border border-neutral-800 rounded-xl p-3 space-y-1">
                        <p className="text-[11px] font-bold text-neutral-400 flex items-center gap-1"><CreditCard size={12} /> QRIS</p>
                        <p className="text-[11px] text-neutral-500">Masuk Rp {kQris.toLocaleString()}</p>
                        <p className="text-[11px] text-red-400">Pengeluaran -Rp {kExpQris.toLocaleString()}</p>
                        <p className="text-base font-black text-emerald-400">Rp {(kQris - kExpQris).toLocaleString()}</p>
                      </div>
                    </div>
                    <p className="text-[10px] text-neutral-500">Pengeluaran dipisah sesuai metode bayar yang dipilih saat input (data lama dianggap tunai). Total bersih = Rp {kNet.toLocaleString()}.</p>
                  </div>

                  {/* REKAP PENGELUARAN OWNER vs KAPSTER */}
                  <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-3">
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      <Receipt size={16} className="text-amber-400" /> Rekap Pengeluaran: Owner vs Kapster
                    </h3>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="text-neutral-400 text-left">
                            <th className="py-2">Periode</th><th className="py-2 text-right">Owner</th><th className="py-2 text-right">Kapster</th><th className="py-2 text-right">Operasional</th><th className="py-2 text-right">Total</th>
                          </tr>
                        </thead>
                        <tbody>
                          {withAtur(['harian', 'mingguan', 'bulanan'], kasFilter).map(r => {
                            const x = expSplit(r, selectedDate);
                            return (
                              <tr key={r} className="border-t border-neutral-800 text-white">
                                <td className="py-2 capitalize font-bold">{periodName(r)}<span className="block text-[10px] font-normal text-neutral-500 normal-case">{periodLabel(r, selectedDate)}</span></td>
                                <td className="py-2 text-right">Rp {x.owner.toLocaleString()}</td>
                                <td className="py-2 text-right">Rp {x.kapster.toLocaleString()}</td>
                                <td className="py-2 text-right">Rp {x.umum.toLocaleString()}</td>
                                <td className="py-2 text-right font-bold text-red-400">Rp {x.total.toLocaleString()}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    {(() => {
                      const per = {};
                      kasFilteredExp.forEach(e => { const n = expSpender(e); per[n] = (per[n] || 0) + e.amount; });
                      const names = Object.keys(per);
                      return names.length > 0 && (
                        <div className="space-y-1 pt-1">
                          <p className="text-[11px] font-bold text-neutral-400 uppercase">Per orang ({pn(kasFilter)})</p>
                          {names.map(n => (
                            <div key={n} className="flex justify-between text-xs bg-inner border border-neutral-800 rounded-lg px-3 py-2">
                              <span className="text-white">{n === 'OWNER' ? 'OWNER' : n === 'UMUM' ? 'OPERASIONAL TOKO' : `Kapster ${n}`}</span>
                              <span className="font-bold text-red-400">Rp {per[n].toLocaleString()}</span>
                            </div>
                          ))}
                        </div>
                      );
                    })()}
                    <p className="text-[10px] text-neutral-500">Harian = tanggal terpilih; Mingguan = 7 hari terakhir (tanggal terpilih mundur 6 hari); Bulanan = tanggal 1 sampai akhir bulan dari tanggal terpilih. Aturan ini sama di semua tab, Excel, dan WhatsApp.</p>
                  </div>

                  {/* RINCIAN PENGELUARAN + ALASAN (harian / mingguan / bulanan) */}
                  <div className="bg-card border border-red-500/30 rounded-2xl p-5 shadow-xl space-y-4">
                    <div className="flex justify-between items-center flex-wrap gap-2">
                      <h3 className="text-sm font-bold text-red-400 flex items-center gap-2">
                        <Receipt size={16} /> Rincian Pengeluaran & Alasan ({pn(kasFilter)})
                      </h3>
                      <span className="text-xs font-bold text-red-400 bg-red-500/10 px-3 py-1 rounded-full">
                        {kasFilteredExp.length} data • -Rp {kExp.toLocaleString()}
                      </span>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="text-neutral-400 text-left">
                            <th className="py-2">Periode</th>
                            <th className="py-2 text-right">Jumlah</th>
                            <th className="py-2 text-right">Tunai</th>
                            <th className="py-2 text-right">QRIS</th>
                            <th className="py-2 text-right">Total</th>
                          </tr>
                        </thead>
                        <tbody>
                          {withAtur(['harian', 'mingguan', 'bulanan'], kasFilter).map(r => {
                            const list = expenses.filter(e => expInRange(e, r, selectedDate));
                            const tn = list.filter(e => expMethod(e) === 'Tunai').reduce((sm, e) => sm + e.amount, 0);
                            const qr = list.filter(e => expMethod(e) === 'QRIS').reduce((sm, e) => sm + e.amount, 0);
                            return (
                              <tr key={r} className={`border-t border-neutral-800 ${r === kasFilter ? 'text-amber-400' : 'text-white'}`}>
                                <td className="py-2 capitalize font-bold">{periodName(r)}</td>
                                <td className="py-2 text-right">{list.length}x</td>
                                <td className="py-2 text-right">Rp {tn.toLocaleString()}</td>
                                <td className="py-2 text-right">Rp {qr.toLocaleString()}</td>
                                <td className="py-2 text-right font-bold text-red-400">Rp {(tn + qr).toLocaleString()}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    <div className="space-y-2">
                      {kasFilteredExp.length === 0 ? (
                        <p className="text-xs text-neutral-500 text-center py-3">Belum ada pengeluaran pada periode ini.</p>
                      ) : (
                        [...kasFilteredExp]
                          .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.expense_time || '').localeCompare(a.expense_time || ''))
                          .map(e => (
                            <div key={e.id} className="bg-inner border border-neutral-800 rounded-xl p-3 text-xs space-y-1">
                              <div className="flex justify-between items-start gap-3">
                                <div className="space-y-1">
                                  <p className="text-[10px] font-mono text-neutral-400">{e.date} • {e.expense_time || '-'}</p>
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-bold text-white uppercase">{expSpender(e)}</span>
                                    <span className={`text-[9px] px-1.5 py-0.5 rounded-full font-bold ${expMethod(e) === 'QRIS' ? 'bg-sky-500/20 text-sky-400' : 'bg-amber-500/20 text-amber-400'}`}>{expMethod(e)}</span>
                                  </div>
                                  <p className="text-neutral-300"><span className="text-neutral-500">Alasan:</span> {expReason(e) || '-'}</p>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="font-black text-red-400">-Rp {e.amount.toLocaleString()}</span>
                                  <button onClick={() => handleDeleteExpense(e)} className="p-1.5 bg-red-500/20 text-red-400 rounded-lg"><Trash2 size={13} /></button>
                                </div>
                              </div>
                            </div>
                          ))
                      )}
                    </div>
                    <p className="text-[10px] text-neutral-500">Mengikuti filter periode Kas di atas (harian / mingguan / bulanan) dan tanggal terpilih.</p>
                  </div>

                  <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-4">
                    <h3 className="text-sm font-bold text-white">Catat Pengeluaran Baru</h3>
                    <form onSubmit={handleAddExpense} className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <select 
                          value={expenseSpender}
                          onChange={(e) => setExpenseSpender(e.target.value)}
                          className="bg-inner border border-neutral-800 rounded-xl p-3 text-xs text-white capitalize outline-none"
                        >
                          <option value="owner">Pengeluaran Owner</option>
                          <option value="umum">Pengeluaran Operasional Toko</option>
                          {employees.map(emp => (
                            <option key={emp.name} value={emp.name}>Pengeluaran {emp.name.toUpperCase()}</option>
                          ))}
                        </select>
                        <MoneyInput 
                          placeholder="Nominal (Rp)"
                          value={expenseAmount} 
                          onChange={(e) => setExpenseAmount(e.target.value)} 
                          className="bg-inner border border-neutral-800 rounded-xl p-3 text-xs text-white outline-none" 
                          required 
                        />
                      </div>
                      <div className="">
                    <label className="block text-[11px] text-neutral-400 mb-1">Dibayar Pakai</label>
                    <div className="grid grid-cols-2 gap-2">
                      {['Tunai', 'QRIS'].map(m => (
                        <button key={m} type="button" onClick={() => setExpensePayment(m)}
                          className={`py-2 rounded-xl text-xs font-bold border ${expensePayment === m ? 'bg-amber-500 text-black border-amber-500' : 'bg-inner text-neutral-400 border-neutral-800'}`}>{m}</button>
                      ))}
                    </div>
                  </div>
                      <input 
                        type="text" 
                        placeholder="Alasan / Keterangan Pengeluaran" 
                        value={expenseDesc} 
                        onChange={(e) => setExpenseDesc(e.target.value)} 
                        className="w-full bg-inner border border-neutral-800 rounded-xl p-3 text-xs text-white outline-none" 
                        required 
                      />
                      <button type="submit" disabled={busy} className="w-full py-3 bg-red-500/20 text-red-400 font-bold rounded-xl border border-red-500/30 hover:bg-red-500/30 transition text-xs disabled:opacity-60">
                        + Simpan Pengeluaran
                      </button>
                    </form>
                  </div>
                </div>
              );
            })()}

            {/* 3. GAJI TAB */}
            {activeTab === 'gaji' && (
              <div className="space-y-6">
                <div className="bg-card border border-line rounded-2xl p-5 shadow-xl flex justify-between items-center flex-wrap gap-3">
                  <h2 className="text-lg font-bold text-amber-400 flex items-center gap-2">
                    <Users size={18} /> Skema Gaji & Slip Kapster
                  </h2>
                  <input type="date" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} className="bg-inner border border-neutral-800 p-2.5 rounded-xl text-white outline-none text-sm font-bold" />
                </div>

                {/* Period Filter Buttons for Gaji */}
                <div className="bg-card border border-line rounded-2xl p-4 shadow-xl space-y-3">
                  <p className="text-xs font-bold text-neutral-400 uppercase">Filter Periode Gaji & Rekapan:</p>
                  <div className="grid grid-cols-4 gap-2">
                    {['harian', 'mingguan', 'bulanan', 'atur'].map(range => (
                      <button
                        key={PERIOD_BTN[range]}
                        type="button"
                        onClick={() => setGajiFilter(range)}
                        className={`py-2.5 rounded-xl text-xs font-bold border capitalize transition ${gajiFilter === range ? 'bg-amber-500 text-black border-amber-500' : 'bg-inner text-neutral-400 border-neutral-800'}`}
                      >
                        {PERIOD_BTN[range]}
                      </button>
                    ))}
                  </div>
{renderRangeBox(gajiFilter, setGajiFilter)}
                  <p className="text-[11px] text-neutral-400">Periode: <b className="text-amber-400">{periodLabel(gajiFilter, selectedDate)}</b></p>
                  <button type="button" onClick={exportGajiPdf} disabled={gajiPdfBusy}
                    className="w-full flex items-center justify-center gap-2 p-3.5 bg-sky-500/15 text-sky-400 border border-sky-500/30 rounded-xl font-bold text-xs disabled:opacity-60">
                    <FileText size={18} /> {gajiPdfBusy ? 'Membuat PDF…' : `Unduh PDF Total Gaji Kapster (${pn(gajiFilter)})`}
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {employees.filter(e => e.active).map(emp => {
                    const stats = getEmployeeStatsForRange(emp.name, selectedDate, gajiFilter);
                    // Calculate commission split based on ratio (e.g. "60/40" -> Kapster gets 60% of total omset or custom calculation)
                    const ratioParts = emp.ratio.split('/');
                    const kapsterPercentage = parseFloat(ratioParts[0]) || 60;
                    const computedSalary = (stats.total * kapsterPercentage) / 100;

                    return (
                      <div key={emp.name} className="bg-card border border-line rounded-2xl p-6 shadow-xl space-y-4">
                        <div className="flex justify-between items-center">
                          <h3 className="text-xl font-black uppercase text-white">{emp.name}</h3>
                          <span className="text-xs font-bold bg-amber-500/10 text-amber-400 px-3 py-1 rounded-full border border-amber-500/20">
                            Skema: {emp.ratio}
                          </span>
                        </div>
                        <div className="space-y-2 text-xs text-neutral-300">
                          <div className="flex justify-between">
                            <span className="text-neutral-400">Total Kepala:</span>
                            <span className="font-bold text-white">{stats.count} Kepala</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-neutral-400">Total Omset:</span>
                            <span className="font-bold text-white">Rp {stats.total.toLocaleString()}</span>
                          </div>
                          <div className="flex justify-between pt-2 border-t border-neutral-800">
                            <span className="text-amber-400 font-bold">Estimasi Bagi Hasil ({emp.ratio}):</span>
                            <span className="font-black text-amber-400 text-sm">Rp {computedSalary.toLocaleString()}</span>
                          </div>
                        </div>
                        <button 
                          onClick={() => {
                            setSlipModalEmp(emp);
                            setSlipBon('');
                            setSlipMeal('');
                          }}
                          className="w-full py-3 bg-amber-500 text-black font-extrabold rounded-xl hover:bg-amber-400 transition text-xs flex items-center justify-center gap-2 shadow-lg"
                        >
                          <Printer size={15} /> Buat & Kirim Slip Gaji
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 4. REKAP TAB */}
            {activeTab === 'recap' && (
              <div className="space-y-6">
                <div className="bg-card border border-line rounded-2xl p-5 shadow-xl flex justify-between items-center">
                  <h2 className="text-lg font-bold text-amber-400 flex items-center gap-2">
                    <TrendingUp size={18} /> Rekap Keuangan & Tren Omset
                  </h2>
                  <input type="date" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} className="bg-inner border border-neutral-800 p-2.5 rounded-xl text-white outline-none text-sm font-bold" />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-2">
                    <p className="text-xs text-neutral-400 font-bold">TOTAL OMSET</p>
                    <h3 className="text-2xl font-black text-amber-500">Rp {totalSales.toLocaleString()}</h3>
                  </div>
                  <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-2">
                    <p className="text-xs text-neutral-400 font-bold">TOTAL PENGELUARAN</p>
                    <h3 className="text-2xl font-black text-red-400">- Rp {totalExpenseAmount.toLocaleString()}</h3>
                  </div>
                  <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-2">
                    <p className="text-xs text-neutral-400 font-bold">PENDAPATAN BERSIH</p>
                    <h3 className="text-2xl font-black text-emerald-400">Rp {netIncome.toLocaleString()}</h3>
                  </div>
                </div>

                {(() => {
                  const r = methodReport(recapFilter, selectedDate);
                  const Row = ({ label, v, cls }) => (<div className="flex justify-between text-xs"><span className="text-neutral-400">{label}</span><span className={`font-bold ${cls || 'text-white'}`}>Rp {v.toLocaleString()}</span></div>);
                  return (
                    <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-4">
                      <h3 className="text-sm font-bold text-white flex items-center gap-2">
                        <Wallet size={16} className="text-amber-400" /> Rekap Tunai & QRIS ({pn(recapFilter)})
                      </h3>
                      <div className="grid grid-cols-4 gap-2">
                        {['harian', 'mingguan', 'bulanan', 'atur'].map(x => (
                          <button key={x} type="button" onClick={() => setRecapFilter(x)}
                            className={`py-2 rounded-xl text-xs font-bold border capitalize transition ${recapFilter === x ? 'bg-amber-500 text-black border-amber-500' : 'bg-inner text-neutral-400 border-neutral-800'}`}>{PERIOD_BTN[x]}</button>
                        ))}
                      </div>
{renderRangeBox(recapFilter, setRecapFilter)}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="bg-inner border border-neutral-800 rounded-xl p-4 space-y-2">
                          <p className="text-xs font-bold text-neutral-300 flex items-center gap-1"><Banknote size={13} /> TUNAI</p>
                          <Row label="Pendapatan tunai" v={r.inT} cls="text-amber-400" />
                          <Row label="Pengeluaran tunai" v={r.outT} cls="text-red-400" />
                          <div className="border-t border-neutral-800 pt-2"><Row label="Bersih tunai" v={r.netT} cls="text-emerald-400" /></div>
                        </div>
                        <div className="bg-inner border border-neutral-800 rounded-xl p-4 space-y-2">
                          <p className="text-xs font-bold text-neutral-300 flex items-center gap-1"><CreditCard size={13} /> QRIS</p>
                          <Row label="Pendapatan QRIS" v={r.inQ} cls="text-amber-400" />
                          <Row label="Pengeluaran QRIS" v={r.outQ} cls="text-red-400" />
                          <div className="border-t border-neutral-800 pt-2"><Row label="Bersih QRIS" v={r.netQ} cls="text-emerald-400" /></div>
                        </div>
                      </div>
                      <div className="flex justify-between items-center bg-inner border border-emerald-500/30 rounded-xl px-4 py-3">
                        <span className="text-xs font-bold text-neutral-300">TOTAL BERSIH (TUNAI + QRIS)</span>
                        <span className="text-lg font-black text-emerald-400">Rp {r.net.toLocaleString()}</span>
                      </div>
                      <p className="text-[10px] text-neutral-500">Harian = tanggal terpilih; Mingguan = 7 hari berakhir di tanggal itu; Bulanan = bulan dari tanggal itu.</p>
                    </div>
                  );
                })()}

                {(() => {
                  const r = methodReport(recapFilter, selectedDate);
                  const tab = savings.filter(x => expInRange(x, recapFilter, selectedDate)).reduce((sm, x) => sm + x.amount, 0);
                  return renderLaciCard(`Uang di Laci (${pn(recapFilter)})`, { inT: r.inT, inQ: r.inQ, outT: r.outT, outQ: r.outQ, tab });
                })()}

                {renderKapsterLaciTable(`Hitungan Laci per Kapster (${pn(recapFilter)})`, recapFilter, selectedDate)}

                {/* PERBANDINGAN PERIODE + GRAFIK TREN (mengikuti tombol periode di kartu Tunai & QRIS) */}
                {(() => {
                  const c = buildCompare(recapFilter, selectedDate);
                  const rpx = (v) => (v < 0 ? '-' : '') + 'Rp ' + Math.abs(Math.round(v)).toLocaleString();
                  const Badge = ({ d, good }) => {
                    if (!d) return <span className="text-[10px] text-neutral-500">tanpa pembanding</span>;
                    const flat = d.dir === 'flat', ok = d.dir === good;
                    const cls = flat ? 'text-neutral-400 bg-neutral-800' : ok ? 'text-emerald-400 bg-emerald-500/15' : 'text-red-400 bg-red-500/15';
                    const txt = d.pct == null ? (flat ? '0%' : 'baru') : `${d.diff > 0 ? '+' : ''}${d.pct.toFixed(1).replace('.', ',')}%`;
                    return <span className={`text-[11px] font-black px-2 py-0.5 rounded-full ${cls}`}>{flat ? '＝' : d.dir === 'up' ? '▲' : '▼'} {txt}</span>;
                  };
                  const tiles = [
                    { l: 'OMSET', k: 'omset', d: c.dOmset, good: 'up', col: 'text-amber-400', money: true },
                    { l: 'PENGELUARAN', k: 'exp', d: c.dExp, good: 'down', col: 'text-red-400', money: true },
                    { l: 'BERSIH (SEBELUM GAJI)', k: 'net', d: c.dNet, good: 'up', col: 'text-emerald-400', money: true },
                    { l: 'GAJI KAPSTER', k: 'gaji', d: c.dGaji, good: 'down', col: 'text-sky-400', money: true },
                    { l: 'BERSIH RUKO', k: 'ruko', d: c.dRuko, good: 'up', col: 'text-emerald-400', money: true },
                    { l: 'KEPALA DIPOTONG', k: 'count', d: c.dCount, good: 'up', col: 'text-amber-400', money: false },
                  ];
                  const fm = (v, money) => (money ? rpx(v) : String(v));
                  const kNow = omsetPerKapster(transactions, c.start, c.end);
                  const kPrev = c.pr && c.prev ? omsetPerKapster(transactions, c.pr.start, c.pr.end) : null;
                  const kRows = Object.keys({ ...kNow, ...(kPrev || {}) }).map(n => ({ n, now: (kNow[n] || { omset: 0 }).omset, prev: kPrev ? (kPrev[n] || { omset: 0 }).omset : null })).sort((a, b) => b.now - a.now);

                  // grafik tren
                  const pts = c.trend.points, hasPrev = pts.some(q => q.prevOmset != null);
                  let mx = Math.max(...pts.map(q => Math.max(q.omset, q.exp, q.prevOmset || 0)), 1);
                  const mag = Math.pow(10, Math.floor(Math.log10(mx))); mx = Math.ceil(mx / (mag / 2)) * (mag / 2);
                  const VW = 360, VH = 190, L = 40, R = 8, T = 10, B = 24, cw = VW - L - R, chh = VH - T - B;
                  const slot = cw / pts.length, bw = Math.min(22, slot * 0.62);
                  const X = (i) => L + slot * i + slot / 2, Y = (v) => T + chh - (v / mx) * chh;
                  const kfmt = (v) => (v >= 1e6 ? (v / 1e6).toFixed(v >= 1e7 ? 0 : 1).replace('.', ',') + 'jt' : v >= 1e3 ? Math.round(v / 1e3) + 'rb' : String(Math.round(v)));
                  const every = Math.ceil(pts.length / 8);
                  const line = (key) => pts.map((q, i) => (q[key] == null ? null : `${X(i)},${Y(q[key])}`)).filter(Boolean).join(' ');
                  const best = pts.reduce((a, q) => (q.omset > a.omset ? q : a), pts[0]);
                  const avgOm = Math.round(pts.reduce((a, q) => a + q.omset, 0) / pts.length);
                  const unit = c.trend.step === 1 ? 'hari' : c.trend.step === 7 ? 'minggu' : '30 hari';

                  return (
                    <>
                      <div className="bg-card border border-amber-500/40 rounded-2xl p-5 shadow-xl space-y-3">
                        <p className="text-[11px] font-bold text-neutral-400 uppercase">Ringkasan Ruko · {periodLabel(recapFilter, selectedDate)}</p>
                        <div className="grid grid-cols-2 gap-3">
                          <div className="bg-inner border border-neutral-800 rounded-xl p-3">
                            <p className="text-[10px] font-bold text-neutral-400">TOTAL KEPALA DIPOTONG</p>
                            <p className="text-2xl font-black text-amber-400">{c.cur.count}<span className="text-xs font-bold text-neutral-400"> kepala</span></p>
                          </div>
                          <div className="bg-inner border border-neutral-800 rounded-xl p-3">
                            <p className="text-[10px] font-bold text-neutral-400">BERSIH RUKO</p>
                            <p className={`text-xl font-black ${c.cur.ruko < 0 ? 'text-red-400' : 'text-emerald-400'}`}>{rpx(c.cur.ruko)}</p>
                          </div>
                        </div>
                        <p className="text-[11px] text-neutral-400 leading-relaxed">
                          Omset <b className="text-white">{rpx(c.cur.omset)}</b> − pengeluaran <b className="text-red-400">{rpx(c.cur.exp)}</b> − gaji kapster <b className="text-sky-400">{rpx(c.cur.gaji)}</b> = <b className={c.cur.ruko < 0 ? 'text-red-400' : 'text-emerald-400'}>{rpx(c.cur.ruko)}</b>
                        </p>
                      </div>

                      <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-4">
                        <div>
                          <h3 className="text-sm font-bold text-white flex items-center gap-2">
                            <TrendingUp size={16} className="text-amber-500" /> Perbandingan Periode ({pn(recapFilter)})
                          </h3>
                          <p className="text-[11px] text-neutral-400 mt-1">
                            <b className="text-amber-400">{periodLabel(recapFilter, selectedDate)}</b>
                            {c.prev ? <> dibanding <b className="text-neutral-300">{labelRentang(c.pr.start, c.pr.end)}</b></> : recapFilter === 'semua' ? ' · "Semua" tidak punya pembanding' : ' · belum ada data di periode sebelumnya'}
                          </p>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          {tiles.map(t => (
                            <div key={t.k} className="bg-inner border border-neutral-800 rounded-xl p-3 space-y-1.5">
                              <p className="text-[10px] font-bold text-neutral-400">{t.l}</p>
                              <p className={`text-base font-black ${t.col}`}>{fm(c.cur[t.k], t.money)}</p>
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-[10px] text-neutral-500">{c.prev ? `Sebelumnya ${fm(c.prev[t.k], t.money)}` : '—'}</span>
                              </div>
                              <Badge d={t.d} good={t.good} />
                            </div>
                          ))}
                        </div>
                        {c.prev && (
                          <p className="text-[11px] text-neutral-400">
                            Selisih bersih ruko: <b className={c.dRuko.diff >= 0 ? 'text-emerald-400' : 'text-red-400'}>{c.dRuko.diff > 0 ? '+' : ''}{rpx(c.dRuko.diff)}</b> · Rata-rata per transaksi {rpx(c.cur.avg)} (sebelumnya {rpx(c.prev.avg)})
                          </p>
                        )}
                        {kRows.length > 0 && (
                          <div className="overflow-x-auto">
                            <table className="w-full text-xs">
                              <thead><tr className="text-neutral-400 text-left border-b border-neutral-800">
                                <th className="py-2 font-bold">Kapster</th><th className="py-2 font-bold text-right">Omset</th>
                                {kPrev && <><th className="py-2 font-bold text-right">Sebelumnya</th><th className="py-2 font-bold text-right">Δ</th></>}
                              </tr></thead>
                              <tbody>
                                {kRows.map(r => {
                                  const d = r.prev != null ? delta(r.now, r.prev) : null;
                                  return (
                                    <tr key={r.n} className="border-b border-neutral-800/60">
                                      <td className="py-2 font-bold text-white capitalize">{r.n}</td>
                                      <td className="py-2 text-right text-amber-400 font-bold">{rpx(r.now)}</td>
                                      {kPrev && <>
                                        <td className="py-2 text-right text-neutral-400">{rpx(r.prev)}</td>
                                        <td className="py-2 text-right"><Badge d={d} good="up" /></td>
                                      </>}
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>

                      <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-3">
                        <h3 className="text-sm font-bold text-white flex items-center gap-2">
                          <TrendingUp size={16} className="text-amber-500" /> Grafik Tren ({pn(recapFilter)})
                        </h3>
                        <p className="text-[11px] text-neutral-400">
                          {c.trend.note || `Per ${unit}`} · {labelRentang(c.trend.start, c.trend.end)}
                        </p>
                        <div className="bg-inner border border-neutral-800 rounded-xl p-2">
                          <svg viewBox={`0 0 ${VW} ${VH}`} className="w-full h-auto" role="img" aria-label="Grafik tren omset dan pengeluaran">
                            {[0, 1, 2, 3, 4].map(g => {
                              const gy = T + chh - (chh * g) / 4;
                              return (
                                <g key={g}>
                                  <line x1={L} x2={VW - R} y1={gy} y2={gy} stroke="#525252" strokeOpacity="0.35" strokeWidth="0.6" />
                                  <text x={L - 4} y={gy + 3} textAnchor="end" fontSize="8" fill="#a3a3a3">{kfmt((mx * g) / 4)}</text>
                                </g>
                              );
                            })}
                            {pts.map((q, i) => (
                              <g key={i}>
                                {q.omset > 0 && <rect x={X(i) - bw / 2} y={Y(q.omset)} width={bw} height={Math.max(1, T + chh - Y(q.omset))} rx="2" style={{ fill: 'rgb(var(--ac-500))' }} />}
                                {i % every === 0 && <text x={X(i)} y={VH - 8} textAnchor="middle" fontSize="8" fill="#a3a3a3">{q.label}</text>}
                              </g>
                            ))}
                            {pts.length > 1 && <polyline points={line('exp')} fill="none" stroke="#f87171" strokeWidth="1.6" strokeLinejoin="round" />}
                            {hasPrev && pts.length > 1 && <polyline points={line('prevOmset')} fill="none" stroke="#38bdf8" strokeWidth="1.6" strokeDasharray="4 3" strokeLinejoin="round" />}
                            {pts.length <= 16 && pts.map((q, i) => (
                              <g key={'d' + i}>
                                <circle cx={X(i)} cy={Y(q.exp)} r="2" fill="#f87171" />
                                {hasPrev && q.prevOmset != null && <circle cx={X(i)} cy={Y(q.prevOmset)} r="2" fill="#38bdf8" />}
                              </g>
                            ))}
                          </svg>
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-neutral-300">
                          <span className="flex items-center gap-1.5"><i className="inline-block w-3 h-2.5 rounded-sm" style={{ background: 'rgb(var(--ac-500))' }} /> Omset</span>
                          <span className="flex items-center gap-1.5"><i className="inline-block w-3 h-0.5 bg-red-400" /> Pengeluaran</span>
                          {hasPrev && <span className="flex items-center gap-1.5"><i className="inline-block w-3 border-t-2 border-dashed border-sky-400" /> Omset periode sebelumnya</span>}
                        </div>
                        <p className="text-[11px] text-neutral-400">
                          Tertinggi: <b className="text-amber-400">{best.label}</b> ({rpx(best.omset)}) · Rata-rata omset per {unit}: <b className="text-amber-400">{rpx(avgOm)}</b>
                        </p>
                      </div>
                    </>
                  );
                })()}

                {/* WEEKLY TREND CHART */}
                <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-4">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <TrendingUp size={16} className="text-amber-500" /> Grafik Tren Omset 7 Hari Terakhir
                  </h3>
                  <div className="p-4 bg-inner border border-neutral-800 rounded-xl space-y-4">
                    <div className="flex items-end justify-between gap-2 h-40 pt-6 px-2 border-b border-neutral-800">
                      {weeklyTrend.map((w, idx) => {
                        const heightPercent = Math.max((w.omset / maxWeeklyOmset) * 100, 10);
                        return (
                          <div key={idx} className="flex-1 flex flex-col items-center gap-1 h-full justify-end group relative">
                            <div className="absolute -top-8 bg-neutral-800 text-amber-400 text-[10px] font-bold px-2 py-1 rounded opacity-0 group-hover:opacity-100 transition whitespace-nowrap z-10">
                              Rp {w.omset.toLocaleString()}
                            </div>
                            <span className="text-[10px] text-neutral-400 font-mono">Rp {(w.omset/1000).toFixed(0)}k</span>
                            <div 
                              className="w-full bg-gradient-to-t from-amber-600 to-amber-400 rounded-t-lg transition-all duration-500 hover:bg-amber-300"
                              style={{ height: `${heightPercent}%` }}
                            ></div>
                            <span className="text-[11px] font-bold text-white uppercase mt-1">{w.dayName}</span>
                          </div>
                        );
                      })}
                    </div>
                    <p className="text-[11px] text-neutral-500 text-center">Menampilkan grafik perbandingan omset harian dalam 7 hari ke belakang.</p>
                  </div>
                </div>

                <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-4">
                  <h3 className="text-sm font-bold text-neutral-300 flex items-center gap-2">
                    <FileSpreadsheet size={16} className="text-emerald-400" /> Export Laporan Excel & WhatsApp
                  </h3>
                  <p className="text-[11px] text-neutral-500">Cadangan data lengkap terakhir: <b className={daysSinceBackup >= 7 ? 'text-amber-400' : 'text-neutral-300'}>{lastBackup}</b> ({daysSinceBackup === 0 ? 'hari ini' : daysSinceBackup + ' hari lalu'}). Tekan <b className="text-neutral-300">Cadangkan SEMUA Data</b> di bawah untuk mencadangkan (tombol Excel periode di bawahnya hanya laporan).</p>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                    {['harian', 'mingguan', 'bulanan', 'atur', 'semua'].map(range => (
                      <button
                        key={range}
                        type="button"
                        onClick={() => setExportRange(range)}
                        className={`py-2.5 rounded-xl text-xs font-bold border capitalize transition ${exportRange === range ? 'bg-amber-500 text-black border-amber-500' : 'bg-inner text-neutral-400 border-neutral-800'}`}
                      >
                        {PERIOD_BTN[range]}
                      </button>
                    ))}
                  </div>
{renderRangeBox(exportRange, setExportRange)}
                  <p className="text-[11px] text-neutral-400">Periode laporan: <b className="text-amber-400">{periodLabel(exportRange, selectedDate)}</b>{exportRange === 'mingguan' ? ' (7 hari terakhir)' : ''}</p>
                  <button onClick={exportFullBackup} disabled={backingUp} className="w-full flex items-center justify-center gap-2 p-3.5 bg-amber-500 text-black border border-amber-400 rounded-xl font-extrabold text-xs disabled:opacity-60">
                    <Download size={18} /> {backingUp ? 'Mengunduh semua data…' : 'Cadangkan SEMUA Data (lengkap)'}
                  </button>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                    <button onClick={() => exportToExcel()} className="flex items-center justify-center gap-2 p-3.5 bg-emerald-600/15 text-emerald-400 border border-emerald-500/30 rounded-xl font-bold text-xs">
                      <Download size={18} /> Download Excel ({pn(exportRange)})
                    </button>
                    <button onClick={sendReportWA} className="flex items-center justify-center gap-2 p-3.5 bg-[#25D366]/15 text-[#25D366] border border-[#25D366]/30 rounded-xl font-bold text-xs">
                      <Share2 size={18} /> Kirim Rekap ke WhatsApp
                    </button>
                    <button onClick={exportToPdf} disabled={pdfBusy} className="flex items-center justify-center gap-2 p-3.5 bg-sky-500/15 text-sky-400 border border-sky-500/30 rounded-xl font-bold text-xs disabled:opacity-60">
                      <FileText size={18} /> {pdfBusy ? 'Membuat PDF…' : `Unduh PDF (${pn(exportRange)})`}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* TABUNGAN RUKO (OWNER) */}
            {activeTab === 'tabungan' && (
              <div className="space-y-6">
                <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-4">
                  <h2 className="text-lg font-bold text-emerald-400 flex items-center gap-2">
                    <Banknote size={18} /> Tabungan Bayar Ruko
                  </h2>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="bg-inner border border-neutral-800 rounded-xl p-3">
                      <p className="text-[11px] text-neutral-400 font-bold">TARGET (28 Feb 2027)</p>
                      <p className="text-base font-black text-white">Rp {targetTabungan.toLocaleString()}</p>
                    </div>
                    <div className="bg-inner border border-neutral-800 rounded-xl p-3">
                      <p className="text-[11px] text-neutral-400 font-bold">TERKUMPUL</p>
                      <p className="text-base font-black text-emerald-400">Rp {totalTabungan.toLocaleString()}</p>
                    </div>
                    <div className="bg-inner border border-neutral-800 rounded-xl p-3 col-span-2">
                      <p className="text-[11px] text-neutral-400 font-bold">KURANG</p>
                      <p className="text-base font-black text-red-400">Rp {sisaTabungan.toLocaleString()}</p>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="w-full h-3 bg-inner rounded-full overflow-hidden border border-neutral-800">
                      <div className="h-full bg-gradient-to-r from-emerald-600 to-emerald-400" style={{ width: `${progressTabungan}%` }}></div>
                    </div>
                    <p className="text-[11px] text-neutral-400">{progressTabungan.toFixed(1)}% tercapai</p>
                  </div>
                </div>

                <form onSubmit={handleWithdrawSaving} className="bg-card border border-red-500/30 rounded-2xl p-5 shadow-xl space-y-3">
                  <h3 className="text-sm font-bold text-red-400 flex items-center gap-2"><ArrowDownRight size={16} /> Ambil Tabungan (Owner)</h3>
                  <p className="text-[11px] text-neutral-400">Dipakai kalau tabungan terpaksa diambil (darurat). Total terkumpul otomatis berkurang dan tercatat di riwayat.</p>
                  <MoneyInput name="withdrawAmount" placeholder="Nominal yang diambil (Rp)" className="w-full bg-inner border border-neutral-800 rounded-xl p-3 text-xs text-white outline-none" required />
                  <input name="withdrawReason" type="text" placeholder="Alasan (contoh: darurat)" className="w-full bg-inner border border-neutral-800 rounded-xl p-3 text-xs text-white outline-none" />
                  <button type="submit" disabled={busy} className="w-full py-3 bg-red-500 text-white font-extrabold rounded-xl text-xs hover:bg-red-400 transition disabled:opacity-50">
                    − Ambil dari Tabungan
                  </button>
                  {totalDiambil > 0 && <p className="text-[10px] text-neutral-500">Total yang sudah diambil sejauh ini: Rp {totalDiambil.toLocaleString()}</p>}
                </form>

                <div className="bg-card border border-amber-500/30 rounded-2xl p-5 shadow-xl space-y-3">
                  <h3 className="text-sm font-bold text-amber-400 flex items-center gap-2"><Calendar size={16} /> Kalkulasi Nabung (Senin Libur)</h3>
                  <p className="text-xs text-neutral-300">
                    Dari hari ini ({todayStr}) sampai 28 Februari 2027 ada <b>{tabDays.total} hari</b>, dikurangi <b>{tabDays.mondays} hari Senin</b> = <b>{tabDays.nonMonday} hari nabung</b>.
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="bg-inner border border-neutral-800 rounded-xl p-3">
                      <p className="text-[11px] text-neutral-400 font-bold">HARUS NABUNG / HARI</p>
                      <p className="text-lg font-black text-amber-400">Rp {targetPerDay.toLocaleString()}</p>
                    </div>
                    <div className="bg-inner border border-neutral-800 rounded-xl p-3">
                      <p className="text-[11px] text-neutral-400 font-bold">PER MINGGU (6 HARI)</p>
                      <p className="text-lg font-black text-amber-400">Rp {targetPerWeek.toLocaleString()}</p>
                    </div>
                  </div>
                  <p className="text-[11px] text-neutral-400">
                    {todayIsMonday ? 'Hari ini Senin (libur nabung). ' : `Setoran hari ini: Rp ${savedToday.toLocaleString()} dari Rp ${targetPerDay.toLocaleString()}. `}
                    Angka ini otomatis menyesuaikan: kalau tabungan kurang/lebih, nominal per hari dihitung ulang dari sisa hari.
                  </p>
                  <p className="text-[10px] text-neutral-500">Hitungan dari awal bulan ini: {tabTotalDays.total} hari, {tabTotalDays.mondays} Senin, {tabTotalDays.nonMonday} hari nabung.</p>
                </div>

                <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-2">
                  <h3 className="text-sm font-bold text-white">Riwayat Setoran</h3>
                  {savingsAll.length === 0 && <p className="text-xs text-neutral-500">Belum ada setoran.</p>}
                  {savingsAll.slice(0, 30).map(sv => (
                    <div key={sv.id} className={`flex justify-between items-center bg-inner border rounded-xl px-3 py-2 text-xs ${sv.amount < 0 ? 'border-red-500/40' : 'border-neutral-800'}`}>
                      <span className="text-neutral-400">{sv.date}{sv.saver_name && <b className={`ml-2 uppercase ${sv.amount < 0 ? 'text-red-400' : 'text-white'}`}>{sv.saver_name}</b>}</span>
                      <span className="flex items-center gap-3">
                        {sv.amount < 0
                          ? <b className="text-red-400">− Rp {Math.abs(sv.amount).toLocaleString()}</b>
                          : <b className="text-emerald-400">Rp {sv.amount.toLocaleString()}</b>}
                        <button onClick={() => handleDeleteSaving(sv)} className="text-red-400"><Trash2 size={14} /></button>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 5. SETTING TAB (EXACTLY MATCHING USER SCREENSHOT) */}
            {activeTab === 'setting' && (
              <div className="space-y-6">
                {settingView === 'main' && (
                  <div className="bg-card border border-line rounded-3xl p-6 shadow-2xl space-y-4">
                    <div>
                      <h2 className="text-xl font-black text-white">Pengaturan & Tools</h2>
                      <p className="text-xs text-neutral-400">Kelola data barbershop, tarif layanan & addon, serta keamanan akun Owner.</p>
                    </div>

                    <div className="space-y-3 pt-2">
                      <div 
                        onClick={() => alert('Fitur Data Pelanggan Aktif')}
                        className="p-4 bg-inner border border-neutral-800 rounded-2xl flex justify-between items-center cursor-pointer hover:border-amber-500 transition"
                      >
                        <div className="flex items-center gap-3">
                          <Users size={20} className="text-amber-500" />
                          <div>
                            <p className="text-xs font-bold text-white">Lihat Data Pelanggan</p>
                            <p className="text-[10px] text-neutral-400">Aktif (Opsional)</p>
                          </div>
                        </div>
                        <span className="text-neutral-500 font-bold">›</span>
                      </div>

                      <div 
                        onClick={() => setSettingView('kelola_barberman')}
                        className="p-4 bg-inner border border-neutral-800 rounded-2xl flex justify-between items-center cursor-pointer hover:border-amber-500 transition"
                      >
                        <div className="flex items-center gap-3">
                          <Scissors size={20} className="text-amber-500" />
                          <div>
                            <p className="text-xs font-bold text-white">Kelola Barberman & Skema Gaji</p>
                            <p className="text-[10px] text-neutral-400">{employees.length} Barberman di cabang ini</p>
                          </div>
                        </div>
                        <span className="text-neutral-500 font-bold">›</span>
                      </div>

                      <div 
                        onClick={() => setActiveTab('services')}
                        className="p-4 bg-inner border border-neutral-800 rounded-2xl flex justify-between items-center cursor-pointer hover:border-amber-500 transition"
                      >
                        <div className="flex items-center gap-3">
                          <ShoppingBag size={20} className="text-amber-500" />
                          <div>
                            <p className="text-xs font-bold text-white">Layanan & Tambahan (Addon)</p>
                            <p className="text-[10px] text-neutral-400">{services.length} layanan terdaftar</p>
                          </div>
                        </div>
                        <span className="text-neutral-500 font-bold">›</span>
                      </div>

                      <div 
                        onClick={() => alert('Cabang Utama: Rekap GC Bang All')}
                        className="p-4 bg-inner border border-neutral-800 rounded-2xl flex justify-between items-center cursor-pointer hover:border-amber-500 transition"
                      >
                        <div className="flex items-center gap-3">
                          <Calendar size={20} className="text-amber-500" />
                          <div>
                            <p className="text-xs font-bold text-white">Kelola Cabang</p>
                            <p className="text-[10px] text-neutral-400">1 cabang terdaftar</p>
                          </div>
                        </div>
                        <span className="text-neutral-500 font-bold">›</span>
                      </div>

                      <div 
                        onClick={() => alert('Langganan Anda: Selamanya (Free Tier 24/7)')}
                        className="p-4 bg-inner border border-neutral-800 rounded-2xl flex justify-between items-center cursor-pointer hover:border-amber-500 transition"
                      >
                        <div className="flex items-center gap-3">
                          <Wallet size={20} className="text-amber-500" />
                          <div>
                            <p className="text-xs font-bold text-white">Langganan</p>
                            <p className="text-[10px] text-neutral-400">Tanpa Batas Waktu (Aktivasi Selamanya)</p>
                          </div>
                        </div>
                        <span className="text-neutral-500 font-bold">›</span>
                      </div>

                      <div 
                        onClick={bukaEditorBg}
                        className="p-4 bg-inner border border-neutral-800 rounded-2xl flex justify-between items-center cursor-pointer hover:border-amber-500 transition"
                      >
                        <div className="flex items-center gap-3">
                          <Palette size={20} className="text-amber-500" />
                          <div>
                            <p className="text-xs font-bold text-white">Tampilan & Background</p>
                            <p className="text-[10px] text-neutral-400">{bgSaved.mode === 'default' ? 'Bawaan' : bgSaved.mode === 'color' ? 'Warna polos' : 'Gambar dari galeri'} • berlaku di semua perangkat</p>
                          </div>
                        </div>
                        <span className="text-neutral-500 font-bold">›</span>
                      </div>

                      <div 
                        onClick={() => { setWaInput(waNumber); setSettingView('whatsapp'); }}
                        className="p-4 bg-inner border border-neutral-800 rounded-2xl flex justify-between items-center cursor-pointer hover:border-amber-500 transition"
                      >
                        <div className="flex items-center gap-3">
                          <Phone size={20} className="text-amber-500" />
                          <div>
                            <p className="text-xs font-bold text-white">No WhatsApp</p>
                            <p className="text-[10px] text-neutral-400">{waNumber}</p>
                          </div>
                        </div>
                        <span className="text-neutral-500 font-bold">›</span>
                      </div>

                      <div 
                        onClick={() => setSettingView('keamanan')}
                        className="p-4 bg-inner border border-neutral-800 rounded-2xl flex justify-between items-center cursor-pointer hover:border-amber-500 transition"
                      >
                        <div className="flex items-center gap-3">
                          <Lock size={20} className="text-amber-500" />
                          <div>
                            <p className="text-xs font-bold text-white">Keamanan & Password</p>
                            <p className="text-[10px] text-neutral-400">Kelola kredensial akun Owner</p>
                          </div>
                        </div>
                        <span className="text-neutral-500 font-bold">›</span>
                      </div>

                      <div 
                        onClick={() => alert('Panduan Penggunaan: Gunakan menu Kasir untuk input harian dan Rekap untuk melihat laporan.')}
                        className="p-4 bg-inner border border-neutral-800 rounded-2xl flex justify-between items-center cursor-pointer hover:border-amber-500 transition"
                      >
                        <div className="flex items-center gap-3">
                          <HelpCircle size={20} className="text-amber-500" />
                          <div>
                            <p className="text-xs font-bold text-white">Panduan</p>
                            <p className="text-[10px] text-neutral-400">Cara pakai Rekap GC Bang All</p>
                          </div>
                        </div>
                        <span className="text-neutral-500 font-bold">›</span>
                      </div>

                      <div 
                        onClick={keluarOwner}
                        className="p-4 bg-red-500/10 border border-red-500/30 rounded-2xl flex justify-between items-center cursor-pointer hover:bg-red-500/20 transition text-red-400"
                      >
                        <div className="flex items-center gap-3">
                          <LogOut size={20} />
                          <div>
                            <p className="text-xs font-bold">Keluar dari Akun Owner</p>
                            <p className="text-[10px] opacity-80">Akhiri sesi Owner di perangkat ini</p>
                          </div>
                        </div>
                        <span>›</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* SUB-VIEW: KELOLA BARBERMAN & SKEMA GAJI (EXACTLY MATCHING USER SCREENSHOT) */}
                {settingView === 'kelola_barberman' && (
                  <div className="bg-card border border-line rounded-3xl p-6 shadow-2xl space-y-5">
                    <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
                      <button onClick={() => setSettingView('main')} className="text-xs font-bold text-amber-500 hover:underline">
                        ← Kembali
                      </button>
                      <h2 className="text-base font-black text-white">Kelola Barberman & Skema Gaji</h2>
                      <button 
                        onClick={() => setShowAddBarberModal(true)}
                        className="px-3 py-1.5 bg-white text-black font-extrabold rounded-xl text-xs hover:bg-neutral-200"
                      >
                        + Tambah
                      </button>
                    </div>

                    <div className="p-4 bg-blue-500/10 border border-blue-500/30 rounded-2xl text-[11px] text-blue-300 leading-relaxed">
                      ✨ Perubahan skema cuma berlaku untuk transaksi baru, data lama tetap aman. Perubahan Barberman dan setelan pendapatan di bawah otomatis masuk ke Kasir paling lama 2 menit.
                    </div>

                    <div className="p-4 bg-inner border border-neutral-800 rounded-2xl space-y-3">
                      <div className="flex justify-between items-center">
                        <div>
                          <p className="text-xs font-bold text-white">Barberman bisa melihat pendapatan Barberman lain di halaman Kasir</p>
                          <p className="text-[10px] text-neutral-400">Jika dimatikan, Barberman hanya bisa melihat jumlah kepala dan layanan tiap Barberman, tanpa nominal Rp.</p>
                        </div>
                        <button 
                          onClick={toggleCanViewOtherEarnings}
                          className={`w-12 h-6 flex items-center rounded-full p-1 transition ${canViewOtherEarnings ? 'bg-amber-500 justify-end' : 'bg-neutral-800 justify-start'}`}
                        >
                          <div className="bg-white w-4 h-4 rounded-full shadow-md"></div>
                        </button>
                      </div>
                    </div>

                    {/* Barberman List Cards */}
                    <div className="space-y-3">
                      {employees.map((emp, idx) => (
                        <div key={emp.name} className="p-4 bg-inner border border-neutral-800 rounded-2xl space-y-3">
                          <div className="flex justify-between items-center">
                            <div className="flex items-center gap-2">
                              <div className={`w-2.5 h-2.5 rounded-full ${emp.active ? 'bg-emerald-500' : 'bg-red-500'}`}></div>
                              <span className="font-black text-white uppercase text-sm">{emp.name}</span>
                              <span className="px-2 py-0.5 bg-neutral-800 text-[10px] text-neutral-300 rounded font-bold">Owner</span>
                            </div>
                            <span className="font-mono text-xs font-bold text-amber-400">{emp.ratio}</span>
                          </div>

                          <div className="flex gap-2 pt-2 border-t border-neutral-900">
                            <button onClick={() => handleEditRatio(idx)} className="flex-1 py-2 bg-neutral-900 hover:bg-neutral-800 text-neutral-300 rounded-xl text-xs font-bold flex items-center justify-center gap-1">
                              <Edit2 size={13} /> Edit Skema
                            </button>
                            <button onClick={() => toggleBarberActive(idx)} className="flex-1 py-2 bg-neutral-900 hover:bg-neutral-800 text-amber-400 rounded-xl text-xs font-bold flex items-center justify-center gap-1">
                              <RefreshCw size={13} /> {emp.active ? 'Nonaktifkan' : 'Aktifkan'}
                            </button>
                            <button onClick={() => deleteBarber(idx)} className="p-2 bg-red-500/10 text-red-400 rounded-xl hover:bg-red-500/20">
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* ADD BARBER MODAL */}
                {showAddBarberModal && (
                  <div className="fixed inset-0 bg-black/85 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                    <div className="bg-card border border-amber-500/40 rounded-3xl p-6 max-w-sm w-full space-y-4">
                      <h3 className="text-base font-black text-white">Tambah Kapster / Barberman</h3>
                      <form onSubmit={handleAddBarber} className="space-y-3">
                        <div>
                          <label className="block text-xs text-neutral-400 mb-1">Nama Kapster:</label>
                          <input 
                            type="text" 
                            value={newBarberName}
                            onChange={(e) => setNewBarberName(e.target.value)}
                            placeholder="Contoh: Budi"
                            className="w-full bg-inner border border-neutral-700 rounded-xl p-3 text-xs text-white outline-none"
                            required
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-neutral-400 mb-1">Skema Bagi Hasil (Cth: 60/40):</label>
                          <input 
                            type="text" 
                            value={newBarberRatio}
                            onChange={(e) => setNewBarberRatio(e.target.value)}
                            className="w-full bg-inner border border-neutral-700 rounded-xl p-3 text-xs text-white outline-none"
                            required
                          />
                        </div>
                        <div className="flex gap-2 pt-2">
                          <button type="submit" className="flex-1 py-3 bg-amber-500 text-black font-extrabold rounded-xl text-xs">Simpan</button>
                          <button type="button" onClick={() => setShowAddBarberModal(false)} className="flex-1 py-3 bg-neutral-900 text-neutral-400 font-bold rounded-xl text-xs">Batal</button>
                        </div>
                      </form>
                    </div>
                  </div>
                )}

                {settingView === 'tampilan' && bgDraft && (
                  <div className="bg-card border border-line rounded-3xl p-6 space-y-5">
                    <button onClick={() => setSettingView('main')} className="text-xs font-bold text-amber-500">← Kembali</button>
                    <div>
                      <h3 className="text-base font-bold text-white">Tampilan & Background</h3>
                      <p className="text-[11px] text-neutral-400">Perubahan langsung terlihat di layar ini sebagai pratinjau. Ketuk <b className="text-neutral-200">Simpan</b> supaya berlaku di semua perangkat (HP kapster dan HP owner).</p>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      {[['default', 'Bawaan'], ['color', 'Warna'], ['image', 'Galeri']].map(([m, label]) => (
                        <button key={m} type="button" onClick={() => ubahBg({ mode: m })}
                          className={`py-2.5 rounded-xl text-xs font-bold border transition ${bgDraft.config.mode === m ? 'bg-amber-500 text-black border-amber-500' : 'bg-inner text-neutral-400 border-neutral-800'}`}>
                          {label}
                        </button>
                      ))}
                    </div>

                    {bgDraft.config.mode === 'color' && (
                      <div className="space-y-3">
                        <p className="text-xs font-bold text-neutral-300">Pilih warna</p>
                        <div className="grid grid-cols-4 gap-2">
                          {BG_COLORS.map(c => (
                            <button key={c.c} type="button" onClick={() => ubahBg({ color: c.c })} aria-label={c.n}
                              className={`h-12 rounded-xl border-2 text-[9px] font-bold text-white/80 flex items-end justify-center pb-1 ${bgDraft.config.color.toLowerCase() === c.c ? 'border-amber-500' : 'border-neutral-700'}`}
                              style={{ backgroundColor: c.c }}>
                              {c.n}
                            </button>
                          ))}
                          <label className="h-12 rounded-xl border-2 border-dashed border-neutral-600 text-[9px] font-bold text-neutral-300 flex flex-col items-center justify-center cursor-pointer">
                            Lainnya
                            <input type="color" value={bgDraft.config.color} onChange={(e) => ubahBg({ color: e.target.value })} className="sr-only" />
                          </label>
                        </div>
                        {isLightColor(bgDraft.config.color) && (
                          <p className="text-[11px] text-amber-400">Warna ini terang, tulisan putih di luar kartu bisa sulit dibaca. Disarankan pilih warna gelap.</p>
                        )}
                      </div>
                    )}

                    {bgDraft.config.mode === 'image' && (
                      <div className="space-y-3">
                        <p className="text-xs font-bold text-neutral-300">Gambar dari galeri</p>
                        {bgDraft.image && (
                          <div className="h-40 rounded-xl border border-neutral-700 bg-cover bg-center relative overflow-hidden" style={{ backgroundImage: `url("${bgDraft.image}")` }}>
                            <div className="absolute inset-0" style={{ backgroundColor: `rgba(0,0,0,${(bgDraft.config.dim || 0) / 100})` }} />
                          </div>
                        )}
                        <label className="w-full py-3 bg-inner border border-amber-500/50 text-amber-400 font-bold rounded-xl text-xs flex items-center justify-center gap-2 cursor-pointer">
                          <Upload size={16} /> {bgDraft.image ? 'Ganti gambar' : 'Pilih dari galeri'}
                          <input type="file" accept="image/*" onChange={pilihGambarBg} className="sr-only" />
                        </label>
                        <div className="space-y-1">
                          <div className="flex justify-between text-[11px] text-neutral-400"><span>Gelapkan gambar (supaya tulisan jelas)</span><b className="text-neutral-200">{bgDraft.config.dim}%</b></div>
                          <input type="range" min="0" max="80" step="5" value={bgDraft.config.dim} onChange={(e) => ubahBg({ dim: Number(e.target.value) })} className="w-full accent-amber-500" />
                        </div>
                        <p className="text-[10px] text-neutral-500">Foto otomatis diperkecil dan dikompres agar ringan dikirim ke semua HP.</p>
                      </div>
                    )}

                    {bgDraft.config.mode !== 'default' && (
                      <div className="space-y-2">
                        <p className="text-xs font-bold text-neutral-300">Kartu & kotak isian</p>
                        <div className="grid grid-cols-3 gap-2">
                          {[['solid', 'Solid'], ['soft', 'Agak transparan'], ['glass', 'Transparan']].map(([k, label]) => (
                            <button key={k} type="button" onClick={() => ubahBg({ card: k })}
                              className={`py-2.5 px-1 rounded-xl text-[11px] font-bold border transition ${bgDraft.config.card === k ? 'bg-amber-500 text-black border-amber-500' : 'bg-inner text-neutral-400 border-neutral-800'}`}>
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-2 pt-1">
                      <button onClick={simpanBg} disabled={bgBusy} className="w-full py-3 bg-amber-500 text-black font-extrabold rounded-xl text-xs disabled:opacity-60">
                        {bgBusy ? 'Menyimpan...' : 'Simpan untuk semua perangkat'}
                      </button>
                      <button onClick={() => setBgDraft(d => ({ ...d, config: { ...BG_DEFAULT } }))} className="w-full py-3 bg-inner border border-neutral-700 text-neutral-300 font-bold rounded-xl text-xs">
                        Kembalikan ke bawaan
                      </button>
                    </div>
                  </div>
                )}

                {settingView === 'whatsapp' && (
                  <div className="bg-card border border-line rounded-3xl p-6 space-y-4">
                    <button onClick={() => setSettingView('main')} className="text-xs font-bold text-amber-500">← Kembali</button>
                    <h3 className="text-base font-bold text-white">Nomor WhatsApp Penerima Laporan</h3>
                    <input type="text" value={waInput} onChange={(e) => setWaInput(e.target.value)} className="w-full bg-inner border border-neutral-700 rounded-xl p-3 text-xs text-white" />
                    <button onClick={handleSaveWaNumber} className="w-full py-3 bg-amber-500 text-black font-bold rounded-xl text-xs">Simpan</button>
                  </div>
                )}

                {settingView === 'keamanan' && (
                  <div className="bg-card border border-line rounded-3xl p-6 space-y-4">
                    <button onClick={() => setSettingView('main')} className="text-xs font-bold text-amber-500">← Kembali</button>
                    <h3 className="text-base font-bold text-white">Keamanan & Password Owner</h3>
                    <input 
                      type="password" 
                      id="newPinInput"
                      placeholder="PIN Baru (4-6 digit)" 
                      className="w-full bg-inner border border-neutral-700 rounded-xl p-3 text-xs text-white outline-none text-center tracking-[1em] font-bold text-amber-500 text-lg" 
                      maxLength="6"
                    />
                    <button 
                      onClick={handleChangePin} 
                      className="w-full py-3 bg-amber-500 text-black font-bold rounded-xl text-xs"
                    >
                      Perbarui PIN
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* SALARY SLIP MODAL FOR OWNER */}
        {slipModalEmp && (() => {
          const stats = getEmployeeStatsForRange(slipModalEmp.name, selectedDate, gajiFilter);
          const ratioParts = slipModalEmp.ratio.split('/');
          const percentage = parseFloat(ratioParts[0]) || 60;
          const baseSalary = (stats.total * percentage) / 100;
          const bonNum = parseFloat(slipBon) || 0;
          const mealNum = parseFloat(slipMeal) || 0;
          const netSalary = baseSalary - bonNum + mealNum;

          return (
            <div className="fixed inset-0 bg-black/85 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
              <div className="bg-card border border-amber-500/40 rounded-3xl p-6 max-w-md w-full space-y-5 shadow-2xl my-auto">
                <div className="text-center space-y-1 border-b border-neutral-800 pb-4">
                  <h3 className="text-lg font-black uppercase text-amber-400">SLIP GAJI & BAGI HASIL</h3>
                  <p className="text-xs text-neutral-400">REKAP GC BANG ALL</p>
                  <p className="text-[11px] text-neutral-500">Periode: {periodLabel(gajiFilter, selectedDate)}</p>
                </div>

                <div className="space-y-3 text-xs">
                  <div className="flex justify-between py-1 border-b border-neutral-900">
                    <span className="text-neutral-400">Nama Kapster:</span>
                    <span className="font-bold text-white uppercase">{slipModalEmp.name} (Skema: {slipModalEmp.ratio})</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-neutral-900">
                    <span className="text-neutral-400">Jumlah Kepala:</span>
                    <span className="font-bold text-amber-400">{stats.count} Kepala</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-neutral-900">
                    <span className="text-neutral-400">Total Omset:</span>
                    <span className="font-black text-white">Rp {stats.total.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-neutral-900">
                    <span className="text-neutral-400">Komisi Bagi Hasil ({slipModalEmp.ratio}):</span>
                    <span className="font-black text-amber-400">Rp {baseSalary.toLocaleString()}</span>
                  </div>

                  <div className="pt-2">
                    <label className="block text-neutral-400 mb-1">Potongan Bon / Kasbon (Rp):</label>
                    <MoneyInput 
                      value={slipBon}
                      onChange={(e) => setSlipBon(e.target.value)}
                      placeholder="0"
                      className="w-full bg-inner border border-neutral-700 rounded-xl p-2.5 text-xs text-red-400 font-bold outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-neutral-400 mb-1">Uang Makan / Saku (Rp):</label>
                    <MoneyInput 
                      value={slipMeal}
                      onChange={(e) => setSlipMeal(e.target.value)}
                      placeholder="0"
                      className="w-full bg-inner border border-neutral-700 rounded-xl p-2.5 text-xs text-emerald-400 font-bold outline-none"
                    />
                  </div>

                  <div className="flex justify-between py-3 bg-inner px-4 rounded-xl border border-amber-500/30 mt-3 items-center">
                    <div>
                      <span className="text-neutral-400 block text-[10px]">GAJI BERSIH AKHIR</span>
                      <span className="text-white font-black text-sm">TOTAL DITERIMA</span>
                    </div>
                    <span className="font-black text-amber-400 text-lg">Rp {netSalary.toLocaleString()}</span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2">
                  <button 
                    onClick={() => sendSalarySlipWA(slipModalEmp, stats, bonNum, mealNum, netSalary)}
                    className="py-3 bg-[#25D366] text-black font-extrabold rounded-xl hover:bg-[#20ba59] transition text-xs flex items-center justify-center gap-1.5 shadow-lg"
                  >
                    <Share2 size={14} /> Kirim WA
                  </button>
                  <button 
                    onClick={() => window.print()}
                    className="py-3 bg-amber-500 text-black font-extrabold rounded-xl hover:bg-amber-400 transition text-xs flex items-center justify-center gap-1.5 shadow-lg"
                  >
                    <Printer size={15} /> Cetak
                  </button>
                </div>
                
                <button 
                  onClick={() => setSlipModalEmp(null)}
                  className="w-full py-2.5 bg-neutral-900 text-neutral-400 font-bold rounded-xl hover:bg-neutral-800 transition text-xs"
                >
                  Tutup
                </button>
              </div>
            </div>
          );
        })()}

        {/* SERVICES MANAGEMENT */}
        {activeTab === 'services' && role === 'owner' && (
          <div className="bg-card border border-line rounded-2xl p-5 shadow-xl space-y-6">
            <div className="flex justify-between items-center">
              <h2 className="text-lg font-bold text-amber-400 flex items-center gap-2">
                <ShoppingBag size={18} /> Kelola Layanan & Tambahan
              </h2>
              <button onClick={() => setSettingView('main')} className="text-xs font-bold text-amber-500">← Kembali ke Setting</button>
            </div>
            <form onSubmit={handleAddService} className="flex gap-3 flex-wrap md:flex-nowrap">
              <input name="serviceName" type="text" placeholder="Nama Layanan" className="flex-1 bg-inner border border-neutral-800 rounded-xl p-3 text-sm text-white" required />
              <MoneyInput name="servicePrice" placeholder="Harga (Rp)" className="w-full md:w-32 bg-inner border border-neutral-800 rounded-xl p-3 text-sm text-white" required />
              <button type="submit" className="px-6 py-3 bg-amber-500 text-black font-bold rounded-xl w-full md:w-auto">Tambah</button>
            </form>
            <div className="divide-y divide-neutral-900 border-t border-neutral-800 pt-4">
              {services.length === 0 ? <p className="text-neutral-500 text-sm py-2">Belum ada layanan.</p> :
                services.map(srv => (
                editSvc && editSvc.id === srv.id ? (
                  <div key={srv.id} className="py-3 space-y-2">
                    <input
                      value={editSvc.name}
                      onChange={(e) => setEditSvc({ ...editSvc, name: e.target.value })}
                      placeholder="Nama Layanan"
                      className="w-full bg-inner border border-amber-500/60 rounded-xl p-3 text-sm text-white"
                    />
                    <div className="flex gap-2">
                      <MoneyInput
                        value={editSvc.price}
                        onChange={(e) => setEditSvc({ ...editSvc, price: e.target.value })}
                        placeholder="Harga (Rp)"
                        className="flex-1 min-w-0 bg-inner border border-amber-500/60 rounded-xl p-3 text-sm text-white"
                      />
                      <button onClick={handleSaveService} disabled={savingSvc} className="px-4 py-3 bg-amber-500 text-black font-bold rounded-xl text-sm disabled:opacity-50">
                        {savingSvc ? '...' : 'Simpan'}
                      </button>
                      <button onClick={() => setEditSvc(null)} disabled={savingSvc} className="px-4 py-3 bg-inner border border-neutral-800 text-neutral-300 font-bold rounded-xl text-sm">
                        Batal
                      </button>
                    </div>
                  </div>
                ) : (
                <div key={srv.id} className="py-3 flex items-center justify-between">
                  <div>
                    <p className="font-bold text-white">{srv.name}</p>
                    <p className="text-xs text-amber-500">Rp {srv.price?.toLocaleString()}</p>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => setEditSvc({ id: srv.id, name: srv.name, price: String(srv.price ?? '') })} aria-label="Edit layanan" className="p-2 bg-amber-500/20 text-amber-400 rounded-xl">
                      <Edit2 size={16} />
                    </button>
                    <button onClick={() => handleDeleteService(srv.id)} aria-label="Hapus layanan" className="p-2 bg-red-600/20 text-red-400 rounded-xl">
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
                )
              ))}
            </div>
          </div>
        )}

      </main>

      {/* ASISTEN AI + KANTOR AI */}
      {(role === 'owner' || role === 'karyawan') && (
        <>
          <GroupChat me={role === 'karyawan' ? selectedEmployee : 'owner'} hideButton={showOffice} />
          {!showOffice && (
            <button
              onClick={() => setShowOffice(true)}
              aria-label="Kantor AI"
              className="fixed right-4 bottom-[9.5rem] z-[60] w-12 h-12 rounded-full bg-card border-2 border-sky-500 shadow-xl flex items-center justify-center"
            >
              <OfficeIcon pulse={officeEvents.length > 0} />
            </button>
          )}
          {showOffice && (
            <KantorAI
              role={role}
              pin={verifiedPin}
              me={role === 'karyawan' ? selectedEmployee : ''}
              onSaved={fetchData}
              onClose={() => setShowOffice(false)}
              transactions={transactions}
              expenses={expenses}
              savings={savingsAll}
              employees={employees}
              canView={canViewOtherEarnings}
              todayStr={todayStr}
              events={officeEvents}
              consume={consumeOfficeEvents}
            />
          )}
        </>
      )}

      {/* KALKULATOR (tombol melayang) */}
      {role && (
        <>
          <button
            onClick={() => setShowCalc(v => !v)}
            aria-label="Kalkulator"
            className="fixed right-4 bottom-24 z-[60] w-11 h-11 rounded-full bg-amber-500 text-black shadow-xl flex items-center justify-center"
          >
            <Calculator size={22} />
          </button>
          {showCalc && (
            <div className="fixed right-4 bottom-40 z-[60] w-64 bg-card border border-line rounded-2xl p-3 shadow-2xl space-y-2">
              <div className="bg-inner border border-neutral-800 rounded-xl px-3 py-3 text-right">
                <p className="text-[10px] text-neutral-500 h-3">{calcPrev !== null ? `${calcShow(calcFmt(calcPrev))} ${calcOp}` : ''}</p>
                <p className="text-2xl font-black text-white break-all">{calcShow(calcDisplay)}</p>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {['C','⌫','%','÷','7','8','9','×','4','5','6','-','1','2','3','+','0','.','='].map(k => (
                  <button
                    key={k}
                    onClick={() => calcPress(k)}
                    className={`py-3 rounded-xl text-sm font-bold ${k === '=' ? 'col-span-2 bg-amber-500 text-black' : ['÷','×','-','+'].includes(k) ? 'bg-amber-500/20 text-amber-400' : ['C','⌫','%'].includes(k) ? 'bg-neutral-700 text-white' : 'bg-inner text-white border border-neutral-800'}`}
                  >
                    {k === '.' ? ',' : k}
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* ========================================================= */}
      {/* OWNER BOTTOM NAVIGATION BAR (MATCHING SCREENSHOT EXACTLY) */}
      {/* ========================================================= */}
      {role === 'owner' && (
        <nav className="fixed bottom-0 left-0 right-0 bg-card border-t border-line py-2 px-3 flex justify-around items-center z-50">
          <button 
            onClick={() => setActiveTab('pos')} 
            className={`flex flex-col items-center gap-1 transition ${activeTab === 'pos' ? 'text-amber-500 font-bold' : 'text-neutral-400 hover:text-white'}`}
          >
            <Calendar size={20} />
            <span className="text-[10px]">Hari Ini</span>
          </button>
          
          <button 
            onClick={() => setActiveTab('kas')} 
            className={`flex flex-col items-center gap-1 transition ${activeTab === 'kas' ? 'text-amber-500 font-bold' : 'text-neutral-400 hover:text-white'}`}
          >
            <Wallet size={20} />
            <span className="text-[10px]">Kas</span>
          </button>

          <button 
            onClick={() => setActiveTab('tabungan')} 
            className={`flex flex-col items-center gap-1 transition ${activeTab === 'tabungan' ? 'text-amber-500 font-bold' : 'text-neutral-400 hover:text-white'}`}
          >
            <Banknote size={20} />
            <span className="text-[10px]">Tabungan</span>
          </button>

          <button 
            onClick={() => setActiveTab('gaji')} 
            className={`flex flex-col items-center gap-1 transition ${activeTab === 'gaji' ? 'text-amber-500 font-bold' : 'text-neutral-400 hover:text-white'}`}
          >
            <Users size={20} />
            <span className="text-[10px]">Gaji</span>
          </button>

          <button 
            onClick={() => setActiveTab('recap')} 
            className={`flex flex-col items-center gap-1 transition ${activeTab === 'recap' ? 'text-amber-500 font-bold' : 'text-neutral-400 hover:text-white'}`}
          >
            <TrendingUp size={20} />
            <span className="text-[10px]">Rekap</span>
          </button>

          <button 
            onClick={() => { setActiveTab('setting'); setSettingView('main'); }} 
            className={`flex flex-col items-center gap-1 transition ${activeTab === 'setting' ? 'text-amber-500 font-bold' : 'text-neutral-400 hover:text-white'}`}
          >
            <Settings size={20} />
            <span className="text-[10px]">Setting</span>
          </button>
        </nav>
      )}
    </div>
  );
}


/* Tambahan Fitur Gaji & Notif v41 terintegrasi */