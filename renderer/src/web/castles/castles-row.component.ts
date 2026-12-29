import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { Castle } from '../../../../ipc/types';
import { CastlesMedalComponent } from './castles-medal.component';
import { CastlesService } from './castles.service';

// One castle in a list; a click shows it on the map. The page writes what goes under the name and on the right.
@Component({
  selector: 'button[cwRow]',
  imports: [CastlesMedalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { type: 'button', class: 'li', '(click)': 'svc.show(cwRow().index)' },
  template: `
    <svg class="md" [cwMedal]="cwRow().faction" [strength]="cwRow().strength"></svg>
    <span class="who">
      <b>{{ svc.name(cwRow().index) }}</b>
      <small>
        @if (sub(); as s) {
          <span [class]="tone()">{{ s }}</span>
        } @else {
          <span [class]="cwRow().faction">{{ cwRow().faction }}</span> · {{ cwRow().account || '—' }}
        }
      </small>
    </span>
    <span class="r">{{ value() || pct() }}@if (note()) {<small>{{ note() }}</small>}</span>
  `,
  styleUrl: './castles-row.component.scss',
})
export class CastlesRowComponent {
  protected readonly svc = inject(CastlesService);
  readonly cwRow = input.required<Castle>();
  readonly sub = input('');
  readonly tone = input('');
  // Right side: the strength unless the list is about something else.
  readonly value = input('');
  readonly note = input('');
  protected readonly pct = computed(() => `${Math.round(this.cwRow().strength * 100)}%`);
}
