import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, output, signal } from '@angular/core';
import { I18n, TPipe } from '../i18n/i18n';
import { FACTIONS } from './castles-data';
import { CastlesPortraitComponent } from './castles-portrait.component';
import { clockHM, dayClock, dayMonth } from './castles-time';
import { FACTION_IDS, HOUR, type WarLog, chartPoints, countsAt } from './castles-war';

const LEFT = 34;
// Room for the portraits at the end of the lines.
const RIGHT = 150;
const TOP = 8;
const BOTTOM = 24;
const END_GAP = 46;
const END_EDGE = 22;
const GRID = 5;
const TIP_W = 176;
const DAY = 24 * HOUR;
const MAX_TICKS = 6;
const PX_PER_POINT = 26;

type Pt = readonly [number, number];

// Smooth line through the points, never above or below them.
const curve = (p: readonly Pt[]): string =>
  p.map(([x, y], i) => {
    if (!i) return `M${x.toFixed(1)} ${y.toFixed(1)}`;
    const [px, py] = p[i - 1];
    const m = ((px + x) / 2).toFixed(1);
    return `C${m} ${py.toFixed(1)} ${m} ${y.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join('');

// Castles of each faction over time. A click or drag moves the replay to that moment.
@Component({
  selector: 'app-castles-chart',
  imports: [TPipe, CastlesPortraitComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (plot(); as p) {
      <svg [attr.width]="size().w" [attr.height]="size().h" role="img" [attr.aria-label]="'castles.rep.chart' | t">
        <defs>
          @for (l of p.lines; track l.id) {
            <linearGradient [id]="'cw-' + l.id" x1="0" x2="0" y1="0" y2="1">
              <stop [attr.stop-color]="l.color" stop-opacity=".2" />
              <stop offset="1" [attr.stop-color]="l.color" stop-opacity="0" />
            </linearGradient>
          }
        </defs>
        @for (y of p.grid; track y.v) {
          <path [attr.d]="'M' + left + ' ' + y.y + 'H' + p.right" stroke="rgba(255, 240, 220, 0.06)" />
          <text [attr.x]="left - 9" [attr.y]="y.y + 4" text-anchor="end">{{ y.v }}</text>
        }
        @for (l of p.lines; track l.id) {
          <path [attr.d]="l.d + 'V' + p.floor + 'H' + left + 'Z'" [attr.fill]="'url(#cw-' + l.id + ')'" />
          <path class="ln" [attr.d]="l.d" [attr.stroke]="l.color" stroke-width="9" stroke-opacity=".16" />
          <path class="ln" [attr.d]="l.d" [attr.stroke]="l.color" stroke-width="3" />
        }
        @for (t of p.ticks; track t.x) {
          <text [attr.x]="t.x" [attr.y]="size().h - 5" [attr.text-anchor]="t.anchor">{{ t.text }}</text>
        }
        <g [attr.transform]="'translate(' + cursor().x + ' 0)'">
          <path [attr.d]="'M0 4V' + (p.floor + 3)" stroke="#fff3dc" stroke-width="1.5" />
          <path d="M-5 0h10l-5 8z" fill="#fff3dc" />
          @for (d of cursor().dots; track d.id) {
            <circle r="5" [attr.cy]="d.y" [attr.fill]="d.color" stroke="#fff3dc" stroke-width="2" />
          }
        </g>
        <rect class="hit" [attr.x]="left" y="0" [attr.width]="p.right - left" [attr.height]="p.floor" fill="transparent" (pointermove)="hover($event)" (pointerdown)="down($event)" (pointerup)="held = false" (pointercancel)="held = false" (pointerleave)="tip.set(null)" />
      </svg>
      @for (e of p.ends; track e.id) {
        <div class="end" [class]="e.id" [style.top.px]="e.y">
          <app-castles-portrait [faction]="e.id" />
          <span><b>{{ e.n }}</b><small class="fc">{{ e.id }}</small></span>
        </div>
      }
      @if (tip(); as h) {
        <div class="tip" [style.left.px]="h.x">
          <b>{{ h.when }}</b>
          @for (r of h.rows; track r.id) {
            <div class="kv"><span><i [style.background]="r.color"></i>{{ r.id }}</span><b>{{ r.n }}</b></div>
          }
        </div>
      }
    }
  `,
  styleUrl: './castles-ui.scss',
  styles: `
    :host {
      position: relative;
      height: 214px;
      overflow: hidden;
    }
    svg {
      display: block;
      touch-action: none;
    }
    text {
      fill: var(--muted);
      font: 400 var(--fs-xs) var(--font-body);
    }
    .ln {
      fill: none;
      stroke-linecap: round;
    }
    .hit {
      cursor: ew-resize;
    }
    .end {
      position: absolute;
      right: 0;
      display: flex;
      align-items: center;
      gap: 9px;
      width: 132px;
      transform: translateY(-50%);
      pointer-events: none;
      app-castles-portrait {
        width: 40px;
        height: 40px;
        border: 2px solid var(--c);
        border-radius: 50%;
      }
      b {
        display: block;
        color: var(--title);
        font-size: var(--fs-lg);
        line-height: 1;
      }
      small {
        font-family: var(--font-title);
        font-size: var(--fs-sm);
        font-weight: 600;
      }
    }
    .tip {
      position: absolute;
      top: 6px;
      width: 176px;
      padding: 8px 11px;
      border: 1px solid rgba(255, 220, 180, 0.2);
      border-radius: 10px;
      background: rgba(20, 17, 14, 0.97);
      font-size: var(--fs-sm);
      pointer-events: none;
      i {
        display: inline-block;
        width: 9px;
        height: 9px;
        margin-right: 6px;
        border-radius: 3px;
      }
    }
  `,
})
export class CastlesChartComponent {
  private i18n = inject(I18n);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly log = input.required<WarLog>();
  readonly from = input.required<number>();
  readonly to = input.required<number>();
  readonly at = input.required<number>();
  readonly pick = output<number>();

  protected readonly left = LEFT;
  protected readonly size = signal({ w: 0, h: 0 });
  protected readonly tip = signal<{ x: number; when: string; rows: { id: string; color: string; n: number }[] } | null>(null);
  protected held = false;

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const el = this.host.nativeElement;
      const ro = new ResizeObserver(() => this.size.set({ w: el.clientWidth, h: el.clientHeight }));
      ro.observe(el);
      destroyRef.onDestroy(() => ro.disconnect());
    });
  }

  private readonly points = computed(() => {
    const n = Math.round(Math.min(45, Math.max(13, (this.size().w - LEFT - RIGHT) / PX_PER_POINT)));
    return chartPoints(this.log(), this.from(), this.to(), n);
  });

  private readonly scaleY = computed(() => {
    const all = this.points().flatMap((p) => FACTION_IDS.map((f) => p.counts[f]));
    const lo = Math.max(0, Math.min(...all) - 2);
    const hi = Math.max(...all) + 2;
    const h = this.size().h - TOP - BOTTOM;
    return { lo, hi, y: (v: number) => TOP + h * (1 - (v - lo) / (hi - lo)) };
  });

  private x(at: number): number {
    return LEFT + ((this.size().w - LEFT - RIGHT) * (at - this.from())) / (this.to() - this.from() || 1);
  }

  protected readonly plot = computed(() => {
    const { w, h } = this.size();
    if (w <= LEFT + RIGHT || !h) return null;
    const { lo, hi, y } = this.scaleY();
    const pts = this.points();
    const now = countsAt(this.log(), this.to());
    const grid: { v: number; y: number }[] = [];
    for (let v = Math.ceil(lo / GRID) * GRID; v <= hi; v += GRID) grid.push({ v, y: y(v) });
    // The leader is drawn last, on top.
    const order = [...FACTIONS].sort((a, b) => now[a.id] - now[b.id]);
    return {
      right: w - RIGHT,
      floor: h - BOTTOM,
      grid,
      lines: order.map((f) => ({ id: f.id, color: f.chart, d: curve(pts.map((p) => [this.x(p.at), y(p.counts[f.id])])) })),
      ends: spread(FACTIONS.map((f) => ({ id: f.id, n: now[f.id], y: y(now[f.id]) })), h),
      ticks: this.ticks(),
    };
  });

  // Clock times for up to two days, dates after that.
  private ticks(): { x: number; text: string; anchor: string }[] {
    const from = this.from();
    const len = this.to() - from;
    const byDay = len > 2 * DAY;
    const n = byDay ? Math.min(MAX_TICKS, Math.floor(len / DAY)) : MAX_TICKS;
    return Array.from({ length: n + 1 }, (_, i) => {
      const at = from + (len * i) / n;
      const text = i === n ? this.i18n.t('castles.rep.now') : byDay ? dayMonth(this.i18n, at) : clockHM(this.i18n, at);
      return { x: this.x(at), text, anchor: i === 0 ? 'start' : i === n ? 'end' : 'middle' };
    });
  }

  // The dots ride on the drawn curve, not on the exact count.
  protected readonly cursor = computed(() => {
    const pts = this.points();
    const { y } = this.scaleY();
    const at = this.at();
    const q = ((at - this.from()) / (this.to() - this.from() || 1)) * (pts.length - 1);
    const k = Math.min(pts.length - 2, Math.max(0, Math.floor(q)));
    const u = Math.min(1, Math.max(0, q - k));
    const ease = u * u * (3 - 2 * u);
    return { x: this.x(at), dots: FACTIONS.map((f) => ({ id: f.id, color: f.chart, y: y(pts[k].counts[f.id] + (pts[k + 1].counts[f.id] - pts[k].counts[f.id]) * ease) })) };
  });

  private timeAt(e: PointerEvent): { px: number; at: number } {
    const px = e.clientX - this.host.nativeElement.getBoundingClientRect().left;
    const share = Math.min(1, Math.max(0, (px - LEFT) / (this.size().w - LEFT - RIGHT)));
    return { px, at: this.from() + (this.to() - this.from()) * share };
  }

  protected down(e: PointerEvent): void {
    this.held = true;
    (e.target as Element).setPointerCapture(e.pointerId);
    this.pick.emit(this.timeAt(e).at);
  }

  protected hover(e: PointerEvent): void {
    const { px, at } = this.timeAt(e);
    if (this.held) this.pick.emit(at);
    const counts = countsAt(this.log(), at);
    const rows = FACTIONS.map((f) => ({ id: f.id, color: f.chart, n: counts[f.id] })).sort((a, b) => b.n - a.n);
    this.tip.set({ x: px + TIP_W + 14 > this.size().w - RIGHT + 40 ? px - TIP_W - 14 : px + 14, when: dayClock(this.i18n, at), rows });
  }
}

// End labels keep their order and never cover each other.
function spread<T extends { y: number }>(ends: T[], h: number): T[] {
  const out = [...ends].sort((a, b) => a.y - b.y).map((e) => ({ ...e }));
  out.forEach((e, i) => (e.y = Math.max(e.y, i ? out[i - 1].y + END_GAP : END_EDGE)));
  for (let i = out.length - 1; i >= 0; i--) out[i].y = Math.min(out[i].y, i === out.length - 1 ? h - END_EDGE : out[i + 1].y - END_GAP);
  return out;
}
