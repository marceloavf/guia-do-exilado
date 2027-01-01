import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Router } from '@angular/router';
import { bridge } from '../background/bridge';
import { TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { DecisionTreeComponent } from './decision-tree.component';
import { GuideCodeComponent } from './guide-code.component';
import { GuideFlowComponent } from './guide-flow.component';
import { GuideIconsService } from './guide-icons.service';
import { boldNames, partsOf, type GuidePart } from './guide-layout';
import { type GuideBlock } from './guide-types';
import { GuideVideoComponent } from './guide-video.component';
import { GuidesState } from './guides.state';

@Component({
  selector: 'app-guide-blocks',
  host: { style: 'display: contents' },
  imports: [TPipe, IconComponent, DecisionTreeComponent, GuideFlowComponent, GuideCodeComponent, GuideVideoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './guide-blocks.component.html',
  styleUrl: './guide-blocks.component.scss',
})
export class GuideBlocksComponent {
  protected readonly icons = inject(GuideIconsService);
  private readonly router = inject(Router);
  protected readonly state = inject(GuidesState);
  // Either the blocks as written or parts already joined.
  readonly blocks = input<GuideBlock[]>([]);
  readonly parts = input<GuidePart[] | null>(null);
  readonly minSteps = input<number>();
  protected readonly shown = computed(() => this.parts() ?? partsOf(this.blocks(), this.minSteps()));

  // Picture of the item a table row is about.
  protected rowIcon(cell: string): string {
    return boldNames(cell).map((n) => this.icons.item(n)).find(Boolean) ?? '';
  }

  // With 2 columns the proportion follows the text size; with more, the first is narrow.
  protected cols(n: number, rows: string[][]): string {
    if (n > 2) return `minmax(3.5rem, 0.45fr) repeat(${n - 1}, minmax(0, 1fr))`;
    const avg = (i: number): number => (rows.reduce((sum, r) => sum + (r[i]?.replaceAll('**', '').length ?? 0), 0) || 1) / (rows.length || 1);
    return avg(0) > avg(1) * 2 ? '1.6fr 1fr' : avg(1) > avg(0) * 2 ? '1fr 2fr' : '1fr 1.4fr';
  }

  protected goTo(route: string): void {
    void this.router.navigateByUrl(route);
  }

  protected openLink(url: string): void {
    void bridge.files.openExternal(url);
  }
}
