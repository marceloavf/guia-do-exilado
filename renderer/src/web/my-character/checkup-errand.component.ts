import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FollowGemData } from '../builds/follow/card/follow-gem-data';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { CheckupService } from './checkup.service';
import { errandText } from './checkup-text';

// On the screen that a button of the check-up opened: what the player came to fix, and the way back.
@Component({
  selector: 'app-checkup-errand',
  imports: [TPipe, RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (text(); as x) {
      <span
        ><b>{{ x.reason }}</b> {{ x.hint }}</span
      >
      <a class="link-btn" routerLink="/meu-personagem"><app-icon name="arrowLeft" [size]="14" /> {{ 'checkup.errand.back' | t }}</a>
      <button type="button" class="link-btn" [attr.aria-label]="'widget.close' | t" (click)="service.setErrand(null)">×</button>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 14px;
      min-width: 0;
      color: var(--text-2);
      font-size: var(--fs-sm);
      &:empty {
        display: none;
      }
    }
    b {
      color: var(--copper-2);
      font-weight: 600;
    }
    a {
      text-decoration: none;
      white-space: nowrap;
    }
    button {
      min-width: 24px;
      min-height: 24px;
      justify-content: center;
      color: var(--muted);
      font-size: var(--fs-md);
    }
  `,
})
export class CheckupErrandComponent {
  protected readonly service = inject(CheckupService);
  private readonly i18n = inject(I18n);
  private readonly gems = inject(FollowGemData);
  readonly on = input.required<'vendor' | 'upgrader'>();

  protected readonly text = computed(() => {
    const line = this.service.errand();
    return line?.go.to === this.on() ? errandText(this.i18n, line, (name) => this.gems.name(name)) : null;
  });
}
