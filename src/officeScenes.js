// Sutradara adegan Kantor AI. Setiap adegan adalah fungsi async yang memerintah karakter.
// Semua adegan HANYA menggambar; data sebenarnya sudah disimpan aplikasi saat kapster menginput.
import { DIR } from './officeEngine';
import { rp, todayStats } from './officeBrain';

const rnd = (a, b) => a + Math.random() * (b - a);
const pickOne = (arr) => arr[Math.floor(Math.random() * arr.length)];
const SERVICE_SHORT = (s) => String(s || 'Layanan').split('+')[0].trim();

export function createDirector(office, getData, onLog) {
  const { A, SEATS, SPOTS, wait } = office;
  let dead = false;
  const log = (t) => { if (onLog) onLog(t); };
  const alive = () => !dead;
  const stationOf = (name) => (name === 'allfin' ? 'allfin' : name === 'molan' ? 'molan' : null);
  const chairOf = (k) => (k === 'molan' ? SEATS.chairA : SEATS.chairB);
  const sofaTaken = new Set();

  const syncBoard = (instant) => {
    const d = getData();
    const s = todayStats(d.transactions, d.expenses, d.today);
    if (instant) office.setBoardNow(s.income, s.expense, s.heads);
    else office.setBoardTarget(s.income, s.expense, s.heads);
  };

  // ---------- rantai pelaporan: (kapster/pemilik) → Rina → Pak Budi → papan ----------
  async function rinaToBudi(rina, kind, lineRina, lineBudi, floatTxt, floatColor, relRina) {
    await rina.unsit();
    await rina.walk(SPOTS.budiFront.x, SPOTS.budiFront.y); rina.face = DIR.YN;
    const budi = A.budi, relBudi = await budi.acquire();
    rina.act = 'hold';
    await rina.say(lineRina, 2.6);
    rina.act = 'idle';
    budi.act = 'type';
    await budi.say(lineBudi, 2.2);
    office.floater(budi, floatTxt, floatColor);
    // Rina kembali, Budi memperbarui papan
    const rinaBack = (async () => { await rina.goHome(); rina.act = 'type'; relRina(); })();
    const budiBoard = (async () => {
      await budi.unsit();
      await budi.walk(SPOTS.boardFront.x, SPOTS.boardFront.y); budi.face = DIR.YN;
      budi.act = 'hold';
      await budi.say('Papan laporan diperbarui ✓', 1.6);
      syncBoard(false);
      await wait(0.9);
      budi.act = 'idle';
      await budi.goHome(); budi.act = 'type';
      relBudi();
    })();
    await Promise.all([rinaBack, budiBoard]);
  }

  async function reportIncome(barber, ev) {
    const rina = A.rina;
    await barber.walk(SPOTS.rinaFront.x, SPOTS.rinaFront.y); barber.face = DIR.YN;
    const relRina = await rina.acquire();
    barber.act = 'hold';
    await barber.say(`Lapor Rina: ${SERVICE_SHORT(ev.service)} ${rp(ev.amount)} (${ev.method})`, 2.6);
    barber.act = 'idle';
    rina.act = 'type';
    await rina.say('Diterima, saya catat ✓', 1.6);
    office.floater(rina, '+' + rp(ev.amount), '#4ade80');
    log(`${barber.name} → Rina: ${SERVICE_SHORT(ev.service)} ${rp(ev.amount)} ${ev.method} ✓`);
    const barberBack = barber.goHome();
    const chain = rinaToBudi(rina, 'in',
      `Pak Budi, pemasukan ${rp(ev.amount)} dari ${barber.name} (${ev.method})`,
      'Siap, dibukukan sebagai pemasukan ✓', '+' + rp(ev.amount), '#4ade80', relRina);
    await Promise.all([barberBack, chain]);
    log(`Pak Budi membukukan pemasukan ${rp(ev.amount)}`);
  }

  async function reportExpense(ev) {
    const rina = A.rina;
    const st = stationOf(String(ev.spender || '').toLowerCase());
    if (st) {
      const barber = A[st], relB = await barber.acquire();
      await barber.walk(SPOTS.rinaFront.x, SPOTS.rinaFront.y); barber.face = DIR.YN;
      const relRina = await rina.acquire();
      barber.act = 'hold';
      await barber.say(`Rina, ini nota: ${ev.reason} ${rp(ev.amount)}`, 2.6);
      barber.act = 'idle'; rina.act = 'type';
      await rina.say('Nota diterima ✓', 1.4);
      const back = barber.goHome();
      const chain = rinaToBudi(rina, 'out', `Pak Budi, ada pengeluaran ${rp(ev.amount)}: ${ev.reason}`, 'Siap, dicatat sebagai pengeluaran ✓', '-' + rp(ev.amount), '#f87171', relRina);
      await Promise.all([back, chain]);
      relB();
    } else {
      const relRina = await rina.acquire();
      rina.act = 'type';
      await rina.say(`Pengeluaran ${ev.spender === 'UMUM' ? 'toko' : 'Owner'}: ${ev.reason} ${rp(ev.amount)}`, 2.4);
      await rinaToBudi(rina, 'out', `Pak Budi, ada pengeluaran ${rp(ev.amount)}: ${ev.reason}`, 'Siap, dicatat sebagai pengeluaran ✓', '-' + rp(ev.amount), '#f87171', relRina);
    }
    log(`Pak Budi mencatat pengeluaran ${rp(ev.amount)} — ${ev.reason}`);
  }

  // ---------- pelanggan: datang → (tunggu) → dipotong → pulang ----------
  async function haircut(barberKey, ev) {
    const barber = A[barberKey];
    const c = office.spawnCustomer();
    await wait(0.15);
    await c.walk(SPOTS.inside.x, SPOTS.inside.y);
    if (!alive()) return;
    let sofa = null;
    if (barber.busy) {
      const free = ['sofa0', 'sofa1', 'sofa2'].find((k) => !sofaTaken.has(k));
      if (free) { sofa = free; sofaTaken.add(free); await c.sit(SEATS[free]); c.say('Antri dulu ya…', 1.6); }
      else { await c.walk(SPOTS.plant.x, SPOTS.plant.y); }
    }
    const rel = await barber.acquire();
    if (!alive()) return;
    if (sofa) { await c.unsit(); sofaTaken.delete(sofa); }
    const chair = chairOf(barberKey);
    await barber.walk(barber.home.x, barber.home.y); barber.face = DIR.YP;
    await c.sit(chair);
    c.cape = pickOne(['#e5e7eb', '#1f2937', '#fbbf24', '#38bdf8']);
    await barber.say(pickOne(['Siap kak, potong rapi ya!', 'Mau model apa, kak?', 'Santai aja, kak.']), 1.7);
    barber.act = 'cut'; c.cutting = true;
    await wait(rnd(5, 7));
    barber.act = 'idle'; c.cutting = false;
    if (ev) office.floater(c, '✂️ Selesai!', '#fbbf24', 2.4);
    await barber.say('Selesai! Mantap ✂️', 1.5);
    c.cape = null;
    await c.unsit();
    c.say(pickOne(['Mantap, makasih!', 'Keren, makasih bang!', 'Rapi banget!']), 1.8);
    c.leaving = true;
    c.walk(SPOTS.door.x, SPOTS.door.y).then(() => { office.openDoor(); office.removeCustomer(c); });
    office.openDoor();
    if (ev) { await reportIncome(barber, ev); }
    else await barber.goHome();
    rel();
  }

  // ---------- adegan saat ditanya ----------
  // Pak Budi/Bima/Sari berjalan ke meja kasir; Rina ke lemari arsip. onChecked dipanggil saat pengecekan selesai.
  async function ask(key, onChecked) {
    const a = A[key];
    if (!a) { if (onChecked) onChecked(); return; }
    const rel = await a.acquire();
    office.setFocus(a);
    if (key === 'rina') {
      a.say('Sebentar, saya cek catatannya…', 1.6);
      await a.unsit();
      await a.walk(SPOTS.archive.x, SPOTS.archive.y); a.face = DIR.YN;
      a.act = 'hold';
      await wait(2.2);
      a.act = 'idle';
      if (onChecked) onChecked();
      await a.say('Sudah saya cek ✓', 1.3);
      await a.goHome(); a.act = 'type';
    } else {
      a.say('Saya cek ke meja kasir dulu ya…', 1.8);
      await a.unsit();
      const spot = key === 'budi' ? SPOTS.rinaFront2 : SPOTS.rinaFront;
      await a.walk(spot.x, spot.y); a.face = DIR.YN;
      a.act = 'hold';
      A.rina.say('Ini datanya ✓', 1.6);
      await wait(2.4);
      a.act = 'idle';
      if (onChecked) onChecked();
      await a.say('Hasilnya sudah ada!', 1.4);
      await a.goHome(); a.act = 'type';
    }
    rel();
    office.setFocus(null);
  }

  // ---------- kejadian nyata ----------
  const pendingTx = [];
  function handleEvent(ev) {
    lastRealAt = Date.now();
    if (ev.kind === 'tx') {
      const k = stationOf(ev.employee) || (A.molan.busy && !A.allfin.busy ? 'allfin' : A.allfin.busy && !A.molan.busy ? 'molan' : pickOne(['molan', 'allfin']));
      const label = stationOf(ev.employee) ? '' : ` (kapster ${ev.employee})`;
      log(`Input baru: ${SERVICE_SHORT(ev.service)} ${rp(ev.amount)} — ${ev.employee.toUpperCase()}${label}`);
      haircut(k, ev);
    } else {
      log(`Pengeluaran baru: ${ev.reason} ${rp(ev.amount)} (${ev.spender})`);
      reportExpense(ev);
    }
  }

  // ---------- kebiasaan harian (jalan-jalan & pelanggan acak) ----------
  const WANDER = {
    molan: ['coffee', 'plant', 'boardFront'],
    allfin: ['coffee', 'plant', 'boardFront'],
    rina: ['coffee', 'boardFront', 'archive'],
    budi: ['coffee', 'boardFront'],
    bima: ['coffee', 'plant', 'bimaFront'],
    sari: ['coffee', 'plant', 'boardFront'],
  };
  const CHAT = ['Sip, aman ☕', 'Rame hari ini ya', 'Lanjut kerja!', 'Segar nih…', 'Cek papan dulu'];
  async function wanderLoop(key) {
    await wait(rnd(3, 12));
    while (alive()) {
      await wait(rnd(9, 22));
      if (!alive()) return;
      const a = A[key];
      if (a.busy) continue;
      const rel = await a.acquire();
      try {
        const spot = SPOTS[pickOne(WANDER[key])];
        await a.unsit();
        await a.walk(spot.x, spot.y); a.face = spot.face;
        a.act = 'idle';
        if (Math.random() < 0.6) a.say(pickOne(CHAT), 1.6);
        await wait(rnd(2, 4));
        await a.goHome();
        if (a.home.seat) a.act = 'type';
      } finally { rel(); }
    }
  }
  let lastRealAt = 0;
  async function ambientLoop() {
    await wait(2.5);
    while (alive()) {
      const free = ['molan', 'allfin'].filter((k) => !A[k].busy);
      if (free.length && Date.now() - lastRealAt > 6000 && state_customerCount() < 3) haircut(pickOne(free), null);
      await wait(rnd(14, 26));
    }
  }
  const state_customerCount = () => office.state.customers.length;

  syncBoard(true);
  ['molan', 'allfin', 'rina', 'budi', 'bima', 'sari'].forEach(wanderLoop);
  ambientLoop();

  return {
    handleEvent, ask, syncBoard,
    stop() { dead = true; },
  };
}
