// Mesin 3D isometrik "Kantor GC Barber" — murni canvas 2D, tanpa library tambahan.
// Dunia memakai satuan "petak" (tile): x ke kanan-bawah, y ke kiri-bawah, z ke atas.
// Karakter terbuat dari balok (gaya voxel) dan berjalan memakai pencarian jalur di grid.

export const W = 12;          // lebar ruangan (sumbu x)
export const D = 9;           // panjang ruangan (sumbu y)
export const WALL_H = 3.7;    // tinggi dinding
const ZK = 1.05;              // skala vertikal
export const DIR = { XP: 0, YP: 1, XN: 2, YN: 3 };
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

// ---------- warna ----------
const clamp8 = (v) => Math.max(0, Math.min(255, Math.round(v)));
const toneCache = new Map();
function tones(hex) {
  let t = toneCache.get(hex);
  if (t) return t;
  const n = parseInt(hex.slice(1), 16);
  const r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const f = (k) => `rgb(${clamp8(r * k)},${clamp8(g * k)},${clamp8(b * k)})`;
  t = { top: f(1.12), left: f(0.88), right: f(0.68) };
  toneCache.set(hex, t);
  return t;
}

// ---------- kamera & proyeksi (state modul; hanya satu kantor aktif) ----------
let G = null;
const cam = { S: 20, ox: 0, oy: 0 };
const P = (x, y, z) => [cam.ox + (x - y) * cam.S, cam.oy + ((x + y) * cam.S) / 2 - z * cam.S * ZK];

function poly(pts, fill, edge = true) {
  G.beginPath();
  G.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) G.lineTo(pts[i][0], pts[i][1]);
  G.closePath();
  G.fillStyle = fill;
  G.fill();
  if (edge) {
    G.lineWidth = Math.max(0.6, cam.S * 0.035);
    G.strokeStyle = 'rgba(0,0,0,0.26)';
    G.lineJoin = 'round';
    G.stroke();
  }
}

function box(x, y, z, dx, dy, dz, color, edge = true) {
  const t = tones(color);
  const a = P(x, y, z + dz), b = P(x + dx, y, z + dz), c = P(x + dx, y + dy, z + dz), d = P(x, y + dy, z + dz);
  poly([a, b, c, d], t.top, edge);
  poly([P(x, y + dy, z), P(x + dx, y + dy, z), c, d], t.left, edge);
  poly([P(x + dx, y, z), P(x + dx, y + dy, z), c, b], t.right, edge);
}

// Bidang dinding. Kiri (x=0): u = jarak dari ujung depan-kiri; kanan (y=0): u = x.
function wallPlane(side, fn) {
  G.save();
  const [e, f] = side === 'L' ? P(0, D, WALL_H) : P(0, 0, WALL_H);
  G.transform(cam.S, side === 'L' ? -cam.S / 2 : cam.S / 2, 0, cam.S * ZK, e, f);
  fn();
  G.restore();
}
// bidang sebuah benda berdiri menghadap +y (papan): u = x lokal
function facePlaneY(x0, y, ztop, fn) {
  G.save();
  const [e, f] = P(x0, y, ztop);
  G.transform(cam.S, cam.S / 2, 0, cam.S * ZK, e, f);
  fn();
  G.restore();
}
function wtext(str, u, t, size, color, align = 'left', weight = '800') {
  G.save();
  G.translate(u, t);
  const k = size / 100;
  G.scale(k, k);
  G.font = `${weight} 100px system-ui, -apple-system, sans-serif`;
  G.textAlign = align;
  G.textBaseline = 'alphabetic';
  G.fillStyle = color;
  G.fillText(str, 0, 0);
  G.restore();
}
const rrect = (x, y, w, h, r) => {
  G.beginPath();
  G.moveTo(x + r, y);
  G.arcTo(x + w, y, x + w, y + h, r);
  G.arcTo(x + w, y + h, x, y + h, r);
  G.arcTo(x, y + h, x, y, r);
  G.arcTo(x, y, x + w, y, r);
  G.closePath();
};

// ---------- tampilan karakter ----------
export const LOOKS = {
  rina:   { skin: '#e6b48f', hair: '#2a1710', style: 'long', shirt: '#38bdf8', pants: '#334155', headset: true },
  budi:   { skin: '#c68e63', hair: '#9ca3af', style: 'short', shirt: '#6366f1', pants: '#1f2937', glasses: true, tie: '#dc2626' },
  bima:   { skin: '#d9a074', hair: '#111111', style: 'short', shirt: '#34d399', pants: '#1f2937', phones: true },
  sari:   { skin: '#ecc4a0', hair: '#4a2a1a', style: 'bun', shirt: '#f59e0b', pants: '#374151' },
  molan:  { skin: '#c68e63', hair: '#15110f', style: 'short', shirt: '#f8fafc', pants: '#1e293b', apron: '#3f3f46', beard: true },
  allfin: { skin: '#e0ac82', hair: '#1c1410', style: 'pomp', shirt: '#f8fafc', pants: '#1e293b', apron: '#7f1d1d', stache: true },
};
const CUST_SKIN = ['#f1c9a5', '#e0ac82', '#c68e63', '#a8744a', '#8d5a36'];
const CUST_HAIR = ['#0f0b09', '#2a1a10', '#3b2418', '#5b4636', '#a16207', '#6b7280'];
const CUST_SHIRT = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#3b82f6', '#8b5cf6', '#ec4899', '#64748b', '#e5e7eb'];
const CUST_PANTS = ['#1f2937', '#334155', '#44403c', '#1e3a8a', '#3f6212'];
const CUST_STYLE = ['short', 'pomp', 'long', 'short', 'curly', 'short'];
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// ---------- aktor ----------
class Actor {
  constructor(o, key, name, role, look, x, y, face) {
    this.o = o; this.key = key; this.name = name; this.role = role; this.look = look;
    this.x = x; this.y = y; this.z = 0; this.face = face;
    this.act = 'idle';       // idle | walk | type | cut | hold
    this.sitting = false;
    this.cape = null;        // warna jubah (pelanggan sedang dipotong)
    this.alpha = 1;
    this.phase = Math.random() * 6;
    this.path = []; this.walkRes = null; this.tween = null;
    this.bubble = null;      // {text, left}
    this.seat = null; this.home = null;
    this.tag = true;
    this.q = []; this.held = false; // antrean mutex
    this.speed = 2.4;
    this.customer = false;
  }
  get busy() { return this.held || this.q.length > 0; }
  acquire() {
    return new Promise((res) => {
      const release = () => {
        this.held = false;
        const nx = this.q.shift();
        if (nx) { this.held = true; nx(release); }
      };
      if (!this.held) { this.held = true; res(release); } else this.q.push(res);
    });
  }
  setFace(f) { this.face = f; }
  lookAt(tx, ty) {
    const dx = tx - this.x, dy = ty - this.y;
    this.face = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? DIR.XP : DIR.XN) : (dy >= 0 ? DIR.YP : DIR.YN);
  }
  say(text, sec = 2.2) {
    this.bubble = { text, left: sec };
    return this.o.wait(sec);
  }
  walk(tx, ty) {
    return new Promise((res) => {
      this.sitting = false;
      const path = this.o.findPath(this.x, this.y, tx, ty);
      if (!path.length) { res(); return; }
      this.path = path; this.walkRes = res; this.act = 'walk';
    });
  }
  slide(tx, ty, dur = 0.45) {
    return new Promise((res) => {
      this.tween = { fx: this.x, fy: this.y, tx, ty, t: 0, dur, res };
    });
  }
  async sit(seat) {
    await this.walk(seat.ax, seat.ay);
    this.lookAt(seat.x, seat.y);
    await this.slide(seat.x, seat.y, 0.4);
    this.face = seat.face; this.sitting = true; this.act = 'idle'; this.seat = seat;
  }
  async unsit() {
    if (!this.sitting || !this.seat) return;
    const s = this.seat;
    this.sitting = false; this.act = 'idle';
    await this.slide(s.ax, s.ay, 0.4);
    this.seat = null;
  }
  async goHome() {
    if (!this.home) return;
    if (this.home.seat) await this.sit(this.home.seat);
    else { await this.walk(this.home.x, this.home.y); this.face = this.home.face; }
    this.act = 'idle';
  }
  update(dt) {
    this.phase += dt * (this.act === 'walk' ? 9 : 2);
    if (this.bubble) { this.bubble.left -= dt; if (this.bubble.left <= 0) this.bubble = null; }
    if (this.tween) {
      const tw = this.tween; tw.t += dt;
      const k = Math.min(1, tw.t / tw.dur), e = k * k * (3 - 2 * k);
      this.x = tw.fx + (tw.tx - tw.fx) * e; this.y = tw.fy + (tw.ty - tw.fy) * e;
      if (k >= 1) { this.tween = null; tw.res(); }
      return;
    }
    if (this.path.length) {
      let step = this.speed * dt;
      while (step > 0 && this.path.length) {
        const [px, py] = this.path[0];
        const dx = px - this.x, dy = py - this.y, dist = Math.hypot(dx, dy);
        if (dist > 0.02) {
          if (Math.abs(dx) >= Math.abs(dy)) this.face = dx > 0 ? DIR.XP : DIR.XN;
          else this.face = dy > 0 ? DIR.YP : DIR.YN;
        }
        if (dist <= step) { this.x = px; this.y = py; step -= dist; this.path.shift(); }
        else { this.x += (dx / dist) * step; this.y += (dy / dist) * step; step = 0; }
      }
      if (!this.path.length) {
        this.act = 'idle';
        const r = this.walkRes; this.walkRes = null;
        if (r) r();
      }
    }
  }
}

// ---------- bagian tubuh karakter ----------
function buildParts(a, t) {
  const L = a.look, out = [];
  const f = DIRS[a.face], lx = -f[1], ly = f[0], alongX = f[0] !== 0;
  const add = (u, v, z, w, d, h, color, noEdge) => {
    const cx = a.x + lx * u + f[0] * v, cy = a.y + ly * u + f[1] * v;
    const dx = alongX ? d : w, dy = alongX ? w : d;
    out.push({ x: cx - dx / 2, y: cy - dy / 2, z: a.z + z, dx, dy, dz: h, color, noEdge, k: cx + cy + (z + h) * 0.001 });
  };
  const walking = a.act === 'walk';
  const sw = walking ? Math.sin(a.phase) : 0;
  const sit = a.sitting;
  const bob = walking ? Math.abs(Math.sin(a.phase)) * 0.05 : Math.sin(t * 2 + a.phase) * 0.008;
  const bz = (sit ? 0.55 : 0.6) + bob;

  // kaki
  if (sit) {
    for (const s of [-1, 1]) {
      add(s * 0.14, 0.16, 0.4, 0.2, 0.5, 0.2, L.pants);
      add(s * 0.14, 0.4, 0, 0.2, 0.2, 0.42, L.pants);
      add(s * 0.14, 0.43, 0, 0.22, 0.28, 0.1, '#111827');
    }
  } else {
    for (const s of [-1, 1]) {
      const v = s * sw * 0.2;
      const lift = walking && s * sw > 0.5 ? 0.04 : 0;
      add(s * 0.14, v, lift, 0.2, 0.22, 0.6, L.pants);
      add(s * 0.14, v + 0.03, lift, 0.22, 0.3, 0.1, '#111827');
    }
  }
  // badan
  add(0, 0, bz, 0.56, 0.34, 0.6, L.shirt);
  if (L.apron) add(0, 0.19, bz + 0.02, 0.5, 0.05, 0.5, L.apron);
  if (L.tie) add(0, 0.19, bz + 0.12, 0.08, 0.04, 0.4, L.tie);

  // lengan
  const sleeve = L.shirt, skin = L.skin;
  const arm = (s) => {
    const u = s * 0.36;
    if (a.cape) return;
    if (a.act === 'type' || (sit && a.act === 'idle' && L.desk)) {
      const wig = a.act === 'type' ? Math.sin(t * 16 + s * 2) * 0.03 : 0;
      add(u, 0, bz + 0.2, 0.14, 0.16, 0.4, sleeve);
      add(u * 0.85, 0.26 + wig, bz + 0.18, 0.13, 0.36, 0.13, sleeve);
      add(u * 0.85, 0.5 + wig, bz + 0.18, 0.12, 0.12, 0.12, skin);
    } else if (a.act === 'cut') {
      const sn = Math.sin(t * 15) * 0.05;
      if (s > 0) {
        add(u, 0, bz + 0.25, 0.14, 0.16, 0.38, sleeve);
        add(u * 0.8, 0.32 + sn, bz + 0.45, 0.13, 0.45, 0.13, sleeve);
        add(u * 0.8, 0.62 + sn, bz + 0.45, 0.12, 0.12, 0.12, skin);
        add(u * 0.8, 0.74 + sn * 2, bz + 0.47, 0.05, 0.16, 0.04, '#e2e8f0', true);
      } else {
        add(u, 0, bz + 0.25, 0.14, 0.16, 0.38, sleeve);
        add(u * 0.8, 0.28, bz + 0.4, 0.13, 0.4, 0.13, sleeve);
        add(u * 0.8, 0.54, bz + 0.4, 0.12, 0.12, 0.12, skin);
        add(u * 0.8, 0.62, bz + 0.43, 0.04, 0.14, 0.05, '#18181b', true);
      }
    } else if (a.act === 'hold' && s > 0) {
      const wob = Math.sin(t * 6) * 0.02;
      add(u, 0, bz + 0.1, 0.14, 0.16, 0.5, sleeve);
      add(u, 0.1, bz + 0.5, 0.13, 0.13, 0.4 + wob, sleeve);
      add(u, 0.12, bz + 0.88 + wob, 0.12, 0.12, 0.12, skin);
      add(u, 0.2, bz + 1.0 + wob, 0.3, 0.04, 0.38, '#f8fafc');
      add(u, 0.225, bz + 1.12 + wob, 0.2, 0.01, 0.03, '#94a3b8', true);
      add(u, 0.225, bz + 1.22 + wob, 0.2, 0.01, 0.03, '#94a3b8', true);
    } else {
      const v = -s * sw * 0.16;
      add(u, v, bz + 0.08, 0.14, 0.16, 0.46, sleeve);
      add(u, v, bz - 0.04, 0.13, 0.15, 0.13, skin);
    }
  };
  arm(-1); arm(1);

  if (a.cape) {
    add(0, 0.02, bz - 0.28, 0.92, 0.66, 0.98, a.cape);
    add(0, 0.02, bz + 0.64, 0.5, 0.4, 0.06, '#f8fafc'); // kerah
  }

  // kepala
  const hz = bz + 0.6;
  add(0, 0, hz, 0.54, 0.5, 0.52, skin);
  const hs = L.style;
  if (hs !== 'bald') {
    const hc = L.hair;
    if (hs === 'curly') { add(0, 0, hz + 0.44, 0.64, 0.6, 0.2, hc); add(0, -0.1, hz + 0.1, 0.62, 0.3, 0.36, hc); }
    else {
      add(0, 0, hz + 0.45, 0.6, 0.56, 0.12, hc);
      add(0, -0.17, hz + 0.08, 0.6, 0.2, 0.42, hc);
      if (hs === 'pomp') add(0, 0.12, hz + 0.54, 0.46, 0.3, 0.14, hc);
      if (hs === 'long') add(0, -0.2, hz - 0.42, 0.62, 0.18, 0.55, hc);
      if (hs === 'bun') add(0, -0.12, hz + 0.56, 0.3, 0.3, 0.2, hc);
      add(-0.29, 0, hz + 0.18, 0.05, 0.4, 0.3, hc, true);
      add(0.29, 0, hz + 0.18, 0.05, 0.4, 0.3, hc, true);
    }
  }
  if (L.headset) { add(-0.3, 0, hz + 0.22, 0.06, 0.12, 0.16, '#111827'); add(0.3, 0, hz + 0.22, 0.06, 0.12, 0.16, '#111827'); add(0.18, 0.3, hz + 0.1, 0.04, 0.12, 0.04, '#111827', true); }
  if (L.phones) { add(-0.31, 0, hz + 0.2, 0.08, 0.2, 0.2, '#ef4444'); add(0.31, 0, hz + 0.2, 0.08, 0.2, 0.2, '#ef4444'); }
  // wajah (hanya terlihat bila menghadap kamera)
  if (a.face === DIR.XP || a.face === DIR.YP) {
    const fz = hz + 0.25, fv = 0.255;
    const blink = Math.sin(t * 0.9 + a.phase * 3) > 0.985;
    for (const s of [-1, 1]) add(s * 0.12, fv, fz, 0.09, 0.02, blink ? 0.02 : 0.1, '#111827', true);
    add(0, fv, fz - 0.17, 0.12, 0.02, 0.03, '#7c2d12', true);
    if (L.glasses) { add(-0.12, fv + 0.01, fz - 0.02, 0.15, 0.02, 0.14, '#334155', true); add(0.12, fv + 0.01, fz - 0.02, 0.15, 0.02, 0.14, '#334155', true); }
    if (L.beard) add(0, fv - 0.01, hz + 0.02, 0.4, 0.03, 0.18, '#18120e', true);
    if (L.stache) add(0, fv, fz - 0.12, 0.22, 0.03, 0.05, '#18120e', true);
  }
  out.sort((p, q) => p.k - q.k);
  return out;
}

// ---------- mesin utama ----------
export function createOffice(canvas, opts = {}) {
  const ctx = canvas.getContext('2d');
  const state = {
    w: 300, h: 300, dpr: 1, baseS: 20, zoom: 1, panX: 0, panY: 0,
    t: 0, last: 0, raf: 0, dead: false, timers: [], floaters: [], parts: [],
    focus: null, doorOpen: 0, doorUntil: 0,
    board: { income: 0, expense: 0, heads: 0, ti: 0, te: 0, th: 0, flash: 0 },
    drag: null, onPick: null,
  };

  // ---- grid jalan ----
  const blocked = new Uint8Array(W * D);
  const blockTiles = (list) => list.forEach(([x, y]) => { if (x >= 0 && y >= 0 && x < W && y < D) blocked[y * W + x] = 1; });
  blockTiles([
    [1, 2], [0, 1], [0, 2], [0, 3], [1, 5], [0, 4], [0, 5], [0, 6],
    [3, 0], [4, 0], [5, 0],
    [6, 1], [6, 2], [7, 2],
    [10, 1], [9, 2], [10, 2], [11, 2], [11, 0],
    [7, 5], [7, 6], [8, 6], [10, 5], [11, 5],
    [4, 5], [4, 6], [5, 6],
    [11, 7], [11, 8], [0, 0], [3, 8],
  ]);

  function findPath(sx, sy, tx, ty) {
    const s0 = [Math.max(0, Math.min(W - 1, Math.floor(sx))), Math.max(0, Math.min(D - 1, Math.floor(sy)))];
    const t0 = [Math.max(0, Math.min(W - 1, Math.floor(tx))), Math.max(0, Math.min(D - 1, Math.floor(ty)))];
    if (s0[0] === t0[0] && s0[1] === t0[1]) return [[tx, ty]];
    const prev = new Int16Array(W * D).fill(-2);
    const q = [s0[1] * W + s0[0]];
    prev[q[0]] = -1;
    const goal = t0[1] * W + t0[0];
    for (let i = 0; i < q.length; i++) {
      const cur = q[i];
      if (cur === goal) break;
      const cx = cur % W, cy = (cur / W) | 0;
      for (const [dx, dy] of DIRS) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= D) continue;
        const id = ny * W + nx;
        if (prev[id] !== -2) continue;
        if (blocked[id] && id !== goal) continue;
        prev[id] = cur; q.push(id);
      }
    }
    if (prev[goal] === -2) return [[tx, ty]];
    const tiles = [];
    for (let c = goal; c !== -1; c = prev[c]) tiles.push(c);
    tiles.reverse();
    const pts = tiles.slice(1, -1).map((c) => [(c % W) + 0.5, ((c / W) | 0) + 0.5]);
    pts.push([tx, ty]);
    return pts;
  }

  // ---- penjadwal waktu simulasi ----
  const wait = (sec) => new Promise((res) => state.timers.push({ left: sec, res }));

  // ---- aktor ----
  const A = {};
  const SEATS = {
    rina:  { x: 10.5, y: 1.5, face: DIR.YP, ax: 9.5, ay: 1.5 },
    sari:  { x: 6.5, y: 1.5, face: DIR.YP, ax: 7.5, ay: 1.5 },
    budi:  { x: 7.5, y: 5.5, face: DIR.YP, ax: 6.5, ay: 5.5 },
    bima:  { x: 4.5, y: 5.5, face: DIR.YP, ax: 3.5, ay: 5.5 },
    chairA: { x: 1.55, y: 2.5, face: DIR.YP, ax: 2.5, ay: 2.5 },
    chairB: { x: 1.55, y: 5.5, face: DIR.YP, ax: 2.5, ay: 5.5 },
    sofa0: { x: 3.5, y: 0.66, face: DIR.YP, ax: 3.5, ay: 1.5 },
    sofa1: { x: 4.5, y: 0.66, face: DIR.YP, ax: 4.5, ay: 1.5 },
    sofa2: { x: 5.5, y: 0.66, face: DIR.YP, ax: 5.5, ay: 1.5 },
  };
  const SPOTS = {
    postA: { x: 1.55, y: 1.4, face: DIR.YP },
    postB: { x: 1.55, y: 4.4, face: DIR.YP },
    rinaFront: { x: 10.5, y: 3.5, face: DIR.YN },
    rinaFront2: { x: 9.5, y: 3.5, face: DIR.YN },
    budiFront: { x: 7.5, y: 7.5, face: DIR.YN },
    budiFront2: { x: 8.5, y: 7.5, face: DIR.YN },
    boardFront: { x: 10.5, y: 6.5, face: DIR.YN },
    coffee: { x: 10.5, y: 7.5, face: DIR.XP },
    plant: { x: 3.5, y: 7.5, face: DIR.YP },
    archive: { x: 11.5, y: 1.5, face: DIR.YN },
    bimaFront: { x: 4.5, y: 7.5, face: DIR.YN },
    door: { x: 0.5, y: 7.5, face: DIR.XP },
    inside: { x: 1.5, y: 7.5, face: DIR.XP },
  };
  const mk = (key, name, role, seat, home) => {
    const L = { ...LOOKS[key] };
    if (seat) L.desk = true;
    const s = seat ? SEATS[seat] : null;
    const a = new Actor(api, key, name, role, L, s ? s.x : home.x, s ? s.y : home.y, s ? s.face : home.face);
    if (s) { a.sitting = true; a.seat = s; a.home = { seat: s }; } else a.home = home;
    A[key] = a; return a;
  };
  const api = {
    A, SEATS, SPOTS, wait, findPath, state,
    get actors() { return Object.values(A).concat(state.customers); },
  };
  state.customers = [];
  mk('rina', 'Rina', 'Kasir', 'rina');
  mk('budi', 'Pak Budi', 'Akuntan', 'budi');
  mk('bima', 'Bima', 'Admin', 'bima');
  mk('sari', 'Sari', 'Layanan', 'sari');
  mk('molan', 'Molan', 'Kapster', null, SPOTS.postA);
  mk('allfin', 'Allfin', 'Kapster', null, SPOTS.postB);
  A.rina.act = 'type'; A.budi.act = 'type'; A.bima.act = 'type'; A.sari.act = 'type';

  api.spawnCustomer = () => {
    const look = {
      skin: pick(CUST_SKIN), hair: pick(CUST_HAIR), style: pick(CUST_STYLE),
      shirt: pick(CUST_SHIRT), pants: pick(CUST_PANTS),
    };
    if (Math.random() < 0.1) look.style = 'bald';
    const c = new Actor(api, null, 'Pelanggan', '', look, SPOTS.door.x, SPOTS.door.y, DIR.XP);
    c.alpha = 0; c.customer = true; c.tag = false; c.speed = 2.1;
    state.customers.push(c);
    openDoor();
    return c;
  };
  api.removeCustomer = (c) => { state.customers = state.customers.filter((x) => x !== c); };
  function openDoor() { state.doorUntil = state.t + 1.6; }
  api.openDoor = openDoor;

  api.floater = (actor, text, color = '#22c55e', dz = 2.3) => {
    state.floaters.push({ x: actor.x, y: actor.y, z: dz, text, color, t: 0 });
  };
  api.setBoardTarget = (income, expense, heads) => {
    const b = state.board; b.ti = income; b.te = expense; b.th = heads; b.flash = 1.2;
  };
  api.setBoardNow = (income, expense, heads) => {
    const b = state.board; b.ti = b.income = income; b.te = b.expense = expense; b.th = b.heads = heads;
  };
  api.setFocus = (actor) => { state.focus = actor; };
  api.setZoom = (z) => { state.zoom = z; state.panX = 0; state.panY = 0; };
  api.zoom = () => state.zoom;
  api.onPick = (fn) => { state.onPick = fn; };
  api.dust = (x, y, z, color) => { state.parts.push({ x, y, z, vz: 0, vx: (Math.random() - 0.5) * 0.5, vy: (Math.random() - 0.5) * 0.5, color, t: 0, life: 1.1 }); };

  // ---- ukuran ----
  function resize() {
    const r = canvas.getBoundingClientRect();
    state.dpr = Math.min(2.5, window.devicePixelRatio || 1);
    state.w = Math.max(80, r.width); state.h = Math.max(80, r.height);
    canvas.width = Math.round(state.w * state.dpr); canvas.height = Math.round(state.h * state.dpr);
    const sw = (state.w - 10) / (W + D);
    const sh = (state.h - 10) / ((W + D) / 2 + (WALL_H + 0.4) * ZK);
    state.baseS = Math.max(8, Math.min(sw, sh));
  }
  resize();
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
  if (ro) ro.observe(canvas);

  // ---- furnitur ----
  const items = [];
  const item = (x0, y0, z0, x1, y1, z1, draw) => items.push({ x0, y0, z0, x1, y1, z1, draw });
  const stripeT = () => (state.t * 0.5) % 0.5;

  // kursi barber
  const barberChair = (cx, cy) => {
    item(cx - 0.45, cy - 0.45, 0, cx + 0.45, cy + 0.45, 0.5, () => {
      box(cx - 0.4, cy - 0.4, 0, 0.8, 0.8, 0.08, '#27272a');
      box(cx - 0.09, cy - 0.09, 0.08, 0.18, 0.18, 0.28, '#cbd5e1');
      box(cx - 0.45, cy - 0.45, 0.36, 0.9, 0.9, 0.14, '#b91c1c');
    });
    item(cx - 0.45, cy - 0.5, 0.5, cx + 0.45, cy - 0.34, 1.65, () => {
      box(cx - 0.45, cy - 0.5, 0.5, 0.9, 0.16, 1.1, '#b91c1c');
      box(cx - 0.25, cy - 0.5, 1.5, 0.5, 0.16, 0.2, '#991b1b');
    });
    for (const s of [-1, 1]) {
      const ax = s < 0 ? cx - 0.58 : cx + 0.46;
      item(ax, cy - 0.3, 0.5, ax + 0.12, cy + 0.3, 0.85, () => box(ax, cy - 0.3, 0.5, 0.12, 0.6, 0.12, '#cbd5e1'));
    }
    item(cx - 0.3, cy + 0.5, 0, cx + 0.3, cy + 0.8, 0.3, () => box(cx - 0.3, cy + 0.5, 0.1, 0.6, 0.3, 0.1, '#cbd5e1'));
  };
  barberChair(1.55, 2.5);
  barberChair(1.55, 5.5);

  // konsol + cermin di dinding kiri
  const console_ = (y0, y1) => {
    item(0, y0, 0, 0.62, y1, 0.95, () => {
      box(0, y0, 0, 0.62, y1 - y0, 0.9, '#3b2f26');
      box(-0.02, y0 - 0.02, 0.9, 0.66, y1 - y0 + 0.04, 0.07, '#e2e8f0');
      // botol
      [[0.2, '#38bdf8'], [0.34, '#f59e0b'], [0.48, '#ef4444']].forEach(([off, c], i) => {
        box(0.12 + i * 0.14, y0 + off, 0.97, 0.1, 0.1, 0.28, c);
      });
    });
  };
  console_(1.45, 3.45);
  console_(4.45, 6.45);

  // tiang barber
  item(0.05, 6.55, 0, 0.35, 6.85, 1.7, () => {
    box(0.05, 6.55, 0, 0.3, 0.3, 0.06, '#27272a');
    const off = stripeT();
    for (let k = -1; k < 6; k++) {
      const z0 = 0.06 + k * 0.25 + off;
      const lo = Math.max(0.06, z0), hi = Math.min(1.6, z0 + 0.25);
      if (hi > lo) box(0.08, 6.58, lo, 0.24, 0.24, hi - lo, k % 2 === 0 ? '#ef4444' : (k % 4 === 1 ? '#f8fafc' : '#3b82f6'), false);
    }
    box(0.05, 6.55, 1.6, 0.3, 0.3, 0.1, '#27272a');
  });

  // sofa tunggu
  item(3.0, 0.1, 0, 5.95, 0.98, 0.5, () => box(3.0, 0.1, 0, 2.95, 0.88, 0.5, '#9a3412'));
  item(3.0, 0.1, 0.5, 5.95, 0.36, 1.2, () => box(3.0, 0.1, 0.5, 2.95, 0.26, 0.7, '#7c2d12'));
  item(3.0, 0.1, 0.5, 3.2, 0.98, 0.9, () => box(3.0, 0.1, 0.5, 0.2, 0.88, 0.4, '#7c2d12'));
  item(5.75, 0.1, 0.5, 5.95, 0.98, 0.9, () => box(5.75, 0.1, 0.5, 0.2, 0.88, 0.4, '#7c2d12'));
  item(3.2, 0.36, 0.5, 5.75, 0.98, 0.62, () => { for (let i = 0; i < 3; i++) box(3.22 + i * 0.84, 0.38, 0.5, 0.8, 0.58, 0.12, '#c2410c'); });

  // kursi kerja
  const officeChair = (cx, cy, color) => {
    item(cx - 0.32, cy - 0.32, 0, cx + 0.32, cy + 0.32, 0.5, () => {
      box(cx - 0.3, cy - 0.3, 0, 0.6, 0.6, 0.06, '#18181b');
      box(cx - 0.06, cy - 0.06, 0.06, 0.12, 0.12, 0.34, '#52525b');
      box(cx - 0.34, cy - 0.34, 0.4, 0.68, 0.68, 0.1, color);
    });
    item(cx - 0.34, cy - 0.46, 0.5, cx + 0.34, cy - 0.36, 1.35, () => box(cx - 0.34, cy - 0.46, 0.5, 0.68, 0.1, 0.8, color));
  };
  officeChair(10.5, 1.5, '#0e7490');
  officeChair(6.5, 1.5, '#b45309');
  officeChair(7.5, 5.5, '#4338ca');
  officeChair(4.5, 5.5, '#047857');

  // meja kerja + monitor
  const monitor = (x, y, on, label) => {
    item(x, y, 1.0, x + 0.7, y + 0.34, 1.65, () => {
      box(x + 0.25, y + 0.1, 0.9, 0.2, 0.14, 0.14, '#3f3f46');
      box(x, y, 1.02, 0.7, 0.07, 0.5, '#18181b');
      const [a, b, c, d] = [P(x, y + 0.07, 1.04), P(x + 0.7, y + 0.07, 1.04), P(x + 0.7, y + 0.07, 1.5), P(x, y + 0.07, 1.5)];
      poly([a, b, c, d], on ? '#38bdf8' : '#0f2a3a', false);
    });
  };
  const desk = (x0, y0, x1, y1, topColor, bodyColor) => {
    item(x0, y0, 0, x1, y1, 0.92, () => {
      box(x0 + 0.05, y0 + 0.05, 0, x1 - x0 - 0.1, y1 - y0 - 0.1, 0.84, bodyColor);
      box(x0, y0, 0.84, x1 - x0, y1 - y0, 0.08, topColor);
    });
  };
  // kasir
  desk(9.0, 2.05, 11.95, 2.85, '#e5e7eb', '#1e3a5f');
  item(9.15, 2.2, 0.92, 9.85, 2.7, 1.3, () => {
    box(9.15, 2.2, 0.92, 0.7, 0.5, 0.2, '#374151');
    box(9.25, 2.28, 1.12, 0.5, 0.3, 0.1, '#10b981');
  });
  monitor(10.85, 2.1, () => A.rina.act === 'type');
  // Sari
  desk(6.05, 2.05, 7.95, 2.8, '#f1f5f9', '#7c4a1d');
  monitor(6.4, 2.15, true);
  item(7.2, 2.2, 0.92, 7.7, 2.6, 1.05, () => box(7.2, 2.2, 0.92, 0.5, 0.4, 0.05, '#fde68a'));
  // Budi
  desk(7.05, 6.05, 8.95, 6.8, '#f1f5f9', '#312e81');
  monitor(7.3, 6.12, true);
  item(8.1, 6.2, 0.92, 8.7, 6.65, 1.1, () => { box(8.1, 6.2, 0.92, 0.55, 0.42, 0.06, '#f8fafc'); box(8.2, 6.3, 0.98, 0.4, 0.3, 0.05, '#e2e8f0'); });
  // Bima
  desk(4.05, 6.05, 5.95, 6.8, '#f1f5f9', '#065f46');
  monitor(4.3, 6.12, true);
  item(5.2, 6.2, 0.92, 5.7, 6.6, 1.0, () => box(5.2, 6.2, 0.92, 0.5, 0.4, 0.1, '#6ee7b7'));

  // arsip
  item(11.05, 0.1, 0, 11.95, 0.85, 1.6, () => {
    box(11.05, 0.1, 0, 0.9, 0.75, 1.6, '#64748b');
    for (let i = 0; i < 3; i++) {
      box(11.12, 0.86, 0.08 + i * 0.5, 0.76, 0.02, 0.42, '#94a3b8', false);
      box(11.42, 0.88, 0.25 + i * 0.5, 0.16, 0.02, 0.06, '#1e293b', false);
    }
  });

  // papan laporan
  item(10.0, 4.95, 0, 11.95, 5.2, 2.4, () => {
    box(10.08, 4.98, 0, 0.1, 0.1, 1.2, '#52525b');
    box(11.7, 4.98, 0, 0.1, 0.1, 1.2, '#52525b');
    box(10.0, 4.95, 0.95, 1.95, 0.12, 1.45, '#f1f5f9');
    facePlaneY(10.0, 5.07, 2.4, () => {
      G.fillStyle = '#0f172a'; rrect(0.08, 0.08, 1.79, 1.29, 0.08); G.fill();
      const b = state.board;
      wtext('HARI INI', 0.16, 0.3, 0.2, '#fbbf24');
      wtext('MASUK', 0.16, 0.55, 0.14, '#94a3b8');
      wtext(rpShort(b.income), 1.8, 0.56, 0.2, '#4ade80', 'right');
      wtext('KELUAR', 0.16, 0.8, 0.14, '#94a3b8');
      wtext(rpShort(b.expense), 1.8, 0.81, 0.2, '#f87171', 'right');
      wtext('KEPALA', 0.16, 1.05, 0.14, '#94a3b8');
      wtext(String(Math.round(b.heads)), 1.8, 1.06, 0.2, '#e2e8f0', 'right');
      if (b.flash > 0) { G.globalAlpha = Math.min(1, b.flash) * 0.35; G.fillStyle = '#fbbf24'; rrect(0.08, 0.08, 1.79, 1.29, 0.08); G.fill(); G.globalAlpha = 1; }
    });
  });

  // kopi
  item(11.0, 7.15, 0, 11.95, 8.9, 1.5, () => {
    box(11.0, 7.15, 0, 0.95, 1.75, 0.8, '#78350f');
    box(11.0, 7.15, 0.8, 0.95, 1.75, 0.06, '#d6d3d1');
    box(11.35, 7.35, 0.86, 0.5, 0.45, 0.5, '#27272a');
    box(11.4, 7.4, 1.0, 0.1, 0.1, 0.1, '#ef4444');
    box(11.1, 8.3, 0.86, 0.22, 0.22, 0.2, '#f8fafc');
    box(11.4, 8.35, 0.86, 0.22, 0.22, 0.2, '#f8fafc');
    for (let i = 0; i < 2; i++) {
      const ph = (state.t * 0.6 + i * 0.5) % 1;
      G.globalAlpha = (1 - ph) * 0.6;
      const [sx, sy] = P(11.5, 8.45, 1.1 + ph * 0.5);
      G.fillStyle = '#fff'; G.beginPath(); G.arc(sx + Math.sin(state.t * 3 + i) * 2, sy, cam.S * 0.07, 0, 7); G.fill();
      G.globalAlpha = 1;
    }
  });

  // tanaman
  const plant = (cx, cy, s = 1) => {
    item(cx - 0.35, cy - 0.35, 0, cx + 0.35, cy + 0.35, 1.4 * s, () => {
      box(cx - 0.26, cy - 0.26, 0, 0.52, 0.52, 0.42, '#92400e');
      const sway = Math.sin(state.t * 1.3 + cx) * 0.03;
      box(cx - 0.3 + sway, cy - 0.3, 0.42, 0.6, 0.6, 0.4 * s, '#15803d');
      box(cx - 0.2 - sway, cy - 0.2, 0.82 * s, 0.4, 0.4, 0.4 * s, '#16a34a');
      box(cx - 0.1 + sway, cy - 0.1, 1.15 * s, 0.2, 0.2, 0.25 * s, '#22c55e');
    });
  };
  plant(0.5, 0.5, 1); plant(3.5, 8.5, 1.1);

  const rpShort = (n) => {
    n = Math.round(n);
    if (n >= 1e6) return 'Rp' + (n / 1e6).toFixed(n % 1e6 === 0 ? 0 : 2).replace('.', ',') + 'jt';
    return 'Rp' + n.toLocaleString('id-ID');
  };

  // ---- depth sort ----
  const E = 0.001;
  const behind = (a, b) => {
    if (a.x1 <= b.x0 + E) return true;
    if (b.x1 <= a.x0 + E) return false;
    if (a.y1 <= b.y0 + E) return true;
    if (b.y1 <= a.y0 + E) return false;
    if (a.z1 <= b.z0 + E) return true;
    if (b.z1 <= a.z0 + E) return false;
    return a.x0 + a.x1 + a.y0 + a.y1 < b.x0 + b.x1 + b.y0 + b.y1;
  };
  function sortItems(list) {
    const n = list.length, vis = new Uint8Array(n), out = [];
    const before = Array.from({ length: n }, () => []);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i !== j && behind(list[j], list[i])) before[i].push(j);
    const visit = (i) => {
      if (vis[i]) return; vis[i] = 1;
      for (const j of before[i]) visit(j);
      out.push(list[i]);
    };
    // mulai dari yang paling belakang (jumlah x+y kecil) agar stabil
    const order = list.map((_, i) => i).sort((p, q) => (list[p].x0 + list[p].x1 + list[p].y0 + list[p].y1) - (list[q].x0 + list[q].x1 + list[q].y0 + list[q].y1));
    order.forEach(visit);
    return out;
  }

  // ---- gambar latar ----
  function drawFloorAndWalls() {
    // lempeng lantai
    box(0, 0, -0.38, W, D, 0.38, '#8a7a5c');
    for (let x = 0; x < W; x++) {
      for (let y = 0; y < D; y++) {
        poly([P(x, y, 0), P(x + 1, y, 0), P(x + 1, y + 1, 0), P(x, y + 1, 0)], (x + y) % 2 ? '#dcd3be' : '#ebe4d2', false);
      }
    }
    // karpet tengah
    const rug = (x0, y0, x1, y1, c) => poly([P(x0, y0, 0.01), P(x1, y0, 0.01), P(x1, y1, 0.01), P(x0, y1, 0.01)], c, false);
    rug(3.2, 2.9, 9.6, 4.7, '#7f1d1d'); rug(3.4, 3.1, 9.4, 4.5, '#991b1b'); rug(3.6, 3.3, 9.2, 4.3, '#7f1d1d');
    // dinding
    box(-0.4, -0.4, 0, W + 0.4, 0.4, WALL_H, '#3a4864');
    box(-0.4, -0.4, 0, 0.4, D + 0.4, WALL_H, '#2c374e');
    // bidang dinding dalam (hiasan)
    wallPlane('R', () => {
      G.fillStyle = '#26314a'; G.fillRect(0, WALL_H - 1.05, W, 1.05);          // wainscot bawah
      G.fillStyle = '#e2b24a'; G.fillRect(0, WALL_H - 1.07, W, 0.05);          // list emas
      G.fillStyle = '#18202f'; G.fillRect(0, WALL_H - 0.12, W, 0.12);          // plint
      // papan nama
      G.fillStyle = '#0b1020'; rrect(3.2, 0.5, 4.4, 0.95, 0.1); G.fill();
      G.strokeStyle = '#f59e0b'; G.lineWidth = 0.04; rrect(3.2, 0.5, 4.4, 0.95, 0.1); G.stroke();
      const glow = 0.85 + Math.sin(state.t * 2.2) * 0.08;
      G.globalAlpha = glow;
      wtext('GC BARBER', 5.4, 1.18, 0.62, '#fbbf24', 'center', '900');
      G.globalAlpha = 1;
      wtext('PRIA • POTONG • RAPI', 5.4, 1.38, 0.17, '#e5e7eb', 'center', '700');
      // jam
      const dt = new Date();
      G.save(); G.translate(8.8, 1.2);
      G.fillStyle = '#f8fafc'; G.beginPath(); G.arc(0, 0, 0.42, 0, 7); G.fill();
      G.strokeStyle = '#1f2937'; G.lineWidth = 0.06; G.stroke();
      const hr = ((dt.getHours() % 12) + dt.getMinutes() / 60) / 12 * Math.PI * 2, mn = (dt.getMinutes() + dt.getSeconds() / 60) / 60 * Math.PI * 2;
      G.lineCap = 'round'; G.strokeStyle = '#111'; G.lineWidth = 0.07;
      G.beginPath(); G.moveTo(0, 0); G.lineTo(Math.sin(hr) * 0.22, -Math.cos(hr) * 0.22); G.stroke();
      G.lineWidth = 0.045; G.beginPath(); G.moveTo(0, 0); G.lineTo(Math.sin(mn) * 0.32, -Math.cos(mn) * 0.32); G.stroke();
      G.restore();
      // daftar harga (Sari)
      G.fillStyle = '#fef3c7'; rrect(6.35, 1.0, 1.6, 1.45, 0.05); G.fill();
      G.fillStyle = '#b45309'; G.fillRect(6.35, 1.0, 1.6, 0.26);
      wtext('HARGA', 7.15, 1.2, 0.2, '#fff', 'center');
      for (let i = 0; i < 4; i++) { G.fillStyle = '#92400e'; G.fillRect(6.5, 1.45 + i * 0.22, 0.85 - (i % 2) * 0.2, 0.06); G.fillRect(7.5, 1.45 + i * 0.22, 0.32, 0.06); }
      // rak produk
      G.fillStyle = '#4b3621'; G.fillRect(0.7, 1.9, 2.0, 0.06);
      [['#38bdf8', 0.9], ['#f59e0b', 1.2], ['#ef4444', 1.5], ['#a3e635', 1.8], ['#c084fc', 2.1]].forEach(([c, u]) => {
        G.fillStyle = c; rrect(u, 1.56, 0.2, 0.34, 0.04); G.fill();
      });
      // poster
      G.fillStyle = '#fafaf9'; G.fillRect(9.5, 0.95, 0.9, 1.2);
      G.fillStyle = '#dc2626'; G.fillRect(9.55, 1.0, 0.8, 0.5);
      wtext('NEW', 9.95, 1.35, 0.3, '#fff', 'center', '900');
      wtext('STYLE', 9.95, 1.85, 0.2, '#111', 'center', '900');
    });
    wallPlane('L', () => {
      G.fillStyle = '#212b40'; G.fillRect(0, WALL_H - 1.05, D, 1.05);
      G.fillStyle = '#e2b24a'; G.fillRect(0, WALL_H - 1.07, D, 0.05);
      G.fillStyle = '#18202f'; G.fillRect(0, WALL_H - 0.12, D, 0.12);
      // cermin (u = D - y)
      [[1.5, 3.4], [4.5, 6.4]].forEach(([y0, y1]) => {
        const u0 = D - y1, w = y1 - y0;
        G.fillStyle = '#e5e7eb'; rrect(u0 - 0.08, 0.72, w + 0.16, 1.62, 0.06); G.fill();
        const g = G.createLinearGradient(u0, 0.8, u0 + w, 2.3);
        g.addColorStop(0, '#bae6fd'); g.addColorStop(0.5, '#e0f2fe'); g.addColorStop(1, '#7dd3fc');
        G.fillStyle = g; rrect(u0, 0.8, w, 1.46, 0.04); G.fill();
        G.fillStyle = 'rgba(255,255,255,.55)';
        G.beginPath(); G.moveTo(u0 + 0.15, 0.8); G.lineTo(u0 + 0.5, 0.8); G.lineTo(u0 + 0.1, 2.26); G.lineTo(u0, 2.26); G.lineTo(u0, 1.3); G.closePath(); G.fill();
      });
      // pintu (y 7.0..8.3 => u 0.7..2.0)
      const open = state.doorOpen;
      G.fillStyle = '#0b0f1a'; G.fillRect(0.62, 0.55, 1.46, 2.98 - 0.2);
      G.fillStyle = '#e5e7eb'; G.fillRect(0.62, 0.45, 1.46, 0.12);
      const pw = 1.3 * (1 - open * 0.85);
      G.fillStyle = '#7c2d12'; G.fillRect(0.7 + (1.3 - pw), 0.6, pw, 2.7);
      G.fillStyle = '#bae6fd'; G.fillRect(0.82 + (1.3 - pw), 0.8, Math.max(0, pw - 0.24), 1.1);
      G.fillStyle = '#fbbf24'; G.beginPath(); G.arc(0.78 + (1.3 - pw) + 0.05, 2.0, 0.06, 0, 7); G.fill();
      // neon OPEN
      const fl = Math.sin(state.t * 3) > -0.9 ? 1 : 0.35;
      G.fillStyle = '#0b0f1a'; rrect(2.4, 1.3, 0.95, 0.5, 0.06); G.fill();
      G.globalAlpha = fl; wtext('OPEN', 2.88, 1.68, 0.32, '#f43f5e', 'center', '900'); G.globalAlpha = 1;
    });
  }

  // ---- bubble & label (koordinat layar) ----
  function drawBubble(sx, sy, text, color) {
    G.save();
    const fs = 11;
    G.font = `700 ${fs}px system-ui, -apple-system, sans-serif`;
    const maxW = Math.min(170, state.w * 0.55);
    const words = String(text).split(/\s+/); const lines = []; let cur = '';
    for (const w of words) {
      const t = cur ? cur + ' ' + w : w;
      if (G.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
    }
    if (cur) lines.push(cur);
    const lh = fs + 3, bw = Math.max(...lines.map((l) => G.measureText(l).width)) + 14, bh = lines.length * lh + 8;
    let bx = sx - bw / 2; bx = Math.max(4, Math.min(state.w - bw - 4, bx));
    const by = Math.max(4, sy - bh - 8);
    G.fillStyle = 'rgba(255,255,255,0.97)'; G.strokeStyle = color || '#f59e0b'; G.lineWidth = 1.6;
    rrect(bx, by, bw, bh, 8); G.fill(); G.stroke();
    G.beginPath(); G.moveTo(sx - 4, by + bh); G.lineTo(sx, by + bh + 6); G.lineTo(sx + 4, by + bh); G.closePath(); G.fillStyle = 'rgba(255,255,255,0.97)'; G.fill();
    G.fillStyle = '#111827'; G.textAlign = 'center'; G.textBaseline = 'middle';
    lines.forEach((l, i) => G.fillText(l, bx + bw / 2, by + 4 + lh / 2 + i * lh));
    G.restore();
  }
  function drawTag(a) {
    const [sx, sy] = P(a.x, a.y, a.sitting ? 1.95 : 2.2);
    G.save();
    G.font = '800 9px system-ui, sans-serif';
    const t1 = a.name, t2 = a.role;
    const w = Math.max(G.measureText(t1).width, G.measureText(t2).width * 0.9) + 10;
    G.fillStyle = 'rgba(10,12,18,0.78)'; rrect(sx - w / 2, sy - 22, w, 21, 6); G.fill();
    G.textAlign = 'center'; G.textBaseline = 'middle';
    G.fillStyle = '#fff'; G.fillText(t1, sx, sy - 15);
    G.font = '700 7.5px system-ui, sans-serif'; G.fillStyle = a.look.shirt === '#f8fafc' ? '#fbbf24' : a.look.shirt; G.fillText(t2, sx, sy - 6);
    G.restore();
    return sy - 22;
  }

  // ---- update ----
  function update(dt) {
    state.t += dt;
    for (let i = state.timers.length - 1; i >= 0; i--) {
      const tm = state.timers[i]; tm.left -= dt;
      if (tm.left <= 0) { state.timers.splice(i, 1); tm.res(); }
    }
    state.doorOpen += ((state.t < state.doorUntil ? 1 : 0) - state.doorOpen) * Math.min(1, dt * 6);
    const b = state.board;
    b.income += (b.ti - b.income) * Math.min(1, dt * 3);
    b.expense += (b.te - b.expense) * Math.min(1, dt * 3);
    b.heads += (b.th - b.heads) * Math.min(1, dt * 4);
    if (Math.abs(b.ti - b.income) < 0.5) b.income = b.ti;
    if (Math.abs(b.te - b.expense) < 0.5) b.expense = b.te;
    if (Math.abs(b.th - b.heads) < 0.05) b.heads = b.th;
    if (b.flash > 0) b.flash -= dt;
    const all = api.actors;
    for (const a of all) {
      a.update(dt);
      if (a.customer) {
        const nearDoor = Math.hypot(a.x - SPOTS.door.x, a.y - SPOTS.door.y) < 0.9;
        const target = a.leaving ? (nearDoor ? 0 : 1) : 1;
        a.alpha += (target - a.alpha) * Math.min(1, dt * 5);
      }
      // rambut jatuh saat dipotong
      if (a.cape && a.cutting && Math.random() < dt * 14) api.dust(a.x + (Math.random() - 0.5) * 0.4, a.y + (Math.random() - 0.5) * 0.4, 1.7, a.look.hair);
    }
    for (let i = state.parts.length - 1; i >= 0; i--) {
      const p = state.parts[i]; p.t += dt; p.vz -= 3.2 * dt; p.z += p.vz * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.z < 0.02) { p.z = 0.02; p.vz = 0; p.vx = p.vy = 0; }
      if (p.t > p.life + 0.8) state.parts.splice(i, 1);
    }
    for (let i = state.floaters.length - 1; i >= 0; i--) {
      const f = state.floaters[i]; f.t += dt; if (f.t > 2.6) state.floaters.splice(i, 1);
    }
    // kamera
    const targetZoom = state.zoom;
    cam.S += (state.baseS * targetZoom - cam.S) * Math.min(1, dt * 6);
  }

  // ---- render ----
  const camC = { x: W / 2, y: D / 2, z: (WALL_H - 0.4) / 2 };
  function render() {
    G = ctx;
    ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
    ctx.clearRect(0, 0, state.w, state.h);
    // titik pusat kamera
    let tx = W / 2, ty = D / 2, tz = (WALL_H - 0.4) / 2;
    if (state.zoom > 1.05 && state.focus) { tx = state.focus.x; ty = state.focus.y; tz = 0.9; }
    camC.x += (tx - camC.x) * 0.08; camC.y += (ty - camC.y) * 0.08; camC.z += (tz - camC.z) * 0.08;
    cam.ox = state.w / 2 - (camC.x - camC.y) * cam.S + state.panX;
    cam.oy = state.h / 2 - ((camC.x + camC.y) * cam.S) / 2 + camC.z * cam.S * ZK + state.panY;

    drawFloorAndWalls();
    // bayangan
    for (const a of api.actors) {
      const [sx, sy] = P(a.x, a.y, 0);
      ctx.globalAlpha = 0.22 * a.alpha; ctx.fillStyle = '#000';
      ctx.beginPath(); ctx.ellipse(sx, sy, cam.S * 0.42, cam.S * 0.2, 0, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
    }
    // daftar gambar terurut
    const list = items.slice();
    for (const a of api.actors) {
      if (a.alpha < 0.02) continue;
      const r = 0.28;
      list.push({
        x0: a.x - r, x1: a.x + r, y0: a.y - r, y1: a.y + r, z0: a.sitting ? 0.5 : 0, z1: 2.1, actor: a,
        draw: () => {
          ctx.globalAlpha = a.alpha;
          for (const p of buildParts(a, state.t)) box(p.x, p.y, p.z, p.dx, p.dy, p.dz, p.color, !p.noEdge);
          ctx.globalAlpha = 1;
        },
      });
    }
    for (const it of sortItems(list)) it.draw();

    // partikel rambut
    for (const p of state.parts) {
      const [sx, sy] = P(p.x, p.y, p.z);
      ctx.globalAlpha = Math.max(0, 1 - Math.max(0, p.t - p.life) / 0.8);
      ctx.fillStyle = p.color; ctx.fillRect(sx - 1.4, sy - 1.4, 2.8, 2.8);
      ctx.globalAlpha = 1;
    }
    // label & bubble
    const all = api.actors.filter((a) => a.alpha > 0.3);
    all.sort((p, q) => p.x + p.y - (q.x + q.y));
    for (const a of all) {
      let topY = P(a.x, a.y, a.sitting ? 1.95 : 2.2)[1];
      if (a.tag) topY = drawTag(a);
      if (a.bubble) {
        const [sx] = P(a.x, a.y, 2);
        drawBubble(sx, topY - 1, a.bubble.text, a.look.shirt === '#f8fafc' ? '#f59e0b' : a.look.shirt);
      }
    }
    // melayang (uang)
    for (const f of state.floaters) {
      const [sx, sy] = P(f.x, f.y, f.z + f.t * 0.45);
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, 2.4 - f.t));
      ctx.font = '900 13px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.75)';
      ctx.strokeText(f.text, sx, sy - 24); ctx.fillStyle = f.color; ctx.fillText(f.text, sx, sy - 24);
      ctx.restore();
    }
  }

  // ---- loop ----
  function frame(ts) {
    if (state.dead) return;
    const dt = Math.min(0.05, state.last ? (ts - state.last) / 1000 : 0.016);
    state.last = ts;
    update(dt);
    render();
    state.raf = requestAnimationFrame(frame);
  }
  state.raf = requestAnimationFrame(frame);

  // ---- input ----
  function hit(px, py) {
    const c = api.actors.filter((a) => a.key && a.alpha > 0.3).sort((p, q) => q.x + q.y - (p.x + p.y));
    for (const a of c) {
      const [sx, sy0] = P(a.x, a.y, 0), sy1 = P(a.x, a.y, 2.1)[1];
      if (Math.abs(px - sx) < cam.S * 0.6 && py > sy1 - 26 && py < sy0 + cam.S * 0.3) return a;
    }
    return null;
  }
  const rect = () => canvas.getBoundingClientRect();
  const down = (e) => { const r = rect(); state.drag = { x: e.clientX, y: e.clientY, px: e.clientX - r.left, py: e.clientY - r.top, moved: false, pan0: [state.panX, state.panY] }; try { canvas.setPointerCapture(e.pointerId); } catch (_) {} };
  const move = (e) => {
    const d = state.drag; if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (Math.hypot(dx, dy) > 6) d.moved = true;
    if (d.moved && state.zoom > 1.05) { state.panX = d.pan0[0] + dx; state.panY = d.pan0[1] + dy; }
  };
  const up = () => {
    const d = state.drag; state.drag = null;
    if (!d || d.moved) return;
    const a = hit(d.px, d.py);
    if (a && state.onPick) state.onPick(a);
  };
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', () => { state.drag = null; });

  api.destroy = () => {
    state.dead = true; cancelAnimationFrame(state.raf);
    if (ro) ro.disconnect();
    canvas.removeEventListener('pointerdown', down);
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', up);
  };
  return api;
}
