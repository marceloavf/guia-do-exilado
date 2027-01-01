import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, afterRenderEffect, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { ObsAppViewService } from '../background/obs-app-view.service';
import { TPipe } from '../i18n/i18n';
import { NODE_ART, loadAtlasArt, treeBack, nodeScale, type AtlasArt } from './atlas-art';
import { choiceStats, nodeName, nodeStats } from './atlas-engine';
import { AtlasMedalComponent } from './atlas-medal.component';
import { CLOSE_SCALE, paintTree } from './atlas-paint';
import { AtlasShine } from './atlas-shine';
import { AtlasStore } from './atlas.store';
import type { AtlasNode, AtlasTreeData } from './atlas-types';

/** Room taken by what floats over the tree. */
export interface Insets {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

const SCALE_MIN = 0.09;
const SCALE_MAX = 0.75;
const FIT_MAX = 0.62;
const LABEL_ROOM = 380;
// Below this the nodes of the Genesis Tree are too close to click the right one.
const READABLE = 0.055;
const GENESIS_CLOSE = 0.14;
const TIP_WIDTH = 350;

@Component({
  selector: 'app-atlas-canvas',
  imports: [TPipe, AtlasMedalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <canvas
      #cv
      [class.drag]="dragging()"
      [class.hot]="store.hoveredNodeId() !== null && !dragging()"
      (pointerdown)="onDown($event)"
      (pointermove)="onMove($event)"
      (pointerup)="onUp($event)"
      (pointercancel)="onLeave()"
      (pointerleave)="onLeave()"
      (wheel)="onWheel($event)"
      (contextmenu)="onRight($event)"
    ></canvas>
    <canvas #glow class="glow" aria-hidden="true"></canvas>
    <img class="obs-frame" [attr.src]="obsCopy.src() || null" alt="" aria-hidden="true" />

    @if (tip(); as n) {
      <div class="tip" [style.left.px]="tipAt().left" [style.right.px]="tipAt().right" [style.top.px]="tipAt().top" [style.bottom.px]="tipAt().bottom">
        <h3>{{ name(n) }}</h3>
        @for (s of stats(n); track $index) {
          <p>{{ s }}</p>
        }
        @for (c of n.choices; track c.id) {
          <p class="opt" [class.on]="chosen(n) === c.id">{{ $index + 1 }}. {{ optionText(n, c.id) }}</p>
        }
        <p class="cost" [class.bad]="tipLine().bad">{{ tipLine().key | t: { n: tipLine().n } }}</p>
        @if (tipHint(); as hint) {
          <p class="opt">{{ hint.key | t: { n: hint.n } }}</p>
        }
      </div>
    }

    @if (card(); as c) {
      <div class="place" [style.left.px]="cardAt().left">
        <i class="above" [style.flex-basis.px]="cardAt().y"></i>
        <div
          #pop
          class="tip card"
          role="dialog"
          tabindex="-1"
          [attr.aria-label]="c.name"
          (keydown.escape)="$event.stopPropagation(); store.selectedNodeId.set(null)"
        >
          <header>
            <app-atlas-medal [tree]="store.activeTreeId()" [node]="c.id" [size]="42" />
            <h3>{{ c.name }}</h3>
            <button type="button" class="x" [title]="'widget.close' | t" [attr.aria-label]="'widget.close' | t" (click)="store.selectedNodeId.set(null)">×</button>
          </header>
          @for (s of c.stats; track $index) {
            <p>{{ s }}</p>
          }
          @for (o of c.options; track o.id) {
            <button type="button" class="pick" [class.on]="o.on" [disabled]="c.cost === null" [attr.aria-pressed]="o.on" (click)="store.pickChoice(c.id, o.id)">
              <i>{{ $index + 1 }}</i>
              <span>
                @for (line of o.lines; track $index) {
                  <b>{{ line }}</b>
                }
              </span>
            </button>
          }
          @if (c.taken) {
            <button
              type="button"
              class="btn small drop"
              (pointerenter)="store.removing.set(true)"
              (pointerleave)="store.removing.set(false)"
              (focus)="store.removing.set(true)"
              (blur)="store.removing.set(false)"
              (click)="store.removeNode(c.id)"
            >
              {{ 'atlas.node.remove' | t: { n: c.dropped } }}
            </button>
          } @else if (c.cost === null) {
            <p class="cost bad">{{ 'atlas.limitReached' | t: { n: c.max } }}</p>
          } @else {
            <p class="cost">{{ 'atlas.tip.cost' | t: { n: c.cost } }}</p>
          }
        </div>
        <i class="below" [style.flex-basis.px]="insets().bottom - 12"></i>
      </div>
    }
  `,
  host: { '(document:keydown.escape)': 'store.selectedNodeId.set(null)' },
  styles: `
    :host {
      display: block;
      position: absolute;
      inset: 0;
      overflow: hidden;
      background: #0f0c0b;
      user-select: none;
    }
    canvas,
    .obs-frame {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
    }
    .obs-frame {
      display: none;
      pointer-events: none;
    }
    .glow {
      pointer-events: none;
    }
    canvas {
      cursor: grab;
      touch-action: none;
      &.hot {
        cursor: pointer;
      }
      &.drag {
        cursor: grabbing;
      }
    }
    .tip {
      position: absolute;
      z-index: 5;
      width: max-content;
      max-width: 320px;
      padding: 11px 14px;
      border: 1px solid #7a5632;
      border-radius: 10px;
      background: rgba(17, 14, 12, 0.97);
      box-shadow: 0 14px 34px rgba(0, 0, 0, 0.65);
      pointer-events: none;
    }
    h3 {
      margin: 0 0 4px;
      font: 600 var(--fs-md) var(--font-title);
      color: #f1c97c;
    }
    p {
      margin: 3px 0;
      font-size: var(--fs-sm);
      line-height: 1.35;
      color: var(--text-2);
    }
    .opt {
      color: var(--muted);
      &.on {
        color: #fff3d6;
      }
    }
    // Beside the node; a tall card goes up first, then over the medals.
    .place {
      position: absolute;
      z-index: 6;
      top: 12px;
      bottom: 12px;
      display: flex;
      flex-direction: column;
      width: 350px;
      pointer-events: none;
    }
    .above {
      flex: 0 10000 auto;
    }
    .below {
      flex: 0 1 auto;
    }
    .card {
      position: static;
      flex: none;
      box-sizing: border-box;
      width: 100%;
      max-width: none;
      max-height: 100%;
      padding: 12px 14px 14px;
      overflow-y: auto;
      border-color: #b98545;
      outline: none;
      pointer-events: auto;
      header {
        display: flex;
        align-items: center;
        gap: 10px;
        margin-bottom: 6px;
      }
      h3 {
        flex: 1;
        margin: 0;
        font-size: var(--fs-lg);
      }
    }
    .x {
      display: grid;
      place-items: center;
      align-self: flex-start;
      width: 26px;
      height: 26px;
      padding: 0;
      border: 0;
      border-radius: 7px;
      background: none;
      font: 400 var(--fs-lg) / 1 var(--font-body);
      color: var(--muted);
      cursor: pointer;
      &:hover {
        background: #3a2a1b;
        color: var(--title);
      }
    }
    .pick {
      display: flex;
      align-items: center;
      gap: 11px;
      width: 100%;
      margin-top: 7px;
      padding: 9px 11px;
      border: 1px solid #4b3a28;
      border-radius: 9px;
      background: linear-gradient(90deg, #2a2017, #1c1612);
      font: 400 var(--fs-sm) / 1.3 var(--font-body);
      text-align: left;
      color: var(--text);
      cursor: pointer;
      i {
        display: grid;
        place-items: center;
        flex: none;
        width: 24px;
        height: 24px;
        border: 1px solid #7a5f3d;
        border-radius: 50%;
        font-style: normal;
        font-weight: 600;
        color: #cdb38a;
      }
      b {
        display: block;
        font-weight: 400;
        & + b {
          margin-top: 3px;
        }
      }
      &:hover:not(:disabled) {
        border-color: #f1c97c;
        background: linear-gradient(90deg, #46331d, #261c14);
        color: var(--title);
      }
      &:disabled {
        opacity: 0.5;
        cursor: default;
      }
      &.on {
        border-color: #f1c97c;
        background: linear-gradient(90deg, #5a3f1f, #2c2116);
        color: #fff3d6;
        i {
          border-color: #ffd48a;
          background: #f1b95c;
          color: #23170b;
        }
      }
    }
    .drop {
      width: 100%;
      margin-top: 12px;
      justify-content: center;
    }
    .cost {
      margin-top: 7px;
      font-weight: 600;
      color: #f1c97c;
      &.bad {
        color: var(--danger);
      }
    }
  `,
})
export class AtlasCanvasComponent {
  protected readonly store = inject(AtlasStore);
  readonly insets = input.required<Insets>();

  private readonly cv = viewChild.required<ElementRef<HTMLCanvasElement>>('cv');
  private readonly glow = viewChild.required<ElementRef<HTMLCanvasElement>>('glow');
  private shine: AtlasShine | null = null;
  protected readonly obsCopy = inject(ObsAppViewService).copyCanvas(() => this.cv().nativeElement);
  private readonly art = signal<AtlasArt | null>(null);

  // World point at the middle of the free area, and pixels per world unit.
  private view = { x: 0, y: 0, k: CLOSE_SCALE };
  private size = { w: 0, h: 0 };
  // How the tree is framed: once the player moves it, a resize or a folded panel leaves it alone.
  private frame: 'open' | 'near' | 'fit' | 'free' = 'open';
  private drag: { x: number; y: number; vx: number; vy: number; moved: boolean } | null = null;
  private raf = 0;

  // Nodes one point away.
  private readonly ready = computed(() => {
    const graph = this.store.activeGraph();
    const taken = new Set(this.store.activeAlloc().nodes);
    if (!graph) return [];
    const near = new Set([...graph.branches.map((b) => b.start), ...taken].flatMap((id) => graph.adj.get(id) ?? []));
    return [...near].filter((id) => !taken.has(id) && this.store.costOf(id) === 1);
  });

  protected readonly dragging = signal(false);
  private readonly mouse = signal({ x: 0, y: 0 });
  protected readonly tip = computed<AtlasNode | null>(() => {
    const id = this.store.hoveredNodeId();
    // One card at a time.
    return id === null || this.dragging() || this.store.inspectedNode() ? null : (this.store.activeGraph()?.byId.get(id) ?? null);
  });
  // The card opens to the right when it fits there, so it never covers the node, the search list or the bonuses.
  protected readonly tipAt = computed(() => {
    const { x, y } = this.mouse();
    return this.beside(x, y, 28);
  });
  protected readonly tipLine = computed<{ key: string; n: number; bad?: boolean }>(() => {
    const n = this.tip();
    const { add } = this.store.hoverPreview();
    if (add.length) return { key: 'atlas.tip.cost', n: add.length };
    if (n && this.store.activeAlloc().nodes.includes(n.id)) return { key: this.isNew(n.id) ? 'atlas.tip.new' : 'atlas.tip.taken', n: 0 };
    return { key: 'atlas.limitReached', n: n ? this.store.limitAt(n.id) : 0, bad: true };
  });

  protected readonly tipHint = computed<{ key: string; n: number } | null>(() => {
    const n = this.tip();
    if (!n) return null;
    if (this.store.activeAlloc().nodes.includes(n.id)) return { key: n.choices?.length ? 'atlas.tip.change' : 'atlas.tip.remove', n: this.store.droppedWith(n.id) };
    return n.choices?.length ? { key: 'atlas.tip.pick', n: 0 } : null;
  });

  // The card of the clicked node, where the option is picked.
  private readonly pop = viewChild<ElementRef<HTMLElement>>('pop');
  private readonly cardId = computed(() => this.store.inspectedNode()?.id ?? null);
  private readonly moved = signal(0);
  // Where the keyboard was when the card opened.
  private before: Element | null = null;
  protected readonly card = computed(() => {
    const n = this.store.inspectedNode();
    if (!n) return null;
    const pt = this.store.usePt();
    const alloc = this.store.activeAlloc();
    const taken = alloc.nodes.includes(n.id);
    const pick = taken ? alloc.choices[String(n.id)] : undefined;
    return {
      id: n.id,
      name: nodeName(n, pt),
      stats: nodeStats(n, pt),
      options: (n.choices ?? []).map((c) => ({ id: c.id, on: c.id === pick, lines: choiceStats(n, c.id, pt) })),
      taken,
      dropped: taken ? this.store.droppedWith(n.id) : 0,
      cost: taken ? 0 : this.store.costOf(n.id),
      max: this.store.limitAt(n.id),
    };
  });
  // Follows the node when the tree is moved.
  protected readonly cardAt = computed(() => {
    this.moved();
    this.insets();
    const n = this.store.inspectedNode();
    const s = this.toScreen();
    const { w, h } = this.size;
    const keep = (v: number, max: number): number => Math.max(40, Math.min(max - 40, v));
    const y = keep(n ? s.y(n.y) : 0, h);
    const x = keep(n ? s.x(n.x) : 0, w);
    const after = x + 38;
    const before = x - 38 - TIP_WIDTH;
    const last = w - TIP_WIDTH - 12;
    // On a small window it may go over the panel, never out of the screen.
    const left = after <= last - this.insets().right || before < 12 ? after : before;
    return { left: Math.max(12, Math.min(last, left)), y: Math.max(0, y - 60) };
  });

  private beside(x: number, y: number, gap: number): { left: number | null; right: number | null; top: number | null; bottom: number | null } {
    const { w, h } = this.size;
    const left = x + gap + TIP_WIDTH < w - this.insets().right || x < w / 3;
    const top = y < h / 2;
    return { left: left ? x + gap : null, right: left ? null : w - x + gap, top: top ? y - 12 : null, bottom: top ? null : h - y - 12 };
  }

  constructor() {
    // From the keyboard the option in use takes the focus; closing gives it back.
    afterRenderEffect(() => {
      const el = this.pop()?.nativeElement;
      if (this.cardId() !== null && el) {
        const at = document.activeElement;
        if (!el.contains(at)) this.before = at;
        // Opened by a click on the tree: no option looks picked beforehand.
        const first = at === document.body ? el : (el.querySelector<HTMLElement>('.pick.on') ?? el.querySelector<HTMLElement>('.pick:not(:disabled)') ?? el);
        first.focus({ preventScroll: true });
      } else if (this.before) {
        if (document.activeElement === document.body && this.before instanceof HTMLElement && this.before.isConnected) this.before.focus({ preventScroll: true });
        this.before = null;
      }
    });
    loadAtlasArt().then(
      (a) => this.art.set(a),
      // Without the pictures the tree is drawn with plain circles.
      (e: unknown) => console.warn('atlas art', e),
    );
    effect(() => {
      this.store.activeTreeId();
      untracked(() => this.open());
    });
    effect(() => {
      this.insets();
      untracked(() => this.reframe());
    });
    // The store outlives this screen: what was pointed before it opened does not count.
    const old = this.store.pointed();
    effect(() => {
      const p = this.store.pointed();
      if (p && p !== old) untracked(() => this.reveal(p.id));
    });
    effect(() => {
      this.art();
      treeBack(this.store.activeTreeId());
      this.store.activeAlloc();
      this.store.stageDiff();
      this.store.hoverPreview();
      this.store.selectedNodeId();
      this.store.found();
      this.draw();
    });
    // A node taken with a click opens the ring; opening a plan or another tree does not.
    let before = { id: this.store.activeTreeId(), nodes: this.store.activeAlloc().nodes };
    effect(() => {
      const now = { id: this.store.activeTreeId(), nodes: this.store.activeAlloc().nodes };
      const at = untracked(() => this.store.selectedNodeId() ?? this.store.hoveredNodeId());
      const node = at === null ? null : untracked(() => this.store.activeGraph()?.byId.get(at));
      if (node && now.id === before.id && now.nodes.includes(node.id) && !before.nodes.includes(node.id)) this.shine?.burst(node.x, node.y);
      before = now;
    });
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      this.shine = new AtlasShine(this.glow().nativeElement);
      const ro = new ResizeObserver(() => this.measure());
      ro.observe(this.cv().nativeElement);
      destroy.onDestroy(() => ro.disconnect());
      void document.fonts.ready.then(() => this.draw());
    });
    destroy.onDestroy(() => {
      cancelAnimationFrame(this.raf);
      this.shine?.destroy();
      this.store.hoveredNodeId.set(null);
      this.store.selectedNodeId.set(null);
    });
  }

  /** Too big to read whole: opens at the start node, and can be seen whole on demand. */
  readonly tall = computed(() => this.store.activeTreeId() === 'atlas' || this.store.activeTreeId() === 'genesis');

  private reframe(): void {
    if (this.frame === 'open') this.open();
    else if (this.frame === 'near') this.near();
    else if (this.frame === 'fit') this.fit();
    else this.draw();
  }

  private reveal(id: number): void {
    const n = this.store.activeGraph()?.byId.get(id);
    if (!n) return;
    const f = this.free();
    const at = (): { x: number; y: number } => ({ x: this.toScreen().x(n.x), y: this.toScreen().y(n.y) });
    const { x, y } = at();
    if (this.tooFar() || Math.abs(x - f.cx) > f.w / 2 || Math.abs(y - f.cy) > f.h / 2) {
      this.frame = 'free';
      this.look(n.x, n.y, this.tooFar() ? GENESIS_CLOSE : this.view.k);
    }
    this.mouse.set(at());
    this.store.hoveredNodeId.set(id);
  }

  fit(): void {
    const tree = this.store.activeTree();
    if (!tree) return;
    this.frame = 'fit';
    const b = tree.bounds;
    this.look((b.minX + b.maxX) / 2, (b.minY + b.maxY + this.under(tree)) / 2, this.fitScale(tree));
  }

  // The names of the branches go under the lowest nodes.
  private under(tree: AtlasTreeData): number {
    return tree.branches ? LABEL_ROOM : 0;
  }

  private fitScale(tree: AtlasTreeData): number {
    const b = tree.bounds;
    const free = this.free();
    return Math.min((free.w - 24) / (b.maxX - b.minX + 200), (free.h - 24) / (b.maxY - b.minY + 200 + this.under(tree)), FIT_MAX);
  }

  private tooFar(): boolean {
    return this.store.activeTreeId() === 'genesis' && this.view.k < READABLE;
  }

  // The Genesis Tree opens whole when it can be read that way.
  private open(): void {
    const tree = this.store.activeTree();
    if (!tree) return;
    if (tree.branches && this.fitScale(tree) >= READABLE) this.fit();
    else this.near();
    this.frame = 'open';
  }

  near(): void {
    const tree = this.store.activeTree();
    if (!tree) return;
    if (!this.tall()) this.fit();
    this.frame = 'near';
    if (!this.tall()) return;
    if (tree.branches) {
      this.look(0, 0, GENESIS_CLOSE);
      return;
    }
    const b = tree.bounds;
    const free = this.free();
    const k = Math.min(CLOSE_SCALE, (free.w - 20) / (b.maxX - b.minX + 240));
    this.look((b.minX + b.maxX) / 2, b.maxY + 190 - free.h / 2 / k, k);
  }

  protected name(n: AtlasNode): string {
    return nodeName(n, this.store.usePt());
  }

  protected stats(n: AtlasNode): readonly string[] {
    return nodeStats(n, this.store.usePt());
  }

  protected optionText(n: AtlasNode, id: number): string {
    return choiceStats(n, id, this.store.usePt()).join(' · ');
  }

  protected chosen(n: AtlasNode): number | undefined {
    return this.store.activeAlloc().choices[String(n.id)];
  }

  private isNew(id: number): boolean {
    return !!this.store.prevStage() && this.store.stageDiff().added.has(id);
  }

  private free(): { w: number; h: number; cx: number; cy: number } {
    const i = this.insets();
    const { w, h } = this.size;
    return { w: Math.max(100, w - i.left - i.right), h: Math.max(100, h - i.top - i.bottom), cx: (w + i.left - i.right) / 2, cy: (h + i.top - i.bottom) / 2 };
  }

  private measure(): void {
    const cv = this.cv().nativeElement;
    const dpr = window.devicePixelRatio || 1;
    const first = !this.size.w;
    this.size = { w: cv.clientWidth, h: cv.clientHeight };
    cv.width = Math.max(1, Math.round(this.size.w * dpr));
    cv.height = Math.max(1, Math.round(this.size.h * dpr));
    const glow = this.glow().nativeElement;
    glow.width = cv.width;
    glow.height = cv.height;
    this.reframe();
    // Opened from the summary with a node to change.
    const node = this.store.inspectedNode();
    if (first && node) {
      this.reveal(node.id);
      this.store.hoveredNodeId.set(null);
    }
    this.moved.update((n) => n + 1);
  }

  private look(x: number, y: number, k: number): void {
    const b = this.store.activeTree()?.bounds;
    if (!b) return;
    const m = 120 / k;
    this.view = { x: Math.max(b.minX - m, Math.min(b.maxX + m, x)), y: Math.max(b.minY - m, Math.min(b.maxY + m, y)), k };
    this.moved.update((n) => n + 1);
    this.draw();
  }

  protected onWheel(ev: WheelEvent): void {
    ev.preventDefault();
    const { x, y } = this.pointer(ev);
    const f = this.free();
    const { view } = this;
    const tree = this.store.activeTree();
    const min = tree ? Math.min(SCALE_MIN, this.fitScale(tree)) : SCALE_MIN;
    const k = Math.max(min, Math.min(SCALE_MAX, view.k * Math.exp(-ev.deltaY * 0.0012)));
    const shift = 1 / view.k - 1 / k;
    this.frame = 'free';
    this.look(view.x + (x - f.cx) * shift, view.y + (y - f.cy) * shift, k);
  }

  protected onDown(ev: PointerEvent): void {
    if (ev.button !== 0) return;
    this.before = null;
    this.cv().nativeElement.setPointerCapture(ev.pointerId);
    this.drag = { x: ev.clientX, y: ev.clientY, vx: this.view.x, vy: this.view.y, moved: false };
  }

  protected onMove(ev: PointerEvent): void {
    const at = this.pointer(ev);
    const d = this.drag;
    if (d) {
      const dx = (ev.clientX - d.x) * at.zoom;
      const dy = (ev.clientY - d.y) * at.zoom;
      if (Math.hypot(dx, dy) > 4) d.moved = true;
      if (d.moved) {
        this.dragging.set(true);
        this.frame = 'free';
        this.look(d.vx - dx / this.view.k, d.vy - dy / this.view.k, this.view.k);
      }
      return;
    }
    this.mouse.set(at);
    this.store.hoveredNodeId.set(this.nodeAt(at));
  }

  protected onUp(ev: PointerEvent): void {
    const d = this.drag;
    this.drag = null;
    this.dragging.set(false);
    if (!d || d.moved) return;
    const at = this.pointer(ev);
    const hit = this.nodeAt(at);
    if (this.tooFar()) this.zoomIn(at);
    else if (hit !== null) this.store.clickNode(hit);
    else this.store.selectedNodeId.set(null);
  }

  private zoomIn(at: { x: number; y: number }): void {
    const f = this.free();
    this.frame = 'free';
    this.look(this.view.x + (at.x - f.cx) / this.view.k, this.view.y + (at.y - f.cy) / this.view.k, GENESIS_CLOSE);
  }

  protected onRight(ev: MouseEvent): void {
    ev.preventDefault();
    const hit = this.nodeAt(this.pointer(ev));
    if (hit !== null) this.store.removeNode(hit);
  }

  protected onLeave(): void {
    this.drag = null;
    this.dragging.set(false);
    this.store.hoveredNodeId.set(null);
  }

  // `zoom`: canvas pixels per screen pixel ("App size" in Settings scales the page).
  private pointer(ev: MouseEvent): { x: number; y: number; zoom: number } {
    const r = this.cv().nativeElement.getBoundingClientRect();
    const zoom = r.width ? this.size.w / r.width : 1;
    return { x: (ev.clientX - r.left) * zoom, y: (ev.clientY - r.top) * zoom, zoom };
  }

  private toScreen(): { x: (wx: number) => number; y: (wy: number) => number } {
    const f = this.free();
    const { x, y, k } = this.view;
    return { x: (wx) => f.cx + (wx - x) * k, y: (wy) => f.cy + (wy - y) * k };
  }

  private nodeAt(at: { x: number; y: number }): number | null {
    const s = this.toScreen();
    let best: number | null = null;
    let bestD = Infinity;
    const tree = this.store.activeTree();
    if (!tree) return null;
    for (const n of tree.nodes) {
      if (n.kind === 'start') continue;
      const d = Math.hypot(s.x(n.x) - at.x, s.y(n.y) - at.y);
      if (d < bestD && d < Math.max(13, NODE_ART[n.kind].frame * this.view.k * nodeScale(tree.group) * 0.52)) {
        best = n.id;
        bestD = d;
      }
    }
    return best;
  }

  private draw(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.paint();
      this.obsCopy.update();
    });
  }

  private paint(): void {
    const tree = this.store.activeTree();
    if (!tree) return;
    const { store } = this;
    const view = { ...this.size, k: this.view.k, cx: this.free().cx, ...this.toScreen() };
    this.shine?.update(view, { tree, alloc: store.activeAlloc(), ready: this.ready(), picks: true });
    paintTree(this.cv().nativeElement, view, {
      tree,
      alloc: store.activeAlloc(),
      art: this.art(),
      back: treeBack(tree.id),
      labels: store.branchLabels(tree.id),
      ...store.hoverPreview(),
      found: store.found(),
      fresh: store.prevStage() ? store.stageDiff().added : undefined,
      hovered: store.hoveredNodeId(),
      selected: store.selectedNodeId(),
    });
  }
}
