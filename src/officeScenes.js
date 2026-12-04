// Sutradara adegan Kantor AI GC Barber:
// - Jam kerja 10.00 - 22.00 WIB (hari Jumat 11.35 - 12.55 Jumatan dulu ke mushola).
// - Otomatis sholat berjamaah di Mushola setiap masuk 5 waktu sholat (Subuh, Dzuhur, Ashar, Maghrib, Isya).
// - Di luar jam kerja (22.00 - 10.00) atau saat kosong: makan, ngopi, main game, atau tidur di kamar cewe & cowo terpisah.
// - Update papan laporan kas + tabel tabungan (target 10 juta tgl 28 Februari).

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

export function getScheduleStatus() {
  const { mins, isFriday, hhmm } = getWibClock();
  const prayers = [
    { name: 'Subuh', start: 4 * 60 + 35, dur: 18 },
    { name: 'Dzuhur', start: 12 * 60 + 0, dur: 20 },
    { name: 'Ashar', start: 15 * 60 + 18, dur: 18 },
    { name: 'Maghrib', start: 18 * 60 + 5, dur: 18 },
    { name: 'Isya', start: 19 * 60 + 18, dur: 18 },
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
    const savTotal = (d.savings || []).reduce((acc, x) => acc + (Number(x.amount) || 0), 0);
    if (instant) office.setBoardNow(s.income, s.expense, s.heads, savTotal, 10000000);
    else office.setBoardTarget(s.income, s.expense, s.heads, savTotal, 10000000);
  };

  // ---------- rantai pelaporan: (kapster/pemilik) -> Rina -> Pak Budi -> papan ----------
  async function rinaToBudi(rina, lineRina, lineBudi, floatTxt, floatColor, relRina) {
    await rina.unsit();
    await rina.walk(SPOTS.budiFront.x, SPOTS.budiFront.y); rina.face = DIR.YN;
    const budi = A.budi, relBudi = await budi.acquire();
    rina.act = 'hold';
    await rina.say(lineRina, 2.5);
    rina.act = 'idle';
    budi.act = 'type';
    await budi.say(lineBudi, 2.0);
    office.floater(budi, floatTxt, floatColor);
    const rinaBack = (async () => { await rina.goHome(); rina.act = 'type'; relRina(); })();
    const budiBoard = (async () => {
      await budi.unsit();
      await budi.walk(SPOTS.boardFront.x, SPOTS.boardFront.y); budi.face = DIR.YN;
      budi.act = 'hold';
      await budi.say('Papan laporan & tabel nabung diperbarui ✓', 1.6);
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
    await barber.say(`Lapor Rina: ${SERVICE_SHORT(ev.service)} ${rp(ev.amount)} (${ev.method})`, 2.5);
    barber.act = 'idle';
    rina.act = 'type';
    await rina.say('Diterima, saya catat ✓', 1.5);
    office.floater(rina, '+' + rp(ev.amount), '#4ade80');
    log(`${barber.name} → Rina: ${SERVICE_SHORT(ev.service)} ${rp(ev.amount)} ${ev.method} ✓`);
    const barberBack = barber.goHome();
    const chain = rinaToBudi(rina,
      `Pak Budi, pemasukan ${rp(ev.amount)} dari ${barber.name} (${ev.method})`,
      'Siap, dibukukan ✓', '+' + rp(ev.amount), '#4ade80', relRina);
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
      await barber.say(`Rina, ini nota: ${ev.reason} ${rp(ev.amount)}`, 2.5);
      barber.act = 'idle'; rina.act = 'type';
      await rina.say('Nota diterima ✓', 1.4);
      const back = barber.goHome();
      const chain = rinaToBudi(rina, `Pak Budi, pengeluaran ${rp(ev.amount)}: ${ev.reason}`, 'Siap, dicatat ✓', '-' + rp(ev.amount), '#f87171', relRina);
      await Promise.all([back, chain]);
      relB();
    } else {
      const relRina = await rina.acquire();
      rina.act = 'type';
      await rina.say(`Pengeluaran ${ev.spender === 'UMUM' ? 'toko' : 'Owner'}: ${ev.reason} ${rp(ev.amount)}`, 2.3);
      await rinaToBudi(rina, `Pak Budi, pengeluaran ${rp(ev.amount)}: ${ev.reason}`, 'Siap, dicatat ✓', '-' + rp(ev.amount), '#f87171', relRina);
    }
    log(`Pak Budi mencatat pengeluaran ${rp(ev.amount)} — ${ev.reason}`);
  }

  // ---------- pelanggan: datang -> potong -> pulang ----------
  async function haircut(barberKey, ev) {
    const barber = A[barberKey];
    const c = office.spawnCustomer();
    await wait(0.15);
    await c.walk(SPOTS.inside.x, SPOTS.inside.y);
    if (!alive()) return;
    let sofa = null;
    if (barber.busy) {
      const free = ['sofa0', 'sofa1'].find((k) => !sofaTaken.has(k));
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
    if (ev) await reportIncome(barber, ev);
    else await barber.goHome();
    rel();
  }

  // ---------- adegan saat ditanya ----------
  async function ask(key, onChecked) {
    const a = A[key];
    if (!a) { if (onChecked) onChecked(); return; }
    const rel = await a.acquire();
    office.setFocus(a);
    if (key === 'rina') {
      a.say('Sebentar, saya cek catatannya…', 1.6);
      await a.unsit();
      await a.walk(SPOTS.archive.x, SPOTS.archive.y); a.face = DIR.XP;
      a.act = 'hold';
      await wait(2.0);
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
      A.rina.say('Ini datanya ✓', 1.5);
      await wait(2.2);
      a.act = 'idle';
      if (onChecked) onChecked();
      await a.say('Hasilnya sudah ada!', 1.4);
      await a.goHome(); a.act = 'type';
    }
    rel();
    office.setFocus(null);
  }

  let lastRealAt = 0;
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

  // ---------- rutin harian: Sholat 5 Waktu, Jumatan, Makan/Ngopi, Main Game, Tidur ----------
  const PRAY_BY_KEY = {
    molan: 'prayM0', allfin: 'prayM1', budi: 'prayM2', bima: 'prayM3',
    rina: 'prayF0', sari: 'prayF1',
  };
  const BED_BY_KEY = {
    rina: 'bedRina',   // Kamar Cewe
    sari: 'bedSari',   // Kamar Cewe
    molan: 'bedMolan', // Kamar Cowo
    allfin: 'bedAllfin',
    budi: 'bedBudi',
    bima: 'bedBima',
  };

  async function routineLoop(key, idx) {
    await wait(rnd(2, 7));
    while (alive()) {
      const sched = getScheduleStatus();
      const a = A[key];
      if (a.busy) { await wait(2.5); continue; }

      // 1. WAKTU SHOLAT ATAU JUMATAN -> Ke Mushola dalam gedung
      if (sched.mode === 'pray' || (sched.mode === 'jumatan' && a.look.gender === 'M')) {
        const rel = await a.acquire();
        try {
          const pSpot = SPOTS[PRAY_BY_KEY[key]];
          await a.unsit();
          a.say(sched.mode === 'jumatan' ? 'Jumatan dulu ke mushola 🕌' : 'Waktunya sholat berjamaah 🕌', 2.2);
          await a.walk(pSpot.x, pSpot.y);
          a.face = DIR.XP;
          a.act = 'pray';
          await wait(rnd(12, 18));
          a.act = 'idle';
        } finally { rel(); }
        continue;
      }

      // 2. DI LUAR JAM KERJA (22.00 - 10.00 WIB) -> Santai, Game, Makan, atau Tidur di kamar terpisah
      if (sched.mode === 'off') {
        const rel = await a.acquire();
        try {
          const { h } = getWibClock();
          if (h >= 0 && h < 8) {
            const bSpot = SPOTS[BED_BY_KEY[key]];
            await a.unsit();
            await a.walk(bSpot.x, bSpot.y);
            a.face = DIR.YP;
            a.act = 'sleep';
            await wait(rnd(16, 24));
            a.act = 'idle';
          } else {
            const choice = pickOne(['game', 'eat', 'coffee', 'sleep']);
            await a.unsit();
            if (choice === 'game') {
              const gSeat = idx % 2 === 0 ? SEATS.game0 : SEATS.game1;
              await a.sit(gSeat);
              a.act = 'game';
              a.say(pickOne(['Mabar PS mumpung tutup 🎮', 'Gas main game!', 'Ayo tanding!']), 2.0);
              await wait(rnd(10, 15));
              await a.unsit();
            } else if (choice === 'eat') {
              const eSeat = [SEATS.eat0, SEATS.eat1, SEATS.eat2, SEATS.eat3][idx % 4];
              await a.sit(eSeat);
              a.act = 'eat';
              a.say('Makan santai dulu 🍛', 2.0);
              await wait(rnd(8, 12));
              await a.unsit();
            } else if (choice === 'sleep') {
              const bSpot = SPOTS[BED_BY_KEY[key]];
              await a.walk(bSpot.x, bSpot.y);
              a.face = DIR.YP;
              a.act = 'sleep';
              await wait(rnd(12, 18));
            } else {
              await a.walk(SPOTS.coffee.x, SPOTS.coffee.y);
              a.face = DIR.XN;
              a.act = 'eat';
              a.say('Ngopi dulu ☕', 2.0);
              await wait(rnd(6, 10));
            }
            a.act = 'idle';
          }
        } finally { rel(); }
        continue;
      }

      // 3. JAM KERJA (10.00 - 22.00 WIB) -> Saat kosong bisa ngopi, makan, main game sebentar, cek papan nabung
      await wait(rnd(10, 22));
      if (!alive() || a.busy) continue;
      const rel = await a.acquire();
      try {
        const idleChoice = pickOne(['coffee', 'eat', 'game', 'boardFront']);
        await a.unsit();
        if (idleChoice === 'game') {
          const gSeat = idx % 2 === 0 ? SEATS.game0 : SEATS.game1;
          await a.sit(gSeat);
          a.act = 'game';
          a.say('Lagi sepi, main game bentar 🎮', 2.0);
          await wait(rnd(5, 8));
          await a.unsit();
        } else if (idleChoice === 'eat') {
          const eSeat = [SEATS.eat0, SEATS.eat1, SEATS.eat2, SEATS.eat3][idx % 4];
          await a.sit(eSeat);
          a.act = 'eat';
          a.say('Makan / ngemil dulu 🍛', 1.8);
          await wait(rnd(4, 7));
          await a.unsit();
        } else {
          const spot = SPOTS[idleChoice];
          await a.walk(spot.x, spot.y); a.face = spot.face;
          a.act = idleChoice === 'coffee' ? 'eat' : 'idle';
          if (Math.random() < 0.7) a.say(pickOne(['Ngopi biar fokus ☕', 'Cek target tabungan 10jt!', 'Semangat kerja!']), 1.8);
          await wait(rnd(2.5, 4.5));
        }
        await a.goHome();
        if (a.home.seat) a.act = 'type';
      } finally { rel(); }
    }
  }

  async function ambientLoop() {
    await wait(3);
    while (alive()) {
      const sched = getScheduleStatus();
      if (sched.mode === 'work') {
        const free = ['molan', 'allfin'].filter((k) => !A[k].busy);
        if (free.length && Date.now() - lastRealAt > 6000 && office.state.customers.length < 2) {
          haircut(pickOne(free), null);
        }
      }
      await wait(rnd(16, 28));
    }
  }

  syncBoard(true);
  ['molan', 'allfin', 'rina', 'budi', 'bima', 'sari'].forEach((k, i) => routineLoop(k, i));
  ambientLoop();

  return {
    handleEvent, ask, syncBoard,
    stop() { dead = true; },
  };
}
