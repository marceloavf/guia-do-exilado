import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TPipe } from '../i18n/i18n';

@Component({
  selector: 'app-weapon-sets',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (n of sets(); track n) {
      <button type="button" [class.on]="n === value()" [attr.aria-pressed]="n === value()" [disabled]="disabled()" (click)="pick(n)">{{ 'weapons.set' | t: { n } }}</button>
    }
  `,
  host: { role: 'group' },
  styles: `
    :host {
      display: inline-flex;
      flex: none;
      padding: 3px;
      border: 1px solid var(--line);
      border-radius: 9px;
      background: var(--bg-2);
    }
    button {
      padding: 3px 11px;
      border: 0;
      border-radius: 6px;
      background: none;
      color: var(--text-2);
      font-size: var(--fs-sm);
      white-space: nowrap;
      cursor: pointer;
    }
    button:disabled {
      cursor: default;
    }
    .on {
      background: linear-gradient(#5a3a22, #3e2716);
      color: #f6e2cc;
    }
  `,
})
export class WeaponSetsComponent {
  readonly sets = input.required<readonly number[]>();
  readonly value = input.required<number>();
  readonly disabled = input(false);
  readonly valueChange = output<number>();

  protected pick(n: number): void {
    if (n !== this.value()) this.valueChange.emit(n);
  }
}
