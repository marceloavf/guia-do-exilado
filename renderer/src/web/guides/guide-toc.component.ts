import { ChangeDetectionStrategy, Component, ElementRef, afterRenderEffect, inject } from '@angular/core';
import { TPipe } from '../i18n/i18n';
import { GuidesState } from './guides.state';

@Component({
  selector: 'app-guide-toc',
  host: { style: 'display: contents' },
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './guide-toc.component.html',
  styleUrl: './guide-toc.component.scss',
})
export class GuideTocComponent {
  protected readonly state = inject(GuidesState);
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  constructor() {
    // Only the index scrolls: scrollIntoView would move the page as well.
    afterRenderEffect(() => {
      this.state.chapter();
      const nav = this.el.querySelector('nav');
      const on = nav?.querySelector('.on');
      if (!nav || !on) return;
      const [box, item] = [nav.getBoundingClientRect(), on.getBoundingClientRect()];
      nav.scrollTop += Math.min(0, item.top - box.top) + Math.max(0, item.bottom - box.bottom);
    });
  }
}
