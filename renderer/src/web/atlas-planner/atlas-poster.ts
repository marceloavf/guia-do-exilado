import { NODE_ART, nodeScale } from './atlas-art';
import { branchesOf } from './atlas-engine';
import type { TreeView } from './atlas-paint';
import type { AtlasNode, AtlasTreeAlloc, AtlasTreeData } from './atlas-types';

const SCALE_MAX = 0.42;
const FULL_LIST = 8;
const CARD_GAP = 108;
const CARD_MIN = 50;
const SLIM_MIN = 23;
const ROOMY = 5;
const THUMB_PAD = 330;
const THUMB_MAX = 0.3;

export interface PosterRoom {
  readonly w: number;
  readonly h: number;
  // Width of the notes on each side, with their margin.
  readonly side: number;
  readonly top: number;
  readonly bottom: number;
}

function pathBox(tree: AtlasTreeData, alloc: AtlasTreeAlloc): readonly [number, number, number, number] {
  const nodes = new Set(alloc.nodes);
  const starts = branchesOf(tree).map((b) => b.start);
  const used = starts.filter((s) => tree.edges.some(([a, b]) => (a === s && nodes.has(b)) || (b === s && nodes.has(a))));
  const taken = new Set([...(used.length ? used : starts), ...nodes]);
  const path = tree.nodes.filter((n) => taken.has(n.id));
  const xs = path.map((n) => n.x);
  const ys = path.map((n) => n.y);
  return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
}

/** Closes in on the path taken, between the two columns of notes. */
export function posterView(tree: AtlasTreeData, alloc: AtlasTreeAlloc, r: PosterRoom): TreeView {
  const [x0, x1, y0, y1] = pathBox(tree, alloc);
  const w = Math.max(120, r.w - r.side * 2 - 80);
  const h = Math.max(120, r.h - r.top - r.bottom);
  const k = Math.min(SCALE_MAX, w / (x1 - x0 + 190), h / (y1 - y0 + 190));
  const cx = r.w / 2;
  const cy = r.top + h / 2;
  return { w: r.w, h: r.h, k, cx, x: (v) => cx + (v - (x0 + x1) / 2) * k, y: (v) => cy + (v - (y0 + y1) / 2) * k };
}

/** The path taken, filling a card. A tall tree shows its first half. */
export function thumbView(tree: AtlasTreeData, alloc: AtlasTreeAlloc, w: number, h: number): TreeView {
  const [x0, x1, y0, y1] = pathBox(tree, alloc);
  const wide = w / (x1 - x0 + THUMB_PAD);
  const high = h / (y1 - y0 + THUMB_PAD);
  const tall = y1 - y0 > (x1 - x0) * 1.8 && high < THUMB_MAX * 0.6;
  const k = Math.min(THUMB_MAX, tall ? wide : Math.min(wide, high));
  const middle = tall ? y1 + THUMB_PAD / 2 - h / k / 2 : (y0 + y1) / 2;
  return { w, h, k, cx: w / 2, x: (v) => w / 2 + (v - (x0 + x1) / 2) * k, y: (v) => h / 2 + (v - middle) * k };
}

export interface PosterNote {
  readonly node: AtlasNode;
  readonly right: boolean;
  // Middle of the card.
  readonly y: number;
  // Lines of text that fit in it; 0 leaves only the option, in a thin row.
  readonly lines: number;
  // Edge of the node, where the line ends.
  readonly to: { readonly x: number; readonly y: number };
}

/** The choices beside the tree, each on the side of its node. Notables fill the list when there are few choices. */
export function posterNotes(tree: AtlasTreeData, alloc: AtlasTreeAlloc, v: TreeView, top: number, bottom: { readonly left: number; readonly right: number }): PosterNote[] {
  const byId = new Map(tree.nodes.map((n) => [n.id, n]));
  const taken = alloc.nodes.flatMap((id) => byId.get(id) ?? []);
  const choices = taken.filter((n) => n.choices?.length);
  const notables = taken.filter((n) => n.kind === 'notable' && !n.choices?.length && n.stats.length);
  const list = [...choices, ...notables.slice(0, Math.max(0, FULL_LIST - choices.length))];

  const room = { left: v.h - top - bottom.left, right: v.h - top - bottom.right };
  const fit = (min: number) => ({ left: Math.max(1, Math.floor(room.left / min)), right: Math.max(1, Math.floor(room.right / min)) });
  const normal = fit(CARD_MIN);
  const slim = list.length > normal.left + normal.right;
  const most = slim ? fit(SLIM_MIN) : normal;
  const sides: { left: AtlasNode[]; right: AtlasNode[] } = { left: [], right: [] };
  // The outer nodes pick their side first; those in the middle even it out.
  const off = (n: AtlasNode): number => v.x(n.x) - v.cx;
  for (const n of [...list].sort((a, b) => Math.abs(off(b)) - Math.abs(off(a)))) {
    const less = sides.left.length <= sides.right.length ? 'left' : 'right';
    const own = Math.abs(off(n)) < 30 ? less : off(n) < 0 ? 'left' : 'right';
    const other = own === 'left' ? 'right' : 'left';
    // Crossing the tree is better than squeezed notes.
    const crowded = sides[own].length >= Math.min(ROOMY, most[own]) && sides[other].length < sides[own].length;
    const full = sides[own].length >= most[own];
    const side = (full || crowded) && sides[other].length < most[other] ? other : own;
    if (sides[side].length < most[side]) sides[side].push(n);
  }

  return (['left', 'right'] as const).flatMap((side) => {
    const nodes = sides[side].sort((a, b) => a.y - b.y);
    const step = Math.min(slim ? CARD_MIN - 12 : CARD_GAP, room[side] / Math.max(1, nodes.length));
    const first = top + (room[side] - step * nodes.length) / 2 + step / 2;
    const lines = slim ? 0 : step >= 98 ? 3 : step >= 76 ? 2 : 1;
    return nodes.map((node, i): PosterNote => {
      const r = NODE_ART[node.kind].frame * nodeScale(tree.group) * v.k * 0.46;
      return { node, right: side === 'right', y: first + step * i, lines, to: { x: v.x(node.x) + (side === 'right' ? r : -r), y: v.y(node.y) } };
    });
  });
}
