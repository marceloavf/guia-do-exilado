import type { Castle, CastleFaction } from '../../../../ipc/types';
import { FACTIONS } from './castles-data';

// Map units: one atlas block, the margins, and how far a castle's land reaches.
const CELL = 34;
const PAD_X = 70;
const PAD_Y = 66;
const REACH = 54;
// Castles closer than this melt into one piece of land.
const BLEND = 26;
const BORDER_GAP = 1.8;
// Past this distance a castle cannot move any border.
const FAR = 2 * REACH + 2 * BORDER_GAP + 1;
const MARGIN = 40;
const MIN_LOOP_POINTS = 14;

export interface Place {
  index: number;
  x: number;
  y: number;
}

export interface MapGeo {
  w: number;
  h: number;
  pos: Map<number, { x: number; y: number }>;
}

// The API counts blocks upwards, as the game's atlas does; the screen counts down.
export function mapGeo(places: readonly Place[]): MapGeo {
  if (!places.length) return { w: 800, h: 500, pos: new Map() };
  const xs = places.map((p) => p.x);
  const ys = places.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxY = Math.max(...ys);
  return {
    w: (Math.max(...xs) - minX) * CELL + PAD_X * 2,
    h: (maxY - Math.min(...ys)) * CELL + PAD_Y * 2,
    pos: new Map(places.map((p) => [p.index, { x: (p.x - minX) * CELL + PAD_X, y: (maxY - p.y) * CELL + PAD_Y }])),
  };
}

const smoothMin = (a: number, b: number): number => {
  const h = Math.max(BLEND - Math.abs(a - b), 0) / BLEND;
  return Math.min(a, b) - (h * h * BLEND) / 4;
};

// Outline of each faction's land, as SVG paths. owner(index) = null for a castle nobody holds (it still pushes the borders away).
// Each castle only touches the grid points around it, so the replay can redraw the land many times a second.
export function territories(geo: MapGeo, owner: (index: number) => CastleFaction | null, step = 6): Map<CastleFaction, string> {
  const cols = Math.ceil((geo.w + MARGIN * 2) / step) + 2;
  const rows = Math.ceil((geo.h + MARGIN * 2) / step) + 2;
  const size = cols * rows;
  const near = FACTIONS.map(() => new Float32Array(size).fill(1e3));
  const soft = FACTIONS.map(() => new Float32Array(size).fill(1e3));
  const nobody = new Float32Array(size).fill(1e3);
  for (const [index, p] of geo.pos) {
    const f = FACTIONS.findIndex((x) => x.id === owner(index));
    const hard = f < 0 ? nobody : near[f];
    const x0 = Math.max(0, Math.ceil((p.x + MARGIN - FAR) / step));
    const x1 = Math.min(cols - 1, Math.floor((p.x + MARGIN + FAR) / step));
    const y0 = Math.max(0, Math.ceil((p.y + MARGIN - FAR) / step));
    const y1 = Math.min(rows - 1, Math.floor((p.y + MARGIN + FAR) / step));
    for (let j = y0; j <= y1; j++)
      for (let i = x0; i <= x1; i++) {
        const d = Math.hypot(p.x - (i * step - MARGIN), p.y - (j * step - MARGIN));
        const k = j * cols + i;
        if (d < hard[k]) hard[k] = d;
        if (f >= 0) soft[f][k] = smoothMin(soft[f][k], d);
      }
  }
  const out = new Map<CastleFaction, string>();
  const field = new Float32Array(size);
  FACTIONS.forEach((info, f) => {
    const [o1, o2] = near.filter((_, g) => g !== f);
    for (let k = 0; k < size; k++) field[k] = Math.min(REACH - soft[f][k], (Math.min(o1[k], o2[k], nobody[k]) - soft[f][k]) / 2 - BORDER_GAP);
    out.set(info.id, contour(field, cols, rows, step));
  });
  return out;
}

type Pt = [number, number];

// Marching squares over the field's zero line, joined into loops and rounded.
function contour(v: Float32Array, cols: number, rows: number, step: number): string {
  const links = new Map<string, Pt[]>();
  const key = (p: Pt): string => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;
  const add = (p: Pt, q: Pt): void => {
    const k = key(p);
    const list = links.get(k);
    if (list) list.push(q);
    else links.set(k, [q]);
  };
  const cut = (p: number, q: number): number => p / (p - q);
  for (let j = 0; j < rows - 1; j++)
    for (let i = 0; i < cols - 1; i++) {
      const a = v[j * cols + i];
      const b = v[j * cols + i + 1];
      const c = v[(j + 1) * cols + i + 1];
      const d = v[(j + 1) * cols + i];
      const corner = (a > 0 ? 8 : 0) + (b > 0 ? 4 : 0) + (c > 0 ? 2 : 0) + (d > 0 ? 1 : 0);
      if (corner === 0 || corner === 15) continue;
      const x = i * step - MARGIN;
      const y = j * step - MARGIN;
      const top = (): Pt => [x + step * cut(a, b), y];
      const right = (): Pt => [x + step, y + step * cut(b, c)];
      const bottom = (): Pt => [x + step * cut(d, c), y + step];
      const left = (): Pt => [x, y + step * cut(a, d)];
      switch (corner) {
        case 1: add(left(), bottom()); break;
        case 2: add(bottom(), right()); break;
        case 3: add(left(), right()); break;
        case 4: add(right(), top()); break;
        case 5: add(left(), top()); add(right(), bottom()); break;
        case 6: add(bottom(), top()); break;
        case 7: add(left(), top()); break;
        case 8: add(top(), left()); break;
        case 9: add(top(), bottom()); break;
        case 10: add(top(), right()); add(bottom(), left()); break;
        case 11: add(top(), right()); break;
        case 12: add(right(), left()); break;
        case 13: add(right(), bottom()); break;
        case 14: add(bottom(), left()); break;
      }
    }
  let out = '';
  for (const [first, open] of links)
    while (open.length) {
      let next = open.pop()!;
      const pts: Pt[] = [first.split(',').map(Number) as Pt];
      let k = key(next);
      while (k !== first) {
        pts.push(next);
        const more = links.get(k);
        if (!more?.length) break;
        next = more.pop()!;
        k = key(next);
      }
      if (pts.length >= MIN_LOOP_POINTS) out += smoothLoop(pts);
    }
  return out;
}

function smoothLoop(pts: Pt[]): string {
  const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const f = (p: Pt): string => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
  return `M${f(mid(pts[pts.length - 1], pts[0]))}${pts.map((p, i) => `Q${f(p)} ${f(mid(p, pts[(i + 1) % pts.length]))}`).join('')}Z`;
}

// Each pair of neighbours once, even when only one of the two lists the other.
export function neighbourPairs(castles: readonly Castle[], byIndex: Map<number, Castle>): [Castle, Castle][] {
  const out: [Castle, Castle][] = [];
  for (const a of castles)
    for (const i of a.adjacent) {
      const b = byIndex.get(i);
      if (b && (a.index < i || !b.adjacent.includes(a.index))) out.push([a, b]);
    }
  return out;
}

export interface LabelSpot {
  index: number;
  text: string;
  x: number;
  y: number;
  // Radius of the castle's medal, ring included.
  r: number;
  // 0 = picked, 1 = yours, 2 = attacked, 3 = next to the picked one, 4 = the rest.
  rank: number;
}

export interface PlacedLabel extends LabelSpot {
  lx: number;
  ly: number;
}

// Labels keep one size on screen, so zooming out runs out of room: a label that would cover a more important one is left out.
// Under the castle first, then above, and beside it only for the picked castle, yours and the attacked ones.
export function placeLabels(spots: readonly LabelSpot[], fontSize: number): PlacedLabel[] {
  type Box = [number, number, number, number];
  const hit = (a: Box, b: Box): boolean => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  const boxes: Box[] = [];
  const medals = spots.map((s): Box => [s.x - 9, s.y - 9, s.x + 9, s.y + 9]);
  const out: PlacedLabel[] = [];
  const order = spots.map((s, i) => ({ s, i })).sort((a, b) => a.s.rank - b.s.rank);
  for (const { s, i } of order) {
    const w = s.text.length * fontSize * 0.5;
    const box = (x: number, y: number): Box => [x - w / 2, y - fontSize * 0.8, x + w / 2, y + fontSize * 0.2];
    const tries: Pt[] = [
      [s.x, s.y + s.r + fontSize * 0.86 + 3],
      [s.x, s.y - s.r - 6],
    ];
    if (s.rank < 3) for (const side of [1, -1]) tries.push([s.x + side * (s.r + 6 + w / 2), s.y + fontSize * 0.32]);
    const free = tries.find(([x, y]) => {
      const b = box(x, y);
      return !boxes.some((o) => hit(o, b)) && (s.rank < 3 || !medals.some((m, k) => k !== i && hit(m, b)));
    });
    if (!free) continue;
    boxes.push(box(...free));
    out.push({ ...s, lx: free[0], ly: free[1] });
  }
  return out;
}
