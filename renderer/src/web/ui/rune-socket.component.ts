import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { IconsService } from '../background/icons.service';
import { EMPTY_SOCKET, socketArt } from './socket-art';

// One socket as the game draws it: the ring and what is inside. The size comes from the parent.
@Component({
  selector: 'app-rune-socket',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <img [src]="empty" alt="" draggable="false" />
    @if (art(); as src) {
      <img [src]="src" alt="" draggable="false" />
    } @else if (icon(); as src) {
      <img class="icon" [src]="src" alt="" draggable="false" />
    }
  `,
  host: { '[attr.data-rune]': 'name() || null' },
  styles: `
    :host {
      position: relative;
      display: block;
      aspect-ratio: 1;
    }
    img {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
    .icon {
      inset: 17%;
      width: 66%;
      height: 66%;
    }
  `,
})
export class RuneSocketComponent {
  private readonly icons = inject(IconsService);
  // English name of what is in the socket; '' when empty.
  readonly name = input('');
  protected readonly empty = EMPTY_SOCKET;
  protected readonly art = computed(() => socketArt(this.name()));
  // Some have no socket picture in the game's table: their own picture, or the one of the plain tier.
  protected readonly icon = computed(() => {
    const name = this.name();
    return name && (this.icons.get(name) || this.icons.get(name.replace(/^(Lesser|Greater|Perfect) /, '')));
  });

  constructor() {
    void this.icons.load();
  }
}
