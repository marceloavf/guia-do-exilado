import { ChangeDetectionStrategy, Component, ElementRef, OnDestroy, computed, inject, signal } from '@angular/core';
import { bridge } from '../../background/bridge';
import { TPipe } from '../../i18n/i18n';
import { ClickOutsideDirective } from '../../ui/click-outside.directive';
import { numberParts } from '../../ui/mod-row';
import { ignoreSecondClick } from '../../ui/second-click';
import { GameTextService } from '../game-text.service';
import { MenuRoomDirective } from '../menu-room.directive';
import { PriceCheckState } from '../price-check.state';
import { groupMods, toFilter, type AddableMod } from './addable-mods';

@Component({
  selector: 'app-add-mod',
  imports: [TPipe, ClickOutsideDirective, MenuRoomDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './add-mod.component.html',
  styleUrl: './add-mod.component.scss',
})
export class AddModComponent implements OnDestroy {
  protected readonly state = inject(PriceCheckState);
  private readonly game = inject(GameTextService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly open = signal(false);
  protected readonly query = signal('');
  protected readonly groups = computed(() => (this.open() ? groupMods(this.state.addable(), (m) => this.nameOf(m), this.query()) : []));
  protected readonly numberParts = numberParts;

  protected nameOf(m: AddableMod): string {
    return (this.game.pt() && m.best.pt) || m.best.en;
  }

  // The click is the player asking to type, so the window may take the keyboard here.
  protected show(): void {
    if (this.open()) return;
    this.query.set('');
    this.open.set(true);
    bridge.price.focus();
    setTimeout(() => this.host.nativeElement.querySelector('input')?.focus());
  }

  // Gives the keyboard back to the game.
  private done(): void {
    this.open.set(false);
    bridge.price.blur();
  }

  protected leave(): void {
    if (this.open()) this.done();
  }

  // The number fields do not count as a click outside, and the player is typing there now: the keyboard stays.
  protected blurred(ev: FocusEvent): void {
    if (ev.relatedTarget instanceof HTMLInputElement) this.open.set(false);
  }

  ngOnDestroy(): void {
    if (this.open()) bridge.price.blur();
  }

  // Esc on the page closes the whole window; here it only closes the list.
  protected escape(ev: Event): void {
    ev.stopPropagation();
    this.done();
  }

  protected first(): void {
    const mod = this.query().trim() ? this.groups()[0]?.mods[0] : undefined;
    if (mod) this.pick(mod);
  }

  protected pick(m: AddableMod, ev?: Event): void {
    ignoreSecondClick(ev);
    this.state.addMod(toFilter(m));
    this.done();
  }
}
