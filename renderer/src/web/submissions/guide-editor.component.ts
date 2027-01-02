import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal, untracked } from '@angular/core';
import type { ContentBlock, ContentChapter, ContentLanguage, GuideContent, GuideText } from '../background/bridge';
import { withStep, pagesOf, withoutBlock } from '../guides/guide-layout';
import { GUIDE_CATEGORIES, GUIDE_LEVELS } from '../guides/guide-types';
import { GuidesState } from '../guides/guides.state';
import { TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { ModalComponent } from '../ui/modal.component';
import { BlockEditorComponent } from './block-editor.component';
import { BLOCK_ICON, followed, inLang, langsOf, movedBlock, movedChapter, otherLang, ownChapters, sameInBoth, textOf, withoutLang } from './content-blocks';
import { ContentCardComponent } from './content-card.component';
import { GuideViewComponent } from './guide-view.component';
import { COVER_WIDTH, IMAGE_TYPES, type ImageProblem, prepareImage, type PreparedImage } from './image-tools';
import { LangBarComponent } from './lang-bar.component';
import { chaptersOf, markdownOf } from './paste-text';
import { SendBoxComponent } from './send-box.component';
import { SubmissionsStore } from './submissions.store';

const MAX_CHAPTERS = 15;
type NewBlock = Exclude<ContentBlock['t'], 'rarity' | 'cur' | 'flow' | 'tree' | 'goto'>;
const NEW_BLOCK: Record<NewBlock, ContentBlock> = {
  p: { t: 'p', text: '' },
  h: { t: 'h', text: '' },
  callout: { t: 'callout', kind: 'good', text: '' },
  table: { t: 'table', head: ['', ''], rows: [['', '']] },
  code: { t: 'code', label: '', pattern: '' },
  image: { t: 'image', src: '' },
  links: { t: 'links', items: [{ label: '', url: '' }] },
  video: { t: 'video', url: '', title: '' },
};
const ARM_MS = 4000;
const isEmpty = (c: ContentChapter): boolean => !c.title.trim() && c.blocks.every((b) => b.t === 'p' && !b.text.trim());

@Component({
  selector: 'app-guide-editor',
  imports: [TPipe, IconComponent, ModalComponent, BlockEditorComponent, ContentCardComponent, GuideViewComponent, LangBarComponent, SendBoxComponent],
  // For the blocks that are only shown.
  providers: [GuidesState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './guide-editor.component.html',
  styleUrls: ['./forms.scss', './guide-editor.component.scss'],
})
export class GuideEditorComponent {
  protected readonly store = inject(SubmissionsStore);
  protected readonly steps = [1, 2, 3];
  protected readonly categories = GUIDE_CATEGORIES;
  protected readonly levels = GUIDE_LEVELS;
  protected readonly blockTypes = Object.keys(NEW_BLOCK) as NewBlock[];
  protected readonly maxChapters = MAX_CHAPTERS;
  protected readonly seeing = signal(false);
  protected readonly pasting = signal(false);
  protected readonly pasted = signal('');
  protected readonly coverBusy = signal(false);
  protected readonly coverFailed = signal<ImageProblem | ''>('');
  protected readonly imageTypes = IMAGE_TYPES.join(',');
  protected readonly icons = BLOCK_ICON;
  // Block with the problem the last step pointed to: "2:5".
  protected readonly badBlock = signal('');

  private readonly whole = computed<GuideContent | null>(() => {
    const b = this.store.draft()?.body;
    return b?.kind === 'guide' ? b : null;
  });
  // Language being written, in a guide that has two.
  protected readonly writing = linkedSignal<string | undefined, ContentLanguage>({
    source: () => this.store.draft()?.key,
    computation: (_, before) => {
      const g = untracked(this.whole);
      // Sending changes the key of the draft, not what is being written.
      return g?.other && before ? before.value : (g?.lang ?? 'pt-BR');
    },
  });
  protected readonly guide = computed<GuideContent | null>(() => {
    const g = this.whole();
    return g?.other ? inLang(g, this.writing()) : g;
  });
  protected readonly written = computed(() => {
    const g = this.whole();
    return g ? langsOf(g) : [];
  });
  // Nothing of its own in one of the languages yet: it can go without asking.
  protected readonly asks = computed(() => {
    const g = this.whole();
    return g && !sameInBoth(g) ? langsOf(g) : [];
  });
  // The chapter itself: another one, or the same in the other language, asks again.
  protected readonly dropArmed = signal<ContentChapter | null>(null);
  private dropTimer: ReturnType<typeof setTimeout> | null = null;
  protected readonly at = computed(() => Math.min(this.store.chapter(), (this.guide()?.chapters.length ?? 1) - 1));
  protected readonly chapter = computed(() => this.guide()?.chapters[this.at()] ?? null);
  // Strategy the open chapter is part of; '' = none.
  protected readonly plan = computed(() => pagesOf(this.guide()?.chapters ?? []).find((p) => p.items.some((i) => i.at === this.at()))?.title ?? '');
  protected readonly preview = computed(() => (this.pasted().trim() ? chaptersOf(this.pasted()) : null));

  // A block is replaced at every key typed; its key goes along, so its editor (and an image being prepared) stays with it when it moves.
  private readonly keys = new WeakMap<ContentBlock, number>();
  private lastKey = 0;
  protected keyOf(b: ContentBlock): number {
    const key = this.keys.get(b) ?? ++this.lastKey;
    this.keys.set(b, key);
    return key;
  }

  protected set(change: Partial<GuideContent>, lang = this.writing()): void {
    const g = this.whole();
    if (!g?.other) return this.store.patch<GuideContent>(change);
    if (lang === g.lang) return this.store.patch<GuideContent>({ ...change, other: followed(g.other, g, change) });
    const { title, desc, about, chapters, ...shared } = change;
    const text = Object.fromEntries(Object.entries({ title, desc, about, chapters }).filter(([, v]) => v !== undefined)) as Partial<GuideText>;
    this.store.patch<GuideContent>({ ...shared, other: { ...g.other, ...text } });
  }

  protected pickLang(lang: ContentLanguage): void {
    this.badBlock.set('');
    this.writing.set(lang);
  }

  // It starts with the same parts, images and links, to be written over.
  protected addLang(): void {
    const g = this.whole();
    if (g) this.store.patch<GuideContent>({ other: textOf(g) });
  }

  protected dropLang(lang: ContentLanguage): void {
    const g = this.whole();
    if (!g?.other) return;
    this.badBlock.set('');
    this.writing.set(otherLang(lang));
    this.store.patch<GuideContent>(withoutLang(g, lang));
  }

  protected setChapter(change: Partial<ContentChapter>): void {
    this.set({ chapters: (this.guide()?.chapters ?? []).map((c, i) => (i === this.at() ? { ...c, ...change } : c)) });
  }

  private setBlocks(change: (b: ContentBlock[]) => ContentBlock[]): void {
    this.badBlock.set('');
    this.setChapter({ blocks: change(this.chapter()?.blocks ?? []) });
  }

  protected setBlock(i: number, b: ContentBlock): void {
    const old = this.chapter()?.blocks[i];
    if (old) this.keys.set(b, this.keyOf(old));
    this.setBlocks((l) => l.map((x, j) => (j === i ? b : x)));
  }

  // Looked for in the whole guide: the chapter and the language on the screen may be others by now.
  protected readonly placeImage = (b: ContentBlock, i: PreparedImage): void => {
    const g = this.whole();
    const lang = g && langsOf(g).find((l) => inLang(g, l).chapters.some((c) => c.blocks.includes(b)));
    if (!g || !lang) return;
    const ready = { ...b, src: i.hash } as ContentBlock;
    this.keys.set(ready, this.keyOf(b));
    this.store.addImage(i);
    this.set({ chapters: inLang(g, lang).chapters.map((c) => (c.blocks.includes(b) ? { ...c, blocks: c.blocks.map((x) => (x === b ? ready : x)) } : c)) }, lang);
  };

  protected addBlock(t: NewBlock): void {
    this.setBlocks((l) => [...l, structuredClone(NEW_BLOCK[t])]);
  }

  // A paragraph that starts with its number: the guide shows them as a list of steps.
  protected addStep(): void {
    this.setBlocks((l) => withStep<ContentBlock>(l));
  }

  // Blocks written again with another number keep their editor.
  private keep(was: ContentBlock[], now: ContentBlock[]): ContentBlock[] {
    now.forEach((b, i) => !this.keys.has(b) && this.keys.set(b, this.keyOf(was[i])));
    return now;
  }

  protected upBlock(i: number): void {
    const g = this.whole();
    const was = this.chapter()?.blocks;
    if (!g || !was) return;
    this.badBlock.set('');
    this.store.patch<GuideContent>(movedBlock(g, this.writing(), this.at(), i));
    this.keep([...was.slice(0, i - 1), was[i], was[i - 1], ...was.slice(i + 1)], this.chapter()?.blocks ?? []);
  }

  protected dropBlock(i: number): void {
    this.setBlocks((l) => this.keep(l.filter((_, j) => j !== i), withoutBlock(l, i)));
  }

  protected addChapter(): void {
    const list = this.guide()?.chapters ?? [];
    this.set({ chapters: [...list, { title: '', intro: '', blocks: [structuredClone(NEW_BLOCK.p)] }] });
    this.goChapter(list.length);
  }

  protected goChapter(i: number): void {
    this.dropArmed.set(null);
    this.store.chapter.set(i);
  }

  // With something written, the first click asks "Sure?".
  protected dropChapter(): void {
    const at = this.at();
    const c = this.chapter();
    if (this.dropTimer) clearTimeout(this.dropTimer);
    if (c && !isEmpty(c) && this.dropArmed() !== c) {
      this.dropArmed.set(c);
      this.dropTimer = setTimeout(() => this.dropArmed.set(null), ARM_MS);
      return;
    }
    this.dropArmed.set(null);
    this.badBlock.set('');
    this.set({ chapters: (this.guide()?.chapters ?? []).filter((_, i) => i !== at) });
    this.store.chapter.set(Math.max(0, at - 1));
  }

  // by: -1 = before, 1 = after.
  protected moveChapter(by: -1 | 1): void {
    const at = this.at();
    const g = this.whole();
    if (!g || !this.guide()?.chapters[at + by]) return;
    this.badBlock.set('');
    this.store.patch<GuideContent>(movedChapter(g, this.writing(), at, at + by));
    this.goChapter(at + by);
  }

  protected async pickCover(file: File | undefined): Promise<void> {
    if (!file) return;
    const key = this.store.draft()?.key;
    this.coverBusy.set(true);
    this.coverFailed.set('');
    const ready = await prepareImage(file, COVER_WIDTH).catch(() => 'failed' as const);
    this.coverBusy.set(false);
    if (this.store.draft()?.key !== key) return;
    if (typeof ready === 'string') return this.coverFailed.set(ready);
    this.store.addImage(ready);
    this.set({ cover: ready.hash });
  }

  protected onCoverDrop(ev: DragEvent): void {
    ev.preventDefault();
    void this.pickCover(ev.dataTransfer?.files[0]);
  }

  // Keeps titles, bold and tables of what was copied from Google Docs or Word.
  protected onPasteText(ev: ClipboardEvent): void {
    const html = ev.clipboardData?.getData('text/html');
    if (!html) return;
    const area = ev.target as HTMLTextAreaElement;
    ev.preventDefault();
    area.setRangeText(markdownOf(html), area.selectionStart, area.selectionEnd, 'end');
    this.pasted.set(area.value);
  }

  protected usePasted(): void {
    const p = this.preview();
    const g = this.guide();
    if (!p || !g) return;
    const main = this.whole();
    const second = main?.other && g.lang !== main.lang ? main.other : null;
    const kept = (second && main ? ownChapters(second, main) : g.chapters).filter((c) => !isEmpty(c));
    const title = second && second.title === main?.title && p.title ? '' : g.title;
    // The guide already has a name: the pasted one stays in the text.
    if (title && p.title && title !== p.title) p.chapters[0]?.blocks.unshift({ t: 'h', text: p.title });
    this.set({ title: title || p.title, chapters: [...kept, ...p.chapters] });
    this.store.chapter.set(kept.length);
    this.pasting.set(false);
    this.pasted.set('');
  }

  protected goFix(where: string): void {
    const g = this.whole();
    if (g?.other) this.writing.set(where.startsWith('other:') ? otherLang(g.lang) : g.lang);
    const [field, chapter, block] = where.replace(/^other:/, '').split(':');
    if (field !== 'chapter' && field !== 'block' && field !== 'chapters') return this.store.step.set(field === 'size' || field === 'images' ? 2 : 1);
    this.store.step.set(2);
    if (chapter) this.store.chapter.set(Number(chapter) - 1);
    this.badBlock.set(block ? `${chapter}:${block}` : '');
    setTimeout(() => document.querySelector('app-guide-editor .blk.bad')?.scrollIntoView({ block: 'center' }));
  }
}
