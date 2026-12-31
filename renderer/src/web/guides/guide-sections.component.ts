import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { GuideBlocksComponent } from './guide-blocks.component';
import { GuideIconsService } from './guide-icons.service';
import { boldNames, sectionsOf, type GuideSection } from './guide-layout';
import type { GuideBlock } from './guide-types';
import { GuidesState } from './guides.state';

const WAYSTONE = 'Waystone (Tier 15)';

// Text of a chapter: the opening, then one panel per subtitle.
@Component({
  selector: 'app-guide-sections',
  imports: [GuideBlocksComponent],
  host: { '[style.--search-in-text]': "onlySearches() ? 'grid' : null" },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (s of sections(); track $index) {
      @if (s.title) {
        <section [class.searches]="s.onlySearches">
          <h3>
            @if (s.icon) {
              <img [src]="s.icon" alt="" />
            }
            {{ state.loc(s.title) }}
          </h3>
          <app-guide-blocks [parts]="s.parts" />
        </section>
      } @else {
        <div class="open" [class.searches]="s.onlySearches"><app-guide-blocks [parts]="s.parts" /></div>
      }
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    section,
    .open {
      display: flex;
      flex-direction: column;
      gap: 13px;
    }
    section {
      padding: 14px 18px 18px;
      border: 1px solid var(--glass-line);
      border-radius: 14px;
      background: var(--glass);
    }
    // Everything in it is in the side panel.
    .searches {
      display: var(--search-in-text, flex);
    }
    h3 {
      display: flex;
      align-items: center;
      gap: 10px;
      margin: 0;
      color: var(--copper-2);
      font: 600 var(--fs-lg) / 1.2 var(--font-title);
    }
    img {
      width: 30px;
      height: 30px;
      object-fit: contain;
    }
  `,
})
export class GuideSectionsComponent {
  protected readonly state = inject(GuidesState);
  private readonly icons = inject(GuideIconsService);
  readonly blocks = input.required<GuideBlock[]>();

  protected readonly sections = computed(() =>
    sectionsOf(this.blocks()).map((s) => ({ ...s, icon: this.iconOf(s), onlySearches: s.parts.length > 0 && s.parts.every((p) => p.t === 'search') })),
  );

  // A chapter made only of searches would be blank beside the panel.
  protected readonly onlySearches = computed(() => this.sections().every((s) => s.onlySearches));

  private iconOf(s: GuideSection): string {
    if (/^waystones?$/i.test(s.title)) return this.icons.item(WAYSTONE);
    if (!/^tablets?$/i.test(s.title)) return this.icons.item(s.title);
    const names = s.parts.flatMap((p) => (p.t === 'table' ? p.rows.flatMap((r) => boldNames(r[0])) : []));
    return this.icons.item(names.find((n) => /tablet/i.test(n)) ?? '');
  }
}
