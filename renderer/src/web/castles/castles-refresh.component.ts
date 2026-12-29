import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { CastlesService } from './castles.service';
import { parseTime, span } from './castles-time';

// How old the data is and the button that reads it again.
@Component({
  selector: 'app-castles-refresh',
  imports: [TPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (svc.waitS(); as n) {
      <span role="status">{{ (svc.state()?.status === 'error' ? 'castles.retry.wait' : 'castles.refresh.wait') | t: { n } }}</span>
    } @else if (age()) {
      <span [title]="next()">{{ 'castles.ago' | t: { t: age() } }}</span>
    }
    <button type="button" class="btn small renew" [disabled]="busy()" [attr.aria-busy]="busy() || null" (click)="svc.refresh()" [title]="'castles.refresh.d' | t" [attr.aria-label]="'castles.refresh' | t">
      <app-icon name="reset" [size]="15" />
    </button>
  `,
  styles: `
    :host {
      display: flex;
      flex: none;
      align-items: center;
      gap: 10px;
      color: var(--muted);
      font-size: var(--fs-sm);
      white-space: nowrap;
    }
  `,
})
export class CastlesRefreshComponent {
  protected readonly svc = inject(CastlesService);
  private i18n = inject(I18n);

  protected readonly busy = computed(() => this.svc.busy() || (this.svc.tab() === 'report' && this.svc.warBusy()));

  protected readonly age = computed(() => {
    const s = this.svc.state();
    const at = s ? parseTime(s.updatedAt) || s.fetchedAt : 0;
    return at ? span(this.i18n, this.svc.now() - at) : '';
  });

  protected readonly next = computed(() => {
    const at = this.svc.state()?.nextAt ?? 0;
    return at > this.svc.now() ? this.i18n.t('castles.next', { t: span(this.i18n, at - this.svc.now()) }) : '';
  });
}
