import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { GuidesState } from './guides.state';

@Component({
  selector: 'app-guide-marks',
  imports: [TPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let later = state.isLater(id());
    @let fav = state.isFav(id());
    <button type="button" class="later" [class.on]="later" [title]="(later ? 'guides.delLater' : 'guides.addLater') | t" (click)="state.toggle('later', id())"><app-icon name="bookmark" [size]="16" /> {{ (later ? 'guides.isLater' : 'guides.addLater') | t }}</button>
    <button type="button" class="fav" [class.on]="fav" [title]="(fav ? 'guides.delFav' : 'guides.addFav') | t" (click)="state.toggle('fav', id())"><app-icon name="star" [size]="16" /> {{ (fav ? 'guides.isFav' : 'guides.addFav') | t }}</button>
  `,
  styles: `
    :host {
      display: flex;
      flex: none;
      gap: 6px;
    }
    button {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 6px 12px;
      border: 1px solid var(--line-2);
      border-radius: 9px;
      background: rgba(20, 16, 13, 0.6);
      color: var(--text-2);
      font: inherit;
      font-size: var(--fs-sm);
      white-space: nowrap;
      cursor: pointer;
      transition:
        border-color var(--dur-fast),
        color var(--dur-fast);
      &:hover {
        border-color: var(--copper-dim);
        color: var(--text);
      }
      &.on {
        border-color: var(--copper);
        color: #f4ebde;
        app-icon {
          color: var(--copper-2);
        }
      }
    }
    .on ::ng-deep svg {
      fill: currentColor;
    }
    .fav.on app-icon {
      color: #f0d36a;
    }
  `,
})
export class GuideMarksComponent {
  protected readonly state = inject(GuidesState);
  readonly id = input.required<string>();
}
