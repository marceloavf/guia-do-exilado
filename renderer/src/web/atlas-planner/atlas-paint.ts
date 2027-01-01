import { NODE_ART, STONE_SIZE, TREE_BACK, TREE_LOOK, nodeScale, picOf, type AtlasArt, type Rect, type TreeBack } from './atlas-art';
import { branchesOf } from './atlas-engine';
import type { AtlasNode, AtlasTreeAlloc, AtlasTreeData } from './atlas-types';

export const CLOSE_SCALE = 0.27;
const GOLD = '255,190,92';
const FULL = Math.PI * 2;
const FAINT = 0.3;

/** From the tree's own measures to the screen. */
export interface TreeView {
  readonly w: number;
  readonly h: number;
  // Pixels per world unit.
  readonly k: number;
  // Middle of the light behind the tree.
  readonly cx: number;
  readonly x: (world: number) => number;
  readonly y: (world: number) => number;
}

interface Spot {
  readonly x: number;
  readonly y: number;
}

export interface BranchLabel {
  readonly start: number;
  readonly name: string;
  readonly points: string;
  readonly bad?: boolean;
}

export interface TreePicture {
  readonly tree: AtlasTreeData;
  readonly alloc: AtlasTreeAlloc;
  readonly art: AtlasArt | null;
  readonly back: TreeBack | null;
  readonly add?: readonly number[];
  readonly drop?: readonly number[];
  readonly found?: ReadonlySet<number> | null;
  readonly fresh?: ReadonlySet<number>;
  readonly hovered?: number | null;
  readonly selected?: number | null;
  // Written under the start of each branch.
  readonly labels?: readonly BranchLabel[];
  // Only the taken path stands out.
  readonly faint?: boolean;
  // Nothing is written over it.
  readonly bare?: boolean;
}

export function paintTree(cv: HTMLCanvasElement, v: TreeView, p: TreePicture): void {
  const g = cv.getContext('2d');
  const { w, h } = v;
  if (!g || !w) return;
  const dpr = cv.width / w;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  paintBack(g, v, p.tree, p.back);
  paintLines(g, v, p);
  paintNodes(g, v, p);
  if (p.bare) return;
  paintShade(g, w, h);
  paintLabels(g, v, p);
}

/** Darkens what goes under the title and the medals. */
export function paintShade(g: CanvasRenderingContext2D, w: number, h: number): void {
  for (const [edge, end] of [[0, 96], [h, h - 150]]) {
    const shade = g.createLinearGradient(0, edge, 0, end);
    shade.addColorStop(0, 'rgba(15,12,11,.95)');
    shade.addColorStop(0.45, 'rgba(15,12,11,.72)');
    shade.addColorStop(1, 'rgba(15,12,11,0)');
    g.fillStyle = shade;
    g.fillRect(0, Math.min(edge, end), w, Math.abs(edge - end));
  }
}

function paintBack(g: CanvasRenderingContext2D, v: TreeView, tree: AtlasTreeData, back: TreeBack | null): void {
  const { w, h, cx } = v;
  const { rgb } = TREE_LOOK[tree.id];
  // The game's art is dark: any light under it would wash it out.
  g.fillStyle = back ? '#040303' : '#0f0c0b';
  g.fillRect(0, 0, w, h);
  if (back) return paintPicture(g, v, tree, back);
  const glow = g.createRadialGradient(cx, h / 2, 0, cx, h / 2, Math.max(w, h) * 0.62);
  glow.addColorStop(0, `rgba(${rgb},.20)`);
  glow.addColorStop(0.45, `rgba(${rgb},.07)`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, w, h);
}

function paintPicture(g: CanvasRenderingContext2D, v: TreeView, tree: AtlasTreeData, { pic, stone }: TreeBack): void {
  const { w, h, k } = v;
  const start = tree.nodes.find((n) => n.id === tree.start);
  if (!start) return;
  const at = TREE_BACK[tree.id];
  const x = v.x(start.x + at.x - at.w / 2);
  const y = v.y(start.y + at.y - at.h / 2);
  g.imageSmoothingQuality = 'high';
  const wall = stone && g.createPattern(stone, 'repeat');
  if (wall) {
    wall.setTransform(new DOMMatrix().translateSelf(x, y).scaleSelf((STONE_SIZE * k) / stone.width));
    g.fillStyle = wall;
    g.fillRect(0, 0, w, h);
  }
  g.drawImage(pic, x, y, at.w * k, at.h * k);
}

/** Middle of the circle that a curved line follows. */
export function lineCenter(from: Spot, to: Spot, bend: number): Spot {
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const far = Math.hypot(dx, dy);
  const off = (Math.sqrt(Math.max(0, bend * bend - (far * far) / 4)) * Math.sign(bend)) / far;
  return { x: from.x + dx / 2 + off * dy, y: from.y + dy / 2 - off * dx };
}

export function traceLines(g: CanvasRenderingContext2D, v: TreeView, tree: AtlasTreeData, which: (a: number, b: number) => boolean): void {
  const at = new Map(tree.nodes.map((n) => [n.id, n]));
  g.beginPath();
  for (const [a, b, bend] of tree.edges) {
    const from = at.get(a);
    const to = at.get(b);
    if (!from || !to || !which(a, b)) continue;
    g.moveTo(v.x(from.x), v.y(from.y));
    if (!bend) {
      g.lineTo(v.x(to.x), v.y(to.y));
      continue;
    }
    const c = lineCenter(from, to, bend);
    g.arc(v.x(c.x), v.y(c.y), Math.abs(bend) * v.k, Math.atan2(from.y - c.y, from.x - c.x), Math.atan2(to.y - c.y, to.x - c.x), bend > 0);
  }
}

function paintLines(g: CanvasRenderingContext2D, v: TreeView, p: TreePicture): void {
  const { tree } = p;
  const u = Math.max(0.6, v.k / CLOSE_SCALE);
  const taken = new Set([...branchesOf(tree).map((b) => b.start), ...p.alloc.nodes]);
  const path = new Set(p.add);
  const lost = new Set(p.drop);
  const on = (a: number, b: number): boolean => taken.has(a) && taken.has(b);
  const next = (a: number, b: number): boolean => !on(a, b) && (path.has(a) || path.has(b)) && (path.has(a) || taken.has(a)) && (path.has(b) || taken.has(b));
  const off = (a: number, b: number): boolean => on(a, b) && (lost.has(a) || lost.has(b));

  const stroke = (which: (a: number, b: number) => boolean, width: number, color: string, blur = 0): void => {
    g.lineWidth = width;
    g.strokeStyle = color;
    g.shadowBlur = blur;
    g.shadowColor = color;
    traceLines(g, v, tree, which);
    g.stroke();
    g.shadowBlur = 0;
  };

  g.lineCap = 'round';
  const plain = (a: number, b: number): boolean => !on(a, b);
  g.globalAlpha = p.faint ? FAINT : 1;
  stroke(plain, 6 * u, '#050403');
  stroke(plain, 2.6 * u, '#6a5840');
  stroke(plain, u, '#957d5a');
  g.globalAlpha = 1;
  stroke(next, 3 * u, `rgba(${GOLD},.75)`, 8);
  const gold = (a: number, b: number): boolean => on(a, b) && !off(a, b);
  stroke(gold, 8 * u, `rgba(${GOLD},.30)`, 16);
  stroke(gold, 4 * u, `rgb(${GOLD})`, 8);
  stroke(gold, 1.5 * u, '#fff3d6');
  stroke(off, 4 * u, '#ec6a5a');
}

function paintNodes(g: CanvasRenderingContext2D, v: TreeView, p: TreePicture): void {
  const { w, h, k } = v;
  const { tree, art, alloc, found } = p;
  const u = Math.max(0.6, k / CLOSE_SCALE);
  const node = k * nodeScale(tree.group);
  const taken = new Set(alloc.nodes);
  const path = new Set(p.add);
  const gold = `rgb(${GOLD})`;

  const disc = (x: number, y: number, r: number, fill: string, blur = 0): void => {
    g.shadowBlur = blur;
    g.shadowColor = `rgba(${GOLD},.95)`;
    g.fillStyle = fill;
    g.beginPath();
    g.arc(x, y, r, 0, FULL);
    g.fill();
    g.shadowBlur = 0;
  };
  const ring = (x: number, y: number, r: number, color: string, width: number): void => {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    g.arc(x, y, r, 0, FULL);
    g.stroke();
  };
  const frame = ([fx, fy, fw, fh]: Rect, x: number, y: number, size: number, lit: boolean): void => {
    if (!art) return ring(x, y, size * 0.4, lit ? gold : '#957d5a', 2);
    const tall = (size * fh) / fw;
    g.drawImage(lit ? art.framesGold : art.frames, fx, fy, fw, fh, x - size / 2, y - tall / 2, size, tall);
  };

  for (const n of tree.nodes) {
    const x = v.x(n.x);
    const y = v.y(n.y);
    if (x < -90 || x > w + 90 || y < -90 || y > h + 90) continue;
    const look = NODE_ART[n.kind];
    const size = look.frame * node;
    const isOn = taken.has(n.id);
    const inPath = path.has(n.id);
    const isHover = p.hovered === n.id;
    const hit = !!found?.has(n.id);
    g.globalAlpha = found && !hit ? 0.25 : p.faint && !isOn && n.kind !== 'start' ? FAINT : 1;
    disc(x, y, size * 0.4, '#0b0908');

    if (n.kind === 'start') {
      disc(x, y, size * 0.2, gold, 18);
      frame(look.taken, x, y, size, true);
      continue;
    }
    if (isOn || hit) disc(x, y, size * 0.4, `rgba(${GOLD},.5)`, (n.kind === 'keystone' ? 26 : 16) * u);
    paintIcon(g, art, tree, n, x, y, look.icon * node, !isOn && !inPath && !isHover);
    frame(isOn ? look.taken : inPath || isHover ? look.path : look.plain, x, y, size * (isHover ? 1.08 : 1), isOn);
    if (isOn && p.fresh?.has(n.id)) ring(x, y, size * 0.5, '#7fd18b', 1.6 * u);
    if (p.selected === n.id) ring(x, y, size * 0.56, '#fff3d6', 2);
    if (isOn && !p.faint && n.choices?.length) paintPick(g, n.choices.findIndex((c) => c.id === alloc.choices[String(n.id)]) + 1, ...pickSpot(x, y, size, u));
  }
  g.globalAlpha = 1;
}

function paintLabels(g: CanvasRenderingContext2D, v: TreeView, p: TreePicture): void {
  if (!p.labels?.length) return;
  const at = new Map(p.tree.nodes.map((n) => [n.id, n]));
  const size = Math.max(11.5, Math.min(19, 90 * v.k + 5));
  const gap = size * 0.45;
  const fonts = [`600 ${size}px Cinzel`, `600 ${size * 0.95}px 'Source Sans 3'`];
  const width = (font: string, text: string): number => {
    g.font = font;
    return g.measureText(text).width;
  };
  g.textAlign = 'left';
  g.textBaseline = 'top';
  g.shadowColor = '#0b0908';
  g.shadowBlur = 5;
  for (const l of p.labels) {
    const n = at.get(l.start);
    // Seen from far there is only room for the names with points.
    if (!n || (!l.points && v.k < 0.06)) continue;
    const edge = p.tree.edges.find(([a, b]) => a === l.start || b === l.start);
    const womb = edge && at.get(edge[0] === l.start ? edge[1] : edge[0]);
    const r = NODE_ART.start.frame * v.k * nodeScale(p.tree.group) * 0.5;
    const name = width(fonts[0], l.name);
    const all = name + (l.points ? gap + width(fonts[1], l.points) : 0);
    // Grows to the side of the Womb: the two in the middle would meet otherwise.
    const side = womb ? womb.x - n.x : 0;
    const x = v.x(n.x) + (Math.abs(side) < 120 ? -all / 2 : side < 0 ? r - all : -r);
    const y = v.y(n.y) + r + 3;
    g.font = fonts[0];
    g.fillStyle = '#f1c97c';
    g.fillText(l.name, x, y);
    g.font = fonts[1];
    g.fillStyle = l.bad ? '#ec6a5a' : '#e6dac8';
    g.fillText(l.points, x + name + gap, y);
  }
  g.shadowBlur = 0;
}

function paintIcon(g: CanvasRenderingContext2D, art: AtlasArt | null, tree: AtlasTreeData, n: AtlasNode, x: number, y: number, size: number, dim: boolean): void {
  if (!art) return;
  g.save();
  g.beginPath();
  g.arc(x, y, size / 2, 0, FULL);
  g.clip();
  if (n.icon) {
    // One pixel in, or the neighbour in the sheet shows at the edge.
    const [ix, iy, iw, ih] = n.icon;
    g.drawImage(dim ? art.skillsDim : art.skills, ix + 1, iy + 1, iw - 2, ih - 2, x - size / 2, y - size / 2, size, size);
  } else {
    const pic = (dim ? art.picsDim : art.pics).get(picOf(tree.id, n) ?? '');
    if (pic) g.drawImage(pic, x - size / 2, y - size / 2, size, size);
  }
  g.restore();
}

/** Where the number of the picked option goes: x, y and radius. */
export const pickSpot = (x: number, y: number, size: number, u: number): [number, number, number] => [x + size * 0.34, y + size * 0.34, Math.max(8, 9 * u)];

function paintPick(g: CanvasRenderingContext2D, pick: number, x: number, y: number, r: number): void {
  g.fillStyle = '#1b120a';
  g.strokeStyle = `rgb(${GOLD})`;
  g.lineWidth = 1.5;
  g.beginPath();
  g.arc(x, y, r, 0, FULL);
  g.fill();
  g.stroke();
  g.fillStyle = '#fff3d6';
  g.font = `600 ${r * 1.35}px 'Source Sans 3'`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(pick), x, y + 0.5);
}
