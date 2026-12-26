import {
  createRng,
  nextFloat,
  nextInt,
  type RngState,
} from '../kernel/core/RandomGenerator';
import type { Prefs } from '../storage/schemas';

// The wallpaper is painted once per size, after that only lights, clouds and
// stars are redrawn.
type Rgb = [number, number, number];
const hex = (s: string): Rgb =>
  [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)) as Rgb;

interface Palette {
  sky: string[];
  stars: number;
  orb: {
    body: string;
    shade: string;
    r: number;
    x: number;
    y: number;
    halo: number;
  };
  ridges: string[];
  cloud: [string, string, string];
  grass: [string, string, string];
  rock: [string, string, string, string];
  tree: [string, string, string];
  trunk: string;
  wall: [string, string, string];
  roof: [string, string];
  metal: [string, string];
  window: string;
  glow: string;
  tiles: string[];
  aurora?: string;
  city?: string;
}

const PALETTES: Record<Prefs['theme'], Palette> = {
  'blue-hour': {
    sky: [
      '#0d1a3a',
      '#122350',
      '#1b3168',
      '#2a4482',
      '#43609c',
      '#6b80b0',
      '#a097b4',
      '#d9ad9f',
      '#f2c793',
    ],
    stars: 90,
    orb: {
      body: '#f5edd2',
      shade: '#d8cfb4',
      r: 13,
      x: 0.27,
      y: 0.2,
      halo: 0.5,
    },
    ridges: ['#7186b4', '#4f6699', '#34497c', '#22345f'],
    cloud: ['#cfb9c6', '#9f9dbd', '#6d7cab'],
    grass: ['#7cc387', '#4c9a72', '#2f6e61'],
    rock: ['#6d6484', '#4e4a6e', '#383859', '#262a48'],
    tree: ['#4d9a7b', '#2f7265', '#1e4d52'],
    trunk: '#4a3a45',
    wall: ['#e9dfd3', '#b9b1c1', '#857fa0'],
    roof: ['#d27a68', '#8f4f5f'],
    metal: ['#a9b8d4', '#66789f'],
    window: '#ffd98a',
    glow: '#f3a55c',
    tiles: ['#5aa2f0', '#5fd1aa', '#f0c065', '#a994ee'],
  },
  meadow: {
    sky: [
      '#5da9e8',
      '#74b8ee',
      '#8dc7f2',
      '#a6d5f5',
      '#bfe1f7',
      '#d5ecf8',
      '#e6f3f6',
      '#f3f6ea',
    ],
    stars: 0,
    orb: {
      body: '#fff6cf',
      shade: '#ffe9a0',
      r: 11,
      x: 0.3,
      y: 0.18,
      halo: 0.75,
    },
    ridges: ['#a9cfe0', '#84b8c4', '#6aa79a', '#4f9478'],
    cloud: ['#ffffff', '#eef6fb', '#cfe2f0'],
    grass: ['#a6da74', '#78bd5c', '#4f9850'],
    rock: ['#b59a78', '#93795f', '#735f50', '#574a45'],
    tree: ['#7cc35f', '#4f9d4f', '#357a48'],
    trunk: '#7a5638',
    wall: ['#fffaf0', '#e6dccb', '#bfb3a4'],
    roof: ['#e2785c', '#b3543f'],
    metal: ['#c5d3e0', '#8296aa'],
    window: '#7fb7dd',
    glow: '#a9d4ee',
    tiles: ['#3f8fe0', '#3dba8d', '#e9b13f', '#8d78dc'],
  },
  'after-midnight': {
    sky: [
      '#05070f',
      '#070b18',
      '#0a1022',
      '#0d162d',
      '#111d39',
      '#162647',
      '#1c3155',
    ],
    stars: 190,
    orb: {
      body: '#dfe7f5',
      shade: '#aebbd3',
      r: 9,
      x: 0.22,
      y: 0.16,
      halo: 0.25,
    },
    ridges: ['#1a2b4b', '#14223f', '#0f1a32', '#0a1326'],
    cloud: ['#2b3f63', '#1f3053', '#162444'],
    grass: ['#33685f', '#214c4c', '#15353b'],
    rock: ['#343a5c', '#262c4a', '#1b203a', '#12162b'],
    tree: ['#26544f', '#183b3f', '#0f2830'],
    trunk: '#231f2e',
    wall: ['#7b86a8', '#56608a', '#394268'],
    roof: ['#5a4a72', '#3c3354'],
    metal: ['#7587ab', '#465474'],
    window: '#ffd27a',
    glow: '#e88f4c',
    tiles: ['#5aa2f0', '#5fd1aa', '#f0c065', '#a994ee'],
    aurora: '#4fd9a8',
    city: '#ffce7a',
  },
  'paper-terminal': {
    sky: ['#ece6d8', '#efe9dc', '#f2ede1', '#f4f0e6', '#f6f3ea'],
    stars: 0,
    orb: {
      body: '#e9b9a0',
      shade: '#dba489',
      r: 13,
      x: 0.28,
      y: 0.22,
      halo: 0,
    },
    ridges: ['#dbd6cb', '#c9c6be', '#b2b2ae', '#98a0a2'],
    cloud: ['#fbf9f3', '#e8e3d7', '#d3cec2'],
    grass: ['#b7c3a8', '#8fa18a', '#66796c'],
    rock: ['#b5ab9b', '#958d82', '#726d69', '#53525a'],
    tree: ['#8aa088', '#64806f', '#46605a'],
    trunk: '#6b5d52',
    wall: ['#fdfbf5', '#dcd6ca', '#aaa59e'],
    roof: ['#c9705a', '#94523f'],
    metal: ['#a7b0b5', '#747f87'],
    window: '#38506b',
    glow: '#9db1c4',
    tiles: ['#4a78a8', '#4d8f78', '#c39a4a', '#8375ad'],
  },
};

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

class Buffer {
  readonly data: Uint8ClampedArray<ArrayBuffer>;
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.data = new Uint8ClampedArray(w * h * 4);
  }
  set(x: number, y: number, c: Rgb): void {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    this.data[i] = c[0];
    this.data[i + 1] = c[1];
    this.data[i + 2] = c[2];
    this.data[i + 3] = 255;
  }
  // ordered dithering on a 4x4 grid
  dither(x: number, y: number, c: Rgb, amount: number): void {
    x = Math.round(x);
    y = Math.round(y);
    if (BAYER[(y & 3) * 4 + (x & 3)] / 16 < amount) this.set(x, y, c);
  }
  rect(x: number, y: number, w: number, h: number, c: Rgb): void {
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) this.set(x + i, y + j, c);
  }
}

// signature, hidden somewhere in every wallpaper
const SIGNATURE = [
  '####...........',
  '#...#..........',
  '#...#..##..###.',
  '####..#..#.#..#',
  '#.#...####.#..#',
  '#..#..#....#..#',
  '#...#..###.#..#',
];

// sum of a few sines
function ridge(r: RngState, rough: number): (x: number) => number {
  const waves = Array.from({ length: 6 }, (_, i) => ({
    f: (0.012 + nextFloat(r) * 0.01) * 1.9 ** i,
    p: nextFloat(r) * 7,
    a: rough / 1.75 ** i,
  }));
  return (x) =>
    waves.reduce((sum, w) => sum + Math.abs(Math.sin(x * w.f + w.p)) * w.a, 0);
}

export interface Scene {
  w: number;
  h: number;
  base: ImageData;
  // t is in quarter seconds
  animate: (ctx: CanvasRenderingContext2D, t: number) => void;
}

interface Light {
  x: number;
  y: number;
  w: number;
  h: number;
  period: number;
  phase: number;
  color: string;
}

export function paintScene(theme: Prefs['theme'], w: number, h: number): Scene {
  const p = PALETTES[theme];
  const c = <T extends readonly string[]>(xs: T) =>
    xs.map(hex) as { [K in keyof T]: Rgb };
  const r = createRng(20260);
  const b = new Buffer(w, h);
  const lights: Light[] = [];
  const day = theme === 'meadow' || theme === 'paper-terminal';

  // sky
  const sky = p.sky.map(hex);
  const horizon = h * 0.8;
  for (let y = 0; y < h; y++) {
    const v = Math.min(0.999, y / horizon) * (sky.length - 1);
    const i = Math.floor(v);
    for (let x = 0; x < w; x++) {
      b.set(x, y, sky[i]);
      b.dither(x, y, sky[i + 1], v - i);
    }
  }

  if (p.aurora) {
    const a = hex(p.aurora);
    for (let x = 0; x < w; x++) {
      const top =
        h * 0.16 + Math.sin(x * 0.021) * 12 + Math.sin(x * 0.053 + 1) * 5;
      const len = 26 + Math.sin(x * 0.11) * 9 + Math.sin(x * 0.37) * 4;
      for (let y = 0; y < len; y++)
        b.dither(
          x,
          top + y,
          a,
          0.32 * (1 - y / len) * (0.55 + 0.45 * Math.sin(x * 0.03 + 2)),
        );
    }
  }

  const stars: { x: number; y: number; phase: number }[] = [];
  for (let i = 0; i < p.stars * (w / 356); i++) {
    const x = nextInt(r, 0, w - 1);
    const y = nextInt(r, 0, Math.round(h * 0.5));
    const bright = nextFloat(r);
    b.set(
      x,
      y,
      bright > 0.75
        ? [235, 240, 252]
        : bright > 0.4
          ? [160, 178, 216]
          : [104, 124, 170],
    );
    if (bright > 0.93) stars.push({ x, y, phase: nextInt(r, 0, 30) });
  }

  // moon or sun
  const o = p.orb;
  const ox = Math.round(w * o.x);
  const oy = Math.round(h * o.y);
  const [body, shade] = c([o.body, o.shade]);
  for (let y = -o.r * 3; y <= o.r * 3; y++)
    for (let x = -o.r * 3; x <= o.r * 3; x++) {
      const d = Math.hypot(x, y);
      if (d <= o.r) b.set(ox + x, oy + y, body);
      else if (d < o.r * 2.6)
        b.dither(
          ox + x,
          oy + y,
          body,
          0.22 * o.halo * (1 - (d - o.r) / (o.r * 1.6)),
        );
    }
  if (!day)
    for (const [cx, cy, cr] of [
      [-4, -3, 3],
      [4, 3, 2.4],
      [2, -6, 1.5],
      [-5, 5, 2],
    ]) {
      for (let y = -4; y <= 4; y++)
        for (let x = -4; x <= 4; x++)
          if (Math.hypot(x, y) <= cr) b.set(ox + cx + x, oy + cy + y, shade);
    }

  // mountains
  p.ridges.map(hex).forEach((col, i) => {
    const f = ridge(r, 21 - i * 2);
    const base = h * (0.8 + i * 0.055);
    const next = hex(p.ridges[Math.min(i + 1, 3)]);
    for (let x = 0; x < w; x++) {
      const top = Math.round(base - f(x + i * 97));
      const rising = f(x + 2 + i * 97) > f(x + i * 97);
      for (let y = top; y < h; y++) {
        b.set(x, y, col);
        if (!rising)
          b.dither(x, y, next, Math.max(0, 0.45 - (y - top) * 0.018));
      }
    }
  });

  if (p.city) {
    // town lights
    const [lit] = c([p.city]);
    for (let i = 0; i < w * 0.5; i++) {
      const x = nextInt(r, 0, w - 1);
      const y = Math.round(h * (0.93 + nextFloat(r) * 0.06));
      b.set(x, y, lit);
      if (nextFloat(r) > 0.93)
        lights.push({
          x,
          y,
          w: 1,
          h: 1,
          period: 9,
          phase: nextInt(r, 0, 8),
          color: p.ridges[3],
        });
    }
  }

  // flatten the ground a bit so the letters stay readable
  const sign = (x: number, y: number, ground: Rgb, ink: Rgb): void => {
    b.rect(x - 1, y - 1, 17, 9, ground);
    SIGNATURE.forEach((row, j) =>
      [...row].forEach((dot, i) => dot === '#' && b.set(x + i, y + j, ink)),
    );
  };

  const grass = c(p.grass);
  const rock = c(p.rock);
  const tiles = p.tiles.map(hex);

  // floating island
  const island = (
    cx: number,
    cy: number,
    rx: number,
    depth: number,
    machinery: boolean,
  ): ((x: number) => number) => {
    const lump = ridge(r, 4);
    const top = (x: number) =>
      Math.round(
        cy -
          Math.sqrt(Math.max(0, 1 - ((x - cx) / rx) ** 2)) * rx * 0.075 -
          (lump(x) - 4) * 0.35,
      );
    const fringe = ridge(r, 6);
    for (let x = cx - rx; x <= cx + rx; x++) {
      const u = (x - cx) / rx;
      const t = top(x);
      const bottom =
        cy +
        depth * (1 - Math.abs(u) ** 1.35) +
        (fringe(x * 2.3) - 6) * 0.9 * (1 - Math.abs(u));
      for (let y = t; y <= bottom; y++) {
        const v = (y - t) / Math.max(1, bottom - t);
        const light = u * 0.55 + v * 0.8 + 0.12 * Math.sin(x * 0.9 + y * 0.35);
        const k = Math.max(0, Math.min(2.99, light * 2.4 + 0.35));
        b.set(x, y, rock[Math.floor(k)]);
        b.dither(x, y, rock[Math.floor(k) + 1], (k % 1) * 0.9);
      }
      const turf =
        3 + Math.round((fringe(x * 5) % 3) + (Math.abs(u) > 0.93 ? -2 : 0));
      for (let y = 0; y < turf; y++)
        b.set(x, t + y, y === 0 ? grass[0] : y < 3 ? grass[1] : grass[2]);
    }
    if (machinery) {
      // opening with the glowing tiles
      const gx = Math.round(cx - 27);
      const gy = Math.round(cy + depth * 0.2);
      const frame = hex(p.metal[1]);
      const dark: Rgb = day ? [44, 58, 84] : [10, 16, 32];
      b.rect(gx - 2, gy - 2, 55, 21, frame);
      b.rect(gx - 1, gy - 1, 53, 19, dark);
      for (let i = 0; i < 10; i++)
        for (let j = 0; j < 3; j++) {
          if ((i * 7 + j * 5) % 11 === 0) continue;
          const col = tiles[(i * 3 + j * 2 + ((i * j) % 3)) % 4];
          const x = gx + 1 + i * 5;
          const y = gy + 1 + j * 6;
          b.rect(x, y, 4, 4, col.map((v) => v * 0.55) as Rgb);
          b.rect(x, y, 3, 3, col);
          b.set(x, y, [240, 244, 252]);
          if ((i + j * 2) % 3 === 0)
            lights.push({
              x,
              y,
              w: 4,
              h: 4,
              period: 5 + ((i + j) % 4),
              phase: (i * 5 + j) % 7,
              color: `rgba(${dark.join(',')},.62)`,
            });
        }
      // pipes
      for (const [dx, len] of [
        [-8, 12],
        [56, 9],
      ]) {
        b.rect(gx + dx, gy + 5, 6, 2, frame);
        b.rect(gx + dx + (dx < 0 ? 0 : 4), gy + 5, 2, len, frame);
      }
    }
    return top;
  };

  const tree = (x: number, y: number, s: number, pine: boolean): void => {
    const col = c(p.tree);
    b.rect(x - 1, y - s * 0.35, 2, s * 0.35 + 1, hex(p.trunk));
    if (pine) {
      for (let i = 0; i < s; i++) {
        const half =
          Math.round(((i % (s / 3)) / (s / 3) + i / s) * s * 0.17) + 1;
        for (let d = -half; d <= half; d++)
          b.set(
            x + d,
            y - s * 1.15 + i,
            d < -half * 0.2 ? col[0] : d < half * 0.4 ? col[1] : col[2],
          );
      }
    } else {
      const rad = s * 0.36;
      for (let j = -rad; j <= rad; j++)
        for (let i = -rad * 1.15; i <= rad * 1.15; i++)
          if (
            (i / 1.15) ** 2 + j * j <=
            rad * rad * (0.86 + 0.14 * Math.sin(i * 2 + j * 3))
          ) {
            const v = (i + j) / rad;
            b.set(
              x + i,
              y - s * 0.62 + j,
              v < -0.45 ? col[0] : v < 0.6 ? col[1] : col[2],
            );
          }
    }
  };

  const wall = c(p.wall);
  const metal = c(p.metal);
  const [warm, glow] = c([p.window, p.glow]);
  const roof = c(p.roof);

  const building = (x: number, y: number, bw: number, bh: number): void => {
    for (let i = 0; i < bw; i++)
      for (let j = 0; j < bh; j++) {
        b.set(x + i, y - bh + j, wall[i < bw * 0.62 ? 0 : 1]);
        if (i > bw * 0.45)
          b.dither(
            x + i,
            y - bh + j,
            wall[i < bw * 0.62 ? 1 : 2],
            (i / bw - 0.45) * 0.9,
          );
      }
  };
  const pane = (x: number, y: number, pw: number, ph: number): void => {
    b.rect(x - 1, y - 1, pw + 2, ph + 2, wall[2]);
    b.rect(x, y, pw, ph, warm);
    b.rect(x, y + ph - 1, pw, 1, glow);
    if (!day && nextFloat(r) > 0.6)
      lights.push({
        x,
        y,
        w: pw,
        h: ph,
        period: 40,
        phase: nextInt(r, 0, 39),
        color: p.wall[2],
      });
  };

  const observatory = (x: number, y: number): void => {
    building(x, y, 34, 21);
    b.rect(x - 1, y - 22, 36, 2, metal[0]);
    b.rect(x - 1, y - 20, 36, 1, metal[1]);
    const cx = x + 17;
    const cy = y - 22;
    for (let j = 0; j <= 16; j++)
      for (let i = -17; i <= 17; i++)
        if (i * i + j * j <= 16.6 * 16.6) {
          const v = i / 17 - j / 34;
          b.set(cx + i, cy - j, v < -0.05 ? wall[0] : wall[1]);
          b.dither(
            cx + i,
            cy - j,
            v < -0.05 ? wall[1] : wall[2],
            v < -0.05 ? Math.max(0, v + 0.45) : v * 0.9,
          );
        }
    // telescope
    const dark: Rgb = day ? [70, 84, 110] : [20, 28, 54];
    for (let j = 4; j <= 15; j++)
      for (let i = 0; i < 5; i++)
        if ((i - 8 - (j - 4) * 0.35) ** 2 + j * j < 16.6 ** 2)
          b.set(cx - 9 + i + Math.round((j - 4) * 0.35), cy - j, dark);
    for (let k = 0; k < 13; k++) {
      b.rect(
        cx - 6 - k,
        cy - 9 - Math.round(k * 0.72),
        3,
        3,
        k > 9 ? metal[0] : metal[1],
      );
    }
    b.rect(x + 14, y - 10, 6, 10, wall[2]);
    b.rect(x + 15, y - 9, 4, 9, glow);
    b.rect(x + 15, y - 9, 4, 4, warm);
    pane(x + 4, y - 15, 4, 5);
    pane(x + 26, y - 15, 4, 5);
  };

  const lab = (x: number, y: number): void => {
    building(x, y, 30, 15);
    for (let j = 0; j < 7; j++)
      b.rect(x - 2 + j, y - 15 - j, 34 - j * 2, 1, j < 5 ? roof[0] : roof[1]);
    b.rect(x - 2, y - 15, 34, 1, roof[1]);
    pane(x + 3, y - 11, 5, 4);
    pane(x + 11, y - 11, 5, 4);
    b.rect(x + 20, y - 10, 6, 10, wall[2]);
    b.rect(x + 21, y - 9, 4, 9, metal[1]);
    b.rect(x + 21, y - 9, 4, 3, warm);
    // antenna and dish
    b.rect(x + 25, y - 44, 1, 24, metal[0]);
    b.rect(x + 23, y - 36, 5, 1, metal[0]);
    b.rect(x + 22, y - 30, 7, 1, metal[0]);
    b.set(x + 25, y - 45, [238, 104, 104]);
    b.rect(x + 25, y - 46, 1, 2, [238, 104, 104]);
    lights.push({
      x: x + 25,
      y: y - 46,
      w: 1,
      h: 2,
      period: 8,
      phase: 0,
      color: p.ridges[1],
    });
    for (let j = -4; j <= 4; j++)
      for (let i = 0; i < 3; i++)
        if (i <= 2 - Math.abs(j) * 0.42 + 1)
          b.set(
            x + 5 - i + Math.abs(j) * 0.4,
            y - 26 + j,
            i ? metal[0] : metal[1],
          );
    b.rect(x + 6, y - 25, 1, 4, metal[1]);
  };

  const cloudAt = (
    paint: (x: number, y: number, w: number, tone: 0 | 1 | 2) => void,
    x: number,
    y: number,
    s: number,
  ): void => {
    for (const [dx, dy, rad] of [
      [0, 0, 1],
      [0.95, -0.35, 1.25],
      [2.1, -0.1, 1.05],
      [3, 0.1, 0.7],
      [-0.8, 0.15, 0.6],
    ]) {
      const R = rad * s;
      for (let j = -R; j <= R * 0.45; j++) {
        const half = Math.sqrt(R * R - j * j);
        paint(
          Math.round(x + dx * s - half),
          Math.round(y + dy * s + j),
          Math.round(half * 2),
          j < -R * 0.35 ? 0 : j < R * 0.12 ? 1 : 2,
        );
      }
    }
  };
  const cloud = c(p.cloud);
  const still = (x: number, y: number, s: number) =>
    cloudAt((cx, cy, cw, tone) => b.rect(cx, cy, cw, 1, cloud[tone]), x, y, s);

  if (theme === 'meadow') {
    // hills
    const layers = c(['#8ccb6c', '#a6da74', '#78bd5c']);
    layers.forEach((col, i) => {
      const y0 = h * (0.7 + i * 0.1);
      const f = (x: number) =>
        Math.round(
          y0 -
            Math.sin((x / w) * 3.1 + i * 1.7 + 0.2) * 14 -
            Math.sin((x / w) * 8 + i) * 3,
        );
      if (i === 1) {
        const at = Math.round(w * 0.58);
        lab(at - 44, f(at - 28) + 3);
        observatory(at, f(at + 16) + 4);
        [
          [-66, 22, 1],
          [-58, 17, 1],
          [44, 24, 0],
          [56, 19, 1],
          [64, 25, 1],
          [92, 21, 0],
        ].forEach(([dx, s, pine]) =>
          tree(at + dx, f(at + dx) + 2, s, pine === 1),
        );
      }
      for (let x = 0; x < w; x++)
        for (let y = f(x); y < h; y++) {
          b.set(x, y, col);
          b.dither(
            x,
            y,
            grass[i === 2 ? 2 : 1],
            Math.min(0.5, (y - f(x)) * 0.02),
          );
        }
    });
    const petals = c(['#ffffff', '#ffe27a', '#f39fb4', '#b7a2f0']);
    for (let i = 0; i < w * 0.7; i++) {
      const x = nextInt(r, 0, w);
      const y = Math.round(h * (0.86 + nextFloat(r) ** 0.7 * 0.14));
      b.set(x, y, petals[nextInt(r, 0, 3)]);
      if (y > h * 0.93) b.set(x + 1, y, petals[nextInt(r, 0, 3)]);
      b.set(x, y + 1, grass[2]);
    }
    sign(Math.round(w * 0.58) + 40, Math.round(h * 0.865), grass[0], grass[1]);
  } else {
    still(w * 0.9, h * 0.94, 13);
    still(w * 0.2, h * 0.97, 15);
    const cx = Math.round(w * 0.63);
    const cy = Math.round(h * 0.53);
    const small = Math.round(w * 0.9);
    const t2 = island(small, Math.round(h * 0.37), 17, 20, false);
    tree(small - 6, t2(small - 6) + 1, 15, true);
    tree(small + 4, t2(small + 4) + 1, 19, true);
    const top = island(cx, cy, 82, 54, true);
    sign(cx - 9, cy + 33, rock[2], rock[1]);
    [
      [-70, 15, 1],
      [-62, 20, 1],
      [-14, 18, 0],
      [-6, 22, 1],
      [54, 24, 0],
      [63, 17, 1],
      [71, 13, 1],
    ].forEach(([dx, s, pine]) =>
      tree(cx + dx, top(cx + dx) + 1, s, pine === 1),
    );
    lab(cx - 52, top(cx - 38) + 2);
    observatory(cx + 9, top(cx + 26) + 2);
    // path and lamp posts
    for (let x = cx - 22; x < cx + 24; x++)
      b.dither(x, top(x) + 1, wall[1], 0.7);
    for (const dx of [-17, 47]) {
      const y = top(cx + dx);
      b.rect(cx + dx, y - 8, 1, 8, metal[1]);
      b.rect(cx + dx - 1, y - 10, 3, 2, warm);
    }
    still(cx - 62, h * 0.9, 12);
    still(cx + 70, h * 0.98, 16);
  }

  const drift = Array.from({ length: 4 }, (_, i) => ({
    x: nextFloat(r) * w,
    y: h * (0.07 + i * 0.06 + nextFloat(r) * 0.03),
    s: 4 + nextFloat(r) * 4,
    v: 0.05 + nextFloat(r) * 0.08,
  }));
  const base = new ImageData(b.data, w, h);

  return {
    w,
    h,
    base,
    animate: (ctx, t) => {
      for (const d of drift) {
        const span = w + d.s * 9;
        const x = ((d.x + t * d.v) % span) - d.s * 4;
        ctx.globalAlpha = day ? 0.8 : 0.3;
        cloudAt(
          (cx, cy, cw, tone) => {
            ctx.fillStyle = p.cloud[tone];
            ctx.fillRect(cx, cy, cw, 1);
          },
          x,
          d.y,
          d.s,
        );
      }
      ctx.globalAlpha = 1;
      for (const s of stars) {
        if ((t + s.phase) % 30 > 3) continue;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(s.x - 1, s.y, 3, 1);
        ctx.fillRect(s.x, s.y - 1, 1, 3);
      }
      for (const l of lights) {
        if ((t + l.phase) % l.period >= l.period * 0.4) continue;
        ctx.fillStyle = l.color;
        ctx.fillRect(l.x, l.y, l.w, l.h);
      }
    },
  };
}
