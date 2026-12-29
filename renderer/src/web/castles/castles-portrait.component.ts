import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { CastleFaction } from '../../../../ipc/types';
import { factionInfo } from './castles-data';

// The faction's portrait, cut from one picture; the size comes from the page.
@Component({
  selector: 'app-castles-portrait',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<img src="art/castles/factions.webp" [style.object-view-box]="crop()" alt="" />`,
  styles: `
    :host {
      display: block;
      flex: none;
      overflow: hidden;
      border: 1px solid rgba(255, 220, 180, 0.18);
      border-radius: 8px;
    }
    img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
  `,
})
export class CastlesPortraitComponent {
  readonly faction = input.required<CastleFaction>();
  protected readonly crop = computed(() => factionInfo(this.faction()).crop);
}
