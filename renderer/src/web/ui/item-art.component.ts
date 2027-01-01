import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, output } from '@angular/core';
import { ItemSocketsComponent } from './item-sockets.component';
import { isOneWide } from './socket-art';

// Height over width of the pictures one inventory square wide (1x3 and 1x4); 2x4 is just under 2.
const THIN = 2.2;

// The picture of an item with its sockets over it. The parent sets the limits (--art-w, --art-h) and may set --art-filter.
@Component({
  selector: 'app-item-art',
  imports: [ItemSocketsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <img [src]="src()" alt="" draggable="false" (load)="measure($event)" (error)="failed.emit()" />
    <app-item-sockets [sockets]="sockets()" [base]="base()" />
  `,
  styles: `
    :host {
      position: relative;
      display: inline-grid;
      --socket-square: 50cqi;
    }
    :host(.thin) {
      --socket-square: 100cqi;
    }
    // A thin picture in a slot two wide (quarterstaves): it keeps room for a socket on each side.
    :host(.wide) img {
      margin-inline: calc(var(--art-h) * var(--ratio) / 2);
    }
    img {
      max-width: var(--art-w);
      max-height: var(--art-h);
      filter: var(--art-filter, none);
    }
  `,
  host: { '[class.thin]': 'thin() && !wide()', '[class.wide]': 'wide()', '[style.--ratio]': 'ratio()' },
})
export class ItemArtComponent {
  readonly src = input.required<string>();
  readonly sockets = input<readonly string[] | undefined>();
  readonly base = input('');
  readonly failed = output<void>();
  // Width over height of the picture.
  protected readonly ratio = linkedSignal({ source: this.src, computation: () => 1 });
  protected readonly thin = computed(() => this.ratio() < 1 / THIN);
  protected readonly wide = computed(() => this.thin() && (this.sockets()?.length ?? 0) > 1 && !isOneWide(this.base()));

  protected measure(ev: Event): void {
    const img = ev.target as HTMLImageElement;
    this.ratio.set(img.naturalWidth / img.naturalHeight || 1);
  }
}
