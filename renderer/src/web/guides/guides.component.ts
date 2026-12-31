import { ChangeDetectionStrategy, Component, Injector, afterNextRender, computed, effect, inject, untracked } from '@angular/core';
import { TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { GuideCardComponent } from './guide-card.component';
import { GuideChapterComponent } from './guide-chapter.component';
import { GuideFiltersComponent } from './guide-filters.component';
import { GuideIconsService } from './guide-icons.service';
import { GuideSearchesComponent } from './guide-searches.component';
import { GuideTocComponent } from './guide-toc.component';
import { type Guide, type GuideBlock } from './guide-types';
import { GuidesState, KEY, KEY2 } from './guides.state';
import { DataService } from '../background/data.service';
import { plainText } from '../background/plain-text';
import { ContentShellComponent } from '../submissions/content-shell.component';

// Line breaks keep the parts apart: a name never runs into the next text.
function blockText(b: GuideBlock): string {
  switch (b.t) {
    case 'p':
    case 'h':
    case 'callout':
      return b.text;
    case 'rarity':
    case 'cur':
      return b.items.map((i) => i.name + '\n' + i.desc).join('\n');
    case 'flow':
      return b.note + '\n' + b.curName;
    case 'table':
      return [...b.head, ...b.rows.flat()].join('\n');
    case 'goto':
      return b.label;
    case 'code':
      return b.label + '\n' + b.pattern + '\n' + (b.note ?? '');
    case 'image':
      return (b.alt ?? '') + '\n' + (b.caption ?? '');
    case 'video':
      return b.title + '\n' + (b.meta ?? '') + '\n' + (b.label ?? '');
    default:
      return '';
  }
}

@Component({
  selector: 'app-guides',
  imports: [TPipe, IconComponent, ContentShellComponent, GuideFiltersComponent, GuideCardComponent, GuideTocComponent, GuideChapterComponent, GuideSearchesComponent],
  providers: [GuidesState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './guides.component.html',
  styleUrls: ['../ui/library.scss', './guides.component.scss'],
})
export class GuidesComponent {
  protected icons = inject(GuideIconsService);
  protected readonly state = inject(GuidesState);
  private readonly game = inject(DataService);
  private readonly injector = inject(Injector);

  // The guide opened last that was not finished.
  protected readonly reading = computed(() => {
    for (const id of this.state.saved().recent) {
      const g = this.state.all().find((x) => x.id === id);
      const at = g ? this.state.stoppedAt(g) : -1;
      if (g && at >= 0) return { g, at };
    }
    return null;
  });

  private readonly index = computed(
    () =>
      new Map<string, string>(
        this.state.all().map((g) => [
          g.id,
          plainText(this.game.searchable([g.title, g.desc, this.state.creator(g.creator)?.name ?? '', ...(g.about ?? []).map(blockText), ...g.chapters.flatMap((c) => [c.title, c.intro ?? '', ...c.blocks.map(blockText)])].join('\n'))),
        ]),
      ),
  );

  protected readonly filtered = computed<Guide[]>(() => {
    const words = plainText(this.state.query().trim()).split(/\s+/).filter(Boolean);
    const cat = this.state.cat();
    const lvl = this.state.level();
    const who = this.state.creatorId();
    const view = this.state.view();
    const s = this.state.saved();
    const idx = words.length ? this.index() : null;
    const list = this.state.all().filter((g) => {
      if (cat !== 'all' && g.category !== cat) return false;
      if (lvl && g.level !== lvl) return false;
      if (who && g.creator !== who) return false;
      if (view === 'fav' && !s.fav.includes(g.id)) return false;
      if (view === 'later' && !s.later.includes(g.id)) return false;
      if (view === 'recent' && !s.recent.includes(g.id)) return false;
      const text = idx?.get(g.id) ?? '';
      return words.every((w) => text.includes(w));
    });
    return view === 'recent' ? [...list].sort((a, b) => s.recent.indexOf(a.id) - s.recent.indexOf(b.id)) : list;
  });

  protected readonly emptyKey = computed(() => {
    if (this.state.query().trim() || this.state.level() || this.state.creatorId()) return 'guides.empty';
    const view = this.state.view();
    if (view !== 'all' && this.state.cat() !== 'all') return 'guides.empty';
    if (view === 'fav') return 'guides.emptyFav';
    if (view === 'later') return 'guides.emptyLater';
    if (view === 'recent') return 'guides.emptyRecent';
    return 'guides.emptyCat';
  });

  constructor() {
    this.icons.load();
    effect(() => {
      const g = this.state.openId();
      // Step 00 is not saved, so visiting it does not lose the chapter you stopped at.
      if (g && this.state.chapter() >= 0) {
        const at = this.state.chapter();
        this.state.progress.update((p) => ({ ...p, [g]: at }));
        try {
          localStorage.setItem(KEY, JSON.stringify(untracked(this.state.progress)));
        } catch {
          /* no space left */
        }
      }
    });
    effect(() => {
      const v = this.state.saved();
      try {
        localStorage.setItem(KEY2, JSON.stringify(v));
      } catch {
        /* no space left */
      }
    });
  }

  // Back to the card it was opened from: the focus also brings it into view.
  protected back(): void {
    const id = this.state.openId();
    this.state.openId.set(null);
    afterNextRender(() => document.querySelector<HTMLElement>(`[data-guide="${CSS.escape(id ?? '')}"]`)?.focus(), { injector: this.injector });
  }
}
