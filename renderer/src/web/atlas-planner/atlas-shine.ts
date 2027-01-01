import { NODE_ART, nodeScale } from './atlas-art';
import { branchesOf } from './atlas-engine';
import { CLOSE_SCALE, paintShade, pickSpot, traceLines, type TreeView } from './atlas-paint';
import type { AtlasTreeAlloc, AtlasTreeData } from './atlas-types';

const FULL = Math.PI * 2;
const FRAME_MS = 33;
const WAVE_MS = 750;
const TILE = 256;

export interface ShinePicture {
  readonly tree: AtlasTreeData;
  readonly alloc: AtlasTreeAlloc;
  // Nodes that can be taken next: they pulse.
  readonly ready?: readonly number[];
  // The number of the picked option is written on the nodes.
  readonly picks?: boolean;
}

/** Clouds of light that repeat without a seam. */
function lightTile(): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = cv.height = TILE;
  const g = cv.getContext('2d');
  if (!g) return cv;
  const octave = (cells: number): ((x: number, y: number) => number) => {
    const grid = Array.from({ length: cells * cells }, () => Math.random());
    const at = (x: number, y: number): number => grid[(y % cells) * cells + (x % cells)];
    const ease = (t: number): number => t * t * (3 - 2 * t);
    return (px, py) => {
      const [x, y] = [(px / TILE) * cells, (py / TILE) * cells];
      const [ix, iy] = [Math.floor(x), Math.floor(y)];
      const [fx, fy] = [ease(x - ix), ease(y - iy)];
      const top = at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx;
      const low = at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx;
      return top * (1 - fy) + low * fy;
    };
  };
  const [big, small] = [octave(5), octave(13)];
  const img = g.createImageData(TILE, TILE);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const light = Math.max(0, Math.min(1, (big(x, y) * 0.7 + small(x, y) * 0.3 - 0.52) / 0.26));
      img.data.set([255, 246, 220, light * light * 255], (y * TILE + x) * 4);
    }
  }
  g.putImageData(img, 0, 0);
  return cv;
}

let tile: HTMLCanvasElement | null = null;

/** The game's own movement over a drawn tree: light running along the taken path, and a pulse on what can be taken next. */
export class AtlasShine {
  private readonly path = document.createElement('canvas');
  private readonly rings = document.createElement('canvas');
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');
  private view: TreeView | null = null;
  private pic: ShinePicture | null = null;
  private wave: { readonly x: number; readonly y: number; readonly from: number } | null = null;
  private raf = 0;
  private last = 0;
  private over = false;
  private readonly wake = (): void => this.run();
  private readonly enter = (): void => {
    this.over = true;
    this.run();
  };
  private readonly leave = (): void => {
    this.over = false;
  };
  private readonly root = document.documentElement;

  constructor(private readonly cv: HTMLCanvasElement) {
    window.addEventListener('focus', this.wake);
    // A window hidden under the mouse never says that the mouse left.
    window.addEventListener('blur', this.leave);
    this.root.addEventListener('pointerenter', this.enter);
    this.root.addEventListener('pointermove', this.enter);
    this.root.addEventListener('pointerleave', this.leave);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('focus', this.wake);
    window.removeEventListener('blur', this.leave);
    this.root.removeEventListener('pointerenter', this.enter);
    this.root.removeEventListener('pointermove', this.enter);
    this.root.removeEventListener('pointerleave', this.leave);
  }

  /** Called with every new drawing of the tree, so the light never lags behind it. */
  update(view: TreeView | null, pic: ShinePicture | null): void {
    this.view = view;
    this.pic = pic;
    this.prepare();
    this.paint(performance.now());
    this.run();
  }

  /** The ring that opens from a node just taken. */
  burst(x: number, y: number): void {
    this.wave = { x, y, from: performance.now() };
    this.run();
  }

  // Stands still while the player is in the game: no work for a window nobody is looking at.
  private run(): void {
    if (this.raf || !this.pic || this.calm.matches || !(this.over || document.hasFocus())) return;
    this.raf = requestAnimationFrame((now) => {
      this.raf = 0;
      if (now - this.last >= FRAME_MS - 4) this.paint(now);
      this.run();
    });
  }

  private prepare(): void {
    const { cv, path, rings, view: v, pic: p } = this;
    for (const layer of [path, rings]) {
      layer.width = cv.width;
      layer.height = cv.height;
    }
    const g = path.getContext('2d');
    const r = rings.getContext('2d');
    if (!g || !r || !v || !p || !v.w) return;
    const dpr = cv.width / v.w;
    const u = Math.max(0.6, v.k / CLOSE_SCALE);
    const taken = new Set([...branchesOf(p.tree).map((b) => b.start), ...p.alloc.nodes]);
    const ready = new Set(p.ready);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    r.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(255,255,255,.35)';
    g.lineWidth = 9 * u;
    traceLines(g, v, p.tree, (a, b) => taken.has(a) && taken.has(b));
    g.stroke();
    g.strokeStyle = '#fff';
    g.lineWidth = 3.4 * u;
    g.stroke();
    for (const n of p.tree.nodes) {
      const isReady = ready.has(n.id);
      if (!isReady && !taken.has(n.id)) continue;
      const size = NODE_ART[n.kind].frame * v.k * nodeScale(p.tree.group);
      const to = isReady ? r : g;
      to.beginPath();
      to.arc(v.x(n.x), v.y(n.y), size * 0.43, 0, FULL);
      if (isReady) {
        r.shadowColor = 'rgba(255,190,92,.95)';
        r.shadowBlur = 14 * u * dpr;
        r.strokeStyle = 'rgba(255,205,125,.9)';
        r.lineWidth = Math.max(2.2, size * 0.05);
      } else {
        // The light passes under the picture of the node and over its frame.
        g.globalCompositeOperation = 'destination-out';
        g.fill();
        g.globalCompositeOperation = 'source-over';
        g.strokeStyle = 'rgba(255,255,255,.75)';
        g.lineWidth = size * 0.1;
      }
      to.stroke();
    }
    g.globalCompositeOperation = 'destination-out';
    for (const n of p.picks ? p.tree.nodes : []) {
      if (!n.choices?.length || !taken.has(n.id)) continue;
      const [x, y, radius] = pickSpot(v.x(n.x), v.y(n.y), NODE_ART[n.kind].frame * v.k * nodeScale(p.tree.group), u);
      g.beginPath();
      g.arc(x, y, radius + 1, 0, FULL);
      g.fill();
    }
    // Weaker where the drawing is darkened for the title and the medals.
    for (const layer of [g, r]) {
      layer.shadowBlur = 0;
      layer.globalCompositeOperation = 'destination-out';
      paintShade(layer, v.w, v.h);
    }
  }

  private paint(now: number): void {
    this.last = now;
    const { cv, view: v, pic: p } = this;
    const g = cv.getContext('2d');
    if (!g) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.clearRect(0, 0, cv.width, cv.height);
    if (!v || !p || !v.w || this.calm.matches) return;
    const dpr = cv.width / v.w;
    const t = now / 1000;
    if (p.alloc.nodes.length) this.paintLight(g, dpr, t);
    if (p.ready?.length) {
      g.globalAlpha = 0.5 + 0.38 * Math.sin(t * 2.5);
      g.drawImage(this.rings, 0, 0);
      g.globalAlpha = 1;
    }
    this.paintWave(g, v, dpr, now);
  }

  private paintLight(g: CanvasRenderingContext2D, dpr: number, t: number): void {
    tile ??= lightTile();
    const light = g.createPattern(tile, 'repeat');
    if (!light) return;
    g.fillStyle = light;
    for (const [dx, dy, scale] of [[26, 11, 0.95], [-19, 15, 1.35]]) {
      light.setTransform(new DOMMatrix().scaleSelf(dpr).translateSelf(t * dx, t * dy).scaleSelf(scale));
      g.fillRect(0, 0, this.cv.width, this.cv.height);
    }
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(this.path, 0, 0);
    g.globalCompositeOperation = 'source-over';
  }

  private paintWave(g: CanvasRenderingContext2D, v: TreeView, dpr: number, now: number): void {
    if (!this.wave) return;
    const t = (now - this.wave.from) / WAVE_MS;
    if (t >= 1) {
      this.wave = null;
      return;
    }
    const at = Math.max(0, t) ** 0.6;
    const r = (30 + at * 190) * dpr;
    const [x, y] = [v.x(this.wave.x) * dpr, v.y(this.wave.y) * dpr];
    const ring = g.createRadialGradient(x, y, r * 0.72, x, y, r);
    ring.addColorStop(0, 'rgba(242,176,115,0)');
    ring.addColorStop(0.75, `rgba(242,176,115,${0.3 * (1 - at)})`);
    ring.addColorStop(1, 'rgba(242,176,115,0)');
    g.fillStyle = ring;
    g.beginPath();
    g.arc(x, y, r, 0, FULL);
    g.fill();
  }
}
