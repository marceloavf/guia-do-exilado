import { ChangeDetectionStrategy, Component, inject, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TPipe } from '../i18n/i18n';
import { SelectComponent } from '../ui/select.component';
import { UpgradeSearchService } from './upgrade-search.service';

// Two columns in the item card, under the rarity; the search tab sets --cols and --rarity-col for a single line.
@Component({
  selector: 'app-search-filters',
  imports: [TPipe, FormsModule, SelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="rarity">
      <span>{{ 'upg.rarity' | t }}</span>
      <div class="seg" role="group" [attr.aria-label]="'upg.rarity' | t">
        @for (r of s.rarities(); track r) {
          <button type="button" [class.on]="s.rarity() === r" [attr.aria-pressed]="s.rarity() === r" [title]="'upg.rarity.' + r + '.d' | t: { name: s.itemName(s.slotUnique()) }" (click)="s.setRarity(r)">{{ 'upg.rarity.' + r | t }}</button>
        }
      </div>
    </div>
    <div>
      <span>{{ 'pob.up.league' | t }}</span>
      <app-select [options]="s.leagueOptions()" [value]="s.league()" [sort]="false" [label]="'pob.up.league' | t" (valueChange)="s.leagueChoice.set($any($event))" />
    </div>
    <div>
      <span>{{ 'pob.up.listing' | t }}</span>
      <app-select [options]="s.tradeTypeOptions()" [value]="s.tradeType()" [sort]="false" [label]="'pob.up.listing' | t" (valueChange)="s.tradeType.set($any($event))" />
    </div>
    <label>
      <span>{{ 'pob.up.maxPrice' | t }}</span>
      <input type="number" min="0" [placeholder]="'pob.up.noLimit' | t" [ngModel]="s.maxPrice()" (ngModelChange)="s.maxPrice.set(s.numOrNull($event))" (change)="s.tidyLimits()" (keydown.enter)="s.canSearch() && enter.emit()" />
    </label>
    <div>
      <span>{{ 'pob.up.currency' | t }}</span>
      <app-select class="one-line" [options]="s.currencyOptions()" [value]="s.maxPriceType()" [sort]="false" [label]="'pob.up.currency' | t" (valueChange)="s.maxPriceType.set($any($event))" />
    </div>
  `,
  styles: `
    :host {
      display: grid;
      grid-template-columns: var(--cols, minmax(0, 1fr) minmax(0, 1fr));
      gap: 12px;
      align-items: end;
      min-width: 0;
      --select-min: 0;
      /* A long league name takes a second line instead of being cut. */
      --select-wrap: normal;
      --select-lh: 1.15;
    }
    :host > * {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
      color: var(--muted);
      font-size: var(--fs-xs);
    }
    .rarity {
      grid-column: var(--rarity-col, 1 / -1);
    }
    .seg {
      display: flex;
      padding: 3px;
      border: 1px solid var(--line);
      border-radius: 9px;
      background: var(--bg-2);
    }
    .seg button {
      flex: 1 1 auto;
      padding: 5px 10px;
      border: 0;
      border-radius: 6px;
      background: none;
      color: var(--text-2);
      font-size: var(--fs-sm);
      white-space: nowrap;
      cursor: pointer;
    }
    .seg .on {
      background: linear-gradient(#5a3a22, #3e2716);
      color: #f6e2cc;
    }
    /* "Any currency (limit in ...)" takes three lines or more and leaves the button; cut, it shows whole on hover. */
    .one-line {
      --select-wrap: nowrap;
    }
    input {
      width: 100%;
      font-size: var(--fs-sm);
    }
  `,
})
export class SearchFiltersComponent {
  protected readonly s = inject(UpgradeSearchService);
  readonly enter = output<void>();
}
