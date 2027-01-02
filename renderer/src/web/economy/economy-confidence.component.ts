import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TPipe } from '../i18n/i18n';

// Confidence from 1 to 4.
@Component({
  selector: 'app-eco-confidence',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span [class]="'l' + level()">{{ 'eco2.conf.' + level() | t }}</span>`,
  styles: `
    span {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      color: var(--c);
      font-weight: 600;
      white-space: nowrap;
      &::before {
        content: '';
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: currentColor;
      }
    }
    .l4 {
      --c: var(--ok);
    }
    .l3 {
      --c: #b9cf7a;
    }
    .l2 {
      --c: #e5b95f;
    }
    .l1 {
      --c: var(--danger);
    }
  `,
})
export class EconomyConfidenceComponent {
  readonly value = input.required<number>();
  // The number comes from a downloaded file.
  protected readonly level = computed(() => Math.min(4, Math.max(1, Math.round(this.value()))));
}
