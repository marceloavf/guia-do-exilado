import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, output, resource } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { FollowItem } from '../../../../ipc/models';
import { bridge } from '../background/bridge';
import { FollowArtService } from '../builds/follow/follow-art.service';
import { FollowDollComponent } from '../builds/follow/follow-doll.component';
import { FollowItemTips, followRarity } from '../builds/follow/follow-item-tip.service';
import { itemsWithWeapons, weaponSets } from '../builds/follow/weapon-sets';
import { TPipe } from '../i18n/i18n';
import { craftBlock } from '../my-character/craft-block';
import { IconComponent } from '../ui/icon.component';
import { ModalComponent } from '../ui/modal.component';
import { WeaponSetsComponent } from '../ui/weapon-sets.component';

// The items of the character (My character) over the Craft tab: a click sends one to the simulator.
@Component({
  selector: 'app-craft-character-dialog',
  imports: [TPipe, RouterLink, IconComponent, ModalComponent, FollowDollComponent, WeaponSetsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal [heading]="'craft.char.title' | t" width="60rem" (closed)="closed.emit()">
      @if (data.isLoading()) {
        <p class="wait-line" role="status">{{ 'busy.loading' | t }}</p>
      } @else if (worn(); as w) {
        <app-follow-doll [stage]="w" action="pick" [locked]="block" (picked)="pick($event.item)">
          @if (sets().length) {
            <app-weapon-sets [attr.aria-label]="'weapons.label' | t" [sets]="sets()" [value]="weaponSet()" (valueChange)="weaponSet.set($event)" />
          }
        </app-follow-doll>
        @if (jewels().length) {
          <h3>{{ 'upg.jewels' | t }}</h3>
          <ul>
            @for (j of jewels(); track $index) {
              <li>
                <button type="button" [disabled]="!!j.why" [title]="j.mods" (click)="pick(j.item)">
                  @if (j.icon) {
                    <img [src]="j.icon" alt="" />
                  } @else {
                    <app-icon name="diamond" [size]="22" />
                  }
                  <span>
                    <b [class]="'r-' + j.rarity">{{ j.name }}</b>
                    @if (j.why) {
                      <small>{{ j.why | t }}</small>
                    }
                  </span>
                </button>
              </li>
            }
          </ul>
        }
      } @else {
        <p class="none">
          {{ 'craft.char.none' | t }}
          <a routerLink="/meu-personagem">{{ 'craft.char.goto' | t }}</a>
        </p>
      }
    </app-modal>
  `,
  styles: `
    h3 {
      margin: var(--space-md) 0 var(--space-sm);
      font-family: var(--font-title);
      font-size: var(--fs-md);
      font-weight: 600;
      color: var(--copper-2);
    }
    ul {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr));
      gap: 8px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li button {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      height: 100%;
      padding: 7px 10px;
      border: 1px solid var(--line-2);
      border-radius: 9px;
      background: var(--bg-2);
      color: var(--muted);
      font-size: var(--fs-sm);
      text-align: left;
      cursor: pointer;
      &:hover:not(:disabled),
      &:focus-visible {
        border-color: var(--copper);
        outline: none;
      }
      &:disabled {
        cursor: default;
        img,
        b {
          opacity: 0.5;
        }
      }
    }
    img {
      flex: none;
      width: 2rem;
      height: 2rem;
      object-fit: contain;
    }
    b {
      font-weight: 600;
    }
    small {
      display: block;
      font-size: var(--fs-xs);
    }
    .none {
      margin: 0;
      color: var(--muted);
    }
    .r-normal {
      color: #d6d0c4;
    }
    .r-magic {
      color: #9b9bff;
    }
    .r-rare {
      color: #e8e07a;
    }
    .r-unique {
      color: #d68a48;
    }
  `,
})
export class CraftCharacterDialogComponent {
  private readonly art = inject(FollowArtService);
  private readonly tips = inject(FollowItemTips);
  // Text of the item, as Path of Building writes it.
  readonly picked = output<string>();
  readonly closed = output<void>();

  protected readonly block = craftBlock;
  // Read on every opening: always the character pasted last.
  protected readonly data = resource({ loader: () => bridge.character.stage().catch(() => null) });
  private readonly stage = computed(() => (this.data.hasValue() ? this.data.value() : null));
  protected readonly sets = computed(() => weaponSets(this.stage()));
  protected readonly weaponSet = linkedSignal({ source: this.stage, computation: () => 1 });
  protected readonly worn = computed(() => {
    const s = this.stage();
    return s && (s.items.length || s.jewels.length) ? { ...s, items: itemsWithWeapons(s, this.weaponSet()) } : null;
  });
  protected readonly jewels = computed(() =>
    (this.stage()?.jewels ?? []).map(({ item }) => ({ item, name: this.tips.name(item), icon: this.art.itemIcon(item), rarity: followRarity(item), mods: item.mods.join('\n'), why: craftBlock(item) })),
  );

  constructor() {
    this.art.load();
  }

  protected pick(item: FollowItem): void {
    if (item.raw) this.picked.emit(item.raw);
  }
}
