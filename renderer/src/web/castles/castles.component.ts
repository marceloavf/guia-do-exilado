import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject } from '@angular/core';
import { I18n, TPipe } from '../i18n/i18n';
import { BusyDirective } from '../ui/busy.directive';
import { CastlesConquestsComponent } from './castles-conquests.component';
import { leagueShort } from './castles-data';
import { CastlesFactionsComponent } from './castles-factions.component';
import { CastlesFriendsComponent } from './castles-friends.component';
import { CastlesListsComponent } from './castles-lists.component';
import { CastlesMapComponent } from './castles-map.component';
import { CastlesRankingComponent } from './castles-ranking.component';
import { CastlesRefreshComponent } from './castles-refresh.component';
import { CastlesReportComponent } from './castles-report.component';
import { CastlesService } from './castles.service';
import { clockHM } from './castles-time';
import type { WarPeriod } from './castles-war';

const PERIODS: readonly WarPeriod[] = ['day', 'week', 'all'];

// Castles tab (Conquerors of Wraeclast): war map and war report. Browser test: #/castelos?demo=1.
@Component({
  selector: 'app-castles',
  imports: [
    BusyDirective,
    TPipe,
    CastlesFactionsComponent,
    CastlesMapComponent,
    CastlesConquestsComponent,
    CastlesRankingComponent,
    CastlesFriendsComponent,
    CastlesListsComponent,
    CastlesReportComponent,
    CastlesRefreshComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './castles.component.html',
  styleUrls: ['./castles-ui.scss', './castles.component.scss'],
})
export class CastlesComponent {
  protected readonly svc = inject(CastlesService);
  private i18n = inject(I18n);
  protected readonly periods = PERIODS;

  protected readonly view = computed(() => {
    const s = this.svc.state();
    if (!s) return 'loading';
    if (s.status === 'no-war') return 'no-war';
    if (s.castles.length) return 'data';
    return s.status === 'error' ? 'error' : 'loading';
  });

  protected readonly leagues = computed(() => {
    const s = this.svc.state();
    const list = s?.leagues.length ? s.leagues : s?.league ? [s.league] : [];
    return list.map((name) => {
      const short = leagueShort(name);
      return { name, label: short === 'trade' ? this.i18n.t('castles.league.trade') : short, on: name === s?.league };
    });
  });

  protected readonly staleAt = computed(() => {
    const s = this.svc.state();
    return s?.status === 'error' && s.castles.length && s.fetchedAt ? clockHM(this.i18n, s.fetchedAt) : '';
  });

  constructor() {
    this.svc.init();
    this.svc.watch(true);
    inject(DestroyRef).onDestroy(() => {
      this.svc.watch(false);
      // A pick or search from the last visit should not move the map when the tab opens again.
      this.svc.selected.set(null);
      this.svc.query.set('');
      this.svc.focusOn.set(null);
    });
  }

  protected pick(name: string): void {
    if (name !== this.svc.state()?.league) void this.svc.setLeague(name);
  }
}
