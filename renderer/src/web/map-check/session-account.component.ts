import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TPipe } from '../i18n/i18n';
import { ACCOUNT_RE } from '../patrimony/patrimony-view';
import { SessionGainService } from './session-gain.service';

// Asks the account name when the gain needs it.
@Component({
  selector: 'app-session-account',
  imports: [TPipe, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p>{{ 'sess.gain.account' | t }}</p>
    <div>
      <input type="text" maxlength="46" [placeholder]="'pat.account.placeholder' | t" [attr.aria-label]="'pat.account.ask' | t" [ngModel]="draft()" (ngModelChange)="draft.set($event)" (keydown.enter)="save()" />
      <button class="btn small" (click)="save()">{{ 'pat.account.save' | t }}</button>
      @if (bad()) {
        <span role="alert">{{ 'pat.account.bad' | t }}</span>
      }
    </div>
  `,
  styles: `
    p {
      margin: 0 0 8px;
      color: var(--muted);
      font-size: var(--fs-sm);
    }
    div {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      font-size: var(--fs-xs);
    }
    input {
      width: 15rem;
      padding: 6px 10px;
      border: 1px solid var(--line);
      border-radius: 9px;
      background: rgba(0, 0, 0, 0.3);
      color: var(--text);
      font: inherit;
    }
    span {
      color: var(--danger);
    }
  `,
})
export class SessionAccountComponent {
  private svc = inject(SessionGainService);
  protected readonly draft = signal('');
  protected readonly bad = signal(false);

  protected async save(): Promise<void> {
    const name = this.draft().trim();
    if (!ACCOUNT_RE.test(name)) return this.bad.set(true);
    this.bad.set(!(await this.svc.saveAccount(name).catch(() => false)));
  }
}
