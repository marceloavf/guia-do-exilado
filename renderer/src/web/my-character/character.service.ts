import { Injectable, computed, inject, signal } from '@angular/core';
import { bridge } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { DataService } from '../background/data.service';
import { findHero } from '../background/discord-presence';
import { LogWatcherService } from '../background/log-watcher.service';
import { PobService } from '../background/pob.service';
import { isNinjaCharacter } from '../builds/follow/ninja-link';
import { I18n } from '../i18n/i18n';
import { LevelService } from '../leveling/level.service';
import { isStaleLevel } from './character-diff';
import { isOtherHero } from './level-xp';

const REFRESH_GAP_MS = 30000;

const REFRESH_ERRORS: Record<string, string> = {
  wait: 'follow.err.wait',
  'not-found': 'character.err.notFound',
  disk: 'character.err.disk',
};

// Shared by the My character page and the Upgrader bar.
@Injectable({ providedIn: 'root' })
export class CharacterService {
  private readonly cfg = inject(ConfigService);
  private readonly pob = inject(PobService);
  private readonly level = inject(LevelService);
  private readonly log = inject(LogWatcherService);
  private readonly data = inject(DataService);
  private readonly i18n = inject(I18n);

  readonly info = computed(() => this.cfg.config().character ?? null);
  readonly active = computed(() => !!this.pob.characterProfile());
  // Browser test: ?demo=1 shows a sample character (character-demo.ts).
  readonly demo = !bridge.isElectron && /[?&]demo=1\b/.test(globalThis.location?.hash ?? '');
  // There are items to show: My character and the picker of the Craft tab.
  readonly shown = computed(() => this.demo || this.active());

  readonly pastedDate = computed(() => this.formatDate(this.info()?.pastedAt ?? 0));

  // Came from a poe.ninja character: the Update button reads it again.
  readonly canRefresh = computed(() => this.demo || (this.active() && isNinjaCharacter(this.info()?.sourceUrl ?? '')));
  readonly dateKey = computed(() => (this.canRefresh() ? 'character.fromNinja' : 'character.pastedAt'));
  readonly refreshing = signal(false);
  // The main process also refuses a second click inside the gap; this only greys the button.
  readonly cooling = signal(false);
  // Of the last Update click, until another character takes its place.
  private readonly lastResult = signal<{ key: string; bad: boolean; of: number } | null>(null);
  readonly refreshResult = computed(() => {
    const r = this.lastResult();
    return r && r.of === (this.info()?.pastedAt ?? 0) ? r : null;
  });

  async refresh(): Promise<void> {
    if (this.pob.savingCharacter() || this.cooling()) return;
    this.refreshing.set(true);
    this.lastResult.set(null);
    const done = (key: string, bad = false) => this.lastResult.set({ key, bad, of: this.info()?.pastedAt ?? 0 });
    try {
      const res = await this.pob.refreshCharacter();
      if (res.ok) done(res.changed ? 'character.refreshed' : 'follow.refresh.same');
      else if (res.code !== 'cancelled') done(REFRESH_ERRORS[res.code] ?? 'character.err.site', true);
    } catch {
      done('character.err.site', true);
    } finally {
      this.refreshing.set(false);
      this.cooling.set(true);
      setTimeout(() => this.cooling.set(false), REFRESH_GAP_MS);
    }
  }

  formatDate(at: number): string {
    if (!at) return '';
    return new Date(at).toLocaleString(this.i18n.locale(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  // Level from Client.txt well past the pasted code's level: the code is old, unless another character is playing.
  readonly stale = computed<{ now: number; code: number } | null>(() => {
    if (!this.active() || isOtherHero(findHero(this.data.heroes(), this.log.className()), this.info())) return null;
    const now = this.level.charLevel();
    const code = this.info()?.level;
    return isStaleLevel(now, code) ? { now: now as number, code: code as number } : null;
  });
}
