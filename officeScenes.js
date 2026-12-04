// Sutradara adegan Kantor AI GC Barber v3:
// - Jadwal 3D otomatis WIB (10.00 - 22.00 Jam Kerja, Jumat 11.35 - 12.55 Jumatan, 5 Waktu Sholat di Mushola,
//   di luar jam kerja atau saat kosong: main game PS5, makan, ngopi, atau tidur di kamar cewe & cowo terpisah).
// - Mendukung tombol uji / kontrol Jadwal 3D langsung dari layar (Auto WIB / Kerja / Sholat / Jumatan / Game / Tidur).
// - Animasi Nabung (setoran & pengambilan) langsung jalan ke Rina -> Pak Budi -> update Tabel Nabung 10 Jt di papan.
// - Animasi Voucher (klaim voucher pelanggan) dengan tiket 🎟️ menuju Rina -> Pak Budi -> update papan.
// - Saat AI ditanya / dipilih: langsung menghentikan aktivitas santai & berjalan menuju kursi kerjanya masing-masing!

import { DIR } from './officeEngine';
import { rp, todayStats } from './officeBrain';

const rnd = (a, b) => a + Math.random() * (b - a);
const pickOne = (arr) => arr[Math.floor(Math.random() * arr.length)];
const SERVICE_SHORT = (s) => String(s || 'Layanan').split('+')[0].trim();

export function getWibClock() {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(now);
  const get = (t) => fmt.find((p) => p.type === t)?.value || '';
  const day = get('weekday');
  const h = parseInt(get('hour'), 10) || 0;
  const m = parseInt(get('minute'), 10) || 0;
  const mins = h * 60 + m;
  return { day, h, m, mins, isFriday: day === 'Fri', hhmm: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}` };
}

export function getScheduleStatus(overrideMode = 'auto') {
  const { mins, isFriday, hhmm } = getWibClock();
  if (overrideMode && overrideMode !== 'auto') {
    const map = {
      work:    { mode: 'work',    label: `✂️ Mode Kerja (${hhmm} WIB)` },
      pray:    { mode: 'pray',    label: `🕌 Mode Sholat (${hhmm} WIB)` },
      jumatan: { mode: 'jumatan', label: `🕌 Mode Jumatan (${hhmm} WIB)` },
      game:    { mode: 'game',    label: `🎮 Mode Kosong/Game (${hhmm} WIB)` },
      sleep:   { mode: 'sleep',   label: `🌙 Mode Tidur (${hhmm} WIB)` },
    };
    if (map[overrideMode]) return map[overrideMode];
  }
  const prayers = [
    { name: 'Subuh',   start: 4 * 60 + 35,  dur: 18 },
    { name: 'Dzuhur',  start: 12 * 60 + 0,  dur: 20 },
    { name: 'Ashar',   start: 15 * 60 + 18, dur: 18 },
    { name: 'Maghrib', start: 18 * 60 + 5,  dur: 18 },
    { name: 'Isya',    start: 19 * 60 + 18, dur: 18 },
  ];
  if (isFriday && mins >= 11 * 60 + 35 && mins <= 12 * 60 + 55) {
    return { mode: 'jumatan', label: `🕌 Jumatan (${hhmm} WIB)` };
  }
  const activePrayer = prayers.find((p) => mins >= p.start && mins <= p.start + p.dur);
  if (activePrayer) {
    return { mode: 'pray', label: `🕌 Sholat ${activePrayer.name} (${hhmm} WIB)` };
  }
  const isWorkHours = mins >= 10 * 60 && mins < 22 * 60;
  return {
    mode: isWorkHours ? 'work' : 'off',
    label: isWorkHours ? `✂️ Jam Kerja (${hhmm} WIB)` : `🌙 Jam Istirahat (${hhmm} WIB)`,
  };
}

export function createDirector(office, getData, onLog) {
  const { A, SEATS, SPOTS, wait, waitCancellable } = office;
  let dead = false;
  let scheduleOverride = 'auto';
  const log = (t) => { if (onLog) onLog(t); };
  const alive = () => !dead;
  const stationOf = (name) => (name === 'allfin' ? 'allfin' : name === 'molan' ? 'molan' : null);
  const chairOf = (k) => (k === 'molan' ? SEATS.chairA : SEATS.chairB);

  // Pelacakan kursi santai agar tidak saling tumpuk
  const sofaTaken = new Set();
  const loungeTaken = new Set();
  const reserveSeat = (pool) => {
    const free = pool.find((k) => !loungeTaken.has(k));
    if (free) loungeTaken.add(free);
    return free || null;
  };
  const releaseSeat = (k) => { if (k) loungeTaken.delete(k); };

  // Sistem interupsi per-aktor (agar karakter langsung berhenti main game/tidur/sholat saat ditanya atau mode diganti)
  const idleCancelers = new Map();
  const priorityRequested = new Set();

  // Kapster yang di-OFF (libur): tidur di kasurnya sampai di-ON-kan lagi.
  const offSet = new Set();
  const isOff = (k) => offSet.has(k);

  function interruptActor(key) {
    priorityRequested.add(key);
    const fn = idleCancelers.get(key);
    if (fn) { idleCancelers.delete(key); fn(); }
    const a = A[key];
    if (a && !a.customer) a.cancelMove();
  }

  function interruptAllIdle() {
    Object.keys(A).forEach((k) => {
      const fn = idleCancelers.get(k);
      if (fn) { idleCancelers.delete(k); fn(); }
    });
  }

  const wakeFlag = new Set();   // tanda "rutinitas harus berhenti menunggu" bila perubahan terjadi saat tidak sedang menunggu
  async function idleWait(key, sec) {
    if (wakeFlag.delete(key)) return true;
    if (priorityRequested.has(key) || !alive()) return true;
    const { promise, cancel } = waitCancellable(sec);
    idleCancelers.set(key, cancel);
    const cancelled = await promise;
    if (idleCancelers.get(key) === cancel) idleCancelers.delete(key);
    return !!cancelled || !alive();
  }

  // Acquire dengan prioritas tinggi (memutus rutinitas santai lebih dulu)
  async function acquirePriority(key) {
    interruptActor(key);
    const rel = await A[key].acquire();
    priorityRequested.delete(key);
    return rel;
  }

  const syncBoard = (instant) => {
    const d = getData();
    const s = todayStats(d.transactions, d.expenses, d.today);
    const savTotal = (d.savings || []).reduce((acc, x) => acc + (Number(x.amount) || 0), 0);
    if (instant) office.setBoardNow(s.income, s.expense, s.heads, savTotal, 10000000);
    else office.setBoardTarget(s.income, s.expense, s.heads, savTotal, 10000000);
  };

  // ---------- PENGAMAN ADEGAN ----------
  // Setiap adegan berjalan lewat runScene(): semua kunci aktor yang diambil dicatat & PASTI dilepas (sukses, error, maupun macet),
  // adegan yang tidak ada kemajuan > STALL_MS dihentikan otomatis dan kantor dipulihkan, serta antrean kejadian dibatasi paralelnya.
  const STALL_MS = 90000;
  const EV_CONCURRENCY = 3;
  const once = (fn) => { let done = false; return () => { if (done) return; done = true; try { fn(); } catch (_) { /* abaikan */ } }; };

  function newScene(name) {
    const sc = { name, aborted: false, waiting: false, last: Date.now(), rels: [], keys: new Set(), customers: new Set() };
    // Ambil kunci aktor. Bila adegan sudah dibatalkan saat menunggu giliran, kunci langsung dilepas lagi (tidak bocor).
    sc.lock = async (key, priority = true) => {
      sc.waiting = true;
      let raw;
      try { raw = priority ? await acquirePriority(key) : await A[key].acquire(); }
      finally { sc.waiting = false; }
      const rel = once(raw);
      if (sc.aborted || !alive()) { rel(); throw new Error('adegan dibatalkan'); }
      sc.last = Date.now();
      sc.rels.push(rel); sc.keys.add(key);
      return rel;
    };
    sc.check = () => { if (sc.aborted || !alive()) throw new Error('adegan dibatalkan'); };
    sc.cleanup = (failed) => {
      sc.rels.forEach((r) => r()); sc.rels = [];
      if (!failed) return;
      sc.keys.forEach((k) => {
        const a = A[k];
        if (!a) return;
        a.cancelMove(); a.holdItem = 'paper';
        if (a.act === 'hold' || a.act === 'walk') a.act = 'idle';
      });
      sc.customers.forEach((c) => { try { c.leaving = true; office.removeCustomer(c); } catch (_) { /* abaikan */ } });
    };
    return sc;
  }

  async function runScene(name, fn) {
    const sc = newScene(name);
    let fail;
    const failed = new Promise((_, rej) => { fail = rej; });
    failed.catch(() => {});
    const timer = setInterval(() => {
      if (!sc.waiting && Date.now() - sc.last > STALL_MS) fail(new Error('macet lebih dari 90 detik'));
    }, 2000);
    try {
      await Promise.race([fn(sc), failed]);
      sc.cleanup(false);
    } catch (e) {
      sc.aborted = true;
      sc.cleanup(true);
      log(`⚠️ Adegan "${name}" dihentikan: ${(e && e.message) || 'error'}. Kantor dipulihkan.`);
      try { syncBoard(false); } catch (_) { /* abaikan */ }
    } finally {
      clearInterval(timer);
    }
  }

  // Antrean kejadian nyata: maksimal EV_CONCURRENCY adegan sekaligus, sisanya menunggu (tidak ada yang dibuang).
  const evQueue = [];
  let evRunning = 0;
  const handledKeys = new Set();
  function pump() {
    while (!dead && evRunning < EV_CONCURRENCY && evQueue.length) {
      const job = evQueue.shift();
      evRunning++;
      Promise.resolve().then(job).catch(() => {}).finally(() => { evRunning--; pump(); });
    }
  }
  function enqueue(job) { evQueue.push(job); pump(); }

  // ---------- rantai pelaporan: Rina -> Pak Budi -> Papan Laporan & Tabel Nabung ----------
  async function rinaToBudi(sc, rina, lineRina, lineBudi, floatTxt, floatColor, relRina, holdItem = 'paper', boardMsg = 'Papan laporan & tabel nabung diperbarui ✓') {
    await rina.unsit();
    await rina.walk(SPOTS.budiFront.x, SPOTS.budiFront.y); rina.face = DIR.YN;
    sc.check();
    const budi = A.budi, relBudi = await sc.lock('budi');
    if (!budi.isAtHome()) await budi.goHome();
    rina.holdItem = holdItem;
    rina.act = 'hold';
    await rina.say(lineRina, 2.5);
    rina.act = 'idle'; rina.holdItem = 'paper';
    budi.act = 'type';
    await budi.say(lineBudi, 2.0);
    office.floater(budi, floatTxt, floatColor);
    const rinaBack = (async () => {
      try { await rina.goHome(); rina.act = 'type'; }
      finally { relRina(); }
    })();
    const budiBoard = (async () => {
      try {
        await budi.unsit();
        await budi.walk(SPOTS.boardFront.x, SPOTS.boardFront.y); budi.face = DIR.YN;
        budi.holdItem = holdItem;
        budi.act = 'hold';
        await budi.say(boardMsg, 1.7);
        syncBoard(false);
        office.floater(budi, floatTxt, floatColor, 2.6);
        await wait(0.9);
        budi.act = 'idle'; budi.holdItem = 'paper';
        await budi.goHome(); budi.act = 'type';
      } finally { relBudi(); }
    })();
    await Promise.all([rinaBack, budiBoard]);
  }

  // ---------- 1. ANIMASI PEMASUKAN (POTONG RAMBUT) ----------
  async function reportIncome(sc, barber, ev) {
    const rina = A.rina;
    const relRina = await sc.lock('rina');
    if (!rina.isAtHome()) await rina.goHome();
    await barber.walk(SPOTS.rinaFront.x, SPOTS.rinaFront.y); barber.face = DIR.YN;
    sc.check();
    barber.holdItem = 'paper';
    barber.act = 'hold';
    await barber.say(`Lapor Rina: ${SERVICE_SHORT(ev.service)} ${rp(ev.amount)} (${ev.method})`, 2.5);
    barber.act = 'idle';
    rina.act = 'type';
    await rina.say('Diterima, saya catat ✓', 1.5);
    office.floater(rina, '+' + rp(ev.amount), '#4ade80');
    log(`${barber.name} → Rina: ${SERVICE_SHORT(ev.service)} ${rp(ev.amount)} ${ev.method} ✓`);
    const barberBack = barber.goHome();
    const chain = rinaToBudi(sc, rina,
      `Pak Budi, pemasukan ${rp(ev.amount)} dari ${barber.name} (${ev.method})`,
      'Siap, dibukukan ✓', '+' + rp(ev.amount), '#4ade80', relRina, 'paper');
    await Promise.all([barberBack, chain]);
    log(`Pak Budi membukukan pemasukan ${rp(ev.amount)}`);
  }

  // ---------- 2. ANIMASI PENGELUARAN ----------
  async function reportExpense(sc, ev) {
    const rina = A.rina;
    const st = stationOf(String(ev.spender || '').toLowerCase());
    if (st) {
      const barber = A[st], relB = await sc.lock(st);
      const relRina = await sc.lock('rina');
      if (!rina.isAtHome()) await rina.goHome();
      await barber.unsit();
      await barber.walk(SPOTS.rinaFront.x, SPOTS.rinaFront.y); barber.face = DIR.YN;
      sc.check();
      barber.holdItem = 'paper';
      barber.act = 'hold';
      await barber.say(`Rina, ini nota: ${ev.reason} ${rp(ev.amount)}`, 2.5);
      barber.act = 'idle'; rina.act = 'type';
      await rina.say('Nota diterima ✓', 1.4);
      const back = barber.goHome();
      const chain = rinaToBudi(sc, rina, `Pak Budi, pengeluaran ${rp(ev.amount)}: ${ev.reason}`, 'Siap, dicatat ✓', '-' + rp(ev.amount), '#f87171', relRina, 'paper');
      await Promise.all([back, chain]);
      relB();
    } else {
      const relRina = await sc.lock('rina');
      if (!rina.isAtHome()) await rina.goHome();
      rina.act = 'type';
      await rina.say(`Pengeluaran ${ev.spender === 'UMUM' ? 'toko' : 'Owner'}: ${ev.reason} ${rp(ev.amount)}`, 2.3);
      await rinaToBudi(sc, rina, `Pak Budi, pengeluaran ${rp(ev.amount)}: ${ev.reason}`, 'Siap, dicatat ✓', '-' + rp(ev.amount), '#f87171', relRina, 'paper');
    }
    log(`Pak Budi mencatat pengeluaran ${rp(ev.amount)} — ${ev.reason}`);
  }

  // ---------- 3. ANIMASI VOUCHER PELANGGAN (🎟️) ----------
  async function reportVoucher(sc, ev) {
    const rina = A.rina;
    const st = stationOf(String(ev.spender || '').toLowerCase());
    const labelV = `${ev.qty}x voucher${ev.note ? ' (' + ev.note + ')' : ''}`;
    if (st) {
      const barber = A[st], relB = await sc.lock(st);
      const relRina = await sc.lock('rina');
      if (!rina.isAtHome()) await rina.goHome();
      await barber.unsit();
      await barber.walk(SPOTS.rinaFront.x, SPOTS.rinaFront.y); barber.face = DIR.YN;
      sc.check();
      barber.holdItem = 'voucher';
      barber.act = 'hold';
      await barber.say(`Rina, klaim 🎟️ ${labelV} dari pelanggan!`, 2.5);
      barber.act = 'idle'; barber.holdItem = 'paper';
      rina.act = 'type';
      await rina.say(`Voucher dicatat, tunai laci -${rp(ev.amount)} 🎟️`, 1.8);
      office.floater(rina, `🎟️ -${rp(ev.amount)}`, '#38bdf8');
      log(`${barber.name} → Rina: Klaim ${labelV} (-${rp(ev.amount)}) 🎟️`);
      const back = barber.goHome();
      const chain = rinaToBudi(
        sc, rina,
        `Pak Budi, ada klaim 🎟️ ${labelV} dari ${barber.name} (-${rp(ev.amount)})`,
        'Siap, potongan voucher dibukukan ✓',
        `🎟️ -${rp(ev.amount)}`,
        '#38bdf8',
        relRina,
        'voucher',
        'Papan kas & potongan voucher diperbarui ✓'
      );
      await Promise.all([back, chain]);
      relB();
    } else {
      const relRina = await sc.lock('rina');
      if (!rina.isAtHome()) await rina.goHome();
      rina.act = 'type';
      await rina.say(`Ada klaim 🎟️ ${labelV} (-${rp(ev.amount)})`, 2.2);
      office.floater(rina, `🎟️ -${rp(ev.amount)}`, '#38bdf8');
      await rinaToBudi(
        sc, rina,
        `Pak Budi, klaim 🎟️ ${labelV} (-${rp(ev.amount)})`,
        'Siap, voucher dicatat ✓',
        `🎟️ -${rp(ev.amount)}`,
        '#38bdf8',
        relRina,
        'voucher',
        'Papan kas & voucher diperbarui ✓'
      );
    }
    log(`Pak Budi membukukan klaim voucher ${labelV} (-${rp(ev.amount)})`);
  }

  // ---------- 4. ANIMASI NABUNG RUKO (🏦 TARGET 10 JT • 28 FEB) ----------
  async function reportSaving(sc, ev) {
    const rina = A.rina;
    const absAmt = Math.abs(ev.amount);
    const isWithdraw = ev.isWithdraw || ev.amount < 0;
    const floatTxt = isWithdraw ? `🏦 -${rp(absAmt)}` : `🏦 +${rp(absAmt)}`;
    const floatCol = isWithdraw ? '#f87171' : '#34d399';
    const st = !isWithdraw ? stationOf(String(ev.saver || '').toLowerCase()) : null;

    if (st) {
      const barber = A[st], relB = await sc.lock(st);
      const relRina = await sc.lock('rina');
      if (!rina.isAtHome()) await rina.goHome();
      await barber.unsit();
      await barber.walk(SPOTS.rinaFront.x, SPOTS.rinaFront.y); barber.face = DIR.YN;
      sc.check();
      barber.holdItem = 'money';
      barber.act = 'hold';
      await barber.say(`Rina, titip setor nabung ruko ${rp(absAmt)} 🏦`, 2.5);
      barber.act = 'idle'; barber.holdItem = 'paper';
      rina.act = 'type';
      await rina.say(`Alhamdulillah! Tabungan ruko +${rp(absAmt)} ✓`, 1.8);
      office.floater(rina, floatTxt, floatCol);
      log(`${barber.name} → Rina: Nabung ruko +${rp(absAmt)} 🏦`);
      const back = barber.goHome();
      const chain = rinaToBudi(
        sc, rina,
        `Pak Budi, setoran tabungan ruko +${rp(absAmt)} dari ${barber.name}`,
        'Mantap! Saya update tabel nabung target 10jt ✓',
        floatTxt,
        floatCol,
        relRina,
        'money',
        'Tabel nabung ruko (target 10jt) diperbarui 🏦'
      );
      await Promise.all([back, chain]);
      relB();
    } else {
      const relRina = await sc.lock('rina');
      if (!rina.isAtHome()) await rina.goHome();
      rina.act = 'type';
      const rinaSay = isWithdraw
        ? `Owner ambil tabungan ${rp(absAmt)} (${ev.saver || 'Darurat'})`
        : `Ada setoran tabungan ruko +${rp(absAmt)} (${ev.saver || 'Umum'}) 🏦`;
      await rina.say(rinaSay, 2.3);
      office.floater(rina, floatTxt, floatCol);
      await rinaToBudi(
        sc, rina,
        isWithdraw ? `Pak Budi, pengambilan tabungan -${rp(absAmt)}` : `Pak Budi, setoran tabungan ruko +${rp(absAmt)}`,
        isWithdraw ? 'Siap, saldo tabungan diperbarui ✓' : 'Mantap! Saya update tabel nabung 10jt ✓',
        floatTxt,
        floatCol,
        relRina,
        'money',
        'Tabel nabung ruko (target 10jt) diperbarui 🏦'
      );
    }
    log(isWithdraw ? `Pak Budi mencatat pengambilan tabungan -${rp(absAmt)}` : `Pak Budi memperbarui tabel nabung +${rp(absAmt)} 🏦`);
  }

  // ---------- pelanggan: datang -> potong -> pulang ----------
  async function haircut(sc, barberKey, ev) {
    const barber = A[barberKey];
    const c = office.spawnCustomer();
    sc.customers.add(c);
    let sofa = null;
    try {
      await wait(0.15);
      await c.walk(SPOTS.inside.x, SPOTS.inside.y);
      sc.check();
      if (barber.busy) {
        const free = ['sofa0', 'sofa1'].find((k) => !sofaTaken.has(k));
        if (free) { sofa = free; sofaTaken.add(free); await c.sit(SEATS[free]); c.say('Antri dulu ya…', 1.6); }
        else { await c.walk(SPOTS.plant.x, SPOTS.plant.y); }
      }
      const rel = await sc.lock(barberKey, !!ev);
      if (sofa) { await c.unsit(); sofaTaken.delete(sofa); sofa = null; }
      const chair = chairOf(barberKey);
      await barber.unsit();
      await barber.walk(barber.home.x, barber.home.y); barber.face = DIR.YP;
      sc.check();
      await c.sit(chair);
      c.cape = pickOne(['#e5e7eb', '#1f2937', '#fbbf24', '#38bdf8']);
      await barber.say(pickOne(['Siap kak, potong rapi ya!', 'Mau model apa, kak?', 'Santai aja, kak.']), 1.7);
      barber.act = 'cut'; c.cutting = true;
      await wait(rnd(4.5, 6.5));
      barber.act = 'idle'; c.cutting = false;
      if (ev) office.floater(c, '✂️ Selesai!', '#fbbf24', 2.4);
      await barber.say('Selesai! Mantap ✂️', 1.5);
      c.cape = null;
      await c.unsit();
      c.say(pickOne(['Mantap, makasih!', 'Keren, makasih bang!', 'Rapi banget!']), 1.8);
      c.leaving = true;
      // Pelanggan pulang; bila jalannya tersangkut, tetap dihapus setelah 15 detik agar tidak menumpuk.
      Promise.race([c.walk(SPOTS.door.x, SPOTS.door.y), wait(15)])
        .catch(() => {})
        .then(() => { office.openDoor(); office.removeCustomer(c); sc.customers.delete(c); });
      office.openDoor();
      if (ev) await reportIncome(sc, barber, ev);
      else await barber.goHome();
      rel();
    } finally {
      if (sofa) sofaTaken.delete(sofa);
    }
  }

  // ---------- 5. AI DIPILIH / DITANYA -> LANGSUNG MENUJU KURSI KERJANYA MASING-MASING ----------
  async function summonToDesk(key) {
    const a = A[key];
    if (!a || !a.home || !a.home.seat) return;
    if (a.isAtHome()) {
      a.act = 'type';
      a.say('Halo! Ada yang bisa dibantu?', 1.8);
      return;
    }
    const rel = await acquirePriority(key);
    try {
      office.setFocus(a);
      a.say('Siap, saya ke kursi kerja dulu!', 1.8);
      await a.goHome();
      a.act = 'type';
      a.say('Siap! Mau cek data apa?', 1.8);
    } finally {
      rel();
    }
  }

  async function ask(key, onChecked) {
    const a = A[key];
    // onChecked WAJIB terpanggil tepat sekali (walau terjadi error) supaya chat tidak menggantung.
    let called = false;
    const done = () => { if (called) return; called = true; if (onChecked) onChecked(); };
    if (!a) { done(); return; }
    let rel = null;
    try {
      rel = await acquirePriority(key);
      office.setFocus(a);
      // Jika sedang di luar meja (main game, makan, ngopi, tidur, sholat) -> langsung ke kursi kerjanya masing-masing!
      if (!a.isAtHome()) {
        a.say('Sebentar ya, saya ke kursi kerja dulu…', 1.8);
        await a.goHome();
      }
      a.act = 'type';
      a.say('Sebentar, saya cek di komputer…', 1.5);
      await wait(1.5);
      done();
      office.floater(a, '✓ Data siap', '#38bdf8', 2.3);
      await a.say('Ini hasilnya, sudah saya cek ✓', 1.7);
      a.act = 'type';
    } catch (e) {
      log(`⚠️ ${a.name || key}: animasi cek data gagal, jawaban tetap dikirim.`);
    } finally {
      done();
      if (rel) rel();
      office.setFocus(null);
    }
  }

  let lastRealAt = 0;
  function handleEvent(ev) {
    if (!ev || dead) return;
    if (ev.key) {
      if (handledKeys.has(ev.key)) return; // cegah kejadian yang sama dianimasikan dua kali
      handledKeys.add(ev.key);
      if (handledKeys.size > 500) handledKeys.delete(handledKeys.values().next().value);
    }
    lastRealAt = Date.now();
    if (ev.kind === 'tx') {
      const awake = ['molan', 'allfin'].filter((x) => !isOff(x));
      const pool = awake.length ? awake : ['molan', 'allfin'];
      const k = stationOf(ev.employee) || (pool.length === 1 ? pool[0] : A.molan.busy && !A.allfin.busy ? 'allfin' : A.allfin.busy && !A.molan.busy ? 'molan' : pickOne(pool));
      const label = stationOf(ev.employee) ? '' : ` (kapster ${ev.employee})`;
      log(`Input baru: ${SERVICE_SHORT(ev.service)} ${rp(ev.amount)} — ${ev.employee.toUpperCase()}${label}`);
      enqueue(() => runScene('potong rambut', (sc) => haircut(sc, k, ev)));
    } else if (ev.kind === 'voucher') {
      log(`Voucher baru: ${ev.qty}x (-${rp(ev.amount)}) — ${ev.spender}`);
      enqueue(() => runScene('voucher', (sc) => reportVoucher(sc, ev)));
    } else if (ev.kind === 'saving') {
      log(`${ev.isWithdraw ? 'Ambil' : 'Nabung'} tabungan ruko: ${ev.isWithdraw ? '-' : '+'}${rp(Math.abs(ev.amount))} (${ev.saver})`);
      enqueue(() => runScene('tabungan', (sc) => reportSaving(sc, ev)));
    } else {
      log(`Pengeluaran baru: ${ev.reason} ${rp(ev.amount)} (${ev.spender})`);
      enqueue(() => runScene('pengeluaran', (sc) => reportExpense(sc, ev)));
    }
  }

  // ---------- 6. RUTINITAS JADWAL 3D: SHOLAT, JUMATAN, MAIN GAME SAAT KOSONG, MAKAN/NGOPI, TIDUR ----------
  const PRAY_BY_KEY = {
    molan: 'prayM0', allfin: 'prayM1', budi: 'prayM2', bima: 'prayM3',
    rina: 'prayF0', sari: 'prayF1',
  };
  const BED_BY_KEY = {
    rina: 'bedRina', sari: 'bedSari',
    molan: 'bedMolan', allfin: 'bedAllfin', budi: 'bedBudi', bima: 'bedBima',
  };
  const GAME_POOL = ['game0', 'game1', 'bean0', 'bean1'];
  const EAT_POOL = ['eat0', 'eat1', 'eat2', 'eat3'];

  async function doGameBreak(key, a, minSec, maxSec, lines) {
    const gKey = reserveSeat(GAME_POOL);
    if (!gKey) {
      // Semua kursi game penuh -> ngopi di pantry
      await a.unsit();
      await a.walk(SPOTS.coffee.x, SPOTS.coffee.y);
      a.face = DIR.XN; a.act = 'eat';
      a.say('Ngopi dulu sambil nonton ☕', 1.8);
      await idleWait(key, rnd(4, 7));
      a.act = 'idle';
      return;
    }
    try {
      await a.unsit();
      await a.sit(SEATS[gKey]);
      a.act = 'game';
      a.say(pickOne(lines), 2.0);
      await idleWait(key, rnd(minSec, maxSec));
      if (!priorityRequested.has(key)) await a.unsit();
    } finally {
      releaseSeat(gKey);
    }
  }

  async function doEatBreak(key, a, minSec, maxSec) {
    const eKey = reserveSeat(EAT_POOL);
    if (!eKey) {
      await a.unsit();
      await a.walk(SPOTS.coffee.x, SPOTS.coffee.y);
      a.face = DIR.XN; a.act = 'eat';
      a.say('Bikin kopi dulu ☕', 1.8);
      await idleWait(key, rnd(4, 7));
      a.act = 'idle';
      return;
    }
    try {
      await a.unsit();
      await a.sit(SEATS[eKey]);
      a.act = 'eat';
      a.say(pickOne(['Makan dulu biar semangat 🍛', 'Ngemil + kopi mantap ☕', 'Istirahat makan siang 🍽️']), 2.0);
      await idleWait(key, rnd(minSec, maxSec));
      if (!priorityRequested.has(key)) await a.unsit();
    } finally {
      releaseSeat(eKey);
    }
  }

  async function routineLoop(key) {
    await idleWait(key, rnd(1.5, 5.5));
    while (alive()) {
      const sched = getScheduleStatus(scheduleOverride);
      const a = A[key];
      if (a.busy || priorityRequested.has(key)) { await wait(0.6); continue; }

      // A. WAKTU SHOLAT / JUMATAN -> Ke Mushola dalam gedung (kapster yang OFF tetap tidur)
      if (!isOff(key) && (sched.mode === 'pray' || sched.mode === 'jumatan')) {
        const rel = await a.acquire();
        try {
          if (priorityRequested.has(key)) continue;
          const isJumatanMale = sched.mode === 'jumatan' && a.look.gender === 'M';
          const pSpot = SPOTS[PRAY_BY_KEY[key]];
          if (a.act !== 'pray') {
            await a.unsit();
            a.say(isJumatanMale ? 'Jumatan dulu ke mushola 🕌' : 'Waktunya sholat berjamaah 🕌', 2.2);
            await a.walk(pSpot.x, pSpot.y);
            if (priorityRequested.has(key)) continue;
            a.face = DIR.XP;
            a.act = 'pray';
          }
          await idleWait(key, rnd(10, 16));
          if (getScheduleStatus(scheduleOverride).mode !== sched.mode || priorityRequested.has(key)) {
            a.act = 'idle';
          }
        } finally { rel(); }
        continue;
      }

      // B. MODE TIDUR ATAU JAM LARUT MALAM (00.00 - 08.00 WIB) -> Kamar Cewe & Cowo terpisah
      const { h } = getWibClock();
      if (isOff(key) || sched.mode === 'sleep' || (sched.mode === 'off' && h >= 0 && h < 8)) {
        const rel = await a.acquire();
        try {
          if (priorityRequested.has(key)) continue;
          const bSpot = SPOTS[BED_BY_KEY[key]];
          if (a.act !== 'sleep') {
            await a.unsit();
            a.say(isOff(key) ? 'Aku off dulu ya, tidur 😴' : a.look.gender === 'F' ? 'Istirahat dulu di kamar cewe 🌙' : 'Tidur dulu di kamar kapster 🌙', 2.0);
            await a.walk(bSpot.x, bSpot.y);
            if (priorityRequested.has(key)) continue;
            a.face = DIR.YP;
            a.act = 'sleep';
          }
          await idleWait(key, rnd(12, 20));
          const curMode = getScheduleStatus(scheduleOverride).mode;
          if ((!isOff(key) && curMode !== 'sleep' && curMode !== 'off') || priorityRequested.has(key)) {
            a.act = 'idle';
          }
        } finally { rel(); }
        continue;
      }

      // C. MODE MAIN GAME / JAM KOSONG DI LUAR JAM KERJA (22.00 - 24.00 & 08.00 - 10.00)
      if (sched.mode === 'game' || sched.mode === 'off') {
        const rel = await a.acquire();
        try {
          if (priorityRequested.has(key)) continue;
          const choice = sched.mode === 'game' ? pickOne(['game', 'game', 'game', 'eat', 'coffee']) : pickOne(['game', 'game', 'eat', 'coffee']);
          if (choice === 'game') {
            await doGameBreak(key, a, 10, 16, ['Mabar PS mumpung kosong 🎮', 'Gas main FIFA / Tekken!', 'Gol!! Keren banget!', 'Gantian stik bang 🎮']);
          } else if (choice === 'eat') {
            await doEatBreak(key, a, 8, 12);
          } else {
            await a.unsit();
            await a.walk(SPOTS.coffee.x, SPOTS.coffee.y);
            a.face = DIR.XN; a.act = 'eat';
            a.say('Ngopi santai dulu ☕', 2.0);
            await idleWait(key, rnd(6, 10));
            a.act = 'idle';
          }
        } finally { rel(); }
        continue;
      }

      // D. JAM KERJA (10.00 - 22.00 WIB): Kembali ke pos kerja dulu; saat antrean kosong bisa main game/ngopi/makan sebentar
      if (!a.isAtHome()) {
        const rel = await a.acquire();
        try {
          if (!priorityRequested.has(key)) {
            await a.goHome();
            if (a.home.seat) a.act = 'type';
          }
        } finally { rel(); }
      }

      const interrupted = await idleWait(key, rnd(9, 19));
      if (interrupted || !alive() || a.busy || priorityRequested.has(key)) continue;
      if (getScheduleStatus(scheduleOverride).mode !== 'work') continue;

      const rel = await a.acquire();
      try {
        if (priorityRequested.has(key)) continue;
        const idleChoice = pickOne(['game', 'game', 'eat', 'coffee', 'boardFront']);
        if (idleChoice === 'game') {
          await doGameBreak(key, a, 6, 10, ['Lagi kosong pelanggan, mabar bentar 🎮', 'Main PS sebentar mumpung sepi 🎮', 'Ayo tanding 1 match!']);
        } else if (idleChoice === 'eat') {
          await doEatBreak(key, a, 5, 8);
        } else {
          const spot = SPOTS[idleChoice];
          await a.unsit();
          await a.walk(spot.x, spot.y); a.face = spot.face;
          if (priorityRequested.has(key)) continue;
          a.act = idleChoice === 'coffee' ? 'eat' : 'idle';
          a.say(idleChoice === 'boardFront' ? 'Cek progres nabung 10jt di papan 📊' : 'Ngopi dulu biar fokus ☕', 1.8);
          await idleWait(key, rnd(3, 5));
        }
        if (!priorityRequested.has(key) && getScheduleStatus(scheduleOverride).mode === 'work') {
          await a.goHome();
          if (a.home.seat) a.act = 'type';
        }
      } finally { rel(); }
    }
  }

  async function ambientLoop() {
    await wait(3);
    while (alive()) {
      const sched = getScheduleStatus(scheduleOverride);
      if (sched.mode === 'work') {
        const free = ['molan', 'allfin'].filter((k) => !A[k].busy && !isOff(k));
        if (free.length && Date.now() - lastRealAt > 6000 && office.state.customers.length < 2) {
          const ak = pickOne(free);
          runScene('pelanggan santai', (sc) => haircut(sc, ak, null));
        }
      }
      await wait(rnd(16, 26));
    }
  }

  function setBarberOff(key, off) {
    if (key !== 'molan' && key !== 'allfin') return false;
    if (off) offSet.add(key); else offSet.delete(key);
    log(off ? `${A[key].name || key} OFF — tidur di kamar 😴` : `${A[key].name || key} masuk lagi ✂️`);
    // putus rutinitas santai kapster ini supaya langsung pindah ke kasur / kembali ke kursi
    const fn = idleCancelers.get(key);
    if (fn) { idleCancelers.delete(key); fn(); } else wakeFlag.add(key);
    return true;
  }
  const getOffKeys = () => [...offSet];

  function setScheduleMode(mode) {
    scheduleOverride = mode || 'auto';
    const st = getScheduleStatus(scheduleOverride);
    log(`Jadwal 3D: ${st.label}`);
    interruptAllIdle();
    return st;
  }

  syncBoard(true);
  ['molan', 'allfin', 'rina', 'budi', 'bima', 'sari'].forEach((k) => routineLoop(k));
  ambientLoop();

  return {
    handleEvent, ask, summonToDesk, syncBoard, setScheduleMode, setBarberOff, getOffKeys,
    stop() { dead = true; evQueue.length = 0; interruptAllIdle(); },
  };
}
