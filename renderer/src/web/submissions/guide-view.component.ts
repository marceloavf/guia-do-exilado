import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { ContentBlock, GuideContent } from '../background/bridge';
import { GuideBlocksComponent } from '../guides/guide-blocks.component';
import type { GuideBlock } from '../guides/guide-types';
import { GuidesState } from '../guides/guides.state';
import { TPipe } from '../i18n/i18n';
import { blocksOf } from './content-blocks';
import { blockDiff } from './content-diff';

interface Row {
  block: GuideBlock[];
  isNew: boolean;
}

// A whole guide on one page, as the reader will see it: preview of the editor and reading of who approves.
@Component({
  selector: 'app-guide-view',
  imports: [TPipe, GuideBlocksComponent],
  providers: [GuidesState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let g = body();
    @if (images()[g.cover]; as src) {
      <div class="hero"><img [src]="src" alt="" /></div>
    }
    <h1 [class.new]="isNew('title')">{{ state.loc(g.title) }}</h1>
    <p class="intro" [class.new]="isNew('desc')">{{ state.loc(g.desc) }}</p>
    @for (c of pages(); track $index) {
      @if (c.title) {
        <h2 [class.new]="c.newTitle"><small>{{ c.n }}</small> {{ state.loc(c.title) }}</h2>
      }
      @if (c.intro) {
        <p class="intro" [class.new]="c.newIntro">{{ state.loc(c.intro) }}</p>
      }
      @for (r of c.rows; track $index) {
        <div class="b" [class.new]="r.isNew">
          @if (r.isNew) {
            <small class="mark">{{ 'content.changed' | t }}</small>
          }
          <app-guide-blocks [blocks]="r.block" />
        </div>
      }
    }
    @if (gone().length) {
      <h2>{{ 'content.removed' | t }}</h2>
      <div class="gone"><app-guide-blocks [blocks]="gone()" /></div>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 14px;
      > * {
        flex: none;
      }
    }
    .hero {
      height: 170px;
      border-radius: 14px;
      overflow: hidden;
      img {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }
    }
    h1 {
      margin: 0;
      font: 600 var(--fs-2xl) / 1.2 var(--font-body);
      color: var(--title);
    }
    h2 {
      margin: 12px 0 0;
      padding-top: 14px;
      border-top: 1px solid var(--line);
      font: 600 var(--fs-xl) / 1.25 var(--font-body);
      color: #f4ebde;
      small {
        color: var(--copper-dim);
        font-size: var(--fs-sm);
      }
    }
    .intro {
      margin: 0;
      color: var(--text-2);
      font-size: var(--fs-md);
    }
    .gone {
      display: flex;
      flex-direction: column;
      gap: 12px;
      opacity: 0.6;
    }
    .new {
      padding: 8px 12px;
      border-left: 3px solid var(--edge);
      border-radius: 6px;
      background: rgba(124, 199, 255, 0.05);
    }
    .mark {
      display: block;
      margin-bottom: 4px;
      color: var(--edge);
      font-size: var(--fs-xs);
    }
  `,
})
export class GuideViewComponent {
  readonly body = input.required<GuideContent>();
  readonly images = input<Record<string, string>>({});
  // The version on the air: what is not in it gets marked.
  readonly base = input<GuideContent | null>(null);

  protected readonly state = inject(GuidesState);

  constructor() {
    this.state.showAll.set(true);
  }

  protected isNew(field: 'title' | 'desc'): boolean {
    const base = this.base();
    return !!base && base[field] !== this.body()[field];
  }

  private readonly diff = computed(() => blockDiff(this.body(), this.base()));
  protected readonly gone = computed(() => blocksOf(this.diff().gone, this.images()));
  protected readonly pages = computed(() => {
    const g = this.body();
    const base = this.base();
    const added = this.diff().added;
    const rows = (blocks: readonly ContentBlock[]): Row[] => blocks.map((b) => ({ block: blocksOf([b], this.images()), isNew: added.has(b) }));
    const chapters = g.chapters.map((c, i) => ({
      n: String(i + 1).padStart(2, '0'),
      title: c.title,
      intro: c.intro ?? '',
      newTitle: !!base && !base.chapters.some((o) => o.title === c.title),
      newIntro: !!base && !base.chapters.some((o) => (o.intro ?? '') === (c.intro ?? '')),
      rows: rows(c.blocks),
    }));
    return [{ n: '', title: '', intro: '', newTitle: false, newIntro: false, rows: rows(g.about) }, ...chapters];
  });
}
