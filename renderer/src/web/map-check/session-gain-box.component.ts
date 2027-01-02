import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { DataService } from '../background/data.service';
import { I18n, TPipe } from '../i18n/i18n';
import { signedNum } from './history-view';
import { SessionAccountComponent } from './session-account.component';
import type { MapSession } from './session-core';
import { type GainItem, gainRates } from './session-gain';
import { SessionGainService } from './session-gain.service';

const CHIPS = 5;

// Gain of the session on the end-of-session card.
@Component({
  selector: 'app-session-gain-box',
  imports: [TPipe, SessionAccountComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './session-gain-box.component.html',
  styleUrl: './session-gain-box.component.scss',
})
export class SessionGainBoxComponent {
  protected readonly svc = inject(SessionGainService);
  private i18n = inject(I18n);
  private data = inject(DataService);

  readonly session = input.required<MapSession>();

  protected readonly gain = computed(() => this.session().gain ?? null);
  protected readonly perHour = computed(() => {
    const g = this.gain();
    return g ? gainRates(g).perHour : null;
  });
  protected readonly chips = computed(() => (this.gain()?.items ?? []).slice(0, CHIPS));
  protected readonly note = computed(() => this.svc.noteOf(this.session()));
  protected readonly askAccount = computed(() => this.svc.needAccount() && !this.gain());

  protected label(it: GainItem): string {
    return this.data.gameName(it.name);
  }

  protected signed(n: number): string {
    return signedNum(this.i18n, n);
  }

  protected tone(n: number): string {
    return n > 0 ? 'ok' : n < 0 ? 'bad' : '';
  }
}
