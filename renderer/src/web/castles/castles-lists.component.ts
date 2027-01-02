import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { Castle } from '../../../../ipc/types';
import { I18n, TPipe } from '../i18n/i18n';
import { CastlesRowComponent } from './castles-row.component';
import { heldFor, num, pct, shortNum } from './castles-text';
import { CastlesService } from './castles.service';
import { parseTime } from './castles-time';

const SHOWN = 5;

// Longest held, most protected and weakest castles.
@Component({
  selector: 'app-castles-lists',
  imports: [TPipe, CastlesRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (l of lists(); track l.id) {
      <section class="pn bx">
        <h3 class="h">{{ 'castles.list.' + l.id | t }} <small>{{ 'castles.list.' + l.id + '.d' | t }}</small></h3>
        @for (r of l.rows; track r.c.index) {
          <button [cwRow]="r.c" [value]="r.value" [note]="r.note"></button>
        }
      </section>
    }
  `,
  styleUrl: './castles-ui.scss',
  styles: `
    :host {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px;
    }
  `,
})
export class CastlesListsComponent {
  private svc = inject(CastlesService);
  private i18n = inject(I18n);

  protected readonly lists = computed(() => {
    const now = this.svc.now();
    const all = this.svc.castles();
    const top = (list: Castle[], by: (a: Castle, b: Castle) => number, value: (c: Castle) => string, note: (c: Castle) => string) =>
      [...list].sort((a, b) => by(a, b) || a.index - b.index).slice(0, SHOWN).map((c) => ({ c, value: value(c), note: note(c) }));
    return [
      { id: 'held', rows: top(all.filter((c) => parseTime(c.captured)), (a, b) => parseTime(a.captured) - parseTime(b.captured), (c) => heldFor(this.i18n, c, now), () => '') },
      { id: 'guard', rows: top(all, (a, b) => b.commanders - a.commanders, (c) => num(this.i18n, c.commanders), () => '') },
      { id: 'weak', rows: top(all, (a, b) => a.strength - b.strength, (c) => pct(c.strength), (c) => shortNum(this.i18n, this.svc.power(c))) },
    ];
  });
}
