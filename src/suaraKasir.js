// Urutan suara QRIS masuk: 1) koin kasir  2) suara "Hallo Alfin, ada QRIS masuk ni"  3) nominal dibacakan.
// Semua dijalankan BERANTAI (satu antrean) supaya notifikasi beruntun tidak tumpang tindih.
import { terbilang } from './qris.js';
import { QrisListener, isNative } from './qrisBridge.js';

const BASE = import.meta.env.BASE_URL || '/';
const URL_KOIN = BASE + 'sounds/koin.mp3';
const URL_SUARA = BASE + 'sounds/qris-masuk.mp3';
const URL_TRX = BASE + 'sounds/transaksi-selesai.mp3';
const URL_CHAT = BASE + 'sounds/chat.mp3';
const K_AKTIF = 'gc_qris_suara';
const K_WEB_GAGAL = 'gc_qris_web_tts_gagal';

const baca = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const tulis = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };

export const suaraAktif = () => baca(K_AKTIF) !== '0';
export const setSuaraAktif = (on) => tulis(K_AKTIF, on ? '1' : '0');

function mainkan(url, batasMs) {
  return new Promise((res) => {
    let selesai = false;
    const t = setTimeout(() => fin(), batasMs);
    const fin = () => { if (!selesai) { selesai = true; clearTimeout(t); res(); } };
    try {
      const a = new Audio(url);
      a.onended = fin;
      a.onerror = fin;
      a.play().catch(fin);
    } catch (e) { fin(); }
  });
}

// Pemutar tetap (satu elemen Audio per suara, dibuat sekali). iPad/iPhone hanya mengizinkan suara otomatis
// dari elemen yang sudah "dibuka kuncinya" oleh sentuhan pertama, jadi elemen ini dipakai ulang.
const tetap = {};
const pemutarTetap = (url) => {
  if (!tetap[url]) { try { const a = new Audio(url); a.preload = 'auto'; tetap[url] = a; } catch (e) { return null; } }
  return tetap[url];
};

function mainkanTetap(url, batasMs) {
  return new Promise((res) => {
    let selesai = false;
    const t = setTimeout(() => fin(), batasMs);
    const fin = () => { if (!selesai) { selesai = true; clearTimeout(t); res(); } };
    try {
      const a = pemutarTetap(url);
      if (!a) return fin();
      a.onended = fin;
      a.onerror = fin;
      a.muted = false;
      try { a.currentTime = 0; } catch (e) {}
      a.play().catch(fin);
    } catch (e) { fin(); }
  });
}

/** Suara pesan chat masuk (dipakai GroupChat). */
export function bunyiChat() {
  try {
    const a = pemutarTetap(URL_CHAT);
    if (!a) return;
    a.muted = false;
    try { a.currentTime = 0; } catch (e) {}
    a.play().catch(() => {});
  } catch (e) {}
}

// true = berhasil bicara lewat Web Speech API. false = tidak jalan -> pakai suara bawaan Android.
function bicaraWeb(teks) {
  return new Promise((res) => {
    const ss = typeof window !== 'undefined' ? window.speechSynthesis : null;
    if (!ss || typeof SpeechSynthesisUtterance === 'undefined' || baca(K_WEB_GAGAL) === '1') return res(false);
    let mulai = false, tutup = false, w1, w2;
    const fin = (ok) => { if (tutup) return; tutup = true; clearTimeout(w1); clearTimeout(w2); res(ok); };
    try {
      const u = new SpeechSynthesisUtterance(teks);
      u.lang = 'id-ID';
      u.rate = 0.95;
      const v = (ss.getVoices() || []).find((x) => /^id([-_]|$)/i.test(x.lang));
      if (v) u.voice = v;
      u.onstart = () => { mulai = true; };
      u.onend = () => fin(true);
      u.onerror = () => fin(mulai);
      // Kalau dalam 2,5 detik belum mulai bicara, anggap Web Speech tidak jalan di WebView ini.
      w1 = setTimeout(() => { if (!mulai) { try { ss.cancel(); } catch (e) {} if (isNative) tulis(K_WEB_GAGAL, '1'); fin(false); } }, 2500);
      w2 = setTimeout(() => fin(mulai), 12000);
      ss.cancel();
      ss.speak(u);
    } catch (e) { fin(false); }
  });
}

function bicaraAndroid(teks) {
  if (!isNative) return Promise.resolve();
  return Promise.race([
    QrisListener.speak({ text: teks }).catch(() => {}),
    new Promise((r) => setTimeout(r, 12000)),
  ]);
}

async function bicara(teks) {
  if (await bicaraWeb(teks)) return;
  await bicaraAndroid(teks);
}

let rantai = Promise.resolve();
export function umumkanQris(nominal) {
  rantai = rantai
    .then(async () => {
      if (!suaraAktif()) return;
      await mainkan(URL_KOIN, 3000);
      await mainkan(URL_SUARA, 8000);
      await bicara(`${terbilang(nominal)} rupiah`);
    })
    .catch(() => {});
  return rantai;
}

// ---- Pengumuman transaksi selesai (web / PWA / iPad). Di APK dikerjakan service Android, jadi dilewati. ----
let bufTrx = [];
let timerTrx = null;

const bersihkanLayanan = (s) => {
  const r = String(s || '').replace(/\s*\((\d+)x\)/g, ' $1 kali').replace(/[+&]/g, ' dan ').replace(/\s+/g, ' ').trim();
  return r || 'layanan';
};

function umumkanBufferTrx() {
  const salin = bufTrx; bufTrx = [];
  const per = new Map();
  salin.forEach((r) => {
    const n = String(r.employee || '').trim().toLowerCase();
    if (!per.has(n)) per.set(n, []);
    per.get(n).push(r);
  });
  per.forEach((l, n) => {
    const nama = n ? n.charAt(0).toUpperCase() + n.slice(1) : 'Kapster';
    const total = l.reduce((a, r) => a + (Number(r.amount) || 0), 0);
    let k = `${nama} selesai, ` + (l.length === 1 ? bersihkanLayanan(l[0].service) : `${terbilang(l.length)} layanan`);
    if (total > 0) k += (l.length === 1 ? ', ' : ', total ') + `${terbilang(total)} rupiah`;
    rantai = rantai
      .then(async () => {
        if (!suaraAktif()) return;
        await mainkanTetap(URL_TRX, 9000);
        await bicara(k);
      })
      .catch(() => {});
  });
}

/** Dipanggil untuk setiap transaksi baru (realtime). Beberapa baris dalam ±1,5 detik digabung jadi satu kalimat. */
export function umumkanTransaksi(rec) {
  if (isNative || !rec) return;
  if (String(rec.service || '').trim().toLowerCase() === 'qris gopay') return; // sudah lewat jalur QRIS masuk
  const t = Date.parse(rec.created_at || '');
  if (t && Date.now() - t > 3 * 60000) return;
  bufTrx.push(rec);
  clearTimeout(timerTrx);
  timerTrx = setTimeout(umumkanBufferTrx, 1500);
}

// Browser/WebView kadang menahan suara sampai ada sentuhan pertama. Pasang sekali saja.
export function pasangBukaKunciAudio() {
  if (typeof window === 'undefined') return;
  const buka = () => {
    [URL_KOIN, URL_SUARA].forEach((u) => {
      try { const a = new Audio(u); a.muted = true; a.play().then(() => a.pause()).catch(() => {}); } catch (e) {}
    });
    [URL_TRX, URL_CHAT].forEach((u) => {
      try { const a = pemutarTetap(u); if (a) { a.muted = true; a.play().then(() => { a.pause(); a.muted = false; }).catch(() => { a.muted = false; }); } } catch (e) {}
    });
    try { window.speechSynthesis && window.speechSynthesis.getVoices(); } catch (e) {}
  };
  window.addEventListener('pointerdown', buka, { once: true });
}

// Pasang otomatis begitu file ini dimuat (supaya sentuhan pertama di halaman apa pun membuka kunci audio).
pasangBukaKunciAudio();
