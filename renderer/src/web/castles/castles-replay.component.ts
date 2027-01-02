import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { CastleFaction } from '../../../../ipc/types';
import { TPipe } from '../i18n/i18n';
import { FACTIONS, factionInfo } from './castles-data';
import { mapGeo, neighbourPairs, territories } from './castles-geo';
import { CASTLE_GLYPH, RUIN } from './castles-medal.component';
import { type WarLog, ownersAt } from './castles-war';
import { CastlesService } from './castles.service';

// Coarser than the main map's: the land is redrawn many times a second.
const LAND_STEP = 9;

// The war map at one moment of the past; castles taken just then light up.
@Component({
  selector: 'app-castles-replay',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let g = geo();
    <svg [attr.viewBox]="'0 0 ' + g.w + ' ' + g.h" role="img" [attr.aria-label]="'castles.map' | t">
      <image href="art/castles/ground.webp" x="-900" y="-500" [attr.width]="g.w + 1800" [attr.height]="g.h + 1000" preserveAspectRatio="none" opacity=".34" />
      @for (l of lands(); track l.id) {
        <path [attr.d]="l.d" [attr.fill]="l.color" fill-opacity=".2" fill-rule="evenodd" [attr.stroke]="l.color" stroke-width="2.4" />
      }
      <path [attr.d]="roads()" fill="none" stroke="#e9dcc2" stroke-opacity=".3" stroke-width="1.3" />
      @for (n of nodes(); track n.index) {
        <g [attr.transform]="n.at">
          @if (n.flash) {
            <circle r="20" [attr.fill]="n.flash" opacity=".45" />
            <circle r="20" fill="none" stroke="#fff" stroke-width="2" />
          }
          @if (n.ink) {
            <circle r="12.5" [attr.fill]="n.ink" stroke="#f3e6ca" stroke-width="2" />
            <path [attr.d]="glyph" transform="scale(.52)" fill="#fbf3e2" />
          } @else {
            <circle r="12" [attr.fill]="ruin.ink" [attr.stroke]="ruin.line" stroke-width="2" stroke-dasharray="4 3" />
            <path d="M-6-6 6 6M6-6-6 6" [attr.stroke]="ruin.cross" stroke-width="2.4" />
          }
        </g>
      }
    </svg>
  `,
  styles: `
    :host {
      display: block;
      position: relative;
      min-height: 0;
      background: #1b1713;
    }
    svg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
    }
  `,
})
export class CastlesReplayComponent {
  private svc = inject(CastlesService);
  readonly log = input.required<WarLog>();
  readonly at = input.required<number>();
  // Castles taken in the last this many ms light up; 0 = none.
  readonly glow = input(0);
  protected readonly glyph = CASTLE_GLYPH;
  protected readonly ruin = RUIN;

  protected readonly geo = computed(() => mapGeo(this.log().places));

  // One letter per castle: most steps of the replay change nobody, and then the land stays as it is.
  private readonly ownersKey = computed(() => {
    const owners = ownersAt(this.log(), this.at());
    return this.log().places.map((p) => owners.get(p.index)?.[0] ?? '-').join('');
  });
  private readonly owners = computed(() => {
    const key = this.ownersKey();
    const byLetter = new Map(FACTIONS.map((f) => [f.id[0], f.id]));
    return new Map<number, CastleFaction | null>(this.log().places.map((p, i) => [p.index, byLetter.get(key[i]) ?? null]));
  });
  protected readonly lands = computed(() => {
    const owners = this.owners();
    const paths = territories(this.geo(), (i) => owners.get(i) ?? null, LAND_STEP);
    return FACTIONS.map((f) => ({ id: f.id, color: f.paint, d: paths.get(f.id) ?? '' }));
  });

  // The roads never change, so today's neighbours are good for any moment.
  protected readonly roads = computed(() => {
    const { pos } = this.geo();
    return neighbourPairs(this.svc.castles(), this.svc.byIndex())
      .map(([a, b]) => [pos.get(a.index), pos.get(b.index)])
      .map(([a, b]) => (a && b ? `M${a.x} ${a.y}L${b.x} ${b.y}` : ''))
      .join('');
  });

  private readonly fresh = computed(() => {
    const at = this.at();
    const glow = this.glow();
    return new Set(glow ? this.log().takes.filter((t) => t.at <= at && t.at > at - glow).map((t) => t.index) : []);
  });
  protected readonly nodes = computed(() => {
    const { pos } = this.geo();
    const owners = this.owners();
    const fresh = this.fresh();
    return [...pos].map(([index, p]) => {
      const f = owners.get(index);
      return { index, at: `translate(${p.x} ${p.y})`, ink: f ? factionInfo(f).ink : '', flash: f && fresh.has(index) ? factionInfo(f).paint : '' };
    });
  });
}
