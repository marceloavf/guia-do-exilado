import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, inject, signal } from '@angular/core';
import { I18n, TPipe } from '../i18n/i18n';
import { ALL_TREES, TREE_LOOK } from './atlas-art';
import { AtlasCanvasComponent, type Insets } from './atlas-canvas.component';
import { nodeName, totalPointsOf } from './atlas-engine';
import { AtlasMedalComponent } from './atlas-medal.component';
import { AtlasPanelComponent } from './atlas-panel.component';
import { AtlasStore } from './atlas.store';
import type { AtlasStage } from './atlas-types';

// Same widths as the @container rules in the style sheet.
const NARROW = 1230;
const TITLE_LOW = 1130;

@Component({
  selector: 'app-atlas-build',
  imports: [TPipe, AtlasCanvasComponent, AtlasMedalComponent, AtlasPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './atlas-build.component.html',
  styleUrl: './atlas-build.component.scss',
  host: { '[class.folded]': '!panel()' },
})
export class AtlasBuildComponent {
  protected readonly store = inject(AtlasStore);
  private readonly i18n = inject(I18n);
  protected readonly panel = signal(true);
  private readonly room = signal<'wide' | 'narrow' | 'low'>('wide');
  protected readonly active = this.store.activeTreeId;
  protected readonly insets = computed<Insets>(() => {
    const room = this.room();
    // With little room the title goes under the buttons.
    return { left: 70, top: room === 'low' ? 108 : 64, right: !this.panel() ? 16 : room === 'wide' ? 336 : 288, bottom: 108 };
  });

  // The way to pick nodes without the mouse, and to find the ones out of view.
  protected readonly results = computed(() => {
    const found = this.store.found();
    if (!found) return null;
    const taken = new Set(this.store.activeAlloc().nodes);
    return (this.store.activeTree()?.nodes ?? []).filter((n) => found.has(n.id)).map((n) => ({ id: n.id, name: nodeName(n, this.store.usePt()), taken: taken.has(n.id) }));
  });

  protected readonly medals = computed(() =>
    ALL_TREES.map((id) => {
      const points = this.store.pointsIn(id);
      const max = this.store.maxIn(id);
      return { id, points, max, on: this.active() === id, over: this.store.isOver(id), rgb: TREE_LOOK[id].rgb, fill: `${max ? Math.min(100, (points / max) * 100) : 0}%` };
    }),
  );

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const ro = new ResizeObserver(() => this.room.set(host.clientWidth <= TITLE_LOW ? 'low' : host.clientWidth <= NARROW ? 'narrow' : 'wide'));
    ro.observe(host);
    inject(DestroyRef).onDestroy(() => {
      ro.disconnect();
      this.store.search.set('');
    });
  }

  protected stageTitle(st: AtlasStage, i: number): string {
    return `${this.store.stageName(st, i)} · ${this.i18n.t('atlas.summary.totalPts', { n: totalPointsOf(st) })}`;
  }

  protected pick(id: number, box: HTMLElement): void {
    // Leaving the list drops what was pointed, and the tree lights up the node that is pointed when it is taken.
    box.focus();
    this.store.hoveredNodeId.set(id);
    this.store.clickNode(id);
    this.store.search.set('');
  }

  protected search(ev: Event): void {
    this.store.search.set((ev.target as HTMLInputElement).value);
  }
}
