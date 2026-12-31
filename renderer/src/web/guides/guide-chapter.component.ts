import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, untracked } from '@angular/core';
import { I18n, TPipe } from '../i18n/i18n';
import { GuideAboutComponent } from './guide-about.component';
import type { GuidePage } from './guide-layout';
import { GuideMarksComponent } from './guide-marks.component';
import { GuideSectionsComponent } from './guide-sections.component';
import { GuidesState } from './guides.state';

// Height of the bar fixed at the top, with some air.
const TOP_BAR = 66;
// A chapter is being read once its title passes this part of the screen.
const READING_LINE = 0.35;
const GLIDE_MS = 700;
// What a reader does to leave the chapter the index brought up.
const LEAVES = ['wheel', 'pointerdown', 'keydown', 'touchstart'] as const;

@Component({
  selector: 'app-guide-chapter',
  imports: [TPipe, GuideAboutComponent, GuideMarksComponent, GuideSectionsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './guide-chapter.component.html',
  styleUrl: './guide-chapter.component.scss',
})
export class GuideChapterComponent {
  protected readonly state = inject(GuidesState);
  private readonly i18n = inject(I18n);
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  private scroller: HTMLElement | null = null;
  private drawn: GuidePage | null = null;
  private stillUntil = 0;
  // Chapter kept in place while the images above it are still arriving; null = the reader already moved.
  private pinned: number | null = null;

  protected readonly page = computed<GuidePage | null>(() => this.state.pages()[this.state.pageAt()] ?? null);
  protected readonly before = computed(() => {
    const at = this.state.pageAt();
    if (at < 0) return null;
    return at ? this.link(this.state.pages()[at - 1]) : { at: -1, title: this.i18n.t('guides.about') };
  });
  protected readonly after = computed(() => this.link(this.state.pages()[this.state.pageAt() + 1]));

  constructor() {
    afterNextRender(() => {
      this.scroller = this.el.closest('.content');
      this.scroller?.addEventListener('scroll', this.onScroll, { passive: true });
      for (const e of LEAVES) this.scroller?.addEventListener(e, this.unpin, { passive: true });
      this.grown.observe(this.el);
    });
    inject(DestroyRef).onDestroy(() => {
      this.scroller?.removeEventListener('scroll', this.onScroll);
      for (const e of LEAVES) this.scroller?.removeEventListener(e, this.unpin);
      this.grown.disconnect();
    });
    // Waits for the text: before it comes there is nothing to scroll to.
    effect(() => {
      this.state.jump();
      if (this.state.bodyState()) return;
      untracked(() => afterNextRender(() => this.scrollTo(this.state.chapter()), { injector: this.injector }));
    });
  }

  private link(p: GuidePage | undefined): { at: number; title: string } | null {
    return p ? { at: p.items[0].at, title: this.state.loc(p.title || p.items[0].title) } : null;
  }

  private chapters(): HTMLElement[] {
    return [...this.el.querySelectorAll<HTMLElement>('[data-chapter]')];
  }

  private readonly unpin = (): void => {
    this.pinned = null;
  };

  private readonly grown = new ResizeObserver(() => {
    if (this.pinned === null || !this.scroller) return;
    this.stillUntil = Date.now() + GLIDE_MS;
    this.scroller.scrollTo({ top: this.topOf(this.pinned, this.scroller), behavior: 'instant' });
  });

  private topOf(at: number, box: HTMLElement): number {
    const all = this.chapters();
    const target = all.find((c) => Number(c.dataset['chapter']) === at);
    return !target || target === all[0] ? 0 : target.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - TOP_BAR;
  }

  private scrollTo(at: number): void {
    const box = this.scroller;
    if (!box) return;
    const samePage = this.drawn === this.page();
    this.drawn = this.page();
    const all = this.chapters();
    const calm = !samePage || matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.stillUntil = Date.now() + GLIDE_MS;
    this.pinned = at;
    box.scrollTo({ top: this.topOf(at, box), behavior: calm ? 'instant' : 'smooth' });
    // Whole page in sight: there is nothing left to scroll to.
    const end = Number(all.at(-1)?.dataset['chapter'] ?? -1);
    if (box.scrollHeight <= box.clientHeight) this.state.finish(end);
  }

  // The index follows the reading, except while it is the index that moves the page.
  private readonly onScroll = (): void => {
    const box = this.scroller;
    const all = this.chapters();
    if (!box || all.length < 2 || Date.now() < this.stillUntil) return;
    const line = box.getBoundingClientRect().top + box.clientHeight * READING_LINE;
    const atEnd = box.scrollTop + box.clientHeight >= box.scrollHeight - 4;
    const passed = all.filter((c) => c.getBoundingClientRect().top < line);
    const now = Number((atEnd ? all.at(-1) : (passed.at(-1) ?? all[0]))?.dataset['chapter']);
    if (now !== this.state.chapter()) this.state.reach(now);
  };
}
