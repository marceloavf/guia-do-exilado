import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import type { Castle, CastleFaction } from '../../../../ipc/types';
import { I18n, TPipe } from '../i18n/i18n';
import { CastlesDetailComponent } from './castles-detail.component';
import { DAY_MS, FACTIONS, castleTier, factionInfo, findCastles, isFollowed, sameAccount, takenWithin } from './castles-data';
import { type LabelSpot, mapGeo, neighbourPairs, placeLabels, territories } from './castles-geo';
import { CASTLE_GLYPH, RUIN } from './castles-medal.component';
import { CastlesPicksComponent } from './castles-picks.component';
import { strengthColor } from './castles-power';
import { CastlesRefreshComponent } from './castles-refresh.component';
import { CastlesService } from './castles.service';
import { parseTime, span } from './castles-time';

// Width of the cards over the map, on screen: the castles stay to their right.
const CARDS_W = 272;
const MAX_ZOOM = 4;
const ZOOM_IN = 1.3;
const WHEEL_IN = 1.2;
const PICK_ZOOM = 1.8;
// Close enough for every label to have room.
const ALL_LABELS_ZOOM = 1.75;
const LABEL_PX = 12.5;
// Medal radius by size: few, some and many commanders.
const RADIUS = [11.5, 13, 15];
const TIP_W = 272;
const TIP_H = 165;
// A press that moved more than this is a drag, not a click on a castle.
const CLICK_SLOP = 4;
const WEAK = 0.7;

export type MapLayer = 'all' | 'fac' | 'new' | 'weak';
const MAP_LAYERS: readonly MapLayer[] = ['all', 'fac', 'new', 'weak'];

interface MapNode {
  c: Castle;
  x: number;
  y: number;
  r: number;
  dash: string;
  heat: string;
  ink: string;
  mine: boolean;
  friend: boolean;
  lit: boolean;
}

interface Tip {
  title: string;
  c: Castle | null;
  left: number;
  top: number;
}

@Component({
  selector: 'app-castles-map',
  imports: [TPipe, CastlesPicksComponent, CastlesDetailComponent, CastlesRefreshComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './castles-map.component.html',
  styleUrls: ['./castles-ui.scss', './castles-map.component.scss'],
})
export class CastlesMapComponent {
  protected readonly svc = inject(CastlesService);
  private i18n = inject(I18n);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private destroyRef = inject(DestroyRef);
  private readonly box = viewChild<ElementRef<HTMLElement>>('box');

  protected readonly layersList = MAP_LAYERS;
  protected readonly layer = signal<MapLayer>('all');
  protected readonly labelsOn = signal(false);
  protected readonly tip = signal<Tip | null>(null);
  protected readonly glyph = CASTLE_GLYPH;
  protected readonly ruin = RUIN;
  protected readonly zoomIn = ZOOM_IN;

  // Only a change in places or owners redraws the land; a reading with the same map keeps it.
  private readonly landKey = computed(() => [...this.svc.castles().map((c) => `${c.index}:${c.faction}:${c.x}:${c.y}`), ...this.svc.destroyed().map((c) => `${c.index}:x:${c.x}:${c.y}`)].join('|'));
  protected readonly geo = computed(() => {
    this.landKey();
    return untracked(() => mapGeo([...this.svc.castles(), ...this.svc.destroyed()]));
  });
  protected readonly lands = computed(() => {
    const geo = this.geo();
    const byIndex = untracked(() => this.svc.byIndex());
    const paths = territories(geo, (i) => byIndex.get(i)?.faction ?? null);
    return FACTIONS.map((f) => ({ id: f.id, color: f.paint, d: paths.get(f.id) ?? '' }));
  });

  private readonly matches = computed(() => new Set(findCastles<{ index: number; name: string; account?: string }>([...this.svc.castles(), ...this.svc.destroyed()], this.svc.query()).map((c) => c.index)));
  protected readonly matchCount = computed(() => (this.svc.query().trim() ? this.matches().size : -1));

  protected readonly nodes = computed<MapNode[]>(() => {
    const { pos } = this.geo();
    const acc = this.svc.account();
    const friends = this.svc.followed();
    const myFac = this.svc.myFaction();
    const layer = this.layer();
    const now = this.svc.now();
    const matches = this.matches();
    const searching = this.matchCount() > 0;
    const grow = this.grow();
    const out: MapNode[] = [];
    for (const c of this.svc.castles()) {
      const p = pos.get(c.index);
      if (!p) continue;
      const r = RADIUS[castleTier(c.commanders)] * grow;
      const ring = 2 * Math.PI * (r + 1.6);
      out.push({
        c,
        x: p.x,
        y: p.y,
        r,
        dash: `${ring * c.strength} ${ring}`,
        heat: strengthColor(c.strength),
        ink: factionInfo(c.faction).ink,
        mine: sameAccount(c.account, acc),
        friend: !!c.account && isFollowed(friends, c.account),
        lit: searching ? matches.has(c.index) : this.inLayer(c, layer, myFac, now),
      });
    }
    return out;
  });
  protected readonly ruins = computed(() => {
    const { pos } = this.geo();
    return this.svc.destroyed().map((d) => ({ index: d.index, ...pos.get(d.index)! }));
  });

  // Every pair of neighbours once, in a few paths: same side, front, and the picked castle's.
  protected readonly roads = computed(() => {
    const { pos } = this.geo();
    const picked = this.svc.selected();
    const lit = new Set(this.nodes().filter((n) => n.lit).map((n) => n.c.index));
    const out = { same: '', front: '', sameDim: '', frontDim: '', hot: '' };
    for (const [a, b] of neighbourPairs(this.svc.castles(), this.svc.byIndex())) {
      const pa = pos.get(a.index);
      const pb = pos.get(b.index);
      if (!pa || !pb) continue;
      const d = `M${pa.x} ${pa.y}L${pb.x} ${pb.y}`;
      const kind = a.faction === b.faction ? 'same' : 'front';
      if (picked === a.index || picked === b.index) out.hot += d;
      else if (lit.has(a.index) && lit.has(b.index)) out[kind] += d;
      else out[`${kind}Dim`] += d;
    }
    return out;
  });

  protected readonly labels = computed(() => {
    const picked = this.svc.selected();
    const near = new Set(this.svc.selectedCastle()?.adjacent ?? []);
    const all = this.labelsOn() || this.zoom() > ALL_LABELS_ZOOM;
    const size = LABEL_PX * this.unit();
    const spots = this.nodes().map((n): LabelSpot & { node: MapNode } => ({
      node: n,
      index: n.c.index,
      text: this.svc.mapLabel(n.c.index),
      x: n.x,
      y: n.y,
      r: n.r + (n.mine ? 7 : 3.4),
      rank: n.c.index === picked ? 0 : n.mine ? 1 : n.c.underAttack ? 2 : near.has(n.c.index) ? 3 : 4,
    }));
    const lit = new Map(spots.map((s) => [s.index, s.node]));
    return {
      size,
      list: placeLabels(all ? spots : spots.filter((s) => s.rank < 4), size).map((l) => {
        const n = lit.get(l.index)!;
        return { index: l.index, text: l.text, x: l.lx, y: l.ly, kind: ['sel', 'mine', 'atk', '', ''][l.rank], dim: !n.lit && l.rank > 0 };
      }),
    };
  });

  // --- view ---

  private readonly size = signal<{ w: number; h: number }>({ w: 0, h: 0 });
  private readonly zoom = signal(1);
  private readonly centre = signal<{ x: number; y: number }>({ x: 0, y: 0 });

  // Whole map to the right of the cards: map units per screen pixel and the room left for them.
  private readonly fitted = computed(() => {
    const { w, h } = this.geo();
    const box = this.size();
    if (!box.w || !box.h) return { unit: 1, left: 0 };
    let unit = h / box.h;
    let left = 0;
    // The room is a screen width, so it grows with the scale it changes: a few rounds settle it.
    for (let i = 0; i < 6; i++) {
      left = Math.max(0, CARDS_W * unit - 20);
      unit = Math.max(h / box.h, (w + left) / box.w);
    }
    return { unit, left };
  });
  protected readonly unit = computed(() => this.fitted().unit / this.zoom());
  // Medals grow a little when the whole map is far away.
  private readonly grow = computed(() => (this.zoom() > 1 ? 1 : Math.min(1.2, Math.max(1, this.unit() * 0.8))));
  private readonly viewRect = computed(() => {
    const { w, h } = this.geo();
    const box = this.size();
    const unit = this.unit();
    const vw = (box.w || w) * unit;
    const vh = (box.h || h) * unit;
    const c = this.zoom() > 1 ? this.centre() : { x: (w - this.fitted().left) / 2, y: h / 2 };
    return { x: c.x - vw / 2, y: c.y - vh / 2, w: vw, h: vh };
  });
  protected readonly viewBox = computed(() => {
    const v = this.viewRect();
    return `${v.x} ${v.y} ${v.w} ${v.h}`;
  });

  private from: { x: number; y: number; cx: number; cy: number } | null = null;
  private moved = false;
  protected readonly dragging = signal(false);
  // Window listeners only while a drag is on, so mouse moves elsewhere in the app cost nothing.
  private readonly onMove = (e: MouseEvent): void => this.drag(e);
  private readonly onUp = (): void => this.dragEnd();

  constructor() {
    afterNextRender(() => {
      const el = this.box()?.nativeElement;
      if (!el) return;
      const ro = new ResizeObserver(() => this.size.set({ w: el.clientWidth, h: el.clientHeight }));
      ro.observe(el);
      this.destroyRef.onDestroy(() => ro.disconnect());
    });
    effect(() => {
      const f = this.svc.focusOn();
      if (!f) return;
      untracked(() => {
        this.focus(f.index);
        // Used once: coming back to this tab must not scroll to it again.
        this.svc.focusOn.set(null);
      });
    });
    this.destroyRef.onDestroy(() => this.unlisten());
  }

  private inLayer(c: Castle, layer: MapLayer, myFac: CastleFaction, now: number): boolean {
    if (layer === 'fac') return c.faction === myFac;
    if (layer === 'new') return takenWithin(c, now, DAY_MS);
    if (layer === 'weak') return c.strength < WEAK;
    return true;
  }

  protected setQuery(v: string): void {
    this.svc.query.set(v);
  }

  // Enter in the search opens the first castle found.
  protected openFirst(): void {
    const [first] = this.matches();
    if (first !== undefined) this.svc.show(first);
  }

  // factor 0 = the whole map again. px, py = the point that stays under the mouse.
  protected zoomBy(factor: number, px?: number, py?: number): void {
    const cur = this.zoom();
    const next = factor ? Math.min(MAX_ZOOM, Math.max(1, cur * factor)) : 1;
    const v = this.viewRect();
    const c = { x: v.x + v.w / 2, y: v.y + v.h / 2 };
    const keep = 1 - cur / next;
    this.zoom.set(next);
    if (next > 1) this.moveTo(cur === 1 && px === undefined ? this.geo().w / 2 : c.x + ((px ?? c.x) - c.x) * keep, c.y + ((py ?? c.y) - c.y) * keep);
  }

  // What colours and rings show, for screen readers.
  protected spoken(n: MapNode): string {
    const marks = [n.c.underAttack && 'castles.map.tag.attack', n.c.bloodMoon && 'castles.map.tag.moon', n.mine ? 'castles.map.legendMine' : n.friend && 'castles.map.legendFriend'];
    return [this.svc.name(n.c.index), n.c.faction, ...marks.filter((k) => !!k).map((k) => this.i18n.t(k as string))].join(', ');
  }

  private moveTo(x: number, y: number): void {
    const { w, h } = this.geo();
    this.centre.set({ x: Math.min(w, Math.max(0, x)), y: Math.min(h, Math.max(0, y)) });
  }

  private focus(index: number): void {
    const p = this.geo().pos.get(index);
    if (p && this.zoom() > 1) {
      this.zoom.set(Math.max(this.zoom(), PICK_ZOOM));
      this.moveTo(p.x, p.y);
    }
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.host.nativeElement.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'nearest' });
  }

  // The page scrolls with the wheel; with Ctrl it zooms the map.
  protected wheel(e: WheelEvent, svg: Element): void {
    if (!e.ctrlKey) return;
    e.preventDefault();
    const r = svg.getBoundingClientRect();
    const v = this.viewRect();
    this.zoomBy(e.deltaY < 0 ? WHEEL_IN : 1 / WHEEL_IN, v.x + ((e.clientX - r.left) / r.width) * v.w, v.y + ((e.clientY - r.top) / r.height) * v.h);
  }

  protected dragStart(e: MouseEvent): void {
    if (e.button !== 0) return;
    this.moved = false;
    if (this.zoom() === 1) return;
    const c = this.centre();
    this.from = { x: e.clientX, y: e.clientY, cx: c.x, cy: c.y };
    this.dragging.set(true);
    window.addEventListener('mousemove', this.onMove);
    window.addEventListener('mouseup', this.onUp);
  }

  private drag(e: MouseEvent): void {
    if (!this.from) return;
    const dx = e.clientX - this.from.x;
    const dy = e.clientY - this.from.y;
    if (Math.hypot(dx, dy) > CLICK_SLOP) this.moved = true;
    this.moveTo(this.from.cx - dx * this.unit(), this.from.cy - dy * this.unit());
  }

  private dragEnd(): void {
    this.unlisten();
    this.from = null;
    this.dragging.set(false);
  }

  private unlisten(): void {
    window.removeEventListener('mousemove', this.onMove);
    window.removeEventListener('mouseup', this.onUp);
  }

  protected pick(index: number): void {
    if (!this.moved) this.svc.select(index);
  }

  // A click on the ground closes the castle that is open.
  protected clear(): void {
    if (!this.moved) this.svc.selected.set(null);
  }

  protected showTip(index: number, c: Castle | null, at: { x: number; y: number }, box: HTMLElement): void {
    if (this.from) return;
    const r = box.getBoundingClientRect();
    let left = at.x - r.left + 16;
    let top = at.y - r.top + 14;
    if (left + TIP_W > r.width) left -= TIP_W;
    if (top + TIP_H > r.height) top -= TIP_H;
    this.tip.set({ title: this.svc.name(index), c, left: Math.max(0, left), top: Math.max(0, top) });
  }

  // Reached with the keyboard: beside the castle.
  protected showTipAt(n: MapNode, el: Element, box: HTMLElement): void {
    const r = el.getBoundingClientRect();
    this.showTip(n.c.index, n.c, { x: r.right, y: r.top }, box);
  }

  protected num(n: number): string {
    return n.toLocaleString(this.i18n.locale());
  }

  protected pct(s: number): number {
    return Math.round(s * 100);
  }

  protected heat(s: number): string {
    return strengthColor(s);
  }

  protected taken(c: Castle): string {
    const at = parseTime(c.captured);
    return at ? this.i18n.t('castles.ago', { t: span(this.i18n, this.svc.now() - at) }) : '—';
  }
}
