import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { ContentBlock, GuideContent } from '../background/bridge';
import { GuideBlocksComponent } from '../guides/guide-blocks.component';
import { GuideSectionsComponent } from '../guides/guide-sections.component';
import { pagesOf } from '../guides/guide-layout';
import type { GuideBlock } from '../guides/guide-types';
import { GuidesState } from '../guides/guides.state';
import { TPipe } from '../i18n/i18n';
import { blocksOf } from './content-blocks';
import { blockDiff } from './content-diff';

// Blocks in a row that are all new or all old, so that steps stay together.
interface Row {
  blocks: GuideBlock[];
  isNew: boolean;
}

// A whole guide on one page, as the reader will see it: preview of the editor and reading of who approves.
@Component({
  selector: 'app-guide-view',
  imports: [TPipe, GuideBlocksComponent, GuideSectionsComponent],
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
      @if (c.plan) {
        <p class="plan" [class.new]="c.newPlan">{{ state.loc(c.plan) }}</p>
      }
      @if (c.title) {
        <h2 [class.new]="c.newTitle"><small>{{ c.n }}</small> {{ state.loc(c.title) }}</h2>
      }
      @if (c.intro) {
        <p class="intro" [class.new]="c.newIntro">{{ state.loc(c.intro) }}</p>
      }
      @if (!base()) {
        <app-guide-sections [blocks]="c.blocks" />
      }
      @for (r of c.rows; track $index) {
        <div class="b" [class.new]="r.isNew">
          @if (r.isNew) {
            <small class="mark">{{ 'content.changed' | t }}</small>
          }
          <app-guide-blocks [blocks]="r.blocks" [minSteps]="1" />
        </div>
      }
    }
    @if (gone().length || goneTitles().length) {
      <h2>{{ 'content.removed' | t }}</h2>
      @for (t of goneTitles(); track $index) {
        <p class="intro">{{ state.loc(t) }}</p>
      }
      <div class="gone"><app-guide-blocks [blocks]="gone()" /></div>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 14px;
      overflow-wrap: anywhere;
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
    .plan {
      margin: 18px 0 -8px;
      color: var(--copper-2);
      font: 600 var(--fs-2xl) / 1.2 var(--font-title);
    }
    .intro {
      margin: 0;
      color: var(--text-2);
      font-size: var(--fs-md);
    }
    .b,
    .gone {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .gone {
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
  protected readonly goneTitles = computed(() => {
    const shown = (g: GuideContent | null) => pagesOf(g?.chapters ?? []).flatMap((p) => p.items.map((it) => it.title));
    const now = shown(this.body());
    // One for one: two strategies may each have a chapter with this title.
    return shown(this.base()).filter((t) => {
      const at = now.indexOf(t);
      if (at >= 0) now.splice(at, 1);
      return at < 0;
    });
  });
  protected readonly pages = computed(() => {
    const g = this.body();
    const base = this.base();
    const added = this.diff().added;
    const rows = (blocks: readonly ContentBlock[]): Row[] => {
      const out: Row[] = [];
      for (const b of base ? blocks : []) {
        const isNew = added.has(b);
        const ready = blocksOf([b], this.images());
        const last = out.at(-1);
        if (last?.isNew === isNew) last.blocks.push(...ready);
        else out.push({ blocks: ready, isNew });
      }
      return out;
    };
    // Name of the strategy above its first chapter, as in the reader.
    const was = pagesOf(base?.chapters ?? []);
    const places = pagesOf(g.chapters).flatMap((p) => {
      const newPlan = !!base && !!p.title && !was.some((o) => o.title === p.title);
      return p.items.map((it, k) => ({ plan: k ? '' : p.title, title: it.title, newPlan }));
    });
    const kept = (i: number): boolean => !!base?.chapters.some((o) => o.title === g.chapters[i].title);
    // Under a strategy with a new name, only that name changed.
    const sameUnderNew = (i: number): boolean => places[i].newPlan && was.some((o) => o.items.some((x) => x.title === places[i].title));
    const chapters = g.chapters.map((c, i) => ({
      ...places[i],
      n: String(i + 1).padStart(2, '0'),
      intro: c.intro ?? '',
      newTitle: !!base && !kept(i) && !sameUnderNew(i),
      newIntro: !!base && !base.chapters.some((o) => (o.intro ?? '') === (c.intro ?? '')),
      blocks: blocksOf(c.blocks, this.images()),
      rows: rows(c.blocks),
    }));
    return [{ plan: '', newPlan: false, n: '', title: '', intro: '', newTitle: false, newIntro: false, blocks: blocksOf(g.about, this.images()), rows: rows(g.about) }, ...chapters];
  });
}
