import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TPipe } from '../i18n/i18n';
import { ALL_TREES } from './atlas-art';
import { groupBonuses } from './atlas-engine';
import { AtlasMedalComponent } from './atlas-medal.component';
import type { AtlasBonusRow } from './atlas-types';

@Component({
  selector: 'app-atlas-bonuses',
  imports: [TPipe, AtlasMedalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (g of groups(); track g.treeId + (g.topic ?? g.branch)) {
      <section>
        <h4>
          <app-atlas-medal [tree]="g.treeId" [node]="g.nodeId" />
          {{ (g.topic ? 'atlas.topic.' + g.topic : 'atlas.tree.' + g.treeId) | t }}@if (g.branch) {: {{ 'atlas.branch.' + g.branch | t }}}
        </h4>
        <ul>
          @for (r of g.rows; track r.key) {
            <li>
              @if (r.label) {
                <b class="who">{{ r.label }}:</b>
              }
              <span class="text">@for (p of parts(r.text); track $index) {<span [class.num]="$odd">{{ p }}</span>}</span>
              @if (r.times > 1) {
                <b class="times">×{{ r.times }}</b>
              }
              @if (r.isNew) {
                <em>{{ 'atlas.bonus.new' | t }}</em>
              } @else if (r.delta) {
                <em [class.down]="r.delta < 0">{{ r.delta > 0 ? '+' : '' }}{{ r.delta }}</em>
              }
            </li>
          }
        </ul>
      </section>
    } @empty {
      <p>{{ 'atlas.bonuses.none' | t }}</p>
    }
  `,
  styles: `
    :host {
      display: block;
      font-size: var(--fs-sm);
      line-height: 1.3;
    }
    section {
      margin-bottom: 13px;
    }
    h4 {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0 0 4px;
      font-size: var(--fs-sm);
      font-weight: 600;
      color: var(--copper-2);
    }
    ul {
      margin: 0;
      padding: 0 0 0 32px;
      list-style: none;
    }
    li {
      padding: 4px 0;
      color: var(--text-2);
      & + li {
        border-top: 1px solid rgba(255, 240, 220, 0.05);
      }
    }
    b {
      font-weight: 400;
      color: #f1c97c;
    }
    // A bonus with a list has one item in each line.
    .text {
      white-space: pre-line;
    }
    .who {
      margin-right: 4px;
    }
    .times {
      margin-left: 4px;
    }
    .num {
      font-weight: 600;
      color: #ffe0a8;
    }
    em {
      margin-left: 4px;
      font-style: normal;
      font-size: var(--fs-xs);
      font-weight: 600;
      color: var(--ok);
      &.down {
        color: var(--danger);
      }
    }
    p {
      margin: 4px 0;
      color: var(--muted);
    }
  `,
})
export class AtlasBonusesComponent {
  readonly rows = input.required<readonly AtlasBonusRow[]>();
  // Numbers stand out: the odd parts.
  protected parts(text: string): string[] {
    return text.split(/([+-]?\d+(?:[.,]\d+)?%?)/);
  }

  protected readonly groups = computed(() => groupBonuses(this.rows(), ALL_TREES));
}
