import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { CastleFaction } from '../../../../ipc/types';
import { I18n, TPipe } from '../i18n/i18n';
import { type FactionScore, captureBuckets } from './castles-data';
import { CastlesPortraitComponent } from './castles-portrait.component';
import { CastlesService } from './castles.service';

interface DayLine {
  line: string;
  area: string;
  total: number;
}

@Component({
  selector: 'app-castles-factions',
  imports: [TPipe, CastlesPortraitComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (f of svc.scores(); track f.info.id) {
      <section class="pn fac" [class]="f.info.id">
        <app-castles-portrait [faction]="f.info.id" />
        <div class="in">
          <div class="row">
            <span class="nm">{{ f.info.id }}</span>
            <span class="pill">{{ 'castles.rank' | t: { n: f.rank } }}</span>
          </div>
          @let d = day().get(f.info.id);
          <div class="cnt">
            <b>{{ f.count }}</b> {{ (f.count === 1 ? 'castles.castlesOne' : 'castles.castlesN') | t }}
            @if (d?.total) {
              <span class="up" [title]="dayTip(f, d!.total)">· {{ 'castles.today' | t: { n: d!.total } }}</span>
            }
            <span class="pw" [title]="'castles.fac.power.d' | t">{{ 'castles.fac.power' | t: { n: pct(f.strength) } }}</span>
          </div>
          @if (d) {
            <div class="row day" [title]="'castles.fac.day.d' | t">
              <span>24 h</span>
              <svg viewBox="0 0 100 18" preserveAspectRatio="none" aria-hidden="true">
                <polyline [attr.points]="d.area" fill="var(--c)" fill-opacity=".16" />
                <polyline [attr.points]="d.line" fill="none" stroke="var(--c)" stroke-width="1.4" vector-effect="non-scaling-stroke" />
              </svg>
            </div>
          }
        </div>
      </section>
    }
  `,
  styleUrl: './castles-ui.scss',
  styles: `
    :host {
      container-type: inline-size;
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
    }
    .fac {
      display: flex;
      gap: 13px;
      padding: 9px 12px 9px 9px;
      border-color: color-mix(in srgb, var(--c) 28%, transparent);
    }
    app-castles-portrait {
      width: 92px;
      height: 84px;
    }
    .in {
      display: flex;
      flex: 1;
      flex-direction: column;
      justify-content: space-between;
      min-width: 0;
    }
    .row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .nm {
      color: var(--c);
      font-family: var(--font-title);
      font-size: var(--fs-lg);
      font-weight: 600;
    }
    .cnt {
      display: flex;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 4px;
      color: var(--text-2);
      font-size: var(--fs-sm);
      white-space: nowrap;
      b {
        color: var(--title);
        font-size: var(--fs-xl);
        line-height: 1;
      }
    }
    .pw {
      margin-left: auto;
    }
    .day {
      color: var(--muted);
      font-size: var(--fs-xs);
      white-space: nowrap;
      svg {
        flex: 1;
        min-width: 0;
        height: 18px;
      }
    }
    // In a narrow card the portrait gives its room to the numbers.
    @container (max-width: 1000px) {
      app-castles-portrait {
        width: 72px;
      }
    }
    @container (max-width: 860px) {
      app-castles-portrait {
        display: none;
      }
    }
  `,
})
export class CastlesFactionsComponent {
  protected readonly svc = inject(CastlesService);
  private i18n = inject(I18n);

  // 24 h sparkline per faction, in a 100x18 box.
  protected readonly day = computed(() => {
    const now = this.svc.now();
    const out = new Map<CastleFaction, DayLine>();
    for (const f of this.svc.scores()) {
      const hours = captureBuckets(this.svc.castles(), f.info.id, now);
      const max = Math.max(1, ...hours);
      const pts = hours.map((v, h) => `${((h / 23) * 100).toFixed(1)},${(18 - (v / max) * 15).toFixed(1)}`).join(' ');
      out.set(f.info.id, { line: pts, area: `0,18 ${pts} 100,18`, total: hours.reduce((a, b) => a + b, 0) });
    }
    return out;
  });

  protected pct(s: number): number {
    return Math.round(s * 100);
  }

  // Taken in 24 h is not the balance: a faction may lose as many as it takes.
  protected dayTip(f: FactionScore, taken: number): string {
    const text = this.i18n.t('castles.today.d', { n: taken });
    if (f.today === null) return text;
    return `${text} ${this.i18n.t('castles.today.net', { d: f.today > 0 ? `+${f.today}` : String(f.today).replace('-', '−') })}`;
  }
}
