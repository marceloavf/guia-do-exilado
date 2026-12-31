import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { bridge } from '../background/bridge';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { CraftCardComponent } from './craft-card.component';
import { CraftRevealComponent } from './craft-reveal.component';
import { craftItemText } from './craft-text';
import { CraftState } from './craft.state';

const MAX_REPEAT = 500;

@Component({
  selector: 'app-craft-item',
  host: { style: 'display: contents' },
  imports: [TPipe, IconComponent, CraftCardComponent, CraftRevealComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './craft-item.component.html',
  styleUrls: ['./shared.scss', './craft-item.component.scss'],
})
export class CraftItemComponent {
  protected readonly i18n = inject(I18n);
  protected readonly state = inject(CraftState);

  protected setRepeat(field: HTMLInputElement): void {
    const n = Math.max(1, Math.min(MAX_REPEAT, Math.round(Number(field.value)) || 1));
    this.state.repeat.set(n);
    // Same value as before (-5 -> 1 when it was 1) would leave the typed text in the field.
    field.value = String(n);
  }

  protected async copyItem(): Promise<void> {
    const it = this.state.item();
    if (!it) return;
    const data = this.state.data();
    // The game has one class for every jewel.
    const ok = await bridge.clipboard.write(craftItemText(it, data?.group === 'jewel' ? 'Jewels' : (data?.title.en ?? ''))).catch(() => false);
    if (ok) this.state.say(this.i18n.t('craft.copied'), 'ok');
    else this.state.say(this.i18n.t('regex.copyFail'), 'err');
  }
}
