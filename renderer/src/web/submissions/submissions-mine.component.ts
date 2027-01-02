import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import type { ContentKind, Submission } from '../background/bridge';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { type SavedDraft, draftKey } from './draft-storage';
import { SubmissionsStore } from './submissions.store';

const ARM_MS = 4000;

@Component({
  selector: 'app-submissions-mine',
  imports: [TPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './forms.scss',
  styles: '.col{height:100%;box-sizing:border-box;padding:14px var(--page-x)} .gate{align-self:center;align-items:flex-start;width:min(34rem,100%);margin-top:6vh;box-sizing:border-box;padding:22px 24px} .gate p{margin:0;color:var(--text-2)}',
  template: `
    <div class="col">
      @if (store.needLogin()) {
        <section class="box gate">
          <h3>{{ 'content.login.title' | t }}</h3>
          <p>{{ 'content.login.text' | t }}</p>
          <button type="button" class="btn primary" [disabled]="store.busy() === 'login'" [attr.aria-busy]="store.busy() === 'login' || null" (click)="store.login()">
            <app-icon name="chat" [size]="16" /> {{ (store.busy() === 'login' ? 'content.login.busy' : 'content.login.go') | t }}
          </button>
        </section>
      } @else if (store.error() && !local().length && !rows().length) {
        <p class="empty" role="alert">{{ store.error() }}</p>
      } @else if (!store.home() && !store.error()) {
        <p class="empty" role="status">{{ 'content.loading' | t }}</p>
      } @else if (store.home() && !store.canSend() && !rows().length) {
        <section class="box gate">
          <h3>{{ 'content.closed.title' | t }}</h3>
          <p>{{ 'content.closed.text' | t }}</p>
        </section>
      } @else {
        @if (store.error(); as err) {
          <p class="empty" role="alert">{{ err }}</p>
        }
        @if (local().length || rows().length) {
          <div class="list">
            @for (d of local(); track d.key) {
              <div class="ln">
                <div class="what">
                  <h4>{{ nameOf(d.body) || ('content.untitled' | t) }}</h4>
                  <p>{{ 'content.draft.here' | t }}</p>
                </div>
                <span class="st">{{ 'content.s.draft' | t }}</span>
                <div class="row">
                  <button type="button" class="btn sm" (click)="store.resume(d)"><app-icon name="edit" [size]="14" /> {{ 'content.edit' | t }}</button>
                  <button type="button" class="btn sm" [disabled]="store.busy() === 'send'" (click)="twice('draft', d.key)">{{ (armed() === 'draft' + d.key ? 'content.sure' : 'content.delete') | t }}</button>
                </div>
              </div>
            }
            @for (s of rows(); track s.id) {
              <div class="ln">
                <div class="what">
                  <h4>{{ s.title }}</h4>
                  @if (draftOf(s)) {
                    <p class="why">{{ 'content.draft.changes' | t }}</p>
                  }
                  @if (s.state === 'returned' && s.note) {
                    <p class="why">{{ s.note }}</p>
                  } @else {
                    <p>{{ (s.state === 'clear' ? 'content.d.live' : isDown(s) ? 'content.d.down' : 'content.d.sent') | t: { d: date(s.state === 'clear' ? s.liveAt : s.updatedAt) } }}</p>
                  }
                </div>
                @if (s.live && s.state !== 'clear') {
                  <span class="st live">{{ 'content.s.live' | t }}</span>
                }
                <span class="st" [class]="'st ' + (s.state === 'clear' ? 'live' : s.state)">{{ 'content.s.' + (s.state === 'clear' ? 'live' : isDown(s) ? 'down' : s.state) | t }}</span>
                <div class="row">
                  @if (store.canSend()) {
                    <button type="button" class="btn sm" [disabled]="!!store.busy()" [attr.aria-busy]="store.busy() === 'edit:' + s.id || null" (click)="store.edit(s)">
                      <app-icon name="edit" [size]="14" /> {{ (s.state === 'clear' ? 'content.update' : 'content.edit') | t }}
                    </button>
                  }
                  @if (draftOf(s); as d) {
                    <button type="button" class="btn sm" [disabled]="!!store.busy()" (click)="twice('draft', d.key)">{{ (armed() === 'draft' + d.key ? 'content.sure' : 'content.draft.drop') | t }}</button>
                  }
                  @if (s.state !== 'clear') {
                    <button type="button" class="btn sm" [disabled]="!!store.busy()" [attr.aria-busy]="store.busy() === 'withdraw:' + s.id || null" (click)="twice('withdraw', s)">
                      {{ (armed() === 'withdraw' + s.id ? 'content.sure' : s.live ? 'content.withdraw' : 'content.delete') | t }}
                    </button>
                  }
                  @if (s.live && store.owner()) {
                    <button type="button" class="btn sm" [disabled]="!!store.busy()" [attr.aria-busy]="store.busy() === 'down:' + s.id || null" (click)="twice('down', s)">{{ (armed() === 'down' + s.id ? 'content.sure' : 'content.down') | t }}</button>
                  }
                </div>
              </div>
            }
          </div>
        } @else {
          <p class="empty">{{ 'content.none.' + kind() | t }}</p>
        }
      }
    </div>
  `,
})
export class SubmissionsMineComponent {
  protected readonly store = inject(SubmissionsStore);
  private readonly i18n = inject(I18n);
  readonly kind = input.required<ContentKind>();

  protected readonly rows = computed(() => (this.store.home()?.items ?? []).filter((s) => s.kind === this.kind()));
  // Drafts with no line of their own: a new one, or of something that is not on the server (or the server did not answer).
  protected readonly local = computed(() => this.store.drafts().filter((d) => d.body.kind === this.kind() && !this.rows().some((s) => s.id === d.id)));
  // Changes to this one that were written and not sent.
  protected draftOf(s: Submission): SavedDraft | undefined {
    return this.store.drafts().find((d) => d.key === draftKey(s.kind, s.id));
  }

  // Giving something back always comes with a note, so without one it was taken off the air.
  protected isDown(s: Submission): boolean {
    return s.state === 'returned' && !s.note;
  }

  // First click asks "Sure?"; the second one does it.
  protected readonly armed = signal('');
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    void this.store.load();
  }

  protected nameOf(b: { title?: string; name?: string }): string {
    return b.title ?? b.name ?? '';
  }

  protected date(at: number | null): string {
    return at ? new Date(at).toLocaleString(this.i18n.locale(), { dateStyle: 'short', timeStyle: 'short' }) : '';
  }

  protected twice(what: 'draft' | 'withdraw' | 'down', target: Submission | string): void {
    const key = what + (typeof target === 'string' ? target : target.id);
    if (this.timer) clearTimeout(this.timer);
    if (this.armed() !== key) {
      this.armed.set(key);
      this.timer = setTimeout(() => this.armed.set(''), ARM_MS);
      return;
    }
    this.armed.set('');
    if (typeof target === 'string') void this.store.removeDraft(target);
    else if (what === 'down') void this.store.takeDown(target);
    else void this.store.withdraw(target);
  }
}
