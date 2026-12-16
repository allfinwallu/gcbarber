import React, { useEffect, useRef, useState } from 'react';
import { bacaNotifikasi, rupiah, tglWib, jamWib } from './qris.js';
import { isNative, QrisListener } from './qrisBridge.js';
import { umumkanQris, suaraAktif, setSuaraAktif, pasangBukaKunciAudio } from './suaraKasir.js';

// Selalu dipasang (supaya pendengar notifikasi tetap hidup), kartunya hanya tampil kalau `tampil` = true.
export default function QrisPanel({ supabase, sendOrQueue, employee, todayStr, transactions, alert, tampil, isOwner, onTutup }) {
  const [daftar, setDaftar] = useState([]);
  const [izin, setIzin] = useState(null); // null = belum tahu, true/false
  const [suara, setSuara] = useState(suaraAktif());
  const [tabelAda, setTabelAda] = useState(true);
  const [dengar, setDengar] = useState(true); // APK: apakah HP ini membunyikan QRIS masuk (default ya)
  const sudah = useRef(new Set());
  const ref = useRef({});
  ref.current = { sendOrQueue, alert, todayStr };

  const muat = async () => {
    const { data, error } = await supabase.from('qris_masuk').select('*').eq('date', ref.current.todayStr).order('created_at', { ascending: false });
    if (error) { setTabelAda(!/qris_masuk|relation|does not exist/i.test(error.message || '')); return; }
    setTabelAda(true);
    if (data) setDaftar(data);
  };

  // Satu notifikasi mentah dari Android -> nominal -> suara -> simpan.
  const proses = async (ev, uji = false) => {
    if (!ev || !ev.id || sudah.current.has(ev.id)) return;
    sudah.current.add(ev.id);
    const hasil = bacaNotifikasi({ judul: ev.title, teks: ev.text });
    if (hasil) {
      const basi = Date.now() - Number(ev.time || 0) > 120000; // notifikasi lama (aplikasi baru dibuka): jangan dibunyikan
      if (!basi && !ev.spoken) umumkanQris(hasil.nominal); // ev.spoken: sudah dibunyikan native (FGS)
      ref.current.alert(`✓ QRIS masuk ${rupiah(hasil.nominal)}`);
      const row = {
        __qid: 'qris-' + ev.id,
        date: tglWib(ev.time), amount: hasil.nominal, source: 'GoPay Merchant',
        raw_text: hasil.ringkas, received_time: jamWib(ev.time),
      };
      if (uji) setDaftar((d) => [{ ...row, id: ev.id, client_id: row.__qid, uji: true }, ...d]);
      else {
        await ref.current.sendOrQueue('qris_masuk', [row]);
        muat();
      }
    }
    if (isNative && !uji) { try { await QrisListener.ack({ ids: [ev.id] }); } catch (e) {} }
  };

  const cekIzin = async () => { try { setIzin((await QrisListener.isEnabled()).enabled); } catch (e) {} };
  const ambilTertunda = async () => {
    try { const r = await QrisListener.getPending(); for (const ev of r.items || []) await proses(ev); } catch (e) {}
  };

  useEffect(() => {
    pasangBukaKunciAudio();
    if (isNative) { try { QrisListener.getQrisDengar().then((r) => setDengar(r.on !== false)).catch(() => {}); } catch (e) {} }
    muat();
    const ch = supabase.channel('public:qris_masuk')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'qris_masuk' }, () => muat())
      .subscribe();
    let h = null;
    const onVis = () => { if (document.visibilityState === 'visible') { muat(); if (isNative) { cekIzin(); ambilTertunda(); } } };
    if (isNative) {
      QrisListener.addListener('qris', (ev) => proses(ev)).then((x) => { h = x; });
      cekIzin();
      ambilTertunda();
    }
    document.addEventListener('visibilitychange', onVis);
    return () => { document.removeEventListener('visibilitychange', onVis); if (h) h.remove(); supabase.removeChannel(ch); };
  }, []);

  const gantiDengar = async () => {
    const baru = !dengar;
    try { await QrisListener.setQrisDengar({ on: baru }); setDengar(baru); }
    catch (e) { alert('Gagal mengubah. Pasang APK versi terbaru dulu.'); }
  };

  const catat = async (r) => {
    await sendOrQueue('transactions', [{
      __qid: 'qristx-' + r.id, date: r.date, employee, customer: 'Walk-in', service: 'QRIS GoPay',
      amount: r.amount, payment_method: 'QRIS', transaction_time: r.received_time,
    }]);
    alert(`Transaksi QRIS ${rupiah(r.amount)} tercatat untuk ${String(employee).toUpperCase()}.`);
  };
  const sudahDicatat = (r) => (transactions || []).some((t) => t.client_id === 'qristx-' + r.id);
  const uji = () => proses({ id: 'uji-' + Date.now(), pkg: 'uji', title: 'Pembayaran QRIS diterima', text: 'Rp35.000 dari Pelanggan Uji', time: Date.now() }, true);

  if (!tampil) return null;
  const totalMasuk = daftar.filter((r) => !r.uji).reduce((s, r) => s + Number(r.amount), 0);
  const totalKasir = (transactions || []).filter((t) => t.payment_method === 'QRIS' && t.date === todayStr).reduce((s, t) => s + Number(t.amount), 0);
  const selisih = totalMasuk - totalKasir;

  return (
    <div className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-start justify-center p-4 overflow-y-auto" onClick={onTutup}>
    <div className="w-full max-w-md mt-16 bg-card border border-line rounded-2xl p-4 space-y-3" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-extrabold text-white">Pengaturan QRIS (GoPay Merchant)</p>
        <button onClick={onTutup} className="px-3 py-1 rounded-lg text-[11px] font-bold bg-inner border border-neutral-700 text-neutral-300">Tutup</button>
      </div>
      <button onClick={() => { const v = !suara; setSuara(v); setSuaraAktif(v); }}
        className={`w-full py-2 rounded-xl text-xs font-bold ${suara ? 'bg-amber-500 text-black' : 'bg-inner border border-neutral-700 text-neutral-400'}`}>
        Suara QRIS: {suara ? 'ON' : 'OFF'}
      </button>

      {isNative && isOwner && (
        <div className="space-y-1">
          <button onClick={gantiDengar}
            className={`w-full py-2 rounded-xl text-xs font-bold ${dengar ? 'bg-emerald-500 text-black' : 'bg-inner border border-neutral-700 text-neutral-300'}`}>
            HP ini: {dengar ? 'MENDENGAR QRIS masuk (pemilik/kasir)' : 'TANPA suara QRIS (HP kapster)'}
          </button>
          <p className="text-[10px] text-neutral-500">Khusus owner. Atur sekali di tiap HP kapster ke "Tanpa suara QRIS". Pengumuman transaksi selesai dan chat tetap bunyi.</p>
        </div>
      )}

      {!tabelAda && <p className="text-[11px] text-red-400">Tabel qris_masuk belum ada. Jalankan file migrasi-qris-masuk.sql di Supabase.</p>}
      {isNative && izin === false && (
        <button onClick={() => QrisListener.openSettings()} className="w-full py-2.5 bg-red-500 text-white font-extrabold rounded-xl text-xs">
          Izin notifikasi belum aktif — ketuk untuk mengaktifkan
        </button>
      )}
      {!isNative && <p className="text-[11px] text-neutral-400">Membaca notifikasi otomatis hanya jalan di aplikasi APK. Di browser, gunakan tombol uji di bawah.</p>}

      <div className="grid grid-cols-2 gap-2 text-center">
        <div className="bg-inner rounded-xl p-2"><p className="text-[10px] text-neutral-400">Masuk (notifikasi)</p><p className="text-sm font-extrabold text-white">{rupiah(totalMasuk)}</p></div>
        <div className="bg-inner rounded-xl p-2"><p className="text-[10px] text-neutral-400">Tercatat di kasir</p><p className="text-sm font-extrabold text-white">{rupiah(totalKasir)}</p></div>
      </div>
      {selisih !== 0 && <p className="text-[11px] text-amber-400">Selisih {rupiah(Math.abs(selisih))}: {selisih > 0 ? 'ada QRIS masuk yang belum dicatat di kasir.' : 'catatan kasir lebih besar dari notifikasi.'}</p>}

      <div className="space-y-1.5">
        {daftar.slice(0, 5).map((r) => (
          <div key={r.id} className="flex items-center justify-between bg-inner rounded-xl px-3 py-2">
            <div><p className="text-sm font-bold text-white">{rupiah(r.amount)}</p><p className="text-[10px] text-neutral-500">{r.received_time}{r.uji ? ' • uji' : ''}</p></div>
            {!r.uji && (sudahDicatat(r)
              ? <span className="text-[11px] text-green-400 font-bold">✓ tercatat</span>
              : <button onClick={() => catat(r)} className="px-3 py-1.5 bg-white text-black rounded-lg text-[11px] font-extrabold">Catat</button>)}
          </div>
        ))}
        {daftar.length === 0 && <p className="text-[11px] text-neutral-500">Belum ada QRIS masuk hari ini.</p>}
      </div>
      <p className="text-[10px] text-neutral-500">Tombol "Catat" membuat transaksi QRIS. Kalau Anda sudah mencatatnya lewat formulir, jangan ditekan agar tidak dobel.</p>

      <button onClick={uji} className="w-full py-2 bg-inner border border-neutral-700 text-neutral-300 font-bold rounded-xl text-xs">Tes suara &amp; notifikasi (Rp35.000)</button>
    </div>
    </div>
  );
}
