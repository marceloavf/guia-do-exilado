import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { ConfigService } from '../background/config.service';
import { I18n } from '../i18n/i18n';
import { answerView } from './item-answer-view';
import { ItemAnswerState } from './item-answer.state';

// The answer over the modifier list of the item card (CapsLock).
@Component({
  selector: 'app-item-answer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './item-answer.component.html',
  styleUrl: './item-answer.component.scss',
})
export class ItemAnswerComponent {
  private i18n = inject(I18n);
  private cfg = inject(ConfigService);
  private state = inject(ItemAnswerState);

  protected readonly view = computed(() => {
    const { answer, worth, price, pricing, partial, slotCount, hasCharacter } = this.state;
    const a = answer();
    return a && answerView(this.i18n, a, { worth: worth(), price: price(), pricing: pricing(), partial: partial(), slotCount: slotCount(), hasCharacter: hasCharacter(), config: this.cfg.config() });
  });
}
