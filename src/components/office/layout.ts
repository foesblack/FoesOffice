// Tata letak kantor isometrik. Murni matematika (tanpa Phaser) agar mudah diuji.

export const TILE_W = 64;
export const TILE_H = 32;

export interface Pt {
  gx: number;
  gy: number;
}

export function iso(gx: number, gy: number): { x: number; y: number } {
  return { x: (gx - gy) * (TILE_W / 2), y: (gx + gy) * (TILE_H / 2) };
}

export interface DeskSpot {
  roleKey: string;
  desk: Pt; // sudut belakang meja
  seat: Pt; // tempat duduk agen
  stand: Pt; // berdiri di samping meja setelah selesai
  visit: Pt; // tempat tamu berdiri saat menyerahkan hasil
  docAt: Pt; // posisi dokumen di atas meja
}

export interface OfficeLayout {
  cols: number;
  rows: number;
  width: number; // jumlah petak arah gx
  height: number; // jumlah petak arah gy
  desks: DeskSpot[];
  leader: { desk: Pt; seat: Pt; visit: Pt; docAt: Pt; present: Pt; report: Pt };
  lounge: { area: Pt; size: Pt; sofa: Pt; spots: Pt[] };
  aisles: number[]; // baris gy yang bebas rintangan
  corridors: number[]; // kolom gx yang bebas rintangan
}

export function buildLayout(roleKeys: string[]): OfficeLayout {
  const n = Math.max(roleKeys.length, 1);
  const cols = Math.min(3, Math.max(2, n));
  const rows = Math.ceil(n / cols);

  const desks: DeskSpot[] = roleKeys.map((roleKey, i) => {
    const c = i % cols;
    const r = Math.floor(i / cols);
    const gx = 1.6 + c * 2.8;
    const gy = 1.4 + r * 2.8;
    return {
      roleKey,
      desk: { gx, gy },
      seat: { gx: gx + 0.6, gy: gy + 1.25 },
      stand: { gx: gx - 0.45, gy: gy + 1.5 },
      visit: { gx: gx + 1.6, gy: gy + 1.15 },
      docAt: { gx: gx + 0.35, gy: gy + 0.45 },
    };
  });

  // Zona depan: meja Leader di kiri, area santai di kanan.
  const L = 1.4 + rows * 2.8 + 0.3;
  const leader = {
    desk: { gx: 1.4, gy: L },
    seat: { gx: 2.2, gy: L + 1.3 },
    visit: { gx: 3.5, gy: L + 1.15 },
    docAt: { gx: 1.9, gy: L + 0.5 },
    present: { gx: 0.75, gy: L + 1.55 },
    report: { gx: 2.25, gy: L + 0.4 },
  };
  const spotCount = Math.max(n, 6);
  const perRow = 6;
  const spots = Array.from({ length: spotCount }, (_, i) => ({
    gx: 5.0 + (i % perRow) * 0.95,
    gy: L + 1.0 + Math.floor(i / perRow) * 0.9,
  }));
  const width = Math.ceil(Math.max(1.6 + cols * 2.8 + 0.6, 5.0 + perRow * 0.95 + 1.6));
  const height = Math.ceil(L + 1.0 + Math.ceil(spotCount / perRow) * 0.9 + 1.4);
  const lounge = {
    area: { gx: 4.5, gy: L - 0.2 },
    size: { gx: width - 4.7, gy: height - L },
    sofa: { gx: width - 1.15, gy: L + 0.2 },
    spots,
  };

  const aisles = [...Array.from({ length: rows }, (_, r) => 1.4 + r * 2.8 + 2.05), height - 0.45];
  const corridors = [0.55, ...Array.from({ length: cols }, (_, c) => 1.6 + c * 2.8 + 2.25)];
  return { cols, rows, width, height, desks, leader, lounge, aisles, corridors };
}

const near = (a: number, b: number) => Math.abs(a - b) < 0.01;

/**
 * Rute berbentuk siku lewat lorong (aisle) dan koridor, supaya avatar tidak menembus meja.
 */
export function route(layout: OfficeLayout, from: Pt, to: Pt): Pt[] {
  const aisleFor = (gy: number) => layout.aisles.find((a) => a >= gy - 0.01) ?? layout.aisles[layout.aisles.length - 1];
  const closest = (list: number[], v: number) => list.reduce((best, x) => (Math.abs(x - v) < Math.abs(best - v) ? x : best), list[0]);

  const a1 = aisleFor(from.gy);
  const a2 = aisleFor(to.gy);
  const pts: Pt[] = [from, { gx: from.gx, gy: a1 }];
  if (!near(a1, a2)) {
    const cx = closest(layout.corridors, (from.gx + to.gx) / 2);
    pts.push({ gx: cx, gy: a1 }, { gx: cx, gy: a2 });
  }
  pts.push({ gx: to.gx, gy: a2 }, to);

  // Buang titik ganda.
  const out: Pt[] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (!last || !near(last.gx, p.gx) || !near(last.gy, p.gy)) out.push(p);
  }
  return out;
}

export function pathLength(pts: Pt[]): number {
  let d = 0;
  for (let i = 1; i < pts.length; i++) d += Math.hypot(pts[i].gx - pts[i - 1].gx, pts[i].gy - pts[i - 1].gy);
  return d;
}

/** Batas dunia dalam piksel layar, untuk menyesuaikan zoom kamera. */
export function worldBounds(layout: OfficeLayout) {
  const corners = [iso(0, 0), iso(layout.width, 0), iso(0, layout.height), iso(layout.width, layout.height)];
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  return { minX: Math.min(...xs) - 12, maxX: Math.max(...xs) + 12, minY: Math.min(...ys) - 135, maxY: Math.max(...ys) + 24 };
}
