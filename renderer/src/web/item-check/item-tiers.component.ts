import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TPipe } from '../i18n/i18n';
import { MOD_KIND_ITEM, numberParts, tierTone } from '../ui/mod-row';
import { ItemAnswerState } from './item-answer.state';
import { ItemArtService } from './item-art.service';
import { ItemInfoState } from './item-info.state';
import { tierCountKey } from './mod-tiers';

// Tier and roll bar per modifier on the item card (CapsLock).
@Component({
  selector: 'app-item-tiers',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './item-tiers.component.html',
  styleUrl: './item-tiers.component.scss',
})
export class ItemTiersComponent {
  private art = inject(ItemArtService);
  private answers = inject(ItemAnswerState);
  protected readonly view = inject(ItemInfoState).tierView;
  // The modifiers behind "worth pricing".
  private readonly selling = computed(() => {
    const w = this.answers.worth();
    return new Set(w && w.worth !== 'no' ? w.mods : []);
  });
  protected readonly numberParts = numberParts;
  protected readonly tierTone = tierTone;

  protected sells(at: number): boolean {
    return this.selling().has(at);
  }

  protected kindIcon(kind: string): string {
    return MOD_KIND_ITEM[kind] ? this.art.kind(MOD_KIND_ITEM[kind]) : '';
  }

  protected ofKey(tiers: number | null): string {
    return tierCountKey('tiers.of', tiers);
  }

  protected pct(roll: number): number {
    return Math.round(roll * 100);
  }
}
