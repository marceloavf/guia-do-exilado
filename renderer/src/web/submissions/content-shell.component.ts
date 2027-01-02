import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, input, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import type { ContentKind } from '../background/bridge';
import { agoKey } from '../economy/economy-history';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { PageHeadComponent, type PageHeadTab } from '../ui/page-head.component';
import { BuildEditorComponent } from './build-editor.component';
import { ContentFeedService } from './content-feed.service';
import { GuideEditorComponent } from './guide-editor.component';
import { ReviewQueueComponent } from './review-queue.component';
import { SubmissionsMineComponent } from './submissions-mine.component';
import { SubmissionsStore, type SubmissionsView } from './submissions.store';

const TICK_MS = 20_000;
const REST_MS = 5000;
const VIEWS: readonly SubmissionsView[] = ['list', 'mine', 'queue'];

// Tabs around the lists of Guides and Builds; the list itself is the projected content. Browser test: #/guias?demo=1&tab=mine.
@Component({
  selector: 'app-content-shell',
  imports: [TPipe, IconComponent, PageHeadComponent, SubmissionsMineComponent, GuideEditorComponent, BuildEditorComponent, ReviewQueueComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.tabbed]': 'tabbed()' },
  template: `
    @if (tabbed()) {
      <app-page-head [tabs]="tabs()" [active]="view() === 'edit' ? 'mine' : view()" (select)="go($event)">
        @if (view() === 'mine' && store.canSend()) {
          <button type="button" class="btn primary" (click)="store.startNew(kind())"><app-icon name="plus" [size]="16" /> {{ 'content.new.' + kind() | t }}</button>
        }
        @if (view() !== 'edit') {
          @if (ago(); as a) {
            <span class="upd">{{ a.key | t: { n: a.n } }}</span>
          }
          <button type="button" class="btn renew" [disabled]="busy() || resting()" [attr.aria-busy]="busy() || null" [title]="'content.refresh' | t" [attr.aria-label]="'content.refresh' | t" (click)="refresh()"><app-icon name="reset" [size]="16" /></button>
        }
      </app-page-head>
      @if (store.note(); as n) {
        <p class="note" [class.bad]="n.bad" [attr.role]="n.bad ? 'alert' : 'status'"><app-icon [name]="n.bad ? 'info' : 'check'" [size]="15" /> {{ n.text }}</p>
      } @else if (view() === 'list' && store.late()) {
        @let n = store.publishNote();
        <p class="note" [class.bad]="n.bad" [attr.role]="n.bad ? 'alert' : 'status'"><app-icon [name]="n.bad ? 'info' : 'check'" [size]="15" /> {{ n.text }}</p>
      }
    }
    <div class="in" [hidden]="view() !== 'list'"><ng-content /></div>
    @switch (view()) {
      @case ('mine') {
        <app-submissions-mine [kind]="kind()" />
      }
      @case ('queue') {
        <app-review-queue />
      }
      @case ('edit') {
        @if (kind() === 'guide') {
          <app-guide-editor />
        } @else {
          <app-build-editor />
        }
      }
    }
  `,
  styles: `
    :host {
      display: block;
      height: 100%;
    }
    :host(.tabbed) {
      display: flex;
      flex-direction: column;
      app-page-head {
        margin: 14px var(--page-x) 0;
        --space-md: 0px;
      }
      .in,
      > :not(app-page-head, .note, .in) {
        flex: 1;
        min-height: 0;
      }
    }
    .in {
      height: 100%;
      &[hidden] {
        display: none;
      }
    }
    .btn {
      min-height: 34px;
      padding: 5px 14px;
      font-size: var(--fs-sm);
      &.renew {
        padding-inline: 10px;
      }
    }
    .upd {
      align-self: center;
      color: var(--muted);
      font-size: var(--fs-xs);
      white-space: nowrap;
    }
    .note {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 12px var(--page-x) 0;
      padding: 9px 14px;
      border: 1px solid rgba(127, 209, 139, 0.35);
      border-radius: 10px;
      background: rgba(127, 209, 139, 0.07);
      color: var(--ok);
      font-size: var(--fs-sm);
      &.bad {
        border-color: rgba(240, 160, 75, 0.45);
        background: rgba(240, 160, 75, 0.07);
        color: var(--warn);
      }
    }
  `,
})
export class ContentShellComponent implements OnInit {
  protected readonly store = inject(SubmissionsStore);
  private readonly feed = inject(ContentFeedService);
  private readonly i18n = inject(I18n);
  private readonly route = inject(ActivatedRoute);
  readonly kind = input.required<ContentKind>();
  // A guide or build is open: only it shows.
  readonly reading = input(false);

  protected readonly view = computed<SubmissionsView>(() => {
    if (!this.feed.enabled() || this.reading()) return 'list';
    const view = this.store.views()[this.kind()];
    // One draft is open at a time: it may now be the one of the other screen.
    return view === 'edit' && this.store.draft()?.body.kind !== this.kind() ? 'mine' : view;
  });
  protected readonly busy = computed(() => (this.view() === 'queue' ? this.store.loadingQueue() : this.view() === 'list' ? this.feed.loading() : this.store.loading()));
  private readonly now = signal(Date.now());
  protected readonly ago = computed(() => {
    const at = this.view() === 'queue' ? this.store.queueAt() : this.view() === 'list' ? this.feed.readAt() : this.store.homeAt();
    return at ? agoKey(at, this.now()) : null;
  });
  // Just refreshed: another click would bring the same list.
  protected readonly resting = signal(false);
  private rest: ReturnType<typeof setTimeout> | null = null;
  protected readonly tabbed = computed(() => this.feed.enabled() && !this.reading());
  protected readonly tabs = computed<PageHeadTab[]>(() => {
    const n = this.store.waiting();
    return [
      { id: 'list', label: this.kind() === 'guide' ? 'nav.guides' : 'nav.builds' },
      { id: 'mine', label: 'content.tab.mine' },
      ...(this.store.owner() ? [{ id: 'queue', label: '', text: this.i18n.t('content.tab.queue') + (n ? ` (${n})` : '') }] : []),
    ];
  });

  constructor() {
    void this.feed.load();
    const sub = this.route.queryParamMap.subscribe((p) => {
      const tab = VIEWS.find((v) => v === p.get('tab'));
      if (tab) queueMicrotask(() => this.go(tab));
    });
    // Only the clock on the screen: nothing is asked.
    const tick = setInterval(() => this.now.set(Date.now()), TICK_MS);
    inject(DestroyRef).onDestroy(() => {
      sub.unsubscribe();
      clearInterval(tick);
      if (this.rest) clearTimeout(this.rest);
    });
  }

  ngOnInit(): void {
    // The tab was signed out of elsewhere since the last visit.
    if (this.view() === 'queue' && !this.store.owner()) this.store.setView(this.kind(), 'list');
  }

  protected go(id: string): void {
    this.store.leave();
    // Back on the tab, the draft being written opens again.
    const editing = id === 'mine' && this.view() === 'list' && this.store.draft()?.body.kind === this.kind();
    this.store.setView(this.kind(), editing ? 'edit' : (id as SubmissionsView));
    if (id === 'list') void this.store.catchUp();
  }

  protected async refresh(): Promise<void> {
    this.store.note.set(null);
    if (this.view() === 'list') await this.store.refreshList();
    else if (this.view() === 'queue') await this.store.loadQueue();
    else await this.store.load();
    this.now.set(Date.now());
    if (this.rest) clearTimeout(this.rest);
    this.resting.set(true);
    this.rest = setTimeout(() => this.resting.set(false), REST_MS);
  }
}
