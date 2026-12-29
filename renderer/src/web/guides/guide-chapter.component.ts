import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TPipe } from '../i18n/i18n';
import { GuideBlocksComponent } from './guide-blocks.component';
import { type GuideChapter } from './guide-types';
import { GuidesState } from './guides.state';

@Component({
  selector: 'app-guide-chapter',
  host: { style: 'display: contents' },
  imports: [TPipe, GuideBlocksComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './guide-chapter.component.html',
  styleUrl: './guide-chapter.component.scss',
})
export class GuideChapterComponent {
  protected readonly state = inject(GuidesState);

  protected readonly current = computed<GuideChapter | null>(() => {
    const g = this.state.guide();
    if (!g) return null;
    return this.state.isAbout() ? { id: 'about', title: '', intro: g.desc, blocks: g.about ?? [] } : (g.chapters[this.state.chapter()] ?? null);
  });

  protected next(): void {
    const g = this.state.guide();
    if (g && this.state.chapter() < g.chapters.length - 1) this.state.go(this.state.chapter() + 1);
  }

  protected prev(): void {
    if (!this.state.isAbout()) this.state.go(this.state.chapter() - 1);
  }
}
