import { ChangeDetectionStrategy, Component, Input, inject, input } from '@angular/core';
import { Router } from '@angular/router';
import { bridge } from '../background/bridge';
import { DataService } from '../background/data.service';
import { TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { type GuideBlock } from './guide-types';
import { GuidesState } from './guides.state';

@Component({
  selector: 'app-guide-code',
  imports: [TPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './guide-code.component.html',
  styleUrl: './guide-code.component.scss',
})
export class GuideCodeComponent {
  private readonly router = inject(Router);
  private game = inject(DataService);
  protected readonly state = inject(GuidesState);
  @Input({ required: true }) b!: Extract<GuideBlock, { t: 'code' }>;

  // Regex screen where a search like this one is built; '' = no button.
  readonly route = input('');
  // One thing under the other, for the side panel.
  readonly narrow = input(false);

  protected build(): void {
    void this.router.navigateByUrl(this.route());
  }

  // The search compares with the client text; null = does not exist in Portuguese yet.
  protected patt(b: { pattern: string; patternPt?: string }): string | null {
    if (this.game.namesMode() !== 'pt' || b.patternPt === undefined) return b.pattern;
    return b.patternPt || null;
  }

  protected patts(b: { pattern: string; patternPt?: string }): string[] {
    const all = this.state.showAll() ? [b.pattern, b.patternPt] : [this.patt(b)];
    return [...new Set(all.filter((p): p is string => !!p))];
  }

  protected async copy(pattern: string): Promise<void> {
    if (!(await bridge.clipboard.write(pattern).catch(() => false))) return;
    this.state.showCopied(pattern);
  }
}
