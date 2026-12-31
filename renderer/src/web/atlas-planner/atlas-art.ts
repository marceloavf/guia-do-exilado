import { signal } from '@angular/core';
import type { AtlasNodeKind, AtlasTreeGroup, AtlasTreeId } from './atlas-types';

export type Rect = readonly [number, number, number, number];

// Icons and frames taken from the game's own Atlas (dataParser/import-atlas-trees.mjs --art).
export const SHEETS = {
  skills: { src: 'art/atlas/skills.webp', w: 690, h: 604 },
  frames: { src: 'art/atlas/frames.webp', w: 435, h: 405 },
} as const;

interface NodeArt {
  readonly plain: Rect;
  readonly path: Rect;
  readonly taken: Rect;
  // World units.
  readonly frame: number;
  readonly icon: number;
}

const SMALL = { plain: [337, 294, 51, 51], path: [363, 147, 51, 51], taken: [363, 198, 51, 51] } as const;

export const NODE_ART: Readonly<Record<AtlasNodeKind, NodeArt>> = {
  small: { ...SMALL, frame: 102, icon: 68 },
  notable: { plain: [109, 294, 76, 76], path: [185, 294, 76, 76], taken: [261, 294, 76, 76], frame: 152, icon: 102 },
  keystone: { plain: [145, 147, 109, 111], path: [254, 147, 109, 111], taken: [0, 294, 109, 111], frame: 218, icon: 135 },
  start: { ...SMALL, frame: 150, icon: 0 },
};

// The Genesis Tree is spread over twice the room: bigger nodes keep it readable.
export const nodeScale = (group: AtlasTreeGroup): number => (group === 'genesis' ? 1.45 : 1);

export const ALL_TREES: readonly AtlasTreeId[] = ['atlas', 'breach', 'delirium', 'expedition', 'ritual', 'abyss', 'incursion', 'genesis'];

// `medal`: the node whose icon stands for the tree. The Genesis Tree comes with loose images: `pic`.
export const TREE_LOOK: Readonly<Record<AtlasTreeId, { readonly rgb: string; readonly medal?: number; readonly pic?: string }>> = {
  atlas: { rgb: '214,160,84', medal: 2427 },
  breach: { rgb: '176,92,236', medal: 63846 },
  delirium: { rgb: '170,182,198', medal: 2311 },
  expedition: { rgb: '78,160,226', medal: 42673 },
  ritual: { rgb: '222,70,52', medal: 27588 },
  abyss: { rgb: '104,206,92', medal: 965 },
  incursion: { rgb: '232,128,58', medal: 18154 },
  genesis: { rgb: '201,120,196', pic: 'genesis-currency-notable' },
};

// The game's own picture behind each tree, in world units: size, and where its middle goes counting from the start.
const MECHANIC = { w: 2700, h: 2700 } as const;
export const TREE_BACK: Readonly<Record<AtlasTreeId, { readonly w: number; readonly h: number; readonly x: number; readonly y: number }>> = {
  atlas: { w: 5968, h: 5968, x: -12, y: -2311 },
  breach: { ...MECHANIC, x: 0, y: -710 },
  delirium: { ...MECHANIC, x: 0, y: -730 },
  expedition: { ...MECHANIC, x: 0, y: 0 },
  ritual: { ...MECHANIC, x: 0, y: -750 },
  abyss: { ...MECHANIC, x: 0, y: -650 },
  incursion: { ...MECHANIC, x: 0, y: -650 },
  genesis: { w: 9956, h: 8726, x: 329, y: -172 },
};

// The stone the game repeats behind everything. The Genesis Tree has none.
export const STONE_SIZE = 1884;
const hasStone = (id: AtlasTreeId): boolean => id !== 'genesis';
// The files are saved this much brighter than the game's (dataParser/import-atlas-trees.mjs).
const gainOf = (name: AtlasTreeId | 'stone'): number => (name === 'stone' ? 4 : name === 'atlas' || name === 'genesis' ? 2 : 3);

export const picSrc = (name: string): string => `art/atlas/${name}.webp`;
export const picOf = (tree: AtlasTreeId, node?: { readonly pic?: string }): string | undefined => node?.pic ?? TREE_LOOK[tree].pic;

const PICS = ['currency', 'equipment', 'miscellaneous', 'unique'].flatMap((kind) => [`genesis-${kind}-node`, `genesis-${kind}-notable`]);

type Picture = HTMLImageElement | HTMLCanvasElement;

export interface AtlasArt {
  readonly skills: Picture;
  readonly skillsDim: Picture;
  readonly frames: Picture;
  // The game marks allocated nodes in blue; here they are gold.
  readonly framesGold: Picture;
  readonly pics: ReadonlyMap<string, Picture>;
  readonly picsDim: ReadonlyMap<string, Picture>;
}

const DIM = 'saturate(.7) brightness(.78)';
const GOLD = 'hue-rotate(182deg) saturate(1.5) brightness(1.15)';

const load = (src: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(src));
    img.src = src;
  });

function filtered(img: HTMLImageElement, filter: string): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = img.naturalWidth;
  cv.height = img.naturalHeight;
  const ctx = cv.getContext('2d');
  if (ctx) {
    ctx.filter = filter;
    ctx.drawImage(img, 0, 0);
  }
  return cv;
}

async function loadAll(): Promise<AtlasArt> {
  const [skills, frames, ...pics] = await Promise.all([load(SHEETS.skills.src), load(SHEETS.frames.src), ...PICS.map((name) => load(picSrc(name)))]);
  return {
    skills,
    skillsDim: filtered(skills, DIM),
    frames,
    framesGold: filtered(frames, GOLD),
    pics: new Map(PICS.map((name, i) => [name, pics[i]])),
    picsDim: new Map(PICS.map((name, i) => [name, filtered(pics[i], DIM)])),
  };
}

let pending: Promise<AtlasArt> | null = null;

export function loadAtlasArt(): Promise<AtlasArt> {
  pending ??= loadAll().catch((e: unknown) => {
    pending = null;
    throw e;
  });
  return pending;
}

export interface TreeBack {
  readonly pic: HTMLCanvasElement;
  readonly stone: HTMLCanvasElement | null;
}

const backs = signal<ReadonlyMap<AtlasTreeId, TreeBack>>(new Map());
const asked = new Set<AtlasTreeId>();
let stone: Promise<HTMLCanvasElement> | null = null;

const loadBack = async (name: AtlasTreeId | 'stone'): Promise<HTMLCanvasElement> => filtered(await load(`art/atlas/back-${name}.webp`), `brightness(${1 / gainOf(name)})`);

/** Null until it loads. Each picture is only loaded when its tree shows up. */
export function treeBack(id: AtlasTreeId): TreeBack | null {
  if (!asked.has(id)) {
    asked.add(id);
    Promise.all([loadBack(id), hasStone(id) ? (stone ??= loadBack('stone')) : null]).then(
      ([pic, tile]) => backs.update((m) => new Map(m).set(id, { pic, stone: tile })),
      // Without it the tree keeps the plain light behind.
      (e: unknown) => console.warn('atlas art', e),
    );
  }
  return backs().get(id) ?? null;
}
