import { ChangeDetectionStrategy, Component, input, linkedSignal } from '@angular/core';

// A value with the picture of its currency; the name is written only when there is no picture.
@Component({
  selector: 'app-eco-amount',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `{{ text() }}@if (src() && !broken()) {<img [src]="src()" [alt]="name()" [title]="name()" (error)="broken.set(true)" />} @else {&ngsp;<span>{{ name() }}</span>}`,
  styles: `
    :host {
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    // A long name in one line would take the room of the other columns.
    span {
      white-space: normal;
    }
    img {
      width: 20px;
      height: 20px;
      margin-left: 3px;
      object-fit: contain;
      vertical-align: -5px;
    }
  `,
})
export class EconomyAmountComponent {
  readonly text = input.required<string>();
  readonly src = input('');
  readonly name = input('');
  protected readonly broken = linkedSignal({ source: this.src, computation: () => false });
}
