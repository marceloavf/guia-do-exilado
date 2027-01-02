import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, effect, inject, input, signal, viewChild } from '@angular/core';
import { ObsAppViewService } from '../background/obs-app-view.service';
import { loadAtlasArt, treeBack, type AtlasArt } from './atlas-art';
import { paintTree } from './atlas-paint';
import { thumbView } from './atlas-poster';
import type { AtlasTreeAlloc, AtlasTreeData } from './atlas-types';

// The real tree of a plan, in card size.
@Component({
  selector: 'app-atlas-thumb',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <canvas #cv aria-hidden="true"></canvas>
    <img class="obs-frame" [attr.src]="obsCopy.src() || null" alt="" aria-hidden="true" />
  `,
  styles: `
    :host {
      position: relative;
      display: block;
      overflow: hidden;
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
    }
  `,
})
export class AtlasThumbComponent {
  readonly tree = input.required<AtlasTreeData>();
  readonly alloc = input.required<AtlasTreeAlloc>();
  private readonly cv = viewChild.required<ElementRef<HTMLCanvasElement>>('cv');
  protected readonly obsCopy = inject(ObsAppViewService).copyCanvas(() => this.cv().nativeElement);
  private readonly art = signal<AtlasArt | null>(null);
  private readonly size = signal({ w: 0, h: 0 });

  constructor() {
    loadAtlasArt().then(
      (a) => this.art.set(a),
      (e: unknown) => console.warn('atlas art', e),
    );
    effect(() => {
      const { w, h } = this.size();
      const [tree, alloc, art] = [this.tree(), this.alloc(), this.art()];
      if (!w || !h) return;
      const cv = this.cv().nativeElement;
      const dpr = window.devicePixelRatio || 1;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      paintTree(cv, thumbView(tree, alloc, w, h), { tree, alloc, art, back: treeBack(tree.id), bare: true });
      this.obsCopy.update();
    });
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const cv = this.cv().nativeElement;
      const ro = new ResizeObserver(() => this.size.set({ w: cv.clientWidth, h: cv.clientHeight }));
      ro.observe(cv);
      destroy.onDestroy(() => ro.disconnect());
    });
  }
}
