import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { UpgradeSearchService } from './upgrade-search.service';

// What every listing must have, seen without opening the options: it hides most of the listings.
@Component({
  selector: 'app-asked-mods',
  imports: [TPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (m of s.requiredMods(); track m.id) {
      <p>
        <app-icon name="sliders" [size]="15" />
        <span>{{ 'pob.up.only' | t: { mod: s.modText(m) } }}</span>
        <button type="button" class="link-btn" [attr.aria-label]="('pob.up.only.clear' | t) + ': ' + s.modText(m)" (click)="s.removeConstraint('required', m.id)">{{ 'pob.up.only.clear' | t }}</button>
      </p>
    }
  `,
  styles: `
    :host {
      display: contents;
    }
    p {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0;
      color: var(--copper-2);
      font-size: var(--fs-sm);
    }
    span {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    app-icon,
    button {
      flex: none;
    }
  `,
})
export class AskedModsComponent {
  protected readonly s = inject(UpgradeSearchService);
}
