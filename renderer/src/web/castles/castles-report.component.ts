import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import type { CastleFaction } from '../../../../ipc/types';
import { I18n, TPipe } from '../i18n/i18n';
import { BusyDirective } from '../ui/busy.directive';
import { CastlesChartComponent } from './castles-chart.component';
import { FACTIONS, factionInfo } from './castles-data';
import { CastlesPortraitComponent } from './castles-portrait.component';
import { CastlesReplayComponent } from './castles-replay.component';
import { castlesText, num } from './castles-text';
import { clockHM, dayClock, span } from './castles-time';
import { HOUR, countsAt, warReport } from './castles-war';
import { CastlesService } from './castles.service';

const PLAY_MS = 16_000;
const FRAME_MS = 100;
// A taken castle stays lit for this share of the period.
const GLOW = 1 / 60;
// The server writes at least once an hour: past this, it has stopped.
const STALE_MS = 3 * HOUR;
// An open report reads the history again after this.
const RELOAD_MS = HOUR / 2;
const SLIDER = 1000;
const MIN_BAR = 16;
const ZERO_BAR = 10;

// "War report" tab: the war of the last day, week or league, with a replay.
@Component({
  selector: 'app-castles-report',
  imports: [TPipe, BusyDirective, CastlesReplayComponent, CastlesChartComponent, CastlesPortraitComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './castles-report.component.html',
  styleUrls: ['./castles-ui.scss', './castles-report.component.scss'],
})
export class CastlesReportComponent {
  protected readonly svc = inject(CastlesService);
  private i18n = inject(I18n);
  protected readonly slider = SLIDER;

  protected readonly rep = computed(() => {
    const log = this.svc.log();
    return log && warReport(log, this.svc.period());
  });

  // Moment on screen as a share of the period: 1 = now, and it stays "now" when newer data comes.
  protected readonly share = signal(1);
  protected readonly at = computed(() => {
    const r = this.rep();
    return r ? r.from + (r.to - r.from) * this.share() : 0;
  });
  protected readonly glow = computed(() => {
    const r = this.rep();
    return r && this.share() < 1 ? (r.to - r.from) * GLOW : 0;
  });
  protected readonly playing = signal(false);
  private timer = 0;

  constructor() {
    // Each time the tab opens or the league changes; the app keeps the last answer for some minutes.
    effect(() => {
      if (this.league()) untracked(() => void this.svc.loadWar());
    });
    effect(() => {
      const at = this.svc.warAt();
      if (at && this.svc.now() - at > RELOAD_MS && !document.hidden) untracked(() => !this.svc.warBusy() && void this.svc.loadWar());
    });
    effect(() => {
      this.svc.period();
      this.league();
      untracked(() => {
        this.stop();
        this.share.set(1);
      });
    });
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  private readonly league = computed(() => this.svc.state()?.league ?? '');

  protected toggle(): void {
    if (this.playing()) return this.stop();
    if (this.share() >= 1) this.share.set(0);
    this.playing.set(true);
    const start = performance.now() - this.share() * PLAY_MS;
    this.timer = window.setInterval(() => {
      const share = Math.min(1, (performance.now() - start) / PLAY_MS);
      this.share.set(share);
      if (share >= 1) this.stop();
    }, FRAME_MS);
  }

  private stop(): void {
    clearInterval(this.timer);
    this.playing.set(false);
  }

  protected slide(value: string): void {
    this.stop();
    this.share.set(Number(value) / SLIDER);
  }

  protected goTo(at: number): void {
    const r = this.rep();
    if (!r) return;
    this.stop();
    this.share.set((at - r.from) / (r.to - r.from || 1));
  }

  protected readonly when = computed(() => (this.share() >= 1 ? this.i18n.t('castles.rep.now') : dayClock(this.i18n, this.at())));

  protected readonly note = computed(() => {
    const r = this.rep();
    const log = this.svc.log();
    if (!r || !log) return '';
    if (this.svc.warStatus() === 'error') return this.i18n.t('castles.rep.old');
    const saved = this.svc.savedAt();
    if (saved && this.svc.warAt() - saved > STALE_MS) return this.i18n.t('castles.rep.stale', { t: dayClock(this.i18n, saved) });
    return r.partial ? this.i18n.t('castles.rep.partial', { t: dayClock(this.i18n, log.start) }) : '';
  });

  // "in 24 hours", or "since 28/12 03:36" when the history is shorter or the whole league is on screen.
  protected readonly since = computed(() => {
    const r = this.rep();
    if (!r) return '';
    const p = this.svc.period();
    return p === 'all' || r.partial ? this.i18n.t('castles.rep.since', { t: dayClock(this.i18n, r.from) }) : this.i18n.t(`castles.rep.in.${p}`);
  });

  protected readonly title = computed(() => {
    const r = this.rep();
    if (!r) return '';
    if (!r.leader) return this.i18n.t('castles.rep.tie');
    return this.i18n.t(r.leaderChanged ? 'castles.rep.took' : 'castles.rep.leads', { f: r.leader });
  });

  protected readonly text = computed(() => {
    const r = this.rep();
    if (!r) return '';
    const n = r.takes.length;
    const score = r.leader ? this.i18n.t('castles.rep.score', { a: r.now[r.leader], b: r.now[r.second], f: r.second }) : '';
    const pace = n > 1 ? this.i18n.t('castles.rep.pace', { t: span(this.i18n, (r.to - r.from) / n) }) : '';
    return [score, this.i18n.t(n === 1 ? 'castles.rep.changedOne' : 'castles.rep.changed', { n: num(this.i18n, n), since: this.since() }) + pace + '.'].filter(Boolean).join(' ');
  });

  protected readonly board = computed(() => {
    const r = this.rep();
    const log = this.svc.log();
    if (!r || !log) return [];
    const c = countsAt(log, this.at());
    return FACTIONS.map((f) => ({ id: f.id, n: c[f.id], was: r.before[f.id], d: c[f.id] - r.before[f.id], taken: r.taken[f.id], lost: r.lost[f.id], now: r.now[f.id] })).sort((a, b) => b.now - a.now);
  });

  protected readonly bars = computed(() => {
    const hours = this.rep()?.hours ?? [];
    const peak = Math.max(...hours.map((h) => h.rate));
    return hours.map((h, i) => {
      const at = String(i).padStart(2, '0');
      const tip = h.seen ? this.i18n.t('castles.rep.hour', { h: at, t: castlesText(this.i18n, h.n), l: this.i18n.t(`castles.rep.level.${h.level}`) }) : this.i18n.t('castles.rep.hourNone', { h: at });
      return { ...h, i, tip, look: h.seen ? `q${h.level}` : 'none', height: h.n ? Math.max(MIN_BAR, (h.rate / peak) * 100) : ZERO_BAR };
    });
  });

  protected readonly missingHours = computed(() => this.bars().some((b) => !b.seen));

  protected signed(n: number): string {
    return n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '';
  }

  protected chart(f: CastleFaction): string {
    return factionInfo(f).chart;
  }

  protected num(n: number): string {
    return num(this.i18n, n);
  }

  protected castles(n: number): string {
    return castlesText(this.i18n, n);
  }

  protected span(ms: number): string {
    return span(this.i18n, ms);
  }

  // The hour with most captures: "28/12, 14:00 – 15:00".
  protected hourSlot(at: number): string {
    return `${dayClock(this.i18n, at)} – ${clockHM(this.i18n, at + HOUR)}`;
  }
}
