import { Injectable, computed, effect, inject, signal } from '@angular/core';
import type { SessionStashState, StashSnapshot } from '../../../../ipc/types';
import { bridge } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { IconsService } from '../background/icons.service';
import { I18n } from '../i18n/i18n';
import { hourLabel } from './history-view';
import { type GainBase, type GainTarget, LATE_MS, cleanGain, takeReading } from './session-gain';
import { type MapSession, playedSecs } from './session-core';
import { SessionTrackerService } from './session-tracker.service';

const KEY = 'gde.sessions.stash.v1';
const CLOCK_MS = 30_000;

// Turns the readings of the public tabs (made by the main process) into the gain of each session.
@Injectable({ providedIn: 'root' })
export class SessionGainService {
  private tracker = inject(SessionTrackerService);
  private cfg = inject(ConfigService);
  private icons = inject(IconsService);
  private i18n = inject(I18n);

  readonly state = signal<SessionStashState | null>(null);
  readonly auto = computed(() => this.cfg.config().sessions?.stash !== false);
  readonly reading = computed(() => !!this.state()?.reading);
  readonly needAccount = computed(() => !!this.state() && !this.state()?.account);
  readonly base = signal<GainBase | null>(null);
  private readonly now = signal(Date.now());
  // Last reading already used.
  private seen = 0;
  // A session began while a reading was on its way: that one decides, since it may still belong to the session before.
  private late = false;

  // Minutes until Update can be clicked again.
  readonly waitMin = computed(() => Math.max(0, Math.ceil(((this.state()?.readyAt ?? 0) - this.now()) / 60_000)));

  constructor() {
    this.load();
    void this.icons.load();
    bridge.sessionStash.onUpdate((s) => this.take(s));
    this.tracker.opened$.subscribe(() => {
      this.late = !!this.state()?.reading;
      if (!this.late) this.useReading();
    });
    setInterval(() => this.now.set(Date.now()), CLOCK_MS);
    // Again when the account changes: it is also typed in the Stash Tracker and in Settings.
    effect(() => {
      this.cfg.config().price?.accountName;
      void bridge.sessionStash
        .state()
        .then((s) => this.take(s))
        .catch(() => undefined);
    });
  }

  // The open session, or the last one while its stash is still the same: without a first reading there is nothing to compare.
  canRead(s: MapSession): boolean {
    if (this.tracker.current()) return this.tracker.isOpen(s);
    return this.tracker.sessions()[0]?.id === s.id && this.base()?.session === s.id && this.now() - s.end <= LATE_MS;
  }

  async refresh(): Promise<void> {
    try {
      this.take((await bridge.sessionStash.refresh()).state);
    } catch {
      this.state.update((s) => s && { ...s, reading: false, problem: 'error' });
    }
  }

  setAuto(on: boolean): void {
    void this.cfg.patch('sessions', { stash: on });
  }

  async saveAccount(name: string): Promise<boolean> {
    if (!(await this.cfg.patch('price', { accountName: name }))) return false;
    this.take(await bridge.sessionStash.state());
    // Without an open session the reading would have nowhere to go.
    if (this.tracker.current()) void this.refresh();
    return true;
  }

  iconOf(it: { name: string; icon: string }): string {
    return this.icons.get(it.name) || it.icon;
  }

  // What the player should know about the gain of a session. '' = nothing.
  noteOf(s: MapSession): string {
    const t = (key: string, params?: Record<string, string | number>): string => this.i18n.t(key, params);
    const g = s.gain;
    if (!this.canRead(s)) return g ? (g.approx ? t('sess.gain.approx') : '') : t('sess.gain.unread');
    if (this.reading()) return t('sess.gain.reading');
    if (this.state()?.problem) {
      const wait = this.waitMin();
      return `${t(g ? 'sess.gain.partial' : 'sess.gain.failed')}${wait ? ` ${t('sess.gain.wait', { n: wait })}` : ''}`;
    }
    if (this.state()?.noTabs) return t('sess.gain.noTabs');
    if (g) return `${t('sess.gain.at', { time: hourLabel(this.i18n, g.at) })}${g.approx ? ` ${t('sess.gain.approx')}` : ''}`;
    const base = this.base();
    return base?.session === s.id ? t('sess.gain.started', { time: hourLabel(this.i18n, base.snap.at) }) : t('sess.gain.none');
  }

  private take(s: SessionStashState): void {
    this.now.set(Date.now());
    this.state.set(s);
    if (s.last && s.last.at !== this.seen) {
      this.useReading();
      this.seen = s.last.at;
      this.save();
    } else if (this.late && !s.reading) this.useReading();
    if (!s.reading) this.late = false;
  }

  private useReading(): void {
    const snap = this.state()?.last;
    const s = this.tracker.current() ?? this.tracker.sessions()[0];
    if (!snap || !s) return;
    // The game was opened again before the reading of its closing arrived: it still belongs to the session that ended.
    const before = this.base()?.session;
    const ended = snap.trigger === 'close' && before !== s.id && this.tracker.sessions().find((x) => x.id === before);
    if (ended) this.apply(ended, snap);
    this.apply(s, snap);
  }

  private apply(s: MapSession, snap: StashSnapshot): void {
    const next = takeReading(this.target(s), snap, this.base());
    if (!next) return;
    this.base.set(next.base);
    this.save();
    // Most currency has a picture in the app: the long address of the site's is not worth saving.
    const gain = next.gain && { ...next.gain, items: next.gain.items.map((i) => (this.icons.get(i.name) ? { ...i, icon: '' } : i)) };
    this.tracker.patchSessions([{ id: s.id, gain: gain ?? undefined }]);
  }

  private target(s: MapSession): GainTarget {
    return { id: s.id, start: s.start, end: s.end, open: this.tracker.isOpen(s), secs: playedSecs(s), maps: this.tracker.mapsOf(s).length, gain: s.gain };
  }

  private load(): void {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { base?: GainBase | null; seen?: number } | null;
      const b = raw?.base;
      this.seen = Number(raw?.seen) || 0;
      if (b && typeof b.session === 'string' && Array.isArray(b.snap?.items) && typeof b.snap.at === 'number') this.base.set({ ...b, secs: Number(b.secs) || 0, maps: Number(b.maps) || 0, earlier: cleanGain(b.earlier) });
    } catch {
      /* damaged: the next reading starts over */
    }
  }

  private save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify({ base: this.base(), seen: this.seen }));
    } catch {
      /* no space left: carries on without saving */
    }
  }
}
