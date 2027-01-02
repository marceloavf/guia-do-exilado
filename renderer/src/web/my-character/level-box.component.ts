import { ChangeDetectionStrategy, Component, computed, inject, input, resource, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { bridge } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { DataService } from '../background/data.service';
import { findHero } from '../background/discord-presence';
import { LogWatcherService } from '../background/log-watcher.service';
import { I18n, TPipe } from '../i18n/i18n';
import { formatDuration } from '../map-check/session-core';
import { isOtherHero, levelSummary } from './level-xp';

// What the last completed level took; nothing on screen while Client.txt does not have it.
@Component({
  selector: 'app-level-box',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (last(); as l) {
      <dl>
        <dt>{{ 'character.xp.map' | t }}</dt>
        <dd>{{ xp() }}</dd>
        <dt>{{ 'character.xp.last' | t }}</dt>
        <dd>{{ 'character.xp.maps' | t: { n: l.maps, time: dur(l.secs) } }}</dd>
      </dl>
    }
  `,
  styles: `
    dl {
      display: grid;
      grid-template-columns: 1fr auto;
      gap: 5px 10px;
      margin: 0 0 12px;
      padding: 10px 12px;
      border: 1px solid var(--line);
      border-radius: 9px;
      background: rgba(0, 0, 0, 0.16);
      color: var(--text-2);
      font-size: var(--fs-sm);
    }
    dd {
      margin: 0;
      color: var(--title);
      font-weight: 600;
      text-align: right;
    }
  `,
})
export class LevelBoxComponent {
  private readonly log = inject(LogWatcherService);
  private readonly i18n = inject(I18n);
  private readonly cfg = inject(ConfigService);
  private readonly data = inject(DataService);
  // Level of the pasted character: a lower one in the log is another character.
  readonly level = input<number | null>(null);
  protected readonly dur = formatDuration;
  private readonly levelUps = signal(0);

  private readonly read = resource({
    params: () => ({ character: this.log.character(), again: this.levelUps() }),
    loader: ({ params }) => bridge.log.lastLevel(params.character).catch(() => null),
  });
  private readonly other = computed(() => isOtherHero(findHero(this.data.heroes(), this.log.className()), this.cfg.config().character));
  protected readonly last = computed(() => {
    if (this.other()) return null;
    const l = this.read.hasValue() ? levelSummary(this.read.value()) : null;
    return l && l.level + 1 >= (this.level() ?? 0) ? l : null;
  });
  protected readonly xp = computed(() =>
    (this.last()?.xpPerMap ?? 0).toLocaleString(this.i18n.locale(), { notation: 'compact', maximumSignificantDigits: 2 }),
  );

  constructor() {
    this.log.levelUp$.pipe(takeUntilDestroyed()).subscribe(() => this.levelUps.update((n) => n + 1));
  }
}
