import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { CastleFaction } from '../../../../ipc/types';
import { factionInfo } from './castles-data';
import { strengthColor } from './castles-power';

// The castle drawing, centred on 0,0 (about 38 wide).
export const CASTLE_GLYPH = 'M-14 10V-7l4 2v-5h4v3h4v-6h4v6h4v-3h4v5l4-2v17H3V4a3 3 0 0 0-6 0v6z';
export const RUIN = { ink: '#2a2420', line: '#6b5a4c', glyph: '#6f6358', cross: '#ff6f52' };
const RING = 2 * Math.PI * 17;

// A castle in a list: the disc says the faction, the ring says how much strength is left. faction null = destroyed.
@Component({
  selector: 'svg[cwMedal]',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { viewBox: '-20 -20 40 40', 'aria-hidden': 'true' },
  template: `
    <svg:circle r="17" [attr.fill]="ink()" stroke="#4a4036" stroke-width="3" />
    @if (cwMedal()) {
      <svg:circle r="17" fill="none" [attr.stroke]="heat()" stroke-width="3" [attr.stroke-dasharray]="dash()" transform="rotate(-90)" />
    }
    <svg:path [attr.d]="glyph" transform="scale(.7)" [attr.fill]="cwMedal() ? '#fbf3e2' : ruin.glyph" />
  `,
})
export class CastlesMedalComponent {
  readonly cwMedal = input.required<CastleFaction | null>();
  readonly strength = input(1);
  protected readonly glyph = CASTLE_GLYPH;
  protected readonly ruin = RUIN;
  protected readonly ink = computed(() => {
    const f = this.cwMedal();
    return f ? factionInfo(f).ink : RUIN.ink;
  });
  protected readonly heat = computed(() => strengthColor(this.strength()));
  protected readonly dash = computed(() => `${RING * this.strength()} ${RING}`);
}
