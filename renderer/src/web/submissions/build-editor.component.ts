import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal, untracked } from '@angular/core';
import { bridge, type BuildContent, type BuildDetails, type ContentLanguage } from '../background/bridge';
import { DataService } from '../background/data.service';
import { I18n, TPipe } from '../i18n/i18n';
import { classArt } from '../ui/class-art';
import { IconComponent } from '../ui/icon.component';
import { SelectComponent, type SelectOption } from '../ui/select.component';
import { langsOf, otherLang } from './content-blocks';
import { ContentCardComponent } from './content-card.component';
import { LangBarComponent } from './lang-bar.component';
import { SendBoxComponent } from './send-box.component';
import { SubmissionsStore } from './submissions.store';

const DETAILS = ['league', 'playstyle', 'damage', 'difficulty'] as const;
const VIDEO_RE = /^https:\/\/(?:(?:www\.|m\.)?youtube\.com|youtu\.be|(?:www\.|clips\.)?twitch\.tv)\//i;

function fieldsOf(all: BuildContent['links']) {
  const page = all.find((l) => !VIDEO_RE.test(l.url));
  const video = all.find((l) => VIDEO_RE.test(l.url));
  return { page, video, rest: all.filter((l) => l !== page && l !== video) };
}

@Component({
  selector: 'app-build-editor',
  imports: [TPipe, IconComponent, SelectComponent, ContentCardComponent, LangBarComponent, SendBoxComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './build-editor.component.html',
  styleUrl: './forms.scss',
})
export class BuildEditorComponent {
  protected readonly store = inject(SubmissionsStore);
  private readonly game = inject(DataService);
  private readonly i18n = inject(I18n);
  protected readonly details = DETAILS;
  protected readonly purposes = ['league-start', 'endgame'] as const;
  protected readonly classes = this.game.heroes;
  protected readonly reading = signal(false);
  protected readonly readError = signal('');

  protected readonly build = computed<BuildContent | null>(() => {
    const b = this.store.draft()?.body;
    return b?.kind === 'build' ? b : null;
  });
  private readonly draftKey = computed(() => this.store.draft()?.key);
  // The links as the draft was opened: the first page and the first video have a field; the others stay as they are.
  private readonly links = linkedSignal({
    source: this.draftKey,
    computation: () => fieldsOf(untracked(this.build)?.links ?? []),
  });
  protected readonly page = linkedSignal(() => this.links().page?.url ?? '');
  protected readonly video = linkedSignal(() => this.links().video?.url ?? '');

  protected readonly classOptions = computed<SelectOption[]>(() => this.classes().map((c) => ({ value: c.en, label: this.game.gameName(c.en, 'classes'), image: classArt(c.en, '')?.src })));
  protected readonly ascOptions = computed<SelectOption[]>(() => [
    { value: '', label: this.i18n.t('content.asc.none') },
    ...(this.classes().find((c) => c.en === this.build()?.class)?.ascendancies ?? []).map((a) => ({ value: a.en, label: this.game.gameName(a.en, 'classes'), image: classArt('', a.en)?.src })),
  ]);

  protected set(change: Partial<BuildContent>): void {
    this.store.patch<BuildContent>(change);
  }

  protected setLinks(): void {
    const { page, video, rest } = this.links();
    this.set({ links: [{ ...page, url: this.page().trim() }, ...rest, { ...video, url: this.video().trim() }].filter((l) => l.url) });
  }

  protected setOther(summary: string): void {
    const other = this.build()?.other;
    if (other) this.set({ other: { ...other, summary } });
  }

  protected readonly second = computed(() => otherLang(this.build()?.lang ?? 'pt-BR'));

  protected readonly written = computed(() => {
    const b = this.build();
    return b ? langsOf(b) : [];
  });
  protected readonly asks = computed(() => {
    const b = this.build();
    if (!b?.other || !b.other.summary.trim() || b.other.summary === b.summary) return [];
    return b.summary.trim() ? langsOf(b) : [otherLang(b.lang)];
  });

  // The other one stays as the only text. With nothing in it yet, the text there is changes language.
  protected dropLang(lang: ContentLanguage): void {
    const b = this.build();
    if (!b?.other) return;
    if (lang !== b.lang) return this.set({ other: undefined });
    this.set({ lang: otherLang(lang), summary: b.other.summary.trim() ? b.other.summary : b.summary, other: undefined });
  }

  protected setDetail(key: keyof BuildDetails, value: string): void {
    const own = this.build()?.own;
    if (own) this.set({ own: { ...own, [key]: value || undefined } });
  }

  protected togglePurpose(p: string): void {
    const list = this.build()?.purposes ?? [];
    this.set({ purposes: list.includes(p) ? list.filter((x) => x !== p) : [...list, p] });
  }

  protected async fill(): Promise<void> {
    const key = this.store.draft()?.key;
    this.reading.set(true);
    this.readError.set('');
    const r = await bridge.content.readLink(this.page().trim()).catch(() => null);
    this.reading.set(false);
    // Another draft was opened meanwhile.
    if (this.store.draft()?.key !== key) return;
    if (!r?.ok) return this.readError.set(r?.error ?? this.i18n.t('content.offline'));
    const d = r.data;
    this.page.set(d.url);
    // From the draft and not from the fields: this may be a screen that was closed meanwhile.
    const { page, video, rest } = fieldsOf(this.build()?.links ?? []);
    const known = this.classes().find((c) => c.en === d.className);
    this.set({
      links: [{ ...page, url: d.url }, ...rest, ...(video ? [video] : [])],
      name: this.build()?.name || d.name.slice(0, 60),
      ...(known ? { class: known.en, ascendancy: known.ascendancies.some((a) => a.en === d.ascendancy) ? d.ascendancy : '' } : {}),
    });
  }
}
