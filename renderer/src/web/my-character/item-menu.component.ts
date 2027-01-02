import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, output, viewChild } from '@angular/core';
import type { FollowItem } from '../../../../ipc/models';
import { FollowItemTips, followRarity } from '../builds/follow/follow-item-tip.service';
import { TPipe } from '../i18n/i18n';
import { ClickOutsideDirective } from '../ui/click-outside.directive';
import { IconComponent } from '../ui/icon.component';
import { craftBlock, isFlaskOrCharm } from './craft-block';

const GAP = 8;
const EDGE = 8;

// Beside the equipped item that was clicked.
@Component({
  selector: 'app-item-menu',
  imports: [TPipe, IconComponent, ClickOutsideDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div #box class="menu" role="menu" popover="manual" [attr.aria-label]="name()" (appClickOutside)="closed.emit()">
      <h4 [class]="'r-' + rarity()">{{ name() }}</h4>
      <button type="button" role="menuitem" [disabled]="!!blocked()" (click)="craft.emit()">
        <app-icon name="hammer" [size]="17" />
        <span>
          {{ 'character.item.craft' | t }}
          @if (blocked(); as why) {
            <small>{{ why | t }}</small>
          }
        </span>
      </button>
      @if (!small()) {
        <button type="button" role="menuitem" class="buy" (click)="better.emit()"><app-icon name="cart" [size]="17" /> {{ 'character.item.better' | t }}</button>
      }
    </div>
  `,
  styleUrl: './item-menu.component.scss',
})
export class ItemMenuComponent {
  private readonly tips = inject(FollowItemTips);
  private readonly box = viewChild.required<ElementRef<HTMLElement>>('box');
  readonly item = input.required<FollowItem>();
  readonly anchor = input.required<HTMLElement>();
  readonly craft = output<void>();
  readonly better = output<void>();
  readonly closed = output<void>();

  protected readonly name = computed(() => this.tips.name(this.item()));
  protected readonly rarity = computed(() => followRarity(this.item()));
  protected readonly small = computed(() => isFlaskOrCharm(this.item()));
  protected readonly blocked = computed(() => craftBlock(this.item()));

  constructor() {
    // Placed once beside the item: it does not follow the page.
    const leave = () => this.closed.emit();
    window.addEventListener('scroll', leave, true);
    window.addEventListener('resize', leave);
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('scroll', leave, true);
      window.removeEventListener('resize', leave);
    });
    afterNextRender(() => {
      const el = this.box().nativeElement;
      el.showPopover();
      const slot = this.anchor().getBoundingClientRect();
      const { width, height } = el.getBoundingClientRect();
      const right = slot.right + GAP;
      el.style.left = `${right + width + EDGE <= window.innerWidth ? right : Math.max(EDGE, slot.left - GAP - width)}px`;
      el.style.top = `${Math.max(EDGE, Math.min(slot.top, window.innerHeight - height - EDGE))}px`;
      el.querySelector<HTMLElement>('button:not(:disabled)')?.focus({ preventScroll: true });
    });
  }
}
