import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { bridge, type Content, type ContentLanguage, type QueuedSubmission } from '../background/bridge';
import { I18n, TPipe } from '../i18n/i18n';
import { plainText } from '../background/plain-text';
import { IconComponent } from '../ui/icon.component';
import { SelectComponent, type SelectOption } from '../ui/select.component';
import { DataService } from '../background/data.service';
import { baseFor, inLang, langsOf } from './content-blocks';
import { ContentCardComponent } from './content-card.component';
import { changesOf } from './content-diff';
import { GuideViewComponent } from './guide-view.component';
import { SubmissionsStore, urlsOf } from './submissions.store';

const ARM_MS = 4000;

@Component({
  selector: 'app-review-queue',
  imports: [TPipe, IconComponent, SelectComponent, ContentCardComponent, GuideViewComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './review-queue.component.html',
  styleUrls: ['../ui/library.scss', './forms.scss'],
  host: { '(window:focus)': 'onFocus()' },
  styles: `
    .all {
      height: 100%;
      box-sizing: border-box;
      padding: 14px var(--page-x);
    }
    .kind {
      display: grid;
      place-items: center;
      width: 34px;
      height: 34px;
      border: 1px solid var(--line);
      border-radius: 9px;
      background: rgba(0, 0, 0, 0.2);
      color: var(--copper-2);
    }
    .ln.open {
      flex-wrap: wrap;
    }
    .open-ln {
      flex: 1 0 100%;
      display: grid;
      grid-template-columns: minmax(0, 1fr) 19rem;
      gap: 16px;
      padding-top: 6px;
    }
    .sheet {
      height: calc(100vh - 19rem);
      min-height: 20rem;
      box-sizing: border-box;
      padding: 22px 28px;
      border: 1px solid var(--glass-line);
      border-radius: 14px;
      background: rgba(0, 0, 0, 0.2);
      overflow: auto;
      app-content-card {
        max-width: 19rem;
      }
    }
    .lk {
      display: block;
      padding: 0;
      border: 0;
      background: none;
      color: var(--text-2);
      font: inherit;
      font-size: var(--fs-xs);
      text-align: left;
      overflow-wrap: anywhere;
      cursor: pointer;
      &:hover {
        color: var(--copper-2);
      }
    }
    .langs {
      margin-bottom: 10px;
    }
    .sheet > .hint {
      margin-bottom: 10px;
    }
    .sheet > .changes {
      margin: 0 0 12px;
      padding: 9px 14px;
      border-left: 3px solid var(--edge);
      border-radius: 6px;
      background: rgba(124, 199, 255, 0.05);
      color: var(--edge);
      font-size: var(--fs-sm);
    }
    dl {
      margin: 16px 0 0;
      dt {
        color: var(--muted);
        font-size: var(--fs-xs);
      }
      dd {
        margin: 2px 0 12px;
        color: var(--text-2);
        overflow-wrap: anywhere;
      }
    }
    .cap {
      margin: 10px 0 0;
      font: 600 var(--fs-md) / 1.2 var(--font-title);
      color: var(--copper-2);
    }
  `,
})
export class ReviewQueueComponent {
  protected readonly store = inject(SubmissionsStore);
  private readonly i18n = inject(I18n);
  protected readonly game = inject(DataService);
  protected readonly returning = signal(false);
  protected readonly note = signal('');
  protected readonly armed = signal(0);
  private timer: ReturnType<typeof setTimeout> | null = null;

  // Guides and builds wait in the same line: nothing is missed for being in the other tab.
  protected readonly items = computed(() => (this.state() === 'live' ? [] : (this.store.queue() ?? []).filter((q) => this.fits(q.kind, q.title, q.by.name) && (!this.state() || (this.state() === 'update') === q.live))));
  protected readonly live = computed(() => (this.state() && this.state() !== 'live' ? [] : this.store.liveList().filter((l) => this.fits(l.kind, l.title, l.by))));
  protected readonly query = signal('');
  protected readonly type = signal('');
  protected readonly state = signal('');
  protected readonly creator = signal('');
  protected readonly filtered = computed(() => !!(this.query().trim() || this.type() || this.state() || this.creator()));
  protected readonly types = computed(() => this.optionsOf({ guide: 'nav.guides', build: 'nav.builds' }));
  protected readonly states = computed(() => this.optionsOf({ new: 'content.q.new', update: 'content.q.update', live: 'content.live' }));
  protected readonly creators = computed<SelectOption[]>(() => [
    { value: '', label: this.i18n.t('guides.cat.all') },
    ...[...new Set([...(this.store.queue() ?? []).map((q) => q.by.name), ...this.store.liveList().map((l) => l.by)])].sort((a, b) => a.localeCompare(b)).map((name) => ({ value: name, label: name })),
  ]);
  protected readonly images = computed(() => urlsOf(this.store.opened()?.images ?? []));
  protected readonly details = ['league', 'playstyle', 'damage', 'difficulty'] as const;
  protected readonly langs = ['pt-BR', 'en'] as const;
  protected readonly langsOf = langsOf;
  protected readonly reading = signal<ContentLanguage>(this.i18n.lang());
  protected readonly guide = computed(() => {
    const b = this.store.opened()?.body;
    return b?.kind === 'guide' ? inLang(b, this.reading()) : null;
  });
  protected readonly baseGuide = computed(() => {
    const live = this.store.opened()?.live;
    const g = this.guide();
    return g && live?.kind === 'guide' ? baseFor(g, live) : null;
  });
  protected readonly changes = computed(() => {
    const o = this.store.opened();
    return o ? changesOf(o.body, o.live).map((f) => this.i18n.t(`content.ch.${f}`)).join(', ') : '';
  });
  // Every address in it, in full and with the text of its button, which can say anything.
  protected readonly links = computed(() => {
    const b = this.store.opened()?.body;
    return b ? linksOf(b) : [];
  });

  constructor() {
    void this.store.loadQueue();
  }

  private optionsOf(keys: Record<string, string>): SelectOption[] {
    return [{ value: '', label: this.i18n.t('guides.cat.all') }, ...Object.entries(keys).map(([value, key]) => ({ value, label: this.i18n.t(key) }))];
  }

  private fits(kind: string, title: string, by: string): boolean {
    return (!this.type() || kind === this.type()) && (!this.creator() || by === this.creator()) && plainText(`${title} ${by}`).includes(plainText(this.query().trim()));
  }

  protected clear(): void {
    for (const f of [this.query, this.type, this.state, this.creator]) f.set('');
  }

  protected asked(q: QueuedSubmission): boolean {
    return q.askedUntil > Date.now();
  }

  // Back from Discord: what was confirmed there leaves the line.
  protected onFocus(): void {
    if (this.store.queue()?.some((q) => q.askedUntil) && !this.store.loadingQueue()) void this.store.loadQueue();
  }

  protected what(q: QueuedSubmission): string {
    return this.i18n.t(`content.q.${q.kind}${q.live ? '.update' : ''}`);
  }

  protected date(at: number): string {
    return new Date(at).toLocaleString(this.i18n.locale(), { dateStyle: 'short', timeStyle: 'short' });
  }

  protected year(at: number): number {
    return new Date(at).getFullYear();
  }

  protected open(id: number): void {
    this.returning.set(false);
    this.note.set('');
    this.reading.set(this.i18n.lang());
    void this.store.review(id);
  }

  protected openLink(url: string): void {
    void bridge.files.openExternal(url);
  }

  protected async giveBack(): Promise<void> {
    if (await this.store.giveBack(this.note())) this.returning.set(false);
  }

  protected takeDown(l: { id: number }): void {
    if (this.timer) clearTimeout(this.timer);
    if (this.armed() !== l.id) {
      this.armed.set(l.id);
      this.timer = setTimeout(() => this.armed.set(0), ARM_MS);
      return;
    }
    this.armed.set(0);
    void this.store.takeDown(l);
  }
}

function linksOf(b: Content): { label: string; url: string }[] {
  if (b.kind === 'build') return b.links.map((l) => ({ label: [l.label, l.labelOther].filter(Boolean).join(' · '), url: l.url }));
  return [b, ...(b.other ? [b.other] : [])].flatMap((g) => [...g.about, ...g.chapters.flatMap((c) => c.blocks)]).flatMap((x) => (x.t === 'links' ? x.items : x.t === 'video' ? [{ label: x.title, url: x.url }] : []));
}
