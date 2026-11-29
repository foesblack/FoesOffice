import type Phaser from "phaser";
import type { TaskEvent } from "@/lib/events";
import type { OfficeSnapshot } from "@/lib/office";
import { buildLayout, iso, pathLength, route, worldBounds, type OfficeLayout, type Pt } from "./layout";

// Kantor Virtual isometrik. Seluruh grafis digambar dengan bentuk sederhana (tanpa aset),
// desain orisinal. Animasi hanya dipicu oleh snapshot dan kejadian dari backend.

type PhaserNS = typeof Phaser;
type Tone = "plain" | "ok" | "warn" | "info" | "report" | "typing";

export const LEADER_ID = "__leader__";

export interface OfficeAgentInfo {
  roleKey: string;
  name: string;
}

export interface OfficeCallbacks {
  onTap: (actorId: string) => void;
  onActorState: (actorId: string, label: string) => void;
}

export interface OfficeController {
  build(agents: OfficeAgentInfo[], workspaceName: string): void;
  applySnapshot(s: OfficeSnapshot): void;
  playEvent(e: TaskEvent): Promise<void>;
  setSpeed(mult: number): void;
  /** Posisi avatar di layar (piksel relatif kanvas) — dipakai uji otomatis untuk mengetuk avatar. */
  actorScreen(id: string): { x: number; y: number } | null;
  destroy(): void;
}

const PALETTE = [
  { main: 0x5d7a1e, light: 0xeef3dc, hair: 0x3b2a1e, skin: 0xf2c9a0 },
  { main: 0xb23a5e, light: 0xfbe4ea, hair: 0x1f1b24, skin: 0xe8b48f },
  { main: 0x5a3fb8, light: 0xecebfd, hair: 0x6b3b1d, skin: 0xf5d2b0 },
  { main: 0x23708c, light: 0xe3f1f6, hair: 0x2a2320, skin: 0xd9a37e },
  { main: 0x946112, light: 0xfbf0d9, hair: 0x4a3426, skin: 0xf0c49c },
];
const INK = 0x2a2a28;
const FONT = "Rubik, system-ui, sans-serif";
const MONO = "'JetBrains Mono', ui-monospace, monospace";

const toneStyle: Record<Tone, { bg: number; border: number; text: string }> = {
  plain: { bg: 0xfffaf0, border: INK, text: "#2a2a28" },
  typing: { bg: 0xfffaf0, border: INK, text: "#2a2a28" },
  ok: { bg: 0xe9f5ec, border: 0x2b7a3c, text: "#2b7a3c" },
  warn: { bg: 0xfbe9e7, border: 0xc8453a, text: "#b3362c" },
  info: { bg: 0xfbf2dc, border: 0xc28a1f, text: "#8a5f0d" },
  report: { bg: 0xf3e3a6, border: INK, text: "#2a2a28" },
};

const clip = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

// Palet ruangan untuk tema terang dan gelap. Warna avatar & meja sama di kedua tema.
const ROOM = {
  light: { bg: "#efe6d2", floorA: 0xe6cfa2, floorB: 0xecd8ae, floorLine: 0xc9ad78, wallL: 0xeee2c6, wallR: 0xf6eedb, baseL: 0xd7c296, baseR: 0xdfcca2, window: 0xcfe6ee, frame: 0xfdf9ef, lounge: 0xdcd7f7, loungeLine: 0xb9b2ef, leaderRug: 0xf3e3a6, rugs: [0xeef3dc, 0xfbe4ea, 0xecebfd, 0xe3f1f6, 0xfbf0d9] },
  dark: { bg: "#22201c", floorA: 0x3a332a, floorB: 0x403830, floorLine: 0x544a3c, wallL: 0x37322b, wallR: 0x3f3a32, baseL: 0x2b2722, baseR: 0x302b25, window: 0x3b5866, frame: 0x55504a, lounge: 0x343054, loungeLine: 0x4a4280, leaderRug: 0x4a3f1c, rugs: [0x2f3a20, 0x45283a, 0x332e5c, 0x213c47, 0x45391d] },
};

export function createOffice(P: PhaserNS, parent: HTMLElement, cb: OfficeCallbacks, opts: { dark?: boolean } = {}): Promise<OfficeController> {
  const theme = opts.dark ? ROOM.dark : ROOM.light;
  return new Promise((resolve) => {
    class OfficeScene extends P.Scene {
      constructor() {
        super("kantor");
      }
      create() {
        resolve(makeController(P, this, cb, theme));
      }
    }
    // Kanvas dirender sesuai kepadatan piksel layar (tajam di HP), ukuran CSS mengikuti wadah.
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const size = () => ({ w: Math.max(1, Math.round(parent.clientWidth * dpr)), h: Math.max(1, Math.round(parent.clientHeight * dpr)) });
    const s0 = size();
    const game = new P.Game({
      type: P.AUTO,
      parent,
      backgroundColor: theme.bg,
      banner: false,
      scale: { mode: P.Scale.NONE, width: s0.w, height: s0.h, zoom: 1 / dpr },
      render: { antialias: true },
      scene: OfficeScene,
    });
    const ro = new ResizeObserver(() => {
      const s = size();
      if (s.w !== game.scale.width || s.h !== game.scale.height) {
        game.scale.resize(s.w, s.h);
        game.scale.setZoom(1 / dpr);
      }
    });
    ro.observe(parent);
    game.events.once("destroy", () => ro.disconnect());
    (game as Phaser.Game & { __dpr?: number }).__dpr = dpr;
  });
}

interface Actor {
  id: string;
  name: string;
  isLeader: boolean;
  root: Phaser.GameObjects.Container;
  figure: Phaser.GameObjects.Container;
  legs: Phaser.GameObjects.Graphics;
  armL: Phaser.GameObjects.Graphics;
  armR: Phaser.GameObjects.Graphics;
  face: Phaser.GameObjects.Graphics;
  backHead: Phaser.GameObjects.Graphics;
  doc: Phaser.GameObjects.Graphics;
  bubble: Phaser.GameObjects.Container | null;
  bubbleTween: Phaser.Tweens.Tween | null;
  typing: Phaser.Tweens.Tween[];
  typingSince: number;
  at: Pt;
  seated: boolean;
  home: Pt; // tempat santai
  label: string;
}

interface DeskView {
  screen: Phaser.GameObjects.Graphics;
  doc: Phaser.GameObjects.Graphics;
  flicker: Phaser.Tweens.Tween | null;
  drawScreen: (on: boolean) => void;
}

function makeController(P: PhaserNS, scene: Phaser.Scene, cb: OfficeCallbacks, T: (typeof ROOM)["light"]): OfficeController {
  let layout: OfficeLayout = buildLayout([]);
  let speed = 1;
  let objects: Phaser.GameObjects.GameObject[] = [];
  let actors = new Map<string, Actor>();
  let desks = new Map<string, DeskView>();
  let board: { report: Phaser.GameObjects.Container; baseY: number; glow: Phaser.Tweens.Tween | null } | null = null;
  let lastSteps: string[] = [];
  let destroyed = false;

  const keep = <T extends Phaser.GameObjects.GameObject>(o: T): T => {
    objects.push(o);
    return o;
  };

  // ---------- Kamera ----------
  // Label & gelembung diperbesar saat kantor diperkecil agar tetap terbaca di layar sempit.
  let uiScale = 1;
  const uiObjects = new Set<Phaser.GameObjects.Container>();
  const dpr = (scene.game as Phaser.Game & { __dpr?: number }).__dpr ?? 1;

  function fit() {
    const cam = scene.cameras.main;
    const b = worldBounds(layout);
    const w = scene.scale.width;
    const h = scene.scale.height;
    const zoom = Math.min(w / (b.maxX - b.minX), h / (b.maxY - b.minY), 1.7);
    cam.setZoom(zoom);
    uiScale = Math.min(1.7, Math.max(1, (0.95 * dpr) / zoom));
    for (const o of uiObjects) if (o.active) o.setScale(uiScale);
    cam.centerOn((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2);
  }
  scene.scale.on("resize", fit);

  // ---------- Util gambar ----------
  const v = (x: number, y: number) => new P.Math.Vector2(x, y);
  const pts = (list: Pt[], lift = 0) =>
    list.map((p) => {
      const s = iso(p.gx, p.gy);
      return v(s.x, s.y - lift);
    });

  function box(g: Phaser.GameObjects.Graphics, gx: number, gy: number, w: number, d: number, h: number, top: number, left: number, right: number, z = 0) {
    const A = { gx, gy };
    const B = { gx: gx + w, gy };
    const C = { gx: gx + w, gy: gy + d };
    const D = { gx, gy: gy + d };
    g.fillStyle(left, 1).fillPoints([...pts([D, C], z), ...pts([C, D], z + h)], true);
    g.fillStyle(right, 1).fillPoints([...pts([B, C], z), ...pts([C, B], z + h)], true);
    g.fillStyle(top, 1).fillPoints(pts([A, B, C, D], z + h), true);
    g.lineStyle(1.2, 0x000000, 0.12).strokePoints(pts([A, B, C, D], z + h), true);
  }

  const depthAt = (gx: number, gy: number) => iso(gx, gy).y;

  function text(x: number, y: number, str: string, size: number, color: string, mono = false, bold = true) {
    return scene.add
      .text(x, y, str, { fontFamily: mono ? MONO : FONT, fontSize: `${size}px`, color, fontStyle: bold ? "bold" : "normal", resolution: 3 })
      .setOrigin(0.5);
  }

  function pill(x: number, y: number, str: string, bg: number, fg: string, size = 10, mono = true) {
    const t = text(0, 0, str, size, fg, mono);
    const w = t.width + 14;
    const h = t.height + 6;
    const g = scene.add.graphics();
    g.fillStyle(bg, 1).fillRoundedRect(-w / 2, -h / 2, w, h, h / 2);
    return scene.add.container(x, y, [g, t]);
  }

  // ---------- Ruangan ----------
  function drawRoom(workspaceName: string) {
    const W = layout.width;
    const H = layout.height;
    const floor = keep(scene.add.graphics()).setDepth(-100000);
    for (let x = 0; x < W; x++) {
      for (let y = 0; y < H; y++) {
        floor.fillStyle((x + y) % 2 ? T.floorA : T.floorB, 1).fillPoints(pts([{ gx: x, gy: y }, { gx: x + 1, gy: y }, { gx: x + 1, gy: y + 1 }, { gx: x, gy: y + 1 }]), true);
      }
    }
    floor.lineStyle(1, T.floorLine, 0.35);
    for (let x = 0; x <= W; x++) floor.strokePoints(pts([{ gx: x, gy: 0 }, { gx: x, gy: H }]));
    for (let y = 0; y <= H; y++) floor.strokePoints(pts([{ gx: 0, gy: y }, { gx: W, gy: y }]));

    // Dinding belakang
    const wall = keep(scene.add.graphics()).setDepth(-90000);
    const WH = 118;
    wall.fillStyle(T.wallL, 1).fillPoints([...pts([{ gx: 0, gy: H }, { gx: 0, gy: 0 }]), ...pts([{ gx: 0, gy: 0 }, { gx: 0, gy: H }], WH)], true);
    wall.fillStyle(T.wallR, 1).fillPoints([...pts([{ gx: 0, gy: 0 }, { gx: W, gy: 0 }]), ...pts([{ gx: W, gy: 0 }, { gx: 0, gy: 0 }], WH)], true);
    wall.fillStyle(T.baseL, 1).fillPoints([...pts([{ gx: 0, gy: H }, { gx: 0, gy: 0 }]), ...pts([{ gx: 0, gy: 0 }, { gx: 0, gy: H }], 9)], true);
    wall.fillStyle(T.baseR, 1).fillPoints([...pts([{ gx: 0, gy: 0 }, { gx: W, gy: 0 }]), ...pts([{ gx: W, gy: 0 }, { gx: 0, gy: 0 }], 9)], true);
    wall.lineStyle(6, 0xb88b4f, 1).strokePoints(pts([{ gx: 0, gy: H }, { gx: 0, gy: 0 }, { gx: W, gy: 0 }], WH));
    // Jendela di dinding kanan-belakang
    for (let x = 1.2; x < W - 1.5; x += 3.2) {
      wall.fillStyle(T.window, 1).fillPoints([...pts([{ gx: x, gy: 0 }, { gx: x + 1.8, gy: 0 }], 40), ...pts([{ gx: x + 1.8, gy: 0 }, { gx: x, gy: 0 }], 96)], true);
      wall.lineStyle(3, T.frame, 1).strokePoints([...pts([{ gx: x, gy: 0 }, { gx: x + 1.8, gy: 0 }], 40), ...pts([{ gx: x + 1.8, gy: 0 }, { gx: x, gy: 0 }], 96)], true);
      wall.lineStyle(2, T.frame, 1).strokePoints(pts([{ gx: x + 0.9, gy: 0 }], 40).concat(pts([{ gx: x + 0.9, gy: 0 }], 96)));
    }
    // Rak buku di dinding kiri-belakang
    for (let y = 2; y < H - 2; y += 4) {
      wall.fillStyle(0xb88b4f, 1).fillPoints([...pts([{ gx: 0, gy: y + 1.6 }, { gx: 0, gy: y }], 52), ...pts([{ gx: 0, gy: y }, { gx: 0, gy: y + 1.6 }], 56)], true);
      const books = [0x5a3fb8, 0xb23a5e, 0x5d7a1e, 0x23708c, 0x946112];
      for (let i = 0; i < 6; i++) {
        wall.fillStyle(books[i % books.length], 1).fillPoints([...pts([{ gx: 0, gy: y + 0.2 + i * 0.22 }, { gx: 0, gy: y + 0.36 + i * 0.22 }], 56), ...pts([{ gx: 0, gy: y + 0.36 + i * 0.22 }, { gx: 0, gy: y + 0.2 + i * 0.22 }], 72 + (i % 3) * 4)], true);
      }
    }
    const top = iso(W / 2, 0);
    keep(pill(top.x, top.y - WH - 16, `KANTOR · ${clip(workspaceName.toUpperCase(), 28)}`, INK, "#f3e3a6", 12)).setDepth(-80000);

    // Area santai (depan kanan)
    const A = layout.lounge.area;
    const Z = layout.lounge.size;
    const rug = keep(scene.add.graphics()).setDepth(-50000);
    rug.fillStyle(T.lounge, 1).fillPoints(pts([{ gx: A.gx, gy: A.gy }, { gx: A.gx + Z.gx, gy: A.gy }, { gx: A.gx + Z.gx, gy: A.gy + Z.gy }, { gx: A.gx, gy: A.gy + Z.gy }]), true);
    rug.lineStyle(2, T.loungeLine, 1).strokePoints(pts([{ gx: A.gx + 0.2, gy: A.gy + 0.2 }, { gx: A.gx + Z.gx - 0.2, gy: A.gy + 0.2 }, { gx: A.gx + Z.gx - 0.2, gy: A.gy + Z.gy - 0.2 }, { gx: A.gx + 0.2, gy: A.gy + Z.gy - 0.2 }]), true);
    const S = layout.lounge.sofa;
    const sofa = keep(scene.add.graphics()).setDepth(depthAt(S.gx + 0.9, S.gy + 2.2));
    box(sofa, S.gx, S.gy, 0.85, 2.2, 15, 0xc9c3f3, 0xa79fe6, 0x8f86d9);
    box(sofa, S.gx + 0.55, S.gy, 0.3, 2.2, 32, 0xb9b2ef, 0x9c93e2, 0x8a80d6);
    const machine = keep(scene.add.graphics()).setDepth(depthAt(W - 0.3, 1.2));
    box(machine, W - 0.9, 0.35, 0.6, 0.8, 32, 0xd7c296, 0xb88b4f, 0xa07440);
    box(machine, W - 0.8, 0.45, 0.4, 0.35, 22, 0x3a3b3d, 0x2a2a28, 0x1f1f1d, 32);
    plant(0.55, H - 0.55);
    plant(W - 0.55, H - 0.55);
    plant(W - 0.55, 2.0);
    const sign = iso(A.gx + Z.gx / 2, A.gy + Z.gy);
    keep(pill(sign.x, sign.y + 4, "AREA SANTAI", 0x7c6bd6, "#ffffff", 10)).setDepth(-49000);
  }

  function plant(gx: number, gy: number) {
    const g = keep(scene.add.graphics()).setDepth(depthAt(gx + 0.3, gy + 0.3));
    box(g, gx - 0.25, gy - 0.25, 0.5, 0.5, 18, 0xc77b4b, 0xa8603a, 0x8f4f2e);
    const c = iso(gx, gy);
    g.fillStyle(0x5d8a3a, 1).fillCircle(c.x - 8, c.y - 30, 11).fillCircle(c.x + 8, c.y - 32, 11);
    g.fillStyle(0x6fa046, 1).fillCircle(c.x, c.y - 42, 12);
  }

  function drawDesk(roleKey: string, idx: number, d: OfficeLayout["desks"][number] | OfficeLayout["leader"], big: boolean, name: string) {
    const col = PALETTE[idx % PALETTE.length];
    const { gx, gy } = d.desk;
    const w = big ? 1.7 : 1.2;
    const dd = big ? 0.85 : 0.7;
    const rug = keep(scene.add.graphics()).setDepth(-60000);
    rug.fillStyle(big ? T.leaderRug : T.rugs[idx % T.rugs.length], 1).fillPoints(pts([{ gx: gx - 0.6, gy: gy - 0.4 }, { gx: gx + w + 0.6, gy: gy - 0.4 }, { gx: gx + w + 0.6, gy: gy + 2.1 }, { gx: gx - 0.6, gy: gy + 2.1 }]), true);

    const chair = keep(scene.add.graphics()).setDepth(depthAt(d.seat.gx, d.seat.gy) - 1);
    box(chair, d.seat.gx - 0.25, d.seat.gy - 0.2, 0.5, 0.45, 12, 0x3a3b3d, 0x2a2a28, 0x1f1f1d);
    box(chair, d.seat.gx - 0.25, d.seat.gy + 0.15, 0.5, 0.12, 26, 0x4a4b4e, 0x3a3b3d, 0x2a2a28, 12);

    const g = keep(scene.add.graphics()).setDepth(depthAt(gx + w, gy + dd));
    const top = big ? 0xa8724a : 0xe2b97a;
    box(g, gx, gy, w, dd, 22, top, big ? 0x7a4b2a : 0xc79a5b, big ? 0x6a3f22 : 0xb3864a);
    box(g, gx + 0.3, gy + 0.05, big ? 1.1 : 0.6, 0.14, 26, 0x3a3b3d, 0x2a2a28, 0x232322, 22);
    // Papan nama
    const c = iso(gx + w / 2, gy + dd);
    // Papan nama di belakang meja (di atas monitor) agar tidak bertumpuk dengan label avatar.
    const back = iso(gx + w / 2, gy);
    const plate = keep(pill(back.x, back.y - 62, big ? "LEADER" : clip(name, 16), big ? 0xb88b4f : col.main, "#ffffff", 10));
    uiObjects.add(plate);
    plate.setDepth(depthAt(gx, gy) - 1);

    const screen = keep(scene.add.graphics()).setDepth(depthAt(gx + w, gy + dd) + 0.5);
    const sx = gx + 0.36;
    const sw = (big ? 1.1 : 0.6) - 0.12;
    const drawScreen = (on: boolean) => {
      screen.clear();
      screen.fillStyle(on ? 0x9fd8f5 : 0x2f3a4a, 1).fillPoints([...pts([{ gx: sx, gy: gy + 0.19 }, { gx: sx + sw, gy: gy + 0.19 }], 26), ...pts([{ gx: sx + sw, gy: gy + 0.19 }, { gx: sx, gy: gy + 0.19 }], 44)], true);
      if (on) {
        screen.fillStyle(0xffffff, 0.8);
        for (let i = 0; i < 3; i++) {
          screen.fillPoints([...pts([{ gx: sx + 0.06, gy: gy + 0.19 }, { gx: sx + sw * (0.5 + 0.15 * i), gy: gy + 0.19 }], 30 + i * 4), ...pts([{ gx: sx + sw * (0.5 + 0.15 * i), gy: gy + 0.19 }, { gx: sx + 0.06, gy: gy + 0.19 }], 31.5 + i * 4)], true);
        }
      }
    };
    drawScreen(false);

    const doc = keep(scene.add.graphics()).setDepth(depthAt(gx + w, gy + dd) + 0.6);
    const dc = iso(d.docAt.gx, d.docAt.gy);
    doc.fillStyle(0xffffff, 1).fillPoints([v(dc.x - 9, dc.y - 22), v(dc.x + 2, dc.y - 27), v(dc.x + 11, dc.y - 22), v(dc.x, dc.y - 17)], true);
    doc.lineStyle(1, 0x7c6bd6, 1).strokePoints([v(dc.x - 5, dc.y - 22), v(dc.x + 3, dc.y - 25)]);
    doc.setVisible(false);

    desks.set(roleKey, { screen, doc, flicker: null, drawScreen });

    // Ketuk meja = ketuk agen
    const hit = keep(scene.add.zone(c.x, c.y - 22, 70, 50)).setInteractive({ useHandCursor: true });
    hit.on("pointerdown", () => cb.onTap(roleKey));
  }

  // Laporan melayang di atas meja Leader, muncul saat laporan siap.
  function drawReport() {
    const at = layout.leader.report;
    const c = iso(at.gx, at.gy);
    const paper = scene.add.graphics();
    paper.fillStyle(0xffffff, 1).fillRoundedRect(-17, -22, 34, 42, 4);
    paper.lineStyle(2, INK, 1).strokeRoundedRect(-17, -22, 34, 42, 4);
    paper.fillStyle(0xe0b232, 1).fillRect(-17, -22, 34, 8);
    paper.lineStyle(2, 0x7c6bd6, 1);
    for (let i = 0; i < 4; i++) paper.strokePoints([v(-11, -6 + i * 7), v(11 - (i % 2) * 8, -6 + i * 7)]);
    const tag = pill(0, -36, "LAPORAN", 0xc28a1f, "#ffffff", 10);
    const report = keep(scene.add.container(c.x, c.y - 92, [paper, tag]));
    report.setDepth(900000).setVisible(false);
    report.setSize(50, 70).setInteractive({ useHandCursor: true });
    report.on("pointerdown", () => cb.onTap(LEADER_ID));
    board = { report, baseY: report.y, glow: null };
  }

  // ---------- Avatar ----------
  function makeActor(id: string, name: string, idx: number, isLeader: boolean, home: Pt): Actor {
    const col = isLeader ? { main: 0x2a2a28, light: 0xf3e3a6, hair: 0x1b1714, skin: 0xf0c49c } : PALETTE[idx % PALETTE.length];
    const s = iso(home.gx, home.gy);
    const shadow = scene.add.graphics().fillStyle(0x000000, 0.18).fillEllipse(0, 0, 28, 11);
    const legs = scene.add.graphics().fillStyle(0x3b3540, 1).fillRoundedRect(-7, -15, 5, 15, 2).fillRoundedRect(2, -15, 5, 15, 2);
    const torso = scene.add.graphics();
    torso.fillStyle(col.main, 1).fillRoundedRect(-11, -37, 22, 25, 8);
    torso.fillStyle(isLeader ? 0xffffff : col.light, 1).fillTriangle(-5, -37, 5, -37, 0, -30);
    if (isLeader) {
      torso.fillStyle(0xe0b232, 1).fillTriangle(-2, -31, 2, -31, 0, -20);
      torso.fillStyle(0xe0b232, 1).fillCircle(6, -27, 2.6);
    }
    const armL = scene.add.graphics().fillStyle(col.main, 1).fillRoundedRect(-15, -34, 5, 16, 2.5).fillStyle(col.skin, 1).fillCircle(-12.5, -18, 2.8);
    const armR = scene.add.graphics().fillStyle(col.main, 1).fillRoundedRect(10, -34, 5, 16, 2.5).fillStyle(col.skin, 1).fillCircle(12.5, -18, 2.8);
    const face = scene.add.graphics();
    face.fillStyle(col.hair, 1).fillCircle(0, -48, 12.5);
    face.fillStyle(col.skin, 1).fillCircle(0, -45, 10.5);
    face.fillStyle(col.hair, 1).fillEllipse(0, -53, 22, 9);
    face.fillStyle(INK, 1).fillCircle(-3.8, -45, 1.7).fillCircle(3.8, -45, 1.7);
    face.fillStyle(0xf09aa8, 0.7).fillCircle(-6.5, -41, 2).fillCircle(6.5, -41, 2);
    if (isLeader) face.fillStyle(0xe0b232, 1).fillTriangle(-6, -59, -2, -66, 2, -59).fillTriangle(-2, -59, 2, -67, 6, -59);
    const backHead = scene.add.graphics().fillStyle(col.hair, 1).fillCircle(0, -47, 12);
    if (isLeader) backHead.fillStyle(0xe0b232, 1).fillTriangle(-6, -58, -2, -65, 2, -58).fillTriangle(-2, -58, 2, -66, 6, -58);
    backHead.setVisible(false);
    const doc = scene.add.graphics();
    doc.fillStyle(0xffffff, 1).fillRoundedRect(-9, -30, 18, 13, 2).lineStyle(1.2, 0x7c6bd6, 1);
    doc.strokePoints([v(-5, -26), v(5, -26)]).strokePoints([v(-5, -22), v(3, -22)]);
    doc.lineStyle(1.5, INK, 1).strokeRoundedRect(-9, -30, 18, 13, 2);
    doc.setVisible(false);
    const figure = scene.add.container(0, 0, [legs, armL, torso, armR, face, backHead, doc]);
    const lbl = pill(0, 15, isLeader ? "Leader" : clip(name, 14), isLeader ? INK : col.main, isLeader ? "#f3e3a6" : "#ffffff", 11);
    uiObjects.add(lbl);
    const hit = scene.add.zone(0, -26, 36, 64).setInteractive({ useHandCursor: true });
    const root = keep(scene.add.container(s.x, s.y, [shadow, figure, lbl, hit]));
    root.setDepth(s.y);
    hit.on("pointerdown", () => cb.onTap(id));
    const a: Actor = { id, name, isLeader, root, figure, legs, armL, armR, face, backHead, doc, bubble: null, bubbleTween: null, typing: [], typingSince: 0, at: { ...home }, seated: false, home, label: "" };
    return a;
  }

  function setLabel(a: Actor, label: string) {
    if (a.label === label) return;
    a.label = label;
    cb.onActorState(a.id, label);
  }

  function placeAt(a: Actor, p: Pt) {
    const s = iso(p.gx, p.gy);
    a.root.setPosition(s.x, s.y);
    a.at = { ...p };
    a.root.setDepth(s.y + (a.seated ? 10 : 0));
  }

  function setSeated(a: Actor, seated: boolean) {
    a.seated = seated;
    a.legs.setVisible(!seated);
    a.figure.y = seated ? 6 : 0;
    a.face.setVisible(!seated);
    a.backHead.setVisible(seated);
    a.figure.scaleX = 1;
    a.root.setDepth(a.root.y + (seated ? 10 : 0));
  }

  function say(a: Actor, msg: string | null, tone: Tone = "plain") {
    a.bubbleTween?.stop();
    a.bubbleTween = null;
    a.bubble?.destroy();
    a.bubble = null;
    if (!msg) return;
    const st = toneStyle[tone];
    const t = text(0, 0, msg, 12, st.text, false, true);
    const w = t.width + 16;
    const h = t.height + 8;
    const g = scene.add.graphics();
    g.fillStyle(st.bg, 1).fillRoundedRect(-w / 2, -h / 2, w, h, 9);
    g.lineStyle(1.6, st.border, 1).strokeRoundedRect(-w / 2, -h / 2, w, h, 9);
    g.fillStyle(st.bg, 1).fillTriangle(-5, h / 2 - 1, 5, h / 2 - 1, 0, h / 2 + 6);
    g.lineStyle(1.6, st.border, 1).strokePoints([v(-5, h / 2), v(0, h / 2 + 6), v(5, h / 2)]);
    const b = scene.add.container(a.root.x, a.root.y - (a.isLeader ? 88 : 80), [g, t]);
    b.setDepth(1_000_000);
    b.setScale(uiScale);
    a.bubble = b;
    if (tone === "typing") {
      a.bubbleTween = scene.tweens.add({ targets: t, alpha: 0.35, duration: 420, yoyo: true, repeat: -1 });
    } else if (tone === "warn" || tone === "report") {
      a.bubbleTween = scene.tweens.add({ targets: b, scale: 1.08, duration: 520, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
    }
  }

  function setTyping(a: Actor, on: boolean, deskId?: string) {
    a.typing.forEach((t) => t.stop());
    a.typing = [];
    a.armL.y = 0;
    a.armR.y = 0;
    const desk = desks.get(deskId ?? (a.isLeader ? LEADER_ID : a.id));
    if (desk) {
      desk.flicker?.stop();
      desk.flicker = null;
      desk.drawScreen(on);
    }
    if (!on) return;
    a.typingSince = scene.time.now;
    a.typing.push(scene.tweens.add({ targets: a.armL, y: -4, duration: 140, yoyo: true, repeat: -1 }));
    a.typing.push(scene.tweens.add({ targets: a.armR, y: -4, duration: 140, yoyo: true, repeat: -1, delay: 70 }));
    if (desk) desk.flicker = scene.tweens.add({ targets: desk.screen, alpha: 0.7, duration: 260, yoyo: true, repeat: -1 });
    say(a, "• • •", "typing");
  }

  const wait = (ms: number) => new Promise<void>((r) => scene.time.delayedCall(ms / speed, () => r()));

  /** Animasi mengetik selalu terlihat minimal sebentar, walau kejadian datang beruntun. */
  async function minTyping(a: Actor, ms = 1500) {
    if (!a.typing.length) return;
    const left = ms / speed - (scene.time.now - a.typingSince);
    if (left > 0) await new Promise<void>((r) => scene.time.delayedCall(left, () => r()));
  }

  function tweenTo(a: Actor, p: Pt, ms: number) {
    return new Promise<void>((resolve) => {
      const s = iso(p.gx, p.gy);
      const dx = s.x - a.root.x;
      if (Math.abs(dx) > 1) a.figure.scaleX = dx < 0 ? -1 : 1;
      scene.tweens.add({
        targets: a.root,
        x: s.x,
        y: s.y,
        duration: Math.max(60, ms / speed),
        onUpdate: () => a.root.setDepth(a.root.y),
        onComplete: () => {
          a.at = { ...p };
          resolve();
        },
      });
    });
  }

  async function walkTo(a: Actor, to: Pt, label = "Berjalan") {
    if (a.seated) await standUp(a);
    setLabel(a, label);
    const path = route(layout, a.at, to);
    const bob = scene.tweens.add({ targets: a.figure, y: -3, duration: 150 / speed, yoyo: true, repeat: -1 });
    const step = scene.tweens.add({ targets: a.legs, scaleY: 0.82, duration: 150 / speed, yoyo: true, repeat: -1 });
    for (let i = 1; i < path.length; i++) {
      const len = pathLength([path[i - 1], path[i]]);
      await tweenTo(a, path[i], (len / 3.4) * 1000);
    }
    bob.stop();
    step.stop();
    a.figure.y = 0;
    a.legs.scaleY = 1;
    a.root.setDepth(a.root.y);
  }

  async function sitDown(a: Actor) {
    await wait(120);
    setSeated(a, true);
    setLabel(a, "Duduk");
  }

  async function standUp(a: Actor) {
    setTyping(a, false);
    setSeated(a, false);
    await wait(120);
  }

  const deskOf = (roleKey: string) => layout.desks.find((d) => d.roleKey === roleKey);
  const leader = () => actors.get(LEADER_ID)!;

  function setDeskDoc(id: string, on: boolean) {
    desks.get(id)?.doc.setVisible(on);
  }

  function setReport(on: boolean) {
    if (!board) return;
    board.report.setVisible(on);
    board.glow?.stop();
    board.report.y = board.baseY;
    board.glow = on ? scene.tweens.add({ targets: board.report, y: board.report.y - 3, duration: 600, yoyo: true, repeat: -1 }) : null;
  }

  function resetAll() {
    for (const a of actors.values()) {
      a.doc.setVisible(false);
      say(a, null);
      setTyping(a, false);
    }
    for (const id of desks.keys()) setDeskDoc(id, false);
    setReport(false);
  }

  // ---------- Snapshot (tanpa animasi) ----------
  function applySnapshot(s: OfficeSnapshot) {
    resetAll();
    lastSteps = s.agents.filter((a) => a.position !== null).sort((x, y) => (x.position ?? 0) - (y.position ?? 0)).map((a) => a.roleKey);
    const L = leader();
    if (s.leader.pose === "laporan") {
      setSeated(L, false);
      placeAt(L, layout.leader.present);
      setReport(true);
      say(L, "Laporan siap · ketuk", "report");
      setLabel(L, "Laporan siap");
    } else {
      setSeated(L, true);
      placeAt(L, layout.leader.seat);
      const pose = s.leader.pose;
      if (pose === "merencanakan" || pose === "merangkum") {
        setTyping(L, true);
        setLabel(L, pose === "merencanakan" ? "Merencanakan" : "Merangkum");
      } else if (pose === "memantau") {
        say(L, "Memantau agen", "plain");
        setLabel(L, "Memantau");
      } else if (pose === "bertanya") {
        say(L, "Butuh info dari Anda", "info");
        setLabel(L, "Butuh info");
      } else if (pose === "perhatian") {
        say(L, "Perlu perhatian", "warn");
        setLabel(L, "Perlu perhatian");
      } else {
        setLabel(L, "Santai");
      }
    }
    for (const ag of s.agents) {
      const a = actors.get(ag.roleKey);
      const d = deskOf(ag.roleKey);
      if (!a || !d) continue;
      if (ag.pose === "mengetik" || ag.pose === "perhatian") {
        setSeated(a, true);
        placeAt(a, d.seat);
        if (ag.pose === "mengetik") {
          setTyping(a, true);
          setLabel(a, "Mengetik");
        } else {
          say(a, "Perlu perhatian", "warn");
          setLabel(a, "Perlu perhatian");
        }
      } else if (ag.pose === "selesai") {
        setSeated(a, false);
        placeAt(a, d.stand);
        say(a, "✓ Selesai", "ok");
        setLabel(a, "Selesai");
      } else {
        setSeated(a, false);
        placeAt(a, a.home);
        if (ag.pose === "menunggu") say(a, "Menunggu giliran", "plain");
        setLabel(a, ag.pose === "menunggu" ? "Menunggu" : "Santai");
      }
    }
  }

  // ---------- Kejadian backend → animasi ----------
  async function playEvent(e: TaskEvent) {
    const p = e.payload;
    const L = leader();
    switch (e.type) {
      case "tugas_dimulai": {
        resetAll();
        lastSteps = [];
        const back = [...actors.values()].filter((a) => !a.isLeader && (a.at.gx !== a.home.gx || a.at.gy !== a.home.gy));
        await Promise.all([
          ...back.map(async (a) => {
            await walkTo(a, a.home);
            setLabel(a, "Santai");
          }),
          (async () => {
            if (!L.seated || L.at.gx !== layout.leader.seat.gx || L.at.gy !== layout.leader.seat.gy) {
              await walkTo(L, layout.leader.seat);
              await sitDown(L);
            }
          })(),
        ]);
        say(L, `Brief baru: ${clip(p.brief ?? "", 34)}`, "plain");
        await wait(1300);
        setTyping(L, true);
        setLabel(L, "Merencanakan");
        break;
      }
      case "rencana_siap": {
        const steps = p.steps ?? [];
        lastSteps = steps.map((s) => s.role);
        await minTyping(L);
        setTyping(L, false);
        say(L, `Tim: ${clip(steps.map((s) => s.name).join(" → "), 40)}`, "plain");
        await wait(1100);
        const first = steps[0] && deskOf(steps[0].role);
        if (first) {
          L.doc.setVisible(true);
          await walkTo(L, first.visit, "Menyerahkan brief");
          say(L, `Brief untuk ${clip(steps[0].name, 16)}`, "plain");
          L.doc.setVisible(false);
          setDeskDoc(steps[0].role, true);
          await wait(800);
          await walkTo(L, layout.leader.seat);
          await sitDown(L);
        }
        say(L, "Memantau agen", "plain");
        setLabel(L, "Memantau");
        break;
      }
      case "langkah_mulai": {
        const a = p.role ? actors.get(p.role) : undefined;
        const d = p.role ? deskOf(p.role) : undefined;
        if (!a || !d) break;
        say(a, null);
        await walkTo(a, d.seat);
        await sitDown(a);
        setDeskDoc(a.id, false);
        setTyping(a, true);
        setLabel(a, "Mengetik");
        break;
      }
      case "langkah_selesai": {
        const a = p.role ? actors.get(p.role) : undefined;
        if (!a) break;
        await minTyping(a);
        setTyping(a, false);
        say(a, "✓ Selesai", "ok");
        setLabel(a, "Selesai");
        await wait(700);
        break;
      }
      case "serah_terima": {
        const from = p.fromRole ? actors.get(p.fromRole) : undefined;
        const fromDesk = p.fromRole ? deskOf(p.fromRole) : undefined;
        const to = p.role ? deskOf(p.role) : undefined;
        if (!from || !fromDesk || !to) break;
        say(from, null);
        from.doc.setVisible(true);
        await walkTo(from, to.visit, "Menyerahkan hasil");
        say(from, `Hasil → ${clip(p.name ?? "", 14)}`, "plain");
        from.doc.setVisible(false);
        setDeskDoc(to.roleKey, true);
        await wait(900);
        await walkTo(from, fromDesk.stand);
        say(from, "✓ Selesai", "ok");
        setLabel(from, "Selesai");
        break;
      }
      case "langkah_gagal": {
        const a = p.role ? actors.get(p.role) : undefined;
        if (!a) break;
        await minTyping(a);
        setTyping(a, false);
        say(a, "Perlu perhatian", "warn");
        setLabel(a, "Perlu perhatian");
        break;
      }
      case "tugas_gagal": {
        for (const a of actors.values()) if (a.typing.length) setTyping(a, false);
        for (const a of actors.values()) {
          if (!a.isLeader && a.label === "Mengetik") {
            say(a, "Perlu perhatian", "warn");
            setLabel(a, "Perlu perhatian");
          }
        }
        say(L, "Perlu perhatian", "warn");
        setLabel(L, "Perlu perhatian");
        break;
      }
      case "coba_ulang": {
        for (const a of actors.values()) if (a.label === "Perlu perhatian") say(a, null);
        say(L, "Coba ulang", "plain");
        setLabel(L, "Memantau");
        await wait(700);
        break;
      }
      case "butuh_info": {
        setTyping(L, false);
        say(L, "Butuh info dari Anda", "info");
        setLabel(L, "Butuh info");
        break;
      }
      case "laporan_siap": {
        const lastRole = lastSteps[lastSteps.length - 1];
        const a = lastRole ? actors.get(lastRole) : undefined;
        const d = lastRole ? deskOf(lastRole) : undefined;
        setTyping(L, false);
        say(L, null);
        if (a && d) {
          say(a, null);
          a.doc.setVisible(true);
          await walkTo(a, layout.leader.visit, "Menyerahkan hasil");
          say(a, "Hasil untuk Leader", "plain");
          a.doc.setVisible(false);
          setDeskDoc(LEADER_ID, true);
          await wait(800);
          void walkTo(a, d.stand).then(() => {
            say(a, "✓ Selesai", "ok");
            setLabel(a, "Selesai");
          });
        }
        setDeskDoc(LEADER_ID, false);
        L.doc.setVisible(true);
        await walkTo(L, layout.leader.present, "Menyiapkan laporan");
        L.doc.setVisible(false);
        setReport(true);
        say(L, "Laporan siap · ketuk", "report");
        setLabel(L, "Laporan siap");
        break;
      }
    }
  }

  function build(agents: OfficeAgentInfo[], workspaceName: string) {
    for (const o of objects) o.destroy();
    for (const a of actors.values()) say(a, null);
    uiObjects.clear();
    objects = [];
    actors = new Map();
    desks = new Map();
    board = null;
    scene.tweens.killAll();
    layout = buildLayout(agents.map((a) => a.roleKey));
    drawRoom(workspaceName);
    layout.desks.forEach((d, i) => drawDesk(d.roleKey, i, d, false, agents[i].name));
    drawDesk(LEADER_ID, 0, layout.leader, true, "Leader");
    drawReport();
    const L = makeActor(LEADER_ID, "Leader", 0, true, layout.leader.seat);
    actors.set(LEADER_ID, L);
    setSeated(L, true);
    setLabel(L, "Santai");
    agents.forEach((ag, i) => {
      const a = makeActor(ag.roleKey, ag.name, i, false, layout.lounge.spots[i % layout.lounge.spots.length]);
      actors.set(ag.roleKey, a);
      setLabel(a, "Santai");
    });
    fit();
  }

  // Gelembung mengikuti avatar.
  scene.events.on("update", () => {
    for (const a of actors.values()) {
      if (a.bubble) a.bubble.setPosition(a.root.x, a.root.y - (a.isLeader ? 88 : 80) * Math.min(uiScale, 1.15) + (a.seated ? 6 : 0));
    }
  });

  return {
    build,
    applySnapshot,
    playEvent: async (e) => {
      if (destroyed) return;
      await playEvent(e);
    },
    setSpeed(m) {
      speed = Math.max(0.5, Math.min(m, 6));
    },
    actorScreen(id) {
      const a = actors.get(id);
      if (!a) return null;
      const cam = scene.cameras.main;
      // Koordinat CSS relatif kanvas.
      return { x: ((a.root.x - cam.worldView.x) * cam.zoom) / dpr, y: ((a.root.y - 26 - cam.worldView.y) * cam.zoom) / dpr };
    },
    destroy() {
      destroyed = true;
      const game = (scene.game as Phaser.Game);
      game.destroy(true);
    },
  };
}
