import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TPipe } from '../i18n/i18n';
import { GuideCodeComponent } from './guide-code.component';
import { GuidesState } from './guides.state';

@Component({
  selector: 'app-guide-searches',
  imports: [TPipe, GuideCodeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <aside [attr.aria-label]="'guides.searches' | t">
      <h3>{{ 'guides.searches' | t }}</h3>
      @for (s of state.searches(); track s) {
        <app-guide-code [b]="s.code" [route]="s.route" [narrow]="true" />
      }
    </aside>
  `,
  styles: `
    :host {
      position: sticky;
      top: 68px;
    }
    aside {
      display: flex;
      flex-direction: column;
      gap: 14px;
      max-height: calc(100vh - 12rem);
      overflow: auto;
      padding: 14px 16px 16px;
      border: 1px solid var(--glass-line);
      border-radius: 14px;
      background: var(--glass);
    }
    h3 {
      margin: 0;
      color: var(--copper-2);
      font: 600 var(--fs-lg) / 1.2 var(--font-title);
    }
  `,
})
export class GuideSearchesComponent {
  protected readonly state = inject(GuidesState);
}
