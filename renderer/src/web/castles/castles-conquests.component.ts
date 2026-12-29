import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { CastleEventKind, CastleFaction } from '../../../../ipc/types';
import { I18n, TPipe } from '../i18n/i18n';
import { DAY_MS, takenWithin } from './castles-data';
import { CastlesMedalComponent } from './castles-medal.component';
import { CastlesService } from './castles.service';
import { parseTime, span } from './castles-time';

const SHOWN = 7;

interface JournalItem {
  key: string;
  at: number;
  index: number;
  kind: CastleEventKind;
  faction: CastleFaction;
  from?: CastleFaction;
  mine: boolean;
}

// "War journal": what the app saw change, plus captures of the last 24 h read from each castle.
@Component({
  selector: 'app-castles-conquests',
  imports: [TPipe, CastlesMedalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="pn bx">
      <h3 class="h">{{ 'castles.feed' | t }} <small>{{ 'castles.feed.d' | t }}</small></h3>
      @for (e of items(); track e.key) {
        <button type="button" class="li" [class]="e.faction" (click)="svc.show(e.index)">
          <svg class="md" [cwMedal]="e.kind === 'destroyed' ? null : e.faction" [strength]="strength(e.index)"></svg>
          <span>
            <b [class.fc]="tone(e) === 'fc'" [class.bad]="tone(e) === 'bad'" [title]="text(e)">{{ text(e) }}</b>
            @if (e.from && e.kind === 'captured') {
              <small>{{ 'castles.ev.from' | t: { f: e.from } }}</small>
            }
          </span>
          <span class="r"><small>{{ ago(e.at) }}</small></span>
        </button>
      } @empty {
        <p class="empty">{{ 'castles.feed.empty' | t }}</p>
      }
    </section>
  `,
  styleUrl: './castles-ui.scss',
})
export class CastlesConquestsComponent {
  protected readonly svc = inject(CastlesService);
  private i18n = inject(I18n);

  protected readonly items = computed<JournalItem[]>(() => {
    const events = this.svc.state()?.events ?? [];
    const seenAt = new Map<number, number>();
    for (const e of events) if (e.kind !== 'attacked') seenAt.set(e.index, Math.max(e.at, seenAt.get(e.index) ?? 0));
    const out: JournalItem[] = events.map((e) => ({ key: `e${e.at}-${e.index}-${e.kind}`, at: e.at, index: e.index, kind: e.kind, faction: e.faction, from: e.previousFaction, mine: e.mine }));
    const now = this.svc.now();
    for (const c of this.svc.castles())
      if (takenWithin(c, now, DAY_MS) && parseTime(c.captured) > (seenAt.get(c.index) ?? 0))
        out.push({ key: `c${c.index}-${c.captured}`, at: parseTime(c.captured), index: c.index, kind: 'captured', faction: c.faction, mine: false });
    return out.sort((a, b) => b.at - a.at).slice(0, SHOWN);
  });

  protected strength(index: number): number {
    return this.svc.byIndex().get(index)?.strength ?? 0;
  }

  protected tone(e: JournalItem): '' | 'fc' | 'bad' {
    if (e.kind === 'captured') return 'fc';
    return e.mine ? 'bad' : '';
  }

  protected text(e: JournalItem): string {
    const c = this.svc.nameIn(e.index);
    if (e.kind === 'captured') return this.i18n.t('castles.ev.took', { f: e.faction, c });
    if (e.kind === 'lost') return this.i18n.t('castles.ev.lost', { c, f: e.faction });
    const name = this.svc.name(e.index);
    if (e.kind === 'destroyed') return this.i18n.t(e.mine ? 'castles.ev.destroyedMine' : 'castles.ev.destroyed', { c: name });
    return this.i18n.t(e.mine ? 'castles.ev.attackedMine' : 'castles.ev.attacked', { c: name });
  }

  protected ago(at: number): string {
    return this.i18n.t('castles.ago', { t: span(this.i18n, this.svc.now() - at) });
  }
}
