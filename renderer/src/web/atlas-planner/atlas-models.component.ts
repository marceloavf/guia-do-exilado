import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { ALL_TREES } from './atlas-art';
import { fromCode } from './atlas-codec';
import { totalPointsOf } from './atlas-engine';
import { instantiatePreset } from './atlas-presets';
import { AtlasThumbComponent } from './atlas-thumb.component';
import { AtlasStore } from './atlas.store';
import type { AtlasPlan, AtlasTreeAlloc, AtlasTreeData, AtlasTreeId } from './atlas-types';

@Component({
  selector: 'app-atlas-models',
  imports: [TPipe, IconComponent, AtlasThumbComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2>{{ 'atlas.saved.heading' | t }}</h2>
    <div class="grid">
      @for (s of saved(); track s.entry.id) {
        <article [class.on]="store.openId() === s.entry.id">
          @if (s.view; as v) {
            <app-atlas-thumb [tree]="v.tree" [alloc]="v.alloc" />
          }
          <header>
            <h3>{{ s.entry.name }}</h3>
            <button type="button" class="icon-btn" [title]="'atlas.saved.delete' | t" [attr.aria-label]="('atlas.saved.delete' | t) + ': ' + s.entry.name" (click)="store.deleteSavedPlan(s.entry.id)">
              <app-icon name="trash" [size]="16" />
            </button>
          </header>
          @if (s.view; as v) {
            <div class="row">
              <small>{{ 'atlas.presets.stagesN' | t: { n: v.stages } }} · {{ 'atlas.summary.totalPts' | t: { n: v.points } }}</small>
              <button type="button" class="btn small primary" [attr.aria-label]="('atlas.open' | t) + ': ' + s.entry.name" (click)="store.openSavedPlan(s.entry)">{{ 'atlas.open' | t }}</button>
            </div>
          } @else {
            <p>{{ 'atlas.saved.broken' | t }}</p>
          }
        </article>
      } @empty {
        <p class="none">{{ 'atlas.saved.empty' | t }}</p>
      }
    </div>

    <h2>{{ 'atlas.presets.heading' | t }}</h2>
    <div class="grid">
      @for (m of models(); track m.spec.id) {
        <article>
          @if (m.view; as v) {
            <app-atlas-thumb [tree]="v.tree" [alloc]="v.alloc" />
          }
          <header>
            <h3>{{ 'atlas.preset.' + m.spec.id | t }}</h3>
          </header>
          <p>{{ 'atlas.preset.' + m.spec.id + '.desc' | t }}</p>
          @for (x of m.variants; track x.variant.id) {
            <div class="row">
              <span>
                <b>{{ 'atlas.preset.' + m.spec.id + '.' + x.variant.id | t }}</b>
                <small>
                  @for (c of x.counts; track c.id) {
                    <i>{{ 'atlas.tree.' + c.id | t }} {{ c.n }}</i>
                  }
                </small>
              </span>
              <button type="button" class="btn small primary" [attr.aria-label]="('atlas.open' | t) + ': ' + ('atlas.preset.' + m.spec.id | t) + ', ' + ('atlas.preset.' + m.spec.id + '.' + x.variant.id | t)" (click)="store.loadPreset(m.spec, x.variant)">{{ 'atlas.open' | t }}</button>
            </div>
          }
        </article>
      }
    </div>
  `,
  styles: `
    :host {
      flex: 1;
      min-height: 0;
      overflow: auto;
      padding: 4px 18px 24px;
    }
    h2 {
      margin: 6px 0 12px;
      font: 600 var(--fs-lg) var(--font-title);
      color: var(--title);
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(330px, 1fr));
      gap: 16px;
      margin-bottom: 26px;
    }
    article {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 0 16px 14px;
      overflow: hidden;
      border: 1px solid var(--line-2);
      border-radius: 14px;
      background: rgba(24, 20, 17, 0.94);
      &.on {
        border-color: var(--copper);
      }
    }
    app-atlas-thumb {
      height: 230px;
      margin: 0 -16px 4px;
      border-bottom: 1px solid var(--line-2);
    }
    header {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    header:first-child {
      margin-top: 14px;
    }
    h3 {
      flex: 1;
      min-width: 0;
      margin: 0;
      font: 600 var(--fs-lg) / 1.2 var(--font-title);
      color: #f1c97c;
      overflow-wrap: anywhere;
    }
    p {
      margin: 0;
      font-size: var(--fs-sm);
      line-height: 1.35;
      color: var(--text-2);
    }
    .none {
      grid-column: 1 / -1;
      color: var(--muted);
    }
    .row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding-top: 8px;
      border-top: 1px solid var(--line);
      span {
        min-width: 0;
      }
      b {
        font-weight: 600;
        color: var(--text);
      }
      small {
        display: block;
        font-size: var(--fs-xs);
        color: var(--muted);
      }
      i {
        font-style: normal;
        white-space: nowrap;
        & + i::before {
          content: ' · ';
          white-space: pre;
        }
      }
    }
  `,
})
export class AtlasModelsComponent {
  protected readonly store = inject(AtlasStore);

  protected readonly models = computed(() => {
    const data = this.store.dataset();
    if (!data) return [];
    return this.store.presetSpecs().map((spec) => {
      const plans = spec.variants.map((v) => instantiatePreset(spec, v, data, '', ''));
      const variants = spec.variants.map((variant, i) => ({ variant, counts: this.countsOf(plans[i]) }));
      return { spec, variants, view: this.viewOf(plans[0], spec.tree) };
    });
  });

  // Any setting changed gives a new list; the drawings are only redone for a new code.
  private readonly viewByCode = computed(() => {
    const data = this.store.dataset();
    const known = new Map<string, ReturnType<AtlasModelsComponent['viewOf']>>();
    return (code: string) => {
      if (!known.has(code)) {
        const plan = data ? fromCode(code, data) : null;
        known.set(code, plan ? this.viewOf(plan) : null);
      }
      return known.get(code) ?? null;
    };
  });
  protected readonly saved = computed(() => this.store.saved().map((entry) => ({ entry, view: this.viewByCode()(entry.code) })));

  private countsOf(plan: AtlasPlan) {
    const { trees } = plan.stages[plan.stages.length - 1];
    return ALL_TREES.map((id) => ({ id, n: trees[id]?.nodes.length ?? 0 })).filter((c) => c.n);
  }

  // The card shows the plan as it ends, by default through the tree with the most points.
  private viewOf(plan: AtlasPlan, main?: AtlasTreeId): { tree: AtlasTreeData; alloc: AtlasTreeAlloc; stages: number; points: number } | null {
    const last = plan.stages[plan.stages.length - 1];
    if (!last) return null;
    const count = (id: AtlasTreeId): number => last.trees[id]?.nodes.length ?? 0;
    const id = main ?? ALL_TREES.reduce((best, x) => (count(x) > count(best) ? x : best), plan.activeTree);
    const tree = this.store.treesById().get(id);
    return tree ? { tree, alloc: last.trees[id] ?? { nodes: [], choices: {} }, stages: plan.stages.length, points: totalPointsOf(last) } : null;
  }
}
