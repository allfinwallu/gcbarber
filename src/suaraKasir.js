// Urutan suara QRIS masuk: 1) koin kasir  2) suara "Hallo Alfin, ada QRIS masuk ni"  3) nominal dibacakan.
// Semua dijalankan BERANTAI (satu antrean) supaya notifikasi beruntun tidak tumpang tindih.
import { terbilang } from './qris.js';
import { QrisListener, isNative } from './qrisBridge.js';

const BASE = import.meta.env.BASE_URL || '/';
const URL_KOIN = BASE + 'sounds/koin.mp3';
const URL_SUARA = BASE + 'sounds/qris-masuk.mp3';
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

// Browser/WebView kadang menahan suara sampai ada sentuhan pertama. Pasang sekali saja.
export function pasangBukaKunciAudio() {
  if (typeof window === 'undefined') return;
  const buka = () => {
    [URL_KOIN, URL_SUARA].forEach((u) => {
      try { const a = new Audio(u); a.muted = true; a.play().then(() => a.pause()).catch(() => {}); } catch (e) {}
    });
    try { window.speechSynthesis && window.speechSynthesis.getVoices(); } catch (e) {}
  };
  window.addEventListener('pointerdown', buka, { once: true });
}
