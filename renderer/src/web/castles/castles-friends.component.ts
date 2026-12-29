import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { I18n, TPipe } from '../i18n/i18n';
import { ACCOUNT_RE, type FollowError, sameAccount, takenWithin } from './castles-data';
import { CastlesMedalComponent } from './castles-medal.component';
import { castlesText } from './castles-text';
import { CastlesService } from './castles.service';

// "Recently" in the friends list.
const RECENT_MS = 6 * 60 * 60 * 1000;

// "Friends and guild": followed accounts, their castles and a notice when one loses a castle.
@Component({
  selector: 'app-castles-friends',
  imports: [TPipe, CastlesMedalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="pn bx">
      <h3 class="h">{{ 'castles.friends' | t }} <small>{{ 'castles.friends.n' | t: { n: svc.followed().length } }}</small></h3>
      <form (submit)="$event.preventDefault(); add()">
        <input
          type="text"
          [value]="draft()"
          (input)="draft.set($any($event.target).value); error.set('')"
          placeholder="Exile#1234"
          spellcheck="false"
          autocomplete="off"
          [attr.aria-label]="'castles.friends' | t"
          [attr.aria-invalid]="bad()"
        />
        <button class="btn small primary" type="submit" [disabled]="bad() || !draft().trim()">{{ 'castles.friends.follow' | t }}</button>
      </form>
      @if (bad()) {
        <p class="err">{{ 'castles.account.bad' | t }}</p>
      } @else if (error()) {
        <p class="err">{{ 'castles.friends.' + error() | t }}</p>
      }
      <div class="list">
        @for (f of rows(); track f.account) {
          <div class="friend">
            <button type="button" class="li" [class.on]="isPicked(f.account)" (click)="see(f.account, f.first?.index ?? null)">
              <svg class="md" [cwMedal]="f.first?.faction ?? null" [strength]="f.first?.strength ?? 0"></svg>
              <span>
                <b>{{ f.account }}</b>
                <small>{{ f.sub }}</small>
              </span>
              <span class="pill">{{ 'castles.friends.see' | t }}</span>
            </button>
            <button type="button" class="x" (click)="svc.unfollow(f.account)" [title]="'castles.friends.remove' | t" [attr.aria-label]="'castles.friends.remove' | t">✕</button>
          </div>
        } @empty {
          <p class="empty">{{ 'castles.friends.empty' | t }}</p>
        }
      </div>
      @if (rows().length) {
        <p class="empty">{{ 'castles.friends.note' | t }}</p>
      }
    </section>
  `,
  styleUrl: './castles-ui.scss',
  styles: `
    form {
      display: flex;
      gap: 8px;
      margin-bottom: 6px;
      input {
        flex: 1;
        min-width: 0;
      }
    }
    .list {
      overflow: auto;
      max-height: 15rem;
    }
    .friend {
      display: flex;
      align-items: center;
      gap: 4px;
      .li {
        flex: 1;
        min-width: 0;
      }
      &:nth-child(even) .li:not(.on) {
        background: var(--zebra);
      }
    }
  `,
})
export class CastlesFriendsComponent {
  protected readonly svc = inject(CastlesService);
  private i18n = inject(I18n);

  protected readonly draft = signal('');
  protected readonly error = signal<FollowError>('');
  protected readonly bad = computed(() => !!this.draft().trim() && !ACCOUNT_RE.test(this.draft().trim()));

  protected readonly rows = computed(() => {
    const now = this.svc.now();
    return this.svc.followed().map((account) => {
      const list = this.svc.castles().filter((c) => sameAccount(c.account, account));
      const count = list.length ? castlesText(this.i18n, list.length) : this.i18n.t('castles.friends.none');
      const recent = list.some((c) => takenWithin(c, now, RECENT_MS)) ? ` · ${this.i18n.t('castles.friends.recent')}` : '';
      return { account, first: list[0] ?? null, sub: count + recent };
    });
  });

  protected isPicked(account: string): boolean {
    return sameAccount(this.svc.query(), account);
  }

  protected add(): void {
    const err = this.svc.follow(this.draft());
    this.error.set(err);
    if (!err) this.draft.set('');
  }

  protected see(account: string, first: number | null): void {
    this.svc.query.set(account);
    if (first !== null) this.svc.show(first);
  }
}
