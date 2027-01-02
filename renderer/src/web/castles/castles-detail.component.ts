import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { Castle } from '../../../../ipc/types';
import { I18n, TPipe } from '../i18n/i18n';
import { enemyNeighbours } from './castles-data';
import { CastlesMedalComponent } from './castles-medal.component';
import { powerTrend, strengthColor } from './castles-power';
import { CastlesRowComponent } from './castles-row.component';
import { enemiesText, heldFor, num, pct, trendText } from './castles-text';
import { CastlesService } from './castles.service';

// The castle picked on the map, over it: power, how fast it changes, and its neighbours.
@Component({
  selector: 'app-castles-detail',
  imports: [TPipe, CastlesMedalComponent, CastlesRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (svc.selectedCastle(); as c) {
      <section class="card-over">
        <div class="head">
          <svg class="md big" [cwMedal]="c.faction" [strength]="c.strength"></svg>
          <div>
            <b class="nm">{{ svc.name(c.index) }}</b>
            <span class="fac"><span class="fc" [class]="c.faction">{{ c.faction }}</span>
              @if (c.underAttack) {
                <span class="pill red">{{ 'castles.map.tag.attack' | t }}</span>
              }
              @if (c.bloodMoon) {
                <span class="pill red">{{ 'castles.map.tag.moon' | t }}</span>
              }
            </span>
          </div>
          <button type="button" class="x" (click)="svc.selected.set(null)" [title]="'castles.detail.close' | t" [attr.aria-label]="'castles.detail.close' | t">✕</button>
        </div>
        <div class="kv"><span>{{ 'castles.tip.owner' | t }}</span><b>{{ c.account || '—' }}</b></div>
        <div class="kv"><span>{{ 'castles.tip.power' | t }}</span><b>{{ power(c) }} <span [style.color]="heat(c)">· {{ pct(c) }}</span></b></div>
        <div class="bar"><i [style.width.%]="c.strength * 100" [style.background]="heat(c)"></i></div>
        <div class="kv"><span>{{ 'castles.power.hour' | t }}</span><b [class.bad]="trend(c).perHour < 0" [class.up]="trend(c).perHour > 0">{{ trendText(c) }}</b></div>
        <div class="kv"><span>{{ 'castles.tip.commanders' | t }}</span><b>{{ num(c.commanders) }}</b></div>
        <div class="kv"><span>{{ 'castles.tip.taken' | t }}</span><b>{{ held(c) }}</b></div>
        <div class="lbl">{{ 'castles.tip.neighbours' | t }} <small>{{ enemies(c) }}</small></div>
        @for (n of neighbours(); track n.index) {
          <button [cwRow]="n" [sub]="n.faction" [tone]="n.faction"></button>
        } @empty {
          <p class="empty">{{ 'castles.side.none' | t }}</p>
        }
      </section>
    }
  `,
  styleUrls: ['./castles-ui.scss', './castles-over.scss'],
  styles: `
    :host {
      display: flex;
    }
    .card-over {
      flex: 1;
      min-width: 0;
      padding: 12px 14px;
    }
    .head {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      margin-bottom: 8px;
      > div {
        flex: 1;
        min-width: 0;
      }
    }
    .fac {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      margin-top: 3px;
      font-size: var(--fs-sm);
      font-weight: 600;
    }
    .bar {
      overflow: hidden;
      height: 5px;
      margin: 3px 0 4px;
      border-radius: 9px;
      background: #3a322a;
      i {
        display: block;
        height: 100%;
      }
    }
    .lbl {
      display: flex;
      justify-content: space-between;
      gap: 8px;
      margin: 10px 0 4px;
      color: var(--copper-2);
      font-size: var(--fs-sm);
      font-weight: 600;
      small {
        color: var(--muted);
        font-size: var(--fs-xs);
        font-weight: 400;
      }
    }
  `,
})
export class CastlesDetailComponent {
  protected readonly svc = inject(CastlesService);
  private i18n = inject(I18n);

  // Official indexes: the API skips numbers, so never the list position.
  protected readonly neighbours = computed(() => {
    const c = this.svc.selectedCastle();
    const by = this.svc.byIndex();
    return c ? c.adjacent.map((i) => by.get(i)).filter((n): n is Castle => !!n) : [];
  });

  protected trend(c: Castle) {
    return powerTrend(c, this.svc.byIndex());
  }

  protected trendText(c: Castle): string {
    return trendText(this.i18n, this.trend(c));
  }

  protected power(c: Castle): string {
    return num(this.i18n, this.svc.power(c));
  }

  protected heat(c: Castle): string {
    return strengthColor(c.strength);
  }

  protected enemies(c: Castle): string {
    return enemiesText(this.i18n, enemyNeighbours(c, this.svc.byIndex()).length);
  }

  protected pct(c: Castle): string {
    return pct(c.strength);
  }

  protected num(n: number): string {
    return num(this.i18n, n);
  }

  protected held(c: Castle): string {
    return this.i18n.t('castles.ago', { t: heldFor(this.i18n, c, this.svc.now()) });
  }
}
