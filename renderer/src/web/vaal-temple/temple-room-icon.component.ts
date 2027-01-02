import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { EXIT_SIDES, roomArt } from './temple-art';
import { ALL_EXITS } from './temple-engine';
import type { RoomId } from './temple-types';

@Component({
  selector: 'app-temple-room-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (room() === 'path') {
      <svg [attr.width]="size()" [attr.height]="size()" viewBox="0 0 40 40" aria-hidden="true">
        <path d="M20 6L35 20L20 34L5 20Z" />
        <circle cx="20" cy="20" r="3.6" />
        @for (a of arms(); track $index) {
          <line [attr.x1]="20 + a[1] * 19" [attr.y1]="20 + a[2] * 17.6" [attr.x2]="20 + a[1] * 28" [attr.y2]="20 + a[2] * 26" />
        }
      </svg>
    } @else {
      <img [src]="art()" [width]="size()" [height]="size()" alt="" />
    }
  `,
  styles: `
    :host {
      display: inline-grid;
      flex: none;
      line-height: 0;
    }
    path {
      fill: #24211d;
      stroke: #5a4e40;
      stroke-width: 1.6;
      stroke-linejoin: round;
    }
    circle {
      fill: #c98a52;
    }
    line {
      stroke: #c98a52;
      stroke-width: 3;
      stroke-linecap: round;
    }
    img {
      object-fit: contain;
    }
  `,
})
export class TempleRoomIconComponent {
  readonly room = input.required<RoomId>();
  readonly mask = input(15);
  readonly size = input(34);
  // Marks the open sides also when all four are open.
  readonly sides = input(false);
  protected readonly art = computed(() => roomArt(this.room()));
  protected readonly arms = computed(() => (this.mask() === ALL_EXITS && !this.sides() ? [] : EXIT_SIDES.filter(([bit]) => this.mask() & bit)));
}
