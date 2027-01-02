import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, afterRenderEffect, computed, effect, inject, signal, viewChild } from '@angular/core';
import { ObsAppViewService } from '../background/obs-app-view.service';
import { TPipe } from '../i18n/i18n';
import { ALL_TREES, TREE_LOOK, loadAtlasArt, treeBack, type AtlasArt } from './atlas-art';
import { AtlasBonusesComponent } from './atlas-bonuses.component';
import { choiceStats, diffStage, joinLists, nodeName, nodeStats, totalPointsOf } from './atlas-engine';
import { AtlasMedalComponent } from './atlas-medal.component';
import { paintTree } from './atlas-paint';
import { posterNotes, posterView } from './atlas-poster';
import { AtlasShine } from './atlas-shine';
import { AtlasStore } from './atlas.store';
import type { AtlasTreeId } from './atlas-types';

const MARGIN = 18;
const NARROW = 1080;
const MEDAL = 82;
const SLIM_MAX = 400;
const SLIM_NAMED = 330;

@Component({
  selector: 'app-atlas-summary',
  imports: [TPipe, AtlasBonusesComponent, AtlasMedalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './atlas-summary.component.html',
  styleUrl: './atlas-summary.component.scss',
  host: { '(document:keydown.escape)': 'closeDrawer()' },
})
export class AtlasSummaryComponent {
  protected readonly store = inject(AtlasStore);
  private readonly cv = viewChild.required<ElementRef<HTMLCanvasElement>>('cv');
  private readonly glow = viewChild.required<ElementRef<HTMLCanvasElement>>('glow');
  private shine: AtlasShine | null = null;
  protected readonly obsCopy = inject(ObsAppViewService).copyCanvas(() => this.cv().nativeElement);
  private readonly art = signal<AtlasArt | null>(null);
  private readonly size = signal({ w: 0, h: 0 });
  private raf = 0;

  private readonly box = viewChild<ElementRef<HTMLElement>>('box');
  private readonly strip = viewChild<ElementRef<HTMLElement>>('strip');
  private readonly opener = viewChild<ElementRef<HTMLElement>>('opener');
  protected readonly drawer = signal(false);
  protected readonly pointed = signal<number | null>(null);

  protected readonly stages = computed(() => this.store.plan().stages.map((s, i) => ({ id: s.id, name: this.store.stageName(s, i) })));
  protected readonly trees = computed(() => {
    const { trees } = this.store.currentStage();
    return ALL_TREES.filter((id) => trees[id]?.nodes.length).map((id) => ({ id, points: trees[id]?.nodes.length ?? 0, over: this.store.isOver(id) }));
  });
  protected readonly empty = computed(() => !totalPointsOf(this.store.currentStage()));

  protected readonly shown = computed(() => {
    const open = this.store.activeTreeId();
    const id = this.trees().find((t) => t.id === open)?.id ?? this.trees()[0]?.id;
    const graph = id && this.store.graphsById().get(id);
    const alloc = id && this.store.currentStage().trees[id];
    if (!graph || !alloc) return null;
    const prev = this.store.prevStage();
    const before = prev?.trees[id];
    return { id, tree: graph.tree, alloc, before, first: !prev, diff: diffStage(before?.nodes ?? [], alloc.nodes) };
  });

  private readonly narrow = computed(() => this.size().w < NARROW);
  protected readonly card = computed(() => (this.narrow() ? 200 : 262));
  // The medals take the bottom from side to side when there are many of them.
  protected readonly wide = computed(() => (this.trees().length + (this.trees().some((t) => t.id === 'genesis') ? 0.6 : 0)) * MEDAL > this.size().w - (this.card() + MARGIN) * 2 - 20);
  private readonly view = computed(() => {
    const p = this.shown();
    const { w, h } = this.size();
    return p && w ? posterView(p.tree, p.alloc, { w, h, side: this.card() + MARGIN, top: this.stages().length > 1 ? 116 : 78, bottom: 128 }) : null;
  });

  protected readonly notes = computed(() => {
    const p = this.shown();
    const v = this.view();
    if (!p || !v) return [];
    const pt = this.store.usePt();
    const wide = this.wide();
    // In a narrow window the stage buttons reach over the notes.
    const top = this.narrow() && this.stages().length > 1 ? 108 : 76;
    const notes = posterNotes(p.tree, p.alloc, v, top, { left: wide ? 118 : 24, right: wide ? 118 : 74 });
    // Thin rows use the room left beside the tree.
    const free = Math.min(...p.tree.nodes.map((n) => v.x(n.x))) - MARGIN - 70;
    const width = notes[0]?.lines ? this.card() : Math.max(this.card(), Math.min(SLIM_MAX, free));
    const side = width + MARGIN;
    return notes.map((n) => {
      const pick = p.alloc.choices[String(n.node.id)];
      const text = (n.node.choices?.length ? choiceStats(n.node, pick, pt) : joinLists(nodeStats(n.node, pt))).join(' · ');
      const x = n.right ? v.w - side : side;
      const bend = Math.max(24, Math.abs(n.to.x - x) * 0.45) * (n.right ? -1 : 1);
      return {
        ...n,
        id: n.node.id,
        width,
        named: n.lines > 0 || width >= SLIM_NAMED,
        name: nodeName(n.node, pt),
        text,
        isNew: !p.first && (p.diff.added.has(n.node.id) || p.before?.choices[String(n.node.id)] !== pick),
        line: `M${x} ${n.y}C${x + bend} ${n.y} ${n.to.x - bend * 0.6} ${n.to.y} ${n.to.x} ${n.to.y}`,
      };
    });
  });

  constructor() {
    loadAtlasArt().then(
      (a) => this.art.set(a),
      (e: unknown) => console.warn('atlas art', e),
    );
    effect(() => {
      this.art();
      const p = this.shown();
      if (p) treeBack(p.id);
      this.view();
      this.pointed();
      this.draw();
    });
    afterRenderEffect(() => {
      this.store.currentStage();
      this.strip()?.nativeElement.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    afterRenderEffect(() => this.box()?.nativeElement.focus());
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      this.shine = new AtlasShine(this.glow().nativeElement);
      const ro = new ResizeObserver(() => this.measure());
      ro.observe(this.cv().nativeElement);
      destroy.onDestroy(() => ro.disconnect());
    });
    destroy.onDestroy(() => {
      cancelAnimationFrame(this.raf);
      this.shine?.destroy();
    });
  }

  protected rgb(id: AtlasTreeId): string {
    return TREE_LOOK[id].rgb;
  }

  protected closeDrawer(): void {
    if (!this.drawer()) return;
    this.drawer.set(false);
    this.opener()?.nativeElement.focus();
  }

  protected edit(id: number): void {
    const p = this.shown();
    if (!p) return;
    this.store.selectTree(p.id);
    this.store.tab.set('build');
    this.store.selectedNodeId.set(id);
  }

  private measure(): void {
    const cv = this.cv().nativeElement;
    const dpr = window.devicePixelRatio || 1;
    const [w, h] = [cv.clientWidth, cv.clientHeight];
    cv.width = Math.max(1, Math.round(w * dpr));
    cv.height = Math.max(1, Math.round(h * dpr));
    const glow = this.glow().nativeElement;
    glow.width = cv.width;
    glow.height = cv.height;
    this.size.set({ w, h });
    this.draw();
  }

  private draw(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      const p = this.shown();
      const v = this.view();
      const cv = this.cv().nativeElement;
      if (p && v) paintTree(cv, v, { tree: p.tree, alloc: p.alloc, art: this.art(), back: treeBack(p.id), labels: this.store.branchLabels(p.id), selected: this.pointed(), faint: true });
      else cv.getContext('2d')?.clearRect(0, 0, cv.width, cv.height);
      this.shine?.update(v, p && v ? { tree: p.tree, alloc: p.alloc } : null);
      this.obsCopy.update();
    });
  }
}
