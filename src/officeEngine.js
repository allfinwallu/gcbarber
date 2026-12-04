// Mesin 3D isometrik "Kantor GC Barber" v4 — murni canvas 2D, tanpa library tambahan.
// Perbaikan v4:
// - Depth-sort 3D akurat berbasis irisan proyeksi layar 2D (nol tembok tembus kasur / lemari / kulkas).
// - Sekat dinding panjang dipecah per segmen agar tidak pernah membentuk siklus urutan gambar.
// - Bayangan dasar (contact shadow) di bawah seluruh furnitur agar semua aset menapak mantap (tidak melayang).
// - Perbaikan tinggi Z pijakan kursi barber, tanaman, rak mushola, jadwal sholat, dan posisi kulkas.

export const W = 22;          // lebar bangunan (sumbu x)
export const D = 15;          // panjang bangunan (sumbu y)
export const WALL_H = 3.95;   // tinggi dinding luar
const ZK = 1.06;              // skala vertikal
export const DIR = { XP: 0, YP: 1, XN: 2, YN: 3 };
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

// ---------- warna & pencahayaan ----------
const clamp8 = (v) => Math.max(0, Math.min(255, Math.round(v)));
const toneCache = new Map();
function tones(hex) {
  let t = toneCache.get(hex);
  if (t) return t;
  const n = parseInt(hex.slice(1), 16);
  const r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const f = (k) => `rgb(${clamp8(r * k)},${clamp8(g * k)},${clamp8(b * k)})`;
  t = { top: f(1.15), left: f(0.89), right: f(0.67), rim: f(1.30) };
  toneCache.set(hex, t);
  return t;
}

// ---------- kamera & proyeksi ----------
let G = null;
const cam = { S: 15, ox: 0, oy: 0 };
const P = (x, y, z) => [cam.ox + (x - y) * cam.S, cam.oy + ((x + y) * cam.S) / 2 - z * cam.S * ZK];

function poly(pts, fill, edge = true, edgeAlpha = 0.24) {
  G.beginPath();
  G.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) G.lineTo(pts[i][0], pts[i][1]);
  G.closePath();
  G.fillStyle = fill;
  G.fill();
  if (edge) {
    G.lineWidth = Math.max(0.55, cam.S * 0.03);
    G.strokeStyle = `rgba(0,0,0,${edgeAlpha})`;
    G.lineJoin = 'round';
    G.stroke();
  }
}

// Bayangan sentuh (contact shadow) di lantai agar furnitur terlihat menapak & tidak melayang
function floorShadow(x, y, dx, dy, alpha = 0.22, pad = 0.06) {
  poly(
    [
      P(x - pad, y - pad, 0.008),
      P(x + dx + pad, y - pad, 0.008),
      P(x + dx + pad, y + dy + pad, 0.008),
      P(x - pad, y + dy + pad, 0.008),
    ],
    `rgba(0,0,0,${alpha})`,
    false
  );
}

function box(x, y, z, dx, dy, dz, color, edge = true) {
  const t = tones(color);
  const a = P(x, y, z + dz), b = P(x + dx, y, z + dz), c = P(x + dx, y + dy, z + dz), d = P(x, y + dy, z + dz);
  poly([a, b, c, d], t.top, edge);
  poly([P(x, y + dy, z), P(x + dx, y + dy, z), c, d], t.left, edge);
  poly([P(x + dx, y, z), P(x + dx, y + dy, z), c, b], t.right, edge);
  if (edge && dz >= 0.14) {
    G.beginPath();
    G.moveTo(d[0], d[1]); G.lineTo(c[0], c[1]); G.lineTo(b[0], b[1]);
    G.strokeStyle = t.rim;
    G.lineWidth = Math.max(0.45, cam.S * 0.022);
    G.stroke();
  }
}

// Sekat dinding interior rendah dengan list atas
function partitionWall(x, y, dx, dy, h = 1.5, color = '#475569', cap = '#cbd5e1') {
  floorShadow(x, y, dx, dy, 0.2, 0.04);
  box(x, y, 0, dx, dy, h, color, true);
  box(x - 0.015, y - 0.015, h, dx + 0.03, dy + 0.03, 0.08, cap, true);
}

// Sekat kaca modern (pemisah ruang potong rambut & ruang kantor/akuntan)
function glassPartition(x, y, dx, dy, h = 2.05) {
  floorShadow(x, y, dx, dy, 0.18, 0.04);
  box(x, y, 0, dx, dy, 0.72, '#1e293b', true);
  box(x - 0.015, y - 0.015, 0.72, dx + 0.03, dy + 0.03, 0.06, '#f59e0b', true);
  G.save();
  G.globalAlpha = 0.34;
  box(x + 0.04, y + 0.04, 0.78, Math.max(0.06, dx - 0.08), Math.max(0.06, dy - 0.08), h - 0.86, '#38bdf8', false);
  G.restore();
  box(x, y, h - 0.08, dx, dy, 0.08, '#0f172a', true);
  box(x, y, 0.78, dx, 0.1, h - 0.86, '#0f172a', true);
  box(x, y + dy - 0.1, 0.78, dx, 0.1, h - 0.86, '#0f172a', true);
}

function wallPlane(side, fn) {
  G.save();
  const [e, f] = side === 'L' ? P(0, D, WALL_H) : P(0, 0, WALL_H);
  G.transform(cam.S, side === 'L' ? -cam.S / 2 : cam.S / 2, 0, cam.S * ZK, e, f);
  fn();
  G.restore();
}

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
  rina:   { skin: '#e6b48f', hair: '#2a1710', style: 'long', shirt: '#38bdf8', pants: '#334155', headset: true, gender: 'F' },
  budi:   { skin: '#c68e63', hair: '#9ca3af', style: 'short', shirt: '#6366f1', pants: '#1f2937', glasses: true, tie: '#dc2626', gender: 'M' },
  bima:   { skin: '#d9a074', hair: '#111111', style: 'short', shirt: '#34d399', pants: '#1f2937', phones: true, gender: 'M' },
  sari:   { skin: '#ecc4a0', hair: '#4a2a1a', style: 'bun', shirt: '#f59e0b', pants: '#374151', gender: 'F' },
  molan:  { skin: '#c68e63', hair: '#15110f', style: 'short', shirt: '#f8fafc', pants: '#1e293b', apron: '#3f3f46', beard: true, gender: 'M' },
  allfin: { skin: '#e0ac82', hair: '#1c1410', style: 'pomp', shirt: '#f8fafc', pants: '#1e293b', apron: '#7f1d1d', stache: true, gender: 'M' },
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
    this.act = 'idle';       // idle | walk | type | cut | hold | pray | sleep | game | eat
    this.holdItem = 'paper'; // paper | voucher | money
    this.sitting = false;
    this.cape = null;
    this.alpha = 1;
    this.phase = Math.random() * 6;
    this.path = []; this.walkRes = null; this.tween = null;
    this.bubble = null;
    this.seat = null; this.home = null;
    this.tag = true;
    this.q = []; this.held = false;
    this.speed = 2.7;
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
      // Jika masih ada jalan yang belum selesai, selesaikan dulu promise lamanya agar adegan lama tidak menggantung selamanya.
      if (this.walkRes) { const prev = this.walkRes; this.walkRes = null; prev(); }
      this.sitting = false;
      this.act = 'walk';
      const path = this.o.findPath(this.x, this.y, tx, ty);
      if (!path.length) { this.act = 'idle'; res(); return; }
      this.path = path; this.walkRes = res;
    });
  }
  slide(tx, ty, dur = 0.42) {
    return new Promise((res) => {
      if (this.tween) { const prev = this.tween.res; this.tween = null; prev(); }
      this.tween = { fx: this.x, fy: this.y, tx, ty, t: 0, dur, res };
    });
  }
  async sit(seat) {
    await this.walk(seat.ax, seat.ay);
    this.lookAt(seat.x, seat.y);
    await this.slide(seat.x, seat.y, 0.38);
    this.face = seat.face; this.sitting = true; this.act = 'idle'; this.seat = seat;
  }
  async unsit() {
    if (!this.sitting || !this.seat) return;
    const s = this.seat;
    this.sitting = false; this.act = 'idle';
    await this.slide(s.ax, s.ay, 0.38);
    this.seat = null;
  }
  isAtHome() {
    if (!this.home) return false;
    if (this.home.seat) return this.sitting && this.seat === this.home.seat;
    return !this.sitting && Math.hypot(this.x - this.home.x, this.y - this.home.y) < 0.45;
  }
  cancelMove() {
    if (this.path.length) {
      this.path = [];
      this.act = 'idle';
      const r = this.walkRes; this.walkRes = null;
      if (r) r();
    }
  }
  async goHome() {
    if (!this.home) return;
    if (this.isAtHome()) {
      this.face = this.home.seat ? this.home.seat.face : this.home.face;
      this.act = 'idle';
      return;
    }
    if (this.sitting && this.seat !== this.home.seat) await this.unsit();
    if (this.home.seat) await this.sit(this.home.seat);
    else { await this.walk(this.home.x, this.home.y); this.face = this.home.face; }
    this.act = 'idle';
  }
  update(dt) {
    this.phase += dt * (this.act === 'walk' ? 9.5 : 2.2);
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

  // --- POSE TIDUR (menapak pas di atas kasur z=0.52) ---
  if (a.act === 'sleep') {
    const zBed = 0.52;
    const breath = Math.sin(t * 2 + a.phase) * 0.015;
    add(0, 0.25, zBed, 0.56, 0.92, 0.24 + breath, L.gender === 'F' ? '#f472b6' : '#38bdf8');
    add(0, -0.25, zBed, 0.52, 0.4, 0.22, L.shirt);
    add(0, -0.60, zBed + 0.04, 0.48, 0.4, 0.34, L.skin);
    add(0, -0.70, zBed + 0.09, 0.52, 0.25, 0.3, L.hair);
    out.sort((p, q) => p.k - q.k);
    return out;
  }

  // --- POSE SHOLAT ---
  if (a.act === 'pray') {
    const cyc = (t * 0.55 + a.phase) % 3;
    const isFemale = L.gender === 'F';
    const topCloth = isFemale ? '#f8fafc' : L.shirt;
    const botCloth = isFemale ? '#f1f5f9' : '#0f172a';
    if (cyc < 1.2) {
      for (const s of [-1, 1]) add(s * 0.13, 0, 0, 0.19, 0.2, 0.6, botCloth);
      add(0, 0, 0.6, 0.56, 0.34, 0.6, topCloth);
      for (const s of [-1, 1]) {
        add(s * 0.34, 0.08, 0.85, 0.13, 0.28, 0.24, topCloth);
        add(s * 0.12, 0.2, 0.86, 0.14, 0.12, 0.12, L.skin);
      }
      add(0, 0, 1.2, 0.52, 0.48, 0.5, L.skin);
      if (isFemale) add(0, -0.04, 0.72, 0.62, 0.58, 1.02, '#f8fafc');
      else add(0, 0, 1.62, 0.56, 0.52, 0.15, '#18181b');
    } else if (cyc < 2.1) {
      for (const s of [-1, 1]) add(s * 0.13, -0.15, 0, 0.19, 0.2, 0.6, botCloth);
      add(0, 0.15, 0.55, 0.56, 0.58, 0.28, topCloth);
      add(0, 0.55, 0.48, 0.5, 0.45, 0.42, isFemale ? '#f8fafc' : L.skin);
    } else {
      add(0, -0.25, 0.02, 0.54, 0.45, 0.32, botCloth);
      add(0, 0.1, 0.06, 0.56, 0.52, 0.28, topCloth);
      add(0, 0.46, 0.02, 0.48, 0.42, 0.32, isFemale ? '#f8fafc' : L.skin);
    }
    out.sort((p, q) => p.k - q.k);
    return out;
  }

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
    } else if (a.act === 'game') {
      const wig = Math.sin(t * 14 + s) * 0.025;
      add(u, 0.05, bz + 0.18, 0.14, 0.16, 0.36, sleeve);
      add(u * 0.65, 0.32 + wig, bz + 0.15, 0.13, 0.34, 0.13, sleeve);
      add(u * 0.5, 0.48 + wig, bz + 0.15, 0.12, 0.12, 0.12, skin);
      if (s > 0) add(0, 0.52 + wig, bz + 0.14, 0.3, 0.12, 0.08, '#09090b', true);
    } else if (a.act === 'eat') {
      const lift = s > 0 ? Math.abs(Math.sin(t * 4)) * 0.24 : 0;
      add(u, 0.05, bz + 0.18, 0.14, 0.16, 0.36, sleeve);
      add(u * 0.7, 0.32, bz + 0.16 + lift, 0.13, 0.34, 0.13, sleeve);
      add(u * 0.6, 0.46, bz + 0.18 + lift, 0.12, 0.12, 0.12, skin);
      if (s > 0) add(u * 0.55, 0.5, bz + 0.26 + lift, 0.14, 0.14, 0.16, '#fef3c7', true);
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
      if (a.holdItem === 'voucher') {
        add(u, 0.2, bz + 1.0 + wob, 0.34, 0.05, 0.26, '#38bdf8');
        add(u, 0.23, bz + 1.09 + wob, 0.26, 0.02, 0.08, '#fbbf24', true);
      } else if (a.holdItem === 'money') {
        add(u, 0.2, bz + 1.0 + wob, 0.32, 0.08, 0.22, '#22c55e');
        add(u, 0.22, bz + 1.06 + wob, 0.1, 0.09, 0.1, '#fbbf24', true);
      } else {
        add(u, 0.2, bz + 1.0 + wob, 0.3, 0.04, 0.38, '#f8fafc');
        add(u, 0.225, bz + 1.12 + wob, 0.2, 0.01, 0.03, '#94a3b8', true);
        add(u, 0.225, bz + 1.22 + wob, 0.2, 0.01, 0.03, '#94a3b8', true);
      }
    } else {
      const v = -s * sw * 0.16;
      add(u, v, bz + 0.08, 0.14, 0.16, 0.46, sleeve);
      add(u, v, bz - 0.04, 0.13, 0.15, 0.13, skin);
    }
  };
  arm(-1); arm(1);

  if (a.cape) {
    add(0, 0.02, bz - 0.28, 0.92, 0.66, 0.98, a.cape);
    add(0, 0.02, bz + 0.64, 0.5, 0.4, 0.06, '#f8fafc');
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
export function createOffice(canvas) {
  const ctx = canvas.getContext('2d');
  const state = {
    w: 300, h: 300, dpr: 1, baseS: 14, zoom: 1, panX: 0, panY: 0,
    t: 0, last: 0, raf: 0, dead: false, timers: [], floaters: [], parts: [],
    focus: null, doorOpen: 0, doorUntil: 0,
    board: {
      income: 0, expense: 0, heads: 0, ti: 0, te: 0, th: 0, flash: 0,
      savTotal: 0, savTarget: 10000000, savRem: 10000000, savPct: 0,
    },
    drag: null, onPick: null,
  };

  // ---- grid jalan (22x15) ----
  const blocked = new Uint8Array(W * D);
  const blockTiles = (list) => list.forEach(([x, y]) => { if (x >= 0 && y >= 0 && x < W && y < D) blocked[y * W + x] = 1; });
  const blockRect = (x0, y0, x1, y1) => {
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) blockTiles([[x, y]]);
  };

  // 1. Sekat Kaca Barber <-> Kantor/Akuntan di x=5 (pintu terbuka di y=3,4)
  blockRect(5, 0, 5, 2);
  blockRect(5, 5, 5, 7);
  // 2. Sekat Kantor <-> Kamar Cewe di x=14 (y=0..7)
  blockRect(14, 0, 14, 7);
  // 3. Sekat Kamar Cewe <-> Kamar Cowo di x=18 (y=0..7)
  blockRect(18, 0, 18, 7);
  // 4. Sekat Horizontal Pemisah Depan & Belakang di y=8
  //    Pintu terbuka di: x=3,4 (Barber->Pantry), x=10,11 (Kantor->Lounge), x=16 (Kamar Cewe), x=20 (Kamar Cowo)
  blockRect(0, 8, 2, 8);
  blockRect(5, 8, 9, 8);
  blockRect(12, 8, 15, 8);
  blockRect(17, 8, 19, 8);
  blockTiles([[21, 8]]);
  // 5. Sekat Mushola di x=14 (pintu terbuka lebar di y=9,10)
  blockRect(14, 11, 14, 14);
  // Pembatas shaf cowo-cewe di dalam Mushola (x=17, y=11..13; celah jalan di y=9,10 & y=14)
  blockRect(17, 11, 17, 13);

  // Furnitur blokir
  blockTiles([
    // Ruang Barber
    [0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [0, 6], [1, 2], [1, 5],
    [2, 0], [3, 0], [4, 0], [4, 7],
    // Ruang Kantor & Akuntan
    [6, 2], [7, 2], // meja Sari
    [9, 2], [10, 2], [11, 2], [13, 0], [13, 2], // meja Rina, lemari arsip, printer
    [6, 6], [7, 6], // meja Bima
    [8, 6], [9, 6], // meja Pak Budi
    [11, 4], [12, 4], [13, 4], [11, 5], [12, 5], [13, 5], // Papan Laporan & Tabel Nabung
    [13, 7], // tanaman sudut kantor
    // Kamar Cewe (kasur Rina & Sari, nakas (16,0), meja rias & lemari baju — koridor x=16, y=1..8 aman)
    [15, 0], [15, 1], [16, 0], [17, 0], [17, 1],
    [15, 4], [15, 5], [17, 4], [17, 5], [15, 7],
    // Kamar Cowo (4 kasur, nakas (20,0), lemari loker & rak sepatu — koridor x=20, y=1..8 aman)
    [19, 0], [19, 1], [20, 0], [21, 0], [21, 1],
    [19, 4], [19, 5], [21, 4], [21, 5],
    [19, 6], [19, 7], [21, 6], [21, 7],
    // Pantry: Kulkas (y=9.2..10.2), Dispenser (y=10.35..11.05), Coffee Bar, Meja Makan
    [0, 9], [0, 10], [0, 11], [0, 12], [0, 13], [0, 14],
    [2, 11], [3, 11], [4, 11], [5, 11],
    [2, 12], [3, 12], [4, 12], [5, 12],
    [6, 9],
    // Gaming Lounge: Sofa, Meja Cemilan, Beanbag, TV PS5, Speaker Tower, Rak Piala
    [8, 11], [9, 11], [10, 11], [11, 11],
    [7, 12], [12, 12], [13, 12],
    [9, 13], [10, 13], [11, 13], [13, 13],
    [7, 14], [8, 14], [9, 14], [10, 14], [11, 14], [12, 14], [13, 14],
    // Mushola: Mihrab, Jadwal Sholat, Rak Al-Qur'an & Mukena, Tanaman
    [21, 9], [21, 10], [21, 11], [21, 12], [21, 13], [21, 14],
    [15, 14], [16, 14],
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

  const wait = (sec) => new Promise((res) => state.timers.push({ left: sec, res }));
  const waitCancellable = (sec) => {
    let tm = null;
    const promise = new Promise((res) => { tm = { left: sec, res }; state.timers.push(tm); });
    const cancel = () => {
      if (!tm) return;
      const idx = state.timers.indexOf(tm);
      if (idx !== -1) state.timers.splice(idx, 1);
      const r = tm.res; tm = null;
      r(true);
    };
    return { promise, cancel };
  };

  // ---- aktor & titik posisi ----
  const A = {};
  const SEATS = {
    // Ruang Kantor & Akuntan
    rina:  { x: 10.5, y: 1.5, face: DIR.YP, ax: 9.5, ay: 1.5 },
    sari:  { x: 6.5, y: 1.5, face: DIR.YP, ax: 7.5, ay: 1.5 },
    bima:  { x: 6.8, y: 5.5, face: DIR.YP, ax: 6.5, ay: 4.5 },
    budi:  { x: 9.2, y: 5.5, face: DIR.YP, ax: 8.5, ay: 4.5 },
    // Ruang Barber
    chairA: { x: 1.55, y: 2.5, face: DIR.YP, ax: 2.5, ay: 2.5 },
    chairB: { x: 1.55, y: 5.5, face: DIR.YP, ax: 2.5, ay: 5.5 },
    sofa0: { x: 3.0, y: 0.66, face: DIR.YP, ax: 3.0, ay: 1.5 },
    sofa1: { x: 4.2, y: 0.66, face: DIR.YP, ax: 4.2, ay: 1.5 },
    // Area Makan (4 kursi) & Main Game (2 sofa + 2 beanbag)
    eat0: { x: 3.0, y: 10.65, face: DIR.YP, ax: 3.0, ay: 10.1 },
    eat1: { x: 4.6, y: 10.65, face: DIR.YP, ax: 4.6, ay: 10.1 },
    eat2: { x: 3.0, y: 13.35, face: DIR.YN, ax: 3.0, ay: 13.8 },
    eat3: { x: 4.6, y: 13.35, face: DIR.YN, ax: 4.6, ay: 13.8 },
    game0: { x: 9.2, y: 11.45, face: DIR.YP, ax: 9.2, ay: 10.3 },
    game1: { x: 10.9, y: 11.45, face: DIR.YP, ax: 10.9, ay: 10.3 },
    bean0: { x: 7.6, y: 12.45, face: DIR.YP, ax: 7.5, ay: 11.5 },
    bean1: { x: 12.75, y: 12.45, face: DIR.YP, ax: 12.5, ay: 11.5 },
  };
  const SPOTS = {
    postA: { x: 1.55, y: 1.4, face: DIR.YP },
    postB: { x: 1.55, y: 4.4, face: DIR.YP },
    rinaFront: { x: 10.5, y: 3.5, face: DIR.YN },
    rinaFront2: { x: 9.4, y: 3.5, face: DIR.YN },
    budiFront: { x: 9.2, y: 7.3, face: DIR.YN },
    boardFront: { x: 12.1, y: 6.6, face: DIR.YN },
    coffee: { x: 1.45, y: 12.5, face: DIR.XN },
    plant: { x: 3.6, y: 7.2, face: DIR.YP },
    archive: { x: 12.4, y: 1.4, face: DIR.XP },
    door: { x: 0.5, y: 7.3, face: DIR.XP },
    inside: { x: 1.8, y: 7.3, face: DIR.XP },
    // Kamar Tidur Terpisah: Cewe (Rina & Sari) vs Cowo (Kapster & Staf)
    bedRina:   { x: 15.4, y: 1.25, face: DIR.YP },
    bedSari:   { x: 17.5, y: 1.25, face: DIR.YP },
    bedMolan:  { x: 19.4, y: 1.25, face: DIR.YP },
    bedAllfin: { x: 21.45, y: 1.25, face: DIR.YP },
    bedBudi:   { x: 19.4, y: 4.65, face: DIR.YP },
    bedBima:   { x: 21.45, y: 4.65, face: DIR.YP },
    // Mushola (Shaf Cowo di depan x=19.7 & 18.4, Shaf Cewe di belakang pembatas x=16.0)
    prayM0: { x: 19.7, y: 11.1, face: DIR.XP },
    prayM1: { x: 19.7, y: 12.2, face: DIR.XP },
    prayM2: { x: 19.7, y: 13.3, face: DIR.XP },
    prayM3: { x: 18.4, y: 12.2, face: DIR.XP },
    prayF0: { x: 16.0, y: 11.4, face: DIR.XP },
    prayF1: { x: 16.0, y: 12.9, face: DIR.XP },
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
    A, SEATS, SPOTS, wait, waitCancellable, findPath, state,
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
    c.alpha = 0; c.customer = true; c.tag = false; c.speed = 2.2;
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
  api.setBoardTarget = (income, expense, heads, savTotal = 0, savTarget = 10000000) => {
    const b = state.board;
    b.ti = income; b.te = expense; b.th = heads;
    b.savTotal = savTotal;
    b.savTarget = savTarget;
    b.savRem = Math.max(0, savTarget - savTotal);
    b.savPct = Math.min(100, (savTotal / savTarget) * 100);
    b.flash = 1.2;
  };
  api.setBoardNow = (income, expense, heads, savTotal = 0, savTarget = 10000000) => {
    const b = state.board;
    b.ti = b.income = income; b.te = b.expense = expense; b.th = b.heads = heads;
    b.savTotal = savTotal;
    b.savTarget = savTarget;
    b.savRem = Math.max(0, savTarget - savTotal);
    b.savPct = Math.min(100, (savTotal / savTarget) * 100);
  };
  api.setFocus = (actor) => { state.focus = actor; };
  api.setZoom = (z) => { state.zoom = z; state.panX = 0; state.panY = 0; };
  api.zoom = () => state.zoom;
  api.onPick = (fn) => { state.onPick = fn; };
  api.dust = (x, y, z, color) => { state.parts.push({ x, y, z, vz: 0, vx: (Math.random() - 0.5) * 0.5, vy: (Math.random() - 0.5) * 0.5, color, t: 0, life: 1.1 }); };

  function resize() {
    const r = canvas.getBoundingClientRect();
    state.dpr = Math.min(2.5, window.devicePixelRatio || 1);
    state.w = Math.max(80, r.width); state.h = Math.max(80, r.height);
    canvas.width = Math.round(state.w * state.dpr); canvas.height = Math.round(state.h * state.dpr);
    const sw = (state.w - 10) / (W + D);
    const sh = (state.h - 10) / ((W + D) / 2 + (WALL_H + 0.4) * ZK);
    state.baseS = Math.max(7, Math.min(sw, sh));
  }
  resize();
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
  if (ro) ro.observe(canvas);

  // ---- helper furnitur (semua item terpecah rapi & punya bayangan sentuh) ----
  const items = [];
  const item = (x0, y0, z0, x1, y1, z1, draw) => items.push({ x0, y0, z0, x1, y1, z1, draw });
  const stripeT = () => (state.t * 0.5) % 0.5;

  // Pemecah sekat panjang menjadi segmen ~2 petak agar depth-sort 100% bebas tembus/siklus
  const addWallSegsX = (x0, x1, y, dy, h, color, cap = '#cbd5e1', maxSeg = 2.1) => {
    const count = Math.max(1, Math.ceil((x1 - x0) / maxSeg));
    const step = (x1 - x0) / count;
    for (let i = 0; i < count; i++) {
      const sx = x0 + i * step;
      item(sx, y, 0, sx + step, y + dy, h + 0.1, () => partitionWall(sx, y, step, dy, h, color, cap));
    }
  };
  const addWallSegsY = (x, dx, y0, y1, h, color, cap = '#cbd5e1', maxSeg = 2.0) => {
    const count = Math.max(1, Math.ceil((y1 - y0) / maxSeg));
    const step = (y1 - y0) / count;
    for (let i = 0; i < count; i++) {
      const sy = y0 + i * step;
      item(x, sy, 0, x + dx, sy + step, h + 0.1, () => partitionWall(x, sy, dx, step, h, color, cap));
    }
  };

  // Tanaman dengan tingkatan daun saling menumpuk rapat (nol celah melayang meski skala berbeda)
  const plant = (cx, cy, s = 1, potC = '#92400e') => {
    const z1 = 0.42;
    const h1 = 0.36 * s;
    const h2 = 0.32 * s;
    const h3 = 0.24 * s;
    item(cx - 0.34, cy - 0.34, 0, cx + 0.34, cy + 0.34, z1 + h1 + h2 + h3, () => {
      floorShadow(cx - 0.28, cy - 0.28, 0.56, 0.56, 0.24, 0.04);
      box(cx - 0.25, cy - 0.25, 0, 0.5, 0.5, z1, potC);
      const sway = Math.sin(state.t * 1.4 + cx + cy) * 0.02;
      box(cx - 0.3 + sway, cy - 0.3, z1, 0.6, 0.6, h1, '#15803d');
      box(cx - 0.22 - sway, cy - 0.22, z1 + h1 - 0.02, 0.44, 0.44, h2, '#16a34a');
      box(cx - 0.12 + sway, cy - 0.12, z1 + h1 + h2 - 0.04, 0.24, 0.24, h3, '#22c55e');
    });
  };

  // 1. Sekat Dinding Interior (dipecah per segmen agar tidak pernah menembus kasur/lemari/kulkas)
  item(5.25, 0.05, 0, 5.55, 2.9, 2.08, () => glassPartition(5.25, 0.05, 0.3, 2.85, 2.05));
  item(5.25, 5.05, 0, 5.55, 7.95, 2.08, () => glassPartition(5.25, 5.05, 0.3, 2.9, 2.05));

  // Sekat Horizontal Depan <-> Belakang (y=8.15..8.45)
  addWallSegsX(0.05, 2.9, 8.15, 0.3, 1.45, '#334155');
  addWallSegsX(5.1, 9.9, 8.15, 0.3, 1.45, '#334155');
  addWallSegsX(12.1, 15.85, 8.15, 0.3, 1.45, '#334155');
  addWallSegsX(17.1, 19.85, 8.15, 0.3, 1.45, '#334155');
  addWallSegsX(21.1, 21.95, 8.15, 0.3, 1.45, '#334155');

  // Sekat Kamar Tidur Cewe (Pink) & Cowo (Biru) — dipecah jadi 4 segmen masing-masing
  addWallSegsY(14.2, 0.3, 0.05, 8.15, 1.65, '#be185d', '#fbcfe8', 2.05);
  addWallSegsY(18.2, 0.3, 0.05, 8.15, 1.65, '#1d4ed8', '#bfdbfe', 2.05);

  // Sekat Mushola & Pembatas Shaf Cewe-Cowo
  addWallSegsY(14.2, 0.3, 11.0, 14.95, 1.65, '#047857', '#fde68a', 2.0);
  item(17.32, 11.1, 0, 17.52, 13.75, 0.98, () => {
    floorShadow(17.32, 11.1, 0.2, 2.65, 0.2, 0.04);
    box(17.32, 11.1, 0, 0.2, 2.65, 0.9, '#fef3c7');
    box(17.30, 11.08, 0.9, 0.24, 2.69, 0.06, '#d97706');
  });

  // 2. Ruang Barber (x=0..5)
  const barberChair = (cx, cy) => {
    item(cx - 0.45, cy - 0.45, 0, cx + 0.45, cy + 0.45, 0.5, () => {
      floorShadow(cx - 0.45, cy - 0.45, 0.9, 0.9, 0.25, 0.05);
      box(cx - 0.4, cy - 0.4, 0, 0.8, 0.8, 0.08, '#27272a');
      box(cx - 0.09, cy - 0.09, 0.08, 0.18, 0.18, 0.28, '#cbd5e1');
      box(cx - 0.45, cy - 0.45, 0.36, 0.9, 0.9, 0.14, '#b91c1c');
    });
    item(cx - 0.45, cy - 0.5, 0.5, cx + 0.45, cy - 0.34, 1.68, () => {
      box(cx - 0.45, cy - 0.5, 0.5, 0.9, 0.16, 1.1, '#b91c1c');
      box(cx - 0.25, cy - 0.5, 1.5, 0.5, 0.16, 0.2, '#991b1b');
    });
    for (const s of [-1, 1]) {
      const ax = s < 0 ? cx - 0.56 : cx + 0.45;
      item(ax, cy - 0.28, 0.36, ax + 0.11, cy + 0.28, 0.82, () => {
        box(ax + 0.02, cy - 0.24, 0.36, 0.07, 0.08, 0.2, '#52525b');
        box(ax + 0.02, cy + 0.16, 0.36, 0.07, 0.08, 0.2, '#52525b');
        box(ax, cy - 0.28, 0.54, 0.11, 0.56, 0.11, '#cbd5e1');
      });
    }
    // Pijakan kaki menapak sampai z=0 lewat tiang penyangga (tidak melayang!)
    item(cx - 0.3, cy + 0.45, 0, cx + 0.3, cy + 0.8, 0.26, () => {
      floorShadow(cx - 0.28, cy + 0.48, 0.56, 0.3, 0.2, 0.03);
      box(cx - 0.22, cy + 0.52, 0, 0.08, 0.08, 0.14, '#27272a');
      box(cx + 0.14, cy + 0.52, 0, 0.08, 0.08, 0.14, '#27272a');
      box(cx - 0.3, cy + 0.48, 0.14, 0.6, 0.3, 0.08, '#cbd5e1');
    });
  };
  barberChair(1.55, 2.5);
  barberChair(1.55, 5.5);

  const console_ = (y0, y1) => {
    item(0, y0, 0, 0.66, y1, 1.3, () => {
      floorShadow(0, y0, 0.64, y1 - y0, 0.22, 0.04);
      box(0, y0, 0, 0.62, y1 - y0, 0.9, '#3b2f26');
      box(0, y0, 0.9, 0.65, y1 - y0, 0.07, '#e2e8f0');
      [[0.22, '#38bdf8'], [0.46, '#f59e0b'], [0.72, '#ef4444'], [1.05, '#22c55e']].forEach(([off, c], i) => {
        box(0.14 + (i % 2) * 0.18, y0 + off, 0.97, 0.12, 0.12, 0.26, c);
      });
      box(0.2, y0 + 1.42, 0.97, 0.24, 0.34, 0.12, '#18181b');
    });
  };
  console_(1.45, 3.45);
  console_(4.45, 6.45);

  // Tiang Barber
  item(0.05, 6.55, 0, 0.35, 6.85, 1.75, () => {
    floorShadow(0.05, 6.55, 0.3, 0.3, 0.24, 0.04);
    box(0.05, 6.55, 0, 0.3, 0.3, 0.06, '#27272a');
    const off = stripeT();
    for (let k = -1; k < 6; k++) {
      const z0 = 0.06 + k * 0.25 + off;
      const lo = Math.max(0.06, z0), hi = Math.min(1.6, z0 + 0.25);
      if (hi > lo) box(0.08, 6.58, lo, 0.24, 0.24, hi - lo, k % 2 === 0 ? '#ef4444' : (k % 4 === 1 ? '#f8fafc' : '#3b82f6'), false);
    }
    box(0.05, 6.55, 1.6, 0.3, 0.3, 0.12, '#27272a');
  });

  // Sofa Tunggu
  item(2.4, 0.1, 0, 4.85, 0.98, 0.5, () => {
    floorShadow(2.4, 0.1, 2.45, 0.88, 0.24, 0.05);
    box(2.4, 0.1, 0, 2.45, 0.88, 0.5, '#9a3412');
  });
  item(2.4, 0.1, 0.5, 4.85, 0.36, 1.2, () => box(2.4, 0.1, 0.5, 2.45, 0.26, 0.7, '#7c2d12'));
  item(2.55, 0.38, 0.5, 4.7, 0.92, 0.65, () => {
    box(2.58, 0.38, 0.5, 1.0, 0.52, 0.13, '#c2410c');
    box(3.66, 0.38, 0.5, 1.0, 0.52, 0.13, '#c2410c');
  });
  plant(0.45, 0.45, 0.95);
  plant(4.5, 7.5, 1.05);

  // 3. Ruang Kantor & Akuntan (x=6..13.8)
  const officeChair = (cx, cy, color) => {
    item(cx - 0.34, cy - 0.34, 0, cx + 0.34, cy + 0.34, 0.5, () => {
      floorShadow(cx - 0.32, cy - 0.32, 0.64, 0.64, 0.22, 0.04);
      box(cx - 0.3, cy - 0.3, 0, 0.6, 0.6, 0.06, '#18181b');
      box(cx - 0.06, cy - 0.06, 0.06, 0.12, 0.12, 0.34, '#52525b');
      box(cx - 0.34, cy - 0.34, 0.4, 0.68, 0.68, 0.1, color);
    });
    item(cx - 0.34, cy - 0.46, 0.5, cx + 0.34, cy - 0.36, 1.35, () => box(cx - 0.34, cy - 0.46, 0.5, 0.68, 0.1, 0.8, color));
  };
  officeChair(10.5, 1.5, '#0e7490');
  officeChair(6.5, 1.5, '#b45309');
  officeChair(6.8, 5.5, '#047857');
  officeChair(9.2, 5.5, '#4338ca');

  const monitor = (x, y, on, scrC = '#38bdf8') => {
    item(x, y, 0.92, x + 0.72, y + 0.34, 1.62, () => {
      box(x + 0.26, y + 0.1, 0.92, 0.2, 0.14, 0.14, '#3f3f46');
      box(x, y, 1.04, 0.72, 0.07, 0.5, '#18181b');
      const [a, b, c, d] = [P(x, y + 0.07, 1.06), P(x + 0.72, y + 0.07, 1.06), P(x + 0.72, y + 0.07, 1.52), P(x, y + 0.07, 1.52)];
      poly([a, b, c, d], on ? scrC : '#0f2a3a', false);
    });
  };
  const desk = (x0, y0, x1, y1, topColor, bodyColor) => {
    item(x0, y0, 0, x1, y1, 0.92, () => {
      floorShadow(x0, y0, x1 - x0, y1 - y0, 0.22, 0.05);
      box(x0 + 0.05, y0 + 0.05, 0, x1 - x0 - 0.1, y1 - y0 - 0.1, 0.84, bodyColor);
      box(x0, y0, 0.84, x1 - x0, y1 - y0, 0.08, topColor);
    });
  };

  desk(9.0, 2.05, 11.95, 2.85, '#e5e7eb', '#1e3a5f');
  monitor(10.85, 2.1, true, '#38bdf8');
  item(9.2, 2.2, 0.92, 10.42, 2.72, 1.32, () => {
    box(9.2, 2.2, 0.92, 0.72, 0.5, 0.22, '#374151');
    box(9.3, 2.28, 1.14, 0.52, 0.3, 0.1, '#10b981');
    box(10.15, 2.28, 0.92, 0.26, 0.16, 0.34, '#f8fafc');
  });

  desk(6.05, 2.05, 7.95, 2.8, '#f1f5f9', '#7c4a1d');
  monitor(6.35, 2.15, true, '#fbbf24');
  item(7.2, 2.2, 0.92, 7.75, 2.65, 1.12, () => {
    box(7.2, 2.2, 0.92, 0.52, 0.42, 0.06, '#fde68a');
    box(7.35, 2.3, 0.98, 0.2, 0.2, 0.12, '#22c55e');
  });

  desk(6.05, 6.05, 7.85, 6.8, '#f1f5f9', '#065f46');
  monitor(6.35, 6.12, true, '#34d399');
  item(7.2, 6.2, 0.92, 7.7, 6.62, 1.08, () => box(7.2, 6.2, 0.92, 0.48, 0.4, 0.12, '#6ee7b7'));

  desk(8.15, 6.05, 10.15, 6.8, '#f1f5f9', '#312e81');
  monitor(8.35, 6.12, true, '#818cf8');
  item(9.2, 6.18, 0.92, 9.95, 6.68, 1.28, () => {
    box(9.22, 6.22, 0.92, 0.52, 0.4, 0.07, '#f8fafc');
    box(9.28, 6.28, 0.99, 0.42, 0.3, 0.06, '#e2e8f0');
    box(9.78, 6.22, 0.92, 0.14, 0.14, 0.28, '#f59e0b');
  });

  // Lemari Arsip + Rak Printer Kantor
  item(12.9, 0.1, 0, 13.88, 0.92, 1.8, () => {
    floorShadow(12.9, 0.1, 0.98, 0.78, 0.24, 0.05);
    box(12.9, 0.1, 0, 0.98, 0.78, 1.8, '#64748b');
    for (let i = 0; i < 3; i++) {
      box(12.98, 0.88, 0.1 + i * 0.56, 0.82, 0.02, 0.46, '#94a3b8', false);
      box(13.3, 0.90, 0.28 + i * 0.56, 0.18, 0.02, 0.06, '#1e293b', false);
    }
  });
  item(12.95, 2.0, 0, 13.88, 2.85, 1.32, () => {
    floorShadow(12.95, 2.0, 0.92, 0.82, 0.22, 0.05);
    box(12.95, 2.0, 0, 0.92, 0.82, 0.82, '#475569');
    box(13.08, 2.1, 0.82, 0.68, 0.58, 0.36, '#e2e8f0');
    box(13.22, 2.25, 1.18, 0.4, 0.25, 0.08, '#0f172a');
  });
  plant(13.5, 7.5, 1.0, '#475569');

  // 4. PAPAN LAPORAN KAS + TABEL NABUNG RUKO (kaki lebar + palang dasar menapak mantap)
  item(10.6, 4.65, 0, 13.85, 5.05, 2.95, () => {
    floorShadow(10.65, 4.65, 3.15, 0.36, 0.24, 0.05);
    box(10.7, 4.66, 0, 0.24, 0.34, 0.08, '#334155'); // sepatu kaki kiri
    box(13.5, 4.66, 0, 0.24, 0.34, 0.08, '#334155'); // sepatu kaki kanan
    box(10.75, 4.74, 0.08, 0.14, 0.14, 0.82, '#475569');
    box(13.55, 4.74, 0.08, 0.14, 0.14, 0.82, '#475569');
    box(10.6, 4.72, 0.85, 3.25, 0.16, 2.1, '#f8fafc');
    facePlaneY(10.6, 4.88, 2.95, () => {
      G.fillStyle = '#0f172a'; rrect(0.08, 0.08, 3.09, 1.94, 0.08); G.fill();
      const b = state.board;

      wtext('LAPORAN KAS HARI INI', 0.18, 0.29, 0.16, '#fbbf24', 'left', '900');
      wtext('MASUK', 0.18, 0.50, 0.12, '#94a3b8');
      wtext(rpShort(b.income), 1.52, 0.50, 0.14, '#4ade80', 'right', '800');
      wtext('KELUAR', 1.66, 0.50, 0.12, '#94a3b8');
      wtext(rpShort(b.expense), 3.05, 0.50, 0.14, '#f87171', 'right', '800');
      wtext('TOTAL POTONG', 0.18, 0.70, 0.12, '#94a3b8');
      wtext(`${Math.round(b.heads)} KEPALA`, 3.05, 0.70, 0.14, '#e2e8f0', 'right', '800');

      G.fillStyle = '#334155'; G.fillRect(0.16, 0.80, 2.92, 0.025);

      wtext('TABEL NABUNG • TARGET 28 FEB', 0.18, 1.01, 0.15, '#34d399', 'left', '900');
      G.strokeStyle = '#334155'; G.lineWidth = 0.025;
      G.strokeRect(0.18, 1.10, 2.88, 0.52);
      G.beginPath(); G.moveTo(0.18, 1.36); G.lineTo(3.06, 1.36); G.stroke();
      G.beginPath(); G.moveTo(1.62, 1.10); G.lineTo(1.62, 1.62); G.stroke();

      wtext('DAPAT', 0.24, 1.27, 0.11, '#94a3b8');
      wtext(rpShort(b.savTotal), 1.55, 1.28, 0.13, '#4ade80', 'right', '900');
      wtext('TARGET', 1.69, 1.27, 0.11, '#94a3b8');
      wtext('Rp10jt', 3.00, 1.28, 0.13, '#fbbf24', 'right', '900');
      wtext('KURANG', 0.24, 1.53, 0.11, '#94a3b8');
      wtext(rpShort(b.savRem), 1.55, 1.54, 0.13, '#f87171', 'right', '800');
      wtext('CAPAI', 1.69, 1.53, 0.11, '#94a3b8');
      wtext(`${b.savPct.toFixed(1)}%`, 3.00, 1.54, 0.13, '#38bdf8', 'right', '900');

      G.fillStyle = '#1e293b'; rrect(0.18, 1.72, 2.88, 0.18, 0.06); G.fill();
      const fillW = Math.max(0.06, (2.88 * b.savPct) / 100);
      G.fillStyle = '#10b981'; rrect(0.18, 1.72, fillW, 0.18, 0.06); G.fill();

      if (b.flash > 0) {
        G.globalAlpha = Math.min(1, b.flash) * 0.35;
        G.fillStyle = '#fbbf24'; rrect(0.08, 0.08, 3.09, 1.94, 0.08); G.fill();
        G.globalAlpha = 1;
      }
    });
  });

  // 5. Kamar Tidur Cewe (Rina & Sari) & Kamar Tidur Cowo (Kapster & Staf)
  const makeBed = (x, y, w, d, blanketColor, frameColor = '#78350f') => {
    item(x, y, 0, x + w, y + d, 0.82, () => {
      floorShadow(x, y, w, d, 0.24, 0.05);
      box(x, y, 0, w, d, 0.34, frameColor);
      box(x, y, 0.34, w, 0.14, 0.45, frameColor);
      box(x + 0.05, y + 0.14, 0.34, w - 0.1, d - 0.18, 0.18, '#f8fafc');
      box(x + 0.05, y + 0.62, 0.52, w - 0.1, d - 0.68, 0.08, blanketColor);
      box(x + 0.15, y + 0.18, 0.52, w - 0.3, 0.34, 0.11, '#e2e8f0');
    });
  };
  const nightStand = (x, y, lampC = '#fde047') => {
    item(x, y, 0, x + 0.56, y + 0.54, 1.05, () => {
      floorShadow(x, y, 0.56, 0.54, 0.22, 0.04);
      box(x, y, 0, 0.56, 0.54, 0.58, '#78350f');
      box(x + 0.22, y + 0.22, 0.58, 0.12, 0.12, 0.18, '#cbd5e1');
      box(x + 0.14, y + 0.14, 0.76, 0.28, 0.28, 0.26, lampC);
    });
  };

  // Kamar Cewe
  makeBed(14.85, 0.25, 1.1, 2.0, '#ec4899', '#831843');
  makeBed(16.95, 0.25, 1.1, 2.0, '#f472b6', '#831843');
  nightStand(16.16, 0.25, '#fef08a');
  item(14.7, 3.8, 0, 15.5, 5.5, 1.48, () => {
    floorShadow(14.7, 3.8, 0.75, 1.65, 0.22, 0.04);
    box(14.7, 3.8, 0, 0.75, 1.65, 0.78, '#fdf2f8');
    box(14.74, 4.05, 0.78, 0.09, 1.15, 0.66, '#bae6fd');
    box(15.05, 4.3, 0.78, 0.12, 0.12, 0.18, '#f43f5e');
    box(15.05, 4.65, 0.78, 0.12, 0.12, 0.14, '#a855f7');
  });
  item(17.12, 3.8, 0, 18.08, 5.65, 2.15, () => {
    floorShadow(17.15, 3.8, 0.92, 1.85, 0.24, 0.04);
    box(17.15, 3.8, 0, 0.92, 1.85, 2.1, '#fce7f3');
    box(17.12, 4.65, 0.9, 0.04, 0.12, 0.35, '#be185d', false);
  });
  plant(15.2, 7.4, 0.85, '#be185d');

  // Kamar Cowo
  makeBed(18.85, 0.25, 1.05, 2.0, '#2563eb', '#1e293b');
  makeBed(20.9, 0.25, 1.05, 2.0, '#0284c7', '#1e293b');
  nightStand(20.16, 0.25, '#93c5fd');
  makeBed(18.85, 3.65, 1.05, 2.0, '#4f46e5', '#1e293b');
  makeBed(20.9, 3.65, 1.05, 2.0, '#0ea5e9', '#1e293b');
  item(18.75, 6.2, 0, 19.72, 7.8, 2.15, () => {
    floorShadow(18.75, 6.2, 0.92, 1.6, 0.24, 0.04);
    box(18.75, 6.2, 0, 0.92, 1.6, 2.1, '#334155');
    box(19.67, 6.45, 0.95, 0.03, 0.12, 0.32, '#94a3b8', false);
    box(19.67, 7.25, 0.95, 0.03, 0.12, 0.32, '#94a3b8', false);
  });
  item(21.0, 6.3, 0, 21.88, 7.8, 1.15, () => {
    floorShadow(21.0, 6.3, 0.88, 1.5, 0.22, 0.04);
    box(21.0, 6.3, 0, 0.88, 1.5, 0.9, '#475569');
    box(21.12, 6.5, 0.9, 0.55, 0.45, 0.22, '#f59e0b');
    box(21.12, 7.15, 0.9, 0.55, 0.45, 0.2, '#ef4444');
  });

  // 6. Area Makan & Ngopi / Pantry (Kulkas diberi jarak bersih dari sekat y=8.45 agar tidak tembus!)
  item(0.12, 9.15, 0, 1.02, 10.15, 2.1, () => {
    floorShadow(0.12, 9.15, 0.86, 1.0, 0.26, 0.05);
    box(0.12, 9.15, 0, 0.84, 1.0, 2.05, '#cbd5e1');
    box(0.96, 9.22, 1.12, 0.03, 0.86, 0.04, '#475569', false);
    box(0.96, 9.94, 1.32, 0.04, 0.06, 0.42, '#334155', false);
    box(0.96, 9.94, 0.50, 0.04, 0.06, 0.45, '#334155', false);
  });
  // Dispenser galon air
  item(0.15, 10.35, 0, 0.86, 11.08, 1.82, () => {
    floorShadow(0.15, 10.35, 0.7, 0.72, 0.22, 0.04);
    box(0.15, 10.35, 0, 0.7, 0.72, 1.15, '#f8fafc');
    box(0.24, 10.44, 1.15, 0.52, 0.52, 0.65, '#38bdf8');
  });
  // Coffee Bar & Mesin Espresso
  item(0.08, 11.3, 0, 0.98, 14.5, 1.48, () => {
    floorShadow(0.08, 11.3, 0.9, 3.2, 0.24, 0.04);
    box(0.08, 11.3, 0, 0.88, 3.2, 0.82, '#451a03');
    box(0.08, 11.3, 0.82, 0.9, 3.2, 0.06, '#e7e5e4');
    box(0.18, 11.75, 0.88, 0.56, 0.56, 0.54, '#18181b');
    box(0.24, 11.86, 1.08, 0.1, 0.1, 0.1, '#ef4444');
    box(0.24, 12.6, 0.88, 0.42, 0.45, 0.34, '#fde68a');
    box(0.28, 13.35, 0.88, 0.24, 0.24, 0.22, '#f8fafc');
    box(0.28, 13.85, 0.88, 0.24, 0.24, 0.22, '#f8fafc');
    for (let i = 0; i < 2; i++) {
      const ph = (state.t * 0.6 + i * 0.5) % 1;
      G.globalAlpha = (1 - ph) * 0.65;
      const [sx, sy] = P(0.4, 13.45 + i * 0.5, 1.15 + ph * 0.5);
      G.fillStyle = '#fff'; G.beginPath(); G.arc(sx + Math.sin(state.t * 3 + i) * 1.8, sy, cam.S * 0.07, 0, 7); G.fill();
      G.globalAlpha = 1;
    }
  });
  // Meja Makan Panjang + Hidangan + 4 Kursi
  item(2.2, 11.35, 0, 5.5, 12.65, 1.18, () => {
    floorShadow(2.2, 11.35, 3.3, 1.3, 0.24, 0.06);
    box(2.35, 11.5, 0, 3.0, 0.95, 0.78, '#78350f');
    box(2.2, 11.35, 0.78, 3.3, 1.3, 0.08, '#fef3c7');
    [[2.75, 11.55], [4.35, 11.55], [2.75, 12.15], [4.35, 12.15]].forEach(([px, py]) => {
      box(px, py, 0.86, 0.38, 0.36, 0.04, '#ffffff');
      box(px + 0.08, py + 0.08, 0.90, 0.22, 0.2, 0.06, '#f97316');
    });
    box(3.65, 11.82, 0.86, 0.28, 0.28, 0.26, '#f59e0b');
  });
  const stool = (cx, cy) => item(cx - 0.25, cy - 0.25, 0, cx + 0.25, cy + 0.25, 0.52, () => {
    floorShadow(cx - 0.24, cy - 0.24, 0.48, 0.48, 0.22, 0.03);
    box(cx - 0.22, cy - 0.22, 0, 0.44, 0.44, 0.44, '#92400e');
    box(cx - 0.25, cy - 0.25, 0.44, 0.5, 0.5, 0.07, '#fde68a');
  });
  stool(3.0, 10.65); stool(4.6, 10.65);
  stool(3.0, 13.35); stool(4.6, 13.35);
  plant(6.4, 9.3, 0.95);

  // 7. Area Main Game / Lounge
  item(8.2, 13.9, 0, 12.2, 14.65, 2.05, () => {
    floorShadow(8.2, 13.9, 4.0, 0.68, 0.25, 0.05);
    box(8.2, 13.9, 0, 4.0, 0.68, 0.58, '#1e293b');
    box(8.6, 14.08, 0.58, 3.2, 0.14, 1.42, '#09090b');
    const [a, b, c, d] = [P(8.68, 14.06, 0.64), P(11.72, 14.06, 0.64), P(11.72, 14.06, 1.94), P(8.68, 14.06, 1.94)];
    const screenC = Math.sin(state.t * 3.5) > 0.3 ? '#3b82f6' : (Math.sin(state.t * 3.5) < -0.3 ? '#a855f7' : '#06b6d4');
    poly([a, b, c, d], screenC, false);
    box(9.2, 13.94, 0.58, 0.55, 0.32, 0.14, '#f8fafc');
    box(10.3, 13.98, 0.58, 0.32, 0.2, 0.08, '#18181b');
  });
  for (const sx of [7.35, 12.4]) {
    item(sx, 13.96, 0, sx + 0.65, 14.6, 1.65, () => {
      floorShadow(sx, 14.0, 0.65, 0.6, 0.24, 0.04);
      box(sx, 14.0, 0, 0.65, 0.6, 1.6, '#0f172a');
      box(sx + 0.15, 13.98, 0.35, 0.35, 0.04, 0.35, '#6366f1', false);
      box(sx + 0.15, 13.98, 0.95, 0.35, 0.04, 0.35, '#06b6d4', false);
    });
  }
  item(8.3, 11.0, 0, 12.1, 11.88, 0.92, () => {
    floorShadow(8.3, 11.0, 3.8, 0.85, 0.24, 0.05);
    box(8.3, 11.0, 0, 3.8, 0.85, 0.44, '#4338ca');
    box(8.3, 11.0, 0.44, 3.8, 0.24, 0.48, '#312e81');
    box(8.5, 11.24, 0.44, 0.45, 0.45, 0.22, '#f59e0b');
    box(11.45, 11.24, 0.44, 0.45, 0.45, 0.22, '#06b6d4');
  });
  item(9.35, 12.6, 0, 11.05, 13.3, 0.66, () => {
    floorShadow(9.35, 12.6, 1.7, 0.7, 0.22, 0.05);
    box(9.4, 12.65, 0, 1.6, 0.6, 0.42, '#334155');
    box(9.35, 12.6, 0.42, 1.7, 0.7, 0.06, '#38bdf8');
    box(9.65, 12.78, 0.48, 0.35, 0.35, 0.14, '#fbbf24');
    box(10.35, 12.82, 0.48, 0.16, 0.16, 0.18, '#ef4444');
    box(10.6, 12.82, 0.48, 0.16, 0.16, 0.18, '#22c55e');
  });
  item(7.2, 12.05, 0, 8.0, 12.85, 0.52, () => {
    floorShadow(7.2, 12.05, 0.8, 0.8, 0.22, 0.05);
    box(7.2, 12.05, 0, 0.8, 0.8, 0.46, '#f97316');
  });
  item(12.35, 12.05, 0, 13.15, 12.85, 0.52, () => {
    floorShadow(12.35, 12.05, 0.8, 0.8, 0.22, 0.05);
    box(12.35, 12.05, 0, 0.8, 0.8, 0.46, '#14b8a6');
  });
  item(13.25, 13.1, 0, 13.9, 14.5, 1.72, () => {
    floorShadow(13.25, 13.1, 0.65, 1.35, 0.24, 0.04);
    box(13.25, 13.1, 0, 0.65, 1.35, 1.4, '#1e293b');
    box(13.4, 13.35, 1.4, 0.25, 0.25, 0.3, '#fbbf24');
    box(13.4, 13.9, 1.4, 0.28, 0.28, 0.25, '#ec4899');
  });

  // 8. Mushola dalam Gedung (Mihrab & Jadwal Sholat menapak penuh ke lantai, nol celah melayang!)
  item(21.25, 10.9, 0, 21.92, 13.7, 2.55, () => {
    floorShadow(21.26, 10.9, 0.65, 2.8, 0.26, 0.04);
    box(21.35, 10.9, 0, 0.56, 2.8, 2.45, '#065f46');
    box(21.28, 11.45, 0, 0.1, 1.7, 2.22, '#fbbf24');
    box(21.26, 11.62, 0.08, 0.06, 1.36, 1.94, '#064e3b');
  });
  // Stand Jadwal Sholat Digital (tiang penyangga penuh dari kabinet z=0.85 ke layar z=1.05 — tidak melayang!)
  item(21.35, 9.15, 0, 21.92, 10.55, 2.25, () => {
    floorShadow(21.42, 9.15, 0.48, 1.4, 0.24, 0.04);
    box(21.45, 9.15, 0, 0.45, 1.4, 0.85, '#065f46');
    box(21.55, 9.40, 0.85, 0.24, 0.90, 0.22, '#1e293b'); // tiang penghubung solid!
    box(21.42, 9.25, 1.05, 0.44, 1.2, 1.15, '#0f172a');
    box(21.38, 9.35, 1.15, 0.05, 1.0, 0.95, '#10b981', false);
  });
  // Rak Al-Qur'an, Mukena & Sarung (diletakkan rapi DI ATAS rak z=0.92, tidak tenggelam di dalam balok!)
  item(14.9, 14.2, 0, 16.85, 14.88, 1.32, () => {
    floorShadow(14.9, 14.2, 1.95, 0.65, 0.24, 0.04);
    box(14.9, 14.2, 0, 1.95, 0.65, 0.92, '#78350f');
    box(15.05, 14.3, 0.92, 0.55, 0.42, 0.34, '#f8fafc'); // mukena
    box(15.68, 14.3, 0.92, 0.5, 0.42, 0.30, '#10b981');  // Al-Qur'an
    box(16.25, 14.3, 0.92, 0.48, 0.42, 0.28, '#0284c7'); // sarung
  });
  plant(21.45, 14.45, 0.9, '#065f46');

  const rpShort = (n) => {
    n = Math.round(n);
    if (n >= 1e6) return 'Rp' + (n / 1e6).toFixed(n % 1e6 === 0 ? 0 : 2).replace('.', ',') + 'jt';
    if (n >= 1e3) return 'Rp' + Math.round(n / 1e3) + 'rb';
    return 'Rp' + n.toLocaleString('id-ID');
  };

  // ---- depth sort akurat berbasis irisan proyeksi layar 2D (nol tembus / nol siklus) ----
  const E = 0.001;
  // Rentang proyeksi 2D (koordinat dunia terproyeksi sebelum dikali cam.S) untuk sebuah AABB
  const screenBounds = (it) => ({
    u0: it.x0 - it.y1,
    u1: it.x1 - it.y0,
    v0: (it.x0 + it.y0) * 0.5 - it.z1 * ZK,
    v1: (it.x1 + it.y1) * 0.5 - it.z0 * ZK,
  });

  function sortItems(list) {
    const n = list.length;
    const sb = list.map(screenBounds);
    const before = Array.from({ length: n }, () => []);
    for (let i = 0; i < n; i++) {
      const a = list[i], sa = sb[i];
      for (let j = i + 1; j < n; j++) {
        const b = list[j], sbj = sb[j];
        // Jika kotak layar 2D tidak saling tumpang-tindih, urutan keduanya tidak memengaruhi gambar (hindari false cycle!)
        if (sa.u1 <= sbj.u0 + E || sbj.u1 <= sa.u0 + E || sa.v1 <= sbj.v0 + E || sbj.v1 <= sa.v0 + E) continue;
        // Tentukan siapa yang di belakang pada sumbu pemisah 3D
        const aBehind = (a.x1 <= b.x0 + E) || (a.y1 <= b.y0 + E) || (a.z1 <= b.z0 + E);
        const bBehind = (b.x1 <= a.x0 + E) || (b.y1 <= a.y0 + E) || (b.z1 <= a.z0 + E);
        if (aBehind && !bBehind) {
          before[j].push(i);
        } else if (bBehind && !aBehind) {
          before[i].push(j);
        } else {
          // Tie-breaker halus jika AABB sedikit bersentuhan
          const da = a.x0 + a.x1 + a.y0 + a.y1 + a.z0 * 0.01;
          const db = b.x0 + b.x1 + b.y0 + b.y1 + b.z0 * 0.01;
          if (da < db) before[j].push(i);
          else before[i].push(j);
        }
      }
    }
    const vis = new Uint8Array(n);
    const out = [];
    const visit = (i) => {
      if (vis[i]) return;
      vis[i] = 1;
      for (const j of before[i]) visit(j);
      out.push(list[i]);
    };
    const order = list
      .map((_, i) => i)
      .sort((p, q) => (list[p].x0 + list[p].x1 + list[p].y0 + list[p].y1) - (list[q].x0 + list[q].x1 + list[q].y0 + list[q].y1));
    order.forEach(visit);
    return out;
  }

  // ---- gambar lantai zona, karpet, sajadah & dinding luar ----
  function drawFloorAndWalls() {
    box(0, 0, -0.45, W, D, 0.45, '#475569');

    for (let x = 0; x < W; x++) {
      for (let y = 0; y < D; y++) {
        let c1 = '#e8e1ce', c2 = '#dbd3bd';
        if (x >= 14 && x < 18 && y <= 8) {
          c1 = '#fce7f3'; c2 = '#fbcfe8'; // Kamar Cewe
        } else if (x >= 18 && y <= 8) {
          c1 = '#dbeafe'; c2 = '#bfdbfe'; // Kamar Cowo
        } else if (x >= 15 && y >= 9) {
          c1 = '#059669'; c2 = '#047857'; // Karpet Mushola
        } else if (x >= 6 && x < 14 && y <= 8) {
          c1 = '#f1f5f9'; c2 = '#e2e8f0'; // Kantor & Akuntan
        } else if (x >= 7 && x < 14 && y >= 9) {
          c1 = '#1e293b'; c2 = '#0f172a'; // Gaming Lounge
        }
        poly([P(x, y, 0), P(x + 1, y, 0), P(x + 1, y + 1, 0), P(x, y + 1, 0)], (x + y) % 2 ? c2 : c1, false);
      }
    }

    const rug = (x0, y0, x1, y1, c) => poly([P(x0, y0, 0.005), P(x1, y0, 0.005), P(x1, y1, 0.005), P(x0, y1, 0.005)], c, false);

    rug(2.3, 2.2, 4.6, 5.8, '#7f1d1d'); rug(2.5, 2.4, 4.4, 5.6, '#991b1b');
    rug(6.5, 3.2, 10.3, 4.6, '#cbd5e1'); rug(6.7, 3.4, 10.1, 4.4, '#94a3b8');
    rug(15.65, 2.7, 16.95, 5.8, '#f472b6'); rug(15.85, 2.9, 16.75, 5.6, '#fbcfe8');
    rug(19.95, 2.3, 20.85, 6.2, '#1d4ed8'); rug(20.1, 2.5, 20.7, 6.0, '#3b82f6');
    rug(1.8, 10.2, 5.9, 13.8, '#d6c6a5');
    rug(8.0, 12.0, 12.3, 13.75, '#312e81'); rug(8.2, 12.2, 12.1, 13.55, '#1e1b4b');

    for (const sx of [16.9, 18.9, 20.3]) {
      poly([P(sx, 10.2, 0.006), P(sx + 0.08, 10.2, 0.006), P(sx + 0.08, 14.3, 0.006), P(sx, 14.3, 0.006)], '#fbbf24', false);
    }
    const sajadah = (x, y, c) => {
      rug(x - 0.55, y - 0.36, x + 0.55, y + 0.36, '#fef3c7');
      rug(x - 0.48, y - 0.29, x + 0.48, y + 0.29, c);
    };
    sajadah(19.7, 11.1, '#065f46'); sajadah(19.7, 12.2, '#065f46'); sajadah(19.7, 13.3, '#065f46');
    sajadah(18.4, 12.2, '#047857');
    sajadah(16.0, 11.4, '#0d9488'); sajadah(16.0, 12.9, '#0d9488');

    // Dinding luar belakang
    box(-0.4, -0.4, 0, W + 0.4, 0.4, WALL_H, '#334155');
    box(-0.4, -0.4, 0, 0.4, D + 0.4, WALL_H, '#1e293b');

    // Ambient occlusion dasar dinding
    poly([P(0, 0, 0.006), P(W, 0, 0.006), P(W, 0.38, 0.006), P(0, 0.38, 0.006)], 'rgba(0,0,0,0.16)', false);
    poly([P(0, 0, 0.006), P(0.38, 0, 0.006), P(0.38, D, 0.006), P(0, D, 0.006)], 'rgba(0,0,0,0.16)', false);

    // Dekorasi dinding kanan-belakang (y=0)
    wallPlane('R', () => {
      G.fillStyle = '#1e293b'; G.fillRect(0, WALL_H - 1.05, W, 1.05);
      G.fillStyle = '#f59e0b'; G.fillRect(0, WALL_H - 1.08, W, 0.05);

      G.fillStyle = '#090d16'; rrect(0.7, 0.42, 3.8, 0.9, 0.08); G.fill();
      G.strokeStyle = '#f59e0b'; G.lineWidth = 0.04; rrect(0.7, 0.42, 3.8, 0.9, 0.08); G.stroke();
      wtext('GC BARBER', 2.6, 1.02, 0.45, '#fbbf24', 'center', '900');
      wtext('PRIA • POTONG • RAPI', 2.6, 1.23, 0.14, '#e5e7eb', 'center', '700');

      G.fillStyle = '#4b3621'; G.fillRect(0.65, 2.05, 1.65, 0.07);
      [['#38bdf8', 0.78], ['#f59e0b', 1.08], ['#ef4444', 1.38], ['#a3e635', 1.68]].forEach(([c, u]) => {
        G.fillStyle = c; rrect(u, 1.72, 0.2, 0.32, 0.04); G.fill();
      });
      const dt = new Date();
      G.save(); G.translate(4.85, 1.25);
      G.fillStyle = '#f8fafc'; G.beginPath(); G.arc(0, 0, 0.34, 0, 7); G.fill();
      G.strokeStyle = '#1f2937'; G.lineWidth = 0.05; G.stroke();
      const hr = ((dt.getHours() % 12) + dt.getMinutes() / 60) / 12 * Math.PI * 2;
      const mn = (dt.getMinutes() + dt.getSeconds() / 60) / 60 * Math.PI * 2;
      G.strokeStyle = '#111'; G.lineWidth = 0.06;
      G.beginPath(); G.moveTo(0, 0); G.lineTo(Math.sin(hr) * 0.18, -Math.cos(hr) * 0.18); G.stroke();
      G.lineWidth = 0.04; G.beginPath(); G.moveTo(0, 0); G.lineTo(Math.sin(mn) * 0.25, -Math.cos(mn) * 0.25); G.stroke();
      G.restore();

      G.fillStyle = '#090d16'; rrect(6.8, 0.42, 5.6, 0.86, 0.08); G.fill();
      G.strokeStyle = '#38bdf8'; G.lineWidth = 0.04; rrect(6.8, 0.42, 5.6, 0.86, 0.08); G.stroke();
      wtext('KANTOR & AKUNTAN', 9.6, 1.0, 0.36, '#38bdf8', 'center', '900');

      G.fillStyle = '#fef3c7'; rrect(6.0, 1.45, 1.45, 1.15, 0.05); G.fill();
      G.fillStyle = '#b45309'; G.fillRect(6.0, 1.45, 1.45, 0.24);
      wtext('HARGA', 6.72, 1.64, 0.16, '#fff', 'center');
      for (let i = 0; i < 3; i++) { G.fillStyle = '#92400e'; G.fillRect(6.15, 1.85 + i * 0.22, 0.72, 0.05); G.fillRect(7.0, 1.85 + i * 0.22, 0.3, 0.05); }

      G.fillStyle = '#f8fafc'; rrect(12.6, 0.55, 1.25, 0.42, 0.06); G.fill();
      G.fillStyle = '#334155'; G.fillRect(12.7, 0.84, 1.05, 0.07);
      G.fillStyle = '#22c55e'; G.fillRect(13.65, 0.65, 0.08, 0.08);

      G.fillStyle = '#831843'; rrect(14.7, 0.46, 3.2, 0.66, 0.08); G.fill();
      wtext('KAMAR RINA (CEWE)', 16.3, 0.9, 0.23, '#fbcfe8', 'center', '900');
      G.fillStyle = '#e0f2fe'; rrect(15.5, 1.35, 1.6, 1.15, 0.06); G.fill();
      G.strokeStyle = '#f472b6'; G.lineWidth = 0.08; rrect(15.5, 1.35, 1.6, 1.15, 0.06); G.stroke();

      G.fillStyle = '#1e3a8a'; rrect(18.7, 0.46, 3.0, 0.66, 0.08); G.fill();
      wtext('KAMAR KAPSTER', 20.2, 0.9, 0.23, '#bfdbfe', 'center', '900');
      G.fillStyle = '#bae6fd'; rrect(19.4, 1.35, 1.6, 1.15, 0.06); G.fill();
      G.strokeStyle = '#3b82f6'; G.lineWidth = 0.08; rrect(19.4, 1.35, 1.6, 1.15, 0.06); G.stroke();
    });

    // Dekorasi dinding kiri (x=0)
    wallPlane('L', () => {
      G.fillStyle = '#1e293b'; G.fillRect(0, WALL_H - 1.05, D, 1.05);
      G.fillStyle = '#f59e0b'; G.fillRect(0, WALL_H - 1.08, D, 0.05);

      [[1.5, 3.4], [4.5, 6.4]].forEach(([y0, y1]) => {
        const u0 = D - y1, w = y1 - y0;
        G.fillStyle = '#fef08a'; rrect(u0 - 0.08, 0.72, w + 0.16, 1.62, 0.06); G.fill();
        const g = G.createLinearGradient(u0, 0.82, u0 + w, 2.22);
        g.addColorStop(0, '#bae6fd'); g.addColorStop(0.5, '#e0f2fe'); g.addColorStop(1, '#7dd3fc');
        G.fillStyle = g; rrect(u0, 0.82, w, 1.42, 0.04); G.fill();
        G.fillStyle = 'rgba(255,255,255,.55)';
        G.beginPath(); G.moveTo(u0 + 0.15, 0.82); G.lineTo(u0 + 0.48, 0.82); G.lineTo(u0 + 0.1, 2.24); G.lineTo(u0, 2.24); G.lineTo(u0, 1.3); G.closePath(); G.fill();
      });

      const open = state.doorOpen;
      G.fillStyle = '#090d16'; G.fillRect(6.9, 0.6, 1.2, 2.8);
      const pw = 1.1 * (1 - open * 0.85);
      G.fillStyle = '#7c2d12'; G.fillRect(6.95 + (1.1 - pw), 0.65, pw, 2.72);
      G.fillStyle = '#bae6fd'; G.fillRect(7.08 + (1.1 - pw), 0.85, Math.max(0, pw - 0.24), 1.05);
      G.fillStyle = '#090d16'; rrect(8.2, 1.1, 0.85, 0.42, 0.05); G.fill();
      wtext('OPEN', 8.62, 1.41, 0.24, '#f43f5e', 'center', '900');

      G.fillStyle = '#090d16'; rrect(1.0, 0.48, 4.6, 0.72, 0.08); G.fill();
      wtext('MAKAN • NGOPI • GAME', 3.3, 0.96, 0.28, '#a78bfa', 'center', '900');

      G.fillStyle = '#1c1917'; rrect(1.1, 1.4, 2.1, 1.1, 0.06); G.fill();
      G.strokeStyle = '#f59e0b'; G.lineWidth = 0.03; rrect(1.1, 1.4, 2.1, 1.1, 0.06); G.stroke();
      wtext('MENU KOPI', 2.15, 1.72, 0.2, '#fbbf24', 'center', '900');
      wtext('KOPI • TEH • MIE', 2.15, 2.12, 0.14, '#fef3c7', 'center', '700');
    });
  }

  function drawBubble(sx, sy, text, color) {
    G.save();
    const fs = 11;
    G.font = `700 ${fs}px system-ui, -apple-system, sans-serif`;
    const maxW = Math.min(180, state.w * 0.55);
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
    const [sx, sy] = P(a.x, a.y, a.act === 'sleep' ? 1.15 : a.sitting ? 1.95 : 2.2);
    G.save();
    G.font = '800 9px system-ui, sans-serif';
    const actBadge = a.act === 'pray' ? ' • Sholat' : a.act === 'sleep' ? ' • Tidur' : a.act === 'game' ? ' • Game' : a.act === 'eat' ? ' • Makan/Ngopi' : '';
    const t1 = a.name, t2 = a.role + actBadge;
    const w = Math.max(G.measureText(t1).width, G.measureText(t2).width * 0.9) + 10;
    G.fillStyle = 'rgba(10,12,18,0.82)'; rrect(sx - w / 2, sy - 22, w, 21, 6); G.fill();
    G.textAlign = 'center'; G.textBaseline = 'middle';
    G.fillStyle = '#fff'; G.fillText(t1, sx, sy - 15);
    G.font = '700 7.5px system-ui, sans-serif'; G.fillStyle = a.look.shirt === '#f8fafc' ? '#fbbf24' : a.look.shirt; G.fillText(t2, sx, sy - 6);
    G.restore();
    return sy - 22;
  }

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

    for (const a of api.actors) {
      a.update(dt);
      if (a.customer) {
        const nearDoor = Math.hypot(a.x - SPOTS.door.x, a.y - SPOTS.door.y) < 0.9;
        const target = a.leaving ? (nearDoor ? 0 : 1) : 1;
        a.alpha += (target - a.alpha) * Math.min(1, dt * 5);
      }
      if (a.cape && a.cutting && Math.random() < dt * 14) api.dust(a.x + (Math.random() - 0.5) * 0.4, a.y + (Math.random() - 0.5) * 0.4, 1.7, a.look.hair);
      if (a.act === 'sleep' && Math.random() < dt * 0.7) api.floater(a, 'Zzz', '#93c5fd', 1.2);
    }
    for (let i = state.parts.length - 1; i >= 0; i--) {
      const p = state.parts[i]; p.t += dt; p.vz -= 3.2 * dt; p.z += p.vz * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.z < 0.02) { p.z = 0.02; p.vz = 0; p.vx = p.vy = 0; }
      if (p.t > p.life + 0.8) state.parts.splice(i, 1);
    }
    for (let i = state.floaters.length - 1; i >= 0; i--) {
      const f = state.floaters[i]; f.t += dt; if (f.t > 2.6) state.floaters.splice(i, 1);
    }
    cam.S += (state.baseS * state.zoom - cam.S) * Math.min(1, dt * 6);
  }

  const camC = { x: W / 2, y: D / 2, z: (WALL_H - 0.4) / 2 };
  function render() {
    G = ctx;
    ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
    ctx.clearRect(0, 0, state.w, state.h);

    let tx = W / 2, ty = D / 2, tz = (WALL_H - 0.4) / 2;
    if (state.zoom > 1.05 && state.focus) { tx = state.focus.x; ty = state.focus.y; tz = 0.9; }
    camC.x += (tx - camC.x) * 0.08; camC.y += (ty - camC.y) * 0.08; camC.z += (tz - camC.z) * 0.08;
    cam.ox = state.w / 2 - (camC.x - camC.y) * cam.S + state.panX;
    cam.oy = state.h / 2 - ((camC.x + camC.y) * cam.S) / 2 + camC.z * cam.S * ZK + state.panY;

    drawFloorAndWalls();

    const [mx, my] = P(18.1, 9.7, 0.02);
    ctx.save();
    ctx.font = `900 ${Math.max(8, cam.S * 0.52)}px system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(254, 243, 199, 0.9)';
    ctx.textAlign = 'center';
    ctx.fillText('🕌 MUSHOLA', mx, my);
    ctx.restore();

    for (const a of api.actors) {
      if (a.act === 'sleep') continue;
      const [sx, sy] = P(a.x, a.y, 0);
      ctx.globalAlpha = 0.24 * a.alpha; ctx.fillStyle = '#000';
      ctx.beginPath(); ctx.ellipse(sx, sy, cam.S * 0.42, cam.S * 0.2, 0, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
    }

    const list = items.slice();
    for (const a of api.actors) {
      if (a.alpha < 0.02) continue;
      const r = 0.28;
      list.push({
        x0: a.x - r, x1: a.x + r, y0: a.y - r, y1: a.y + r, z0: a.act === 'sleep' ? 0.52 : a.sitting ? 0.5 : 0, z1: 2.1, actor: a,
        draw: () => {
          ctx.globalAlpha = a.alpha;
          for (const p of buildParts(a, state.t)) box(p.x, p.y, p.z, p.dx, p.dy, p.dz, p.color, !p.noEdge);
          ctx.globalAlpha = 1;
        },
      });
    }
    for (const it of sortItems(list)) it.draw();

    for (const p of state.parts) {
      const [sx, sy] = P(p.x, p.y, p.z);
      ctx.globalAlpha = Math.max(0, 1 - Math.max(0, p.t - p.life) / 0.8);
      ctx.fillStyle = p.color; ctx.fillRect(sx - 1.4, sy - 1.4, 2.8, 2.8);
      ctx.globalAlpha = 1;
    }

    const all = api.actors.filter((a) => a.alpha > 0.3);
    all.sort((p, q) => p.x + p.y - (q.x + q.y));
    for (const a of all) {
      let topY = P(a.x, a.y, a.act === 'sleep' ? 1.15 : a.sitting ? 1.95 : 2.2)[1];
      if (a.tag) topY = drawTag(a);
      if (a.bubble) {
        const [sx] = P(a.x, a.y, 2);
        drawBubble(sx, topY - 1, a.bubble.text, a.look.shirt === '#f8fafc' ? '#f59e0b' : a.look.shirt);
      }
    }

    for (const f of state.floaters) {
      const [sx, sy] = P(f.x, f.y, f.z + f.t * 0.45);
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, 2.4 - f.t));
      ctx.font = '900 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.75)';
      ctx.strokeText(f.text, sx, sy - 20); ctx.fillStyle = f.color; ctx.fillText(f.text, sx, sy - 20);
      ctx.restore();
    }
  }

  function frame(ts) {
    if (state.dead) return;
    const dt = Math.min(0.05, state.last ? (ts - state.last) / 1000 : 0.016);
    state.last = ts;
    update(dt);
    render();
    state.raf = requestAnimationFrame(frame);
  }
  state.raf = requestAnimationFrame(frame);

  function hit(px, py) {
    const c = api.actors.filter((a) => a.key && a.alpha > 0.3).sort((p, q) => q.x + q.y - (p.x + p.y));
    for (const a of c) {
      const [sx, sy0] = P(a.x, a.y, 0), sy1 = P(a.x, a.y, 2.1)[1];
      if (Math.abs(px - sx) < cam.S * 0.65 && py > sy1 - 26 && py < sy0 + cam.S * 0.35) return a;
    }
    return null;
  }
  const rect = () => canvas.getBoundingClientRect();
  const down = (e) => { const r = rect(); state.drag = { x: e.clientX, y: e.clientY, px: e.clientX - r.left, py: e.clientY - r.top, moved: false, pan0: [state.panX, state.panY] }; try { canvas.setPointerCapture(e.pointerId); } catch (_) {} };
  const move = (e) => {
    const d = state.drag; if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (Math.hypot(dx, dy) > 6) d.moved = true;
    if (d.moved && state.zoom > 1.02) { state.panX = d.pan0[0] + dx; state.panY = d.pan0[1] + dy; }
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
