import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RuneSocketComponent } from './rune-socket.component';
import { isOneWide } from './socket-art';

// Sockets over the art of an item, where the game inventory puts them.
@Component({
  selector: 'app-item-sockets',
  imports: [RuneSocketComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (sockets()?.length) {
      <div [class.column]="column()">
        @for (name of sockets(); track $index) {
          <app-rune-socket [name]="name" />
        }
      </div>
    }
  `,
  styles: `
    :host {
      position: absolute;
      inset: 0;
      display: grid;
      place-items: center;
      container-type: inline-size;
      pointer-events: none;
    }
    // One inventory square: the slots of items with sockets are two wide.
    div {
      --square: var(--socket-square, 50cqi);
      display: grid;
      grid-template-columns: repeat(2, var(--square));
      grid-auto-rows: var(--square);
      place-items: center;
    }
    .column {
      grid-template-columns: var(--square);
    }
    // The game fills the second row from the right.
    div:not(.column) > :nth-child(3) {
      grid-area: 2 / 2;
    }
    app-rune-socket {
      width: 80%;
    }
  `,
})
export class ItemSocketsComponent {
  // English name of what is in each one, '' when empty.
  readonly sockets = input<readonly string[] | undefined>([]);
  readonly base = input('');
  protected readonly column = computed(() => this.sockets()?.length === 1 || isOneWide(this.base()));
}
