import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { NODE_ART, SHEETS, TREE_LOOK, picOf, picSrc, type Rect } from './atlas-art';
import { AtlasStore } from './atlas.store';
import type { AtlasTreeId } from './atlas-types';

const sprite = (sheet: { src: string; w: number; h: number }, [x, y, w, h]: Rect, size: number): Record<string, string> => {
  const k = size / w;
  return {
    width: `${size}px`,
    height: `${h * k}px`,
    background: `url(${sheet.src}) ${-x * k}px ${-y * k}px / ${sheet.w * k}px ${sheet.h * k}px no-repeat`,
  };
};

// Node icon in the game's frame, in plain CSS: the live view on OBS does not show a canvas.
@Component({
  selector: 'app-atlas-medal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (icon(); as css) {
      <i class="ic" [style]="css"></i>
    } @else if (img(); as src) {
      <img class="ic" [src]="src" [style.width.px]="size() * 0.68" [style.height.px]="size() * 0.68" alt="" />
    }
    <i class="fr" [style]="frame()"></i>
  `,
  styles: `
    :host {
      position: relative;
      display: grid;
      place-items: center;
      flex: none;
      border-radius: 50%;
      background: radial-gradient(#0b0908 62%, transparent 64%);
    }
    :host > * {
      grid-area: 1 / 1;
    }
    .ic {
      border-radius: 50%;
    }
  `,
  host: { '[style.width.px]': 'size()', '[style.height.px]': 'size()', 'aria-hidden': 'true' },
})
export class AtlasMedalComponent {
  private readonly store = inject(AtlasStore);
  readonly tree = input.required<AtlasTreeId>();
  // Without a node: the icon that stands for the tree.
  readonly node = input<number>();
  readonly size = input(24);

  private readonly shown = computed(() => {
    const id = this.node() ?? TREE_LOOK[this.tree()].medal;
    return id === undefined ? undefined : this.store.graphsById().get(this.tree())?.byId.get(id);
  });
  protected readonly icon = computed(() => {
    const rect = this.shown()?.icon;
    return rect ? sprite(SHEETS.skills, rect, this.size() * 0.68) : null;
  });
  protected readonly img = computed(() => {
    const pic = picOf(this.tree(), this.shown());
    return pic ? picSrc(pic) : null;
  });
  protected readonly frame = computed(() => sprite(SHEETS.frames, NODE_ART.notable.plain, this.size()));
}
