import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnDestroy, computed, inject, linkedSignal, signal } from '@angular/core';
import { bridge, type CastlesCardState } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { I18n, TPipe } from '../i18n/i18n';
import { holdDrag, startsDrag } from '../ui/hold-drag';
import { CastlesEmblemComponent, CastlesMarkComponent } from './castles-art.component';
import { FACTIONS } from './castles-data';
import { ResizeGripComponent } from '../ui/resize-grip.component';

const MAX_LISTED = 3;

// The castle war over the game, in one capsule. Browser test: #/castles-card?demo=1.
@Component({
  selector: 'app-castles-card',
  imports: [TPipe, CastlesEmblemComponent, CastlesMarkComponent, ResizeGripComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './castles-card.component.html',
  styleUrl: './castles-card.component.scss',
})
export class CastlesCardComponent implements AfterViewInit, OnDestroy {
  private host = inject(ElementRef<HTMLElement>);
  private cfg = inject(ConfigService);
  private i18n = inject(I18n);

  protected readonly pinned = linkedSignal(() => this.cfg.config().castles?.pinned === true);
  protected readonly state = signal<CastlesCardState | null>(null);

  protected readonly counts = computed(() => {
    const s = this.state();
    return s ? FACTIONS.map((f) => ({ id: f.id, n: s.counts[f.id] ?? 0 })) : [];
  });
  // One castle by its name; several by number ("48, 51…"), or just how many when they have names, which would not fit.
  protected readonly attacked = computed(() => {
    const hit = this.state()?.mine.filter((m) => m.underAttack) ?? [];
    const names = { key: 'castles.card.attacked', n: hit.map((m) => m.name || this.i18n.t('castles.named', { n: m.index })).join(', ') };
    if (hit.length <= 1) return { ...names, full: names };
    if (hit.some((m) => m.name)) return { key: 'castles.card.attackedCount', n: String(hit.length), full: names };
    return { full: { key: 'castles.card.attackedN', n: hit.map((m) => m.index).join(', ') }, key: 'castles.card.attackedN', n: hit.slice(0, MAX_LISTED).map((m) => m.index).join(', ') + (hit.length > MAX_LISTED ? '…' : '') };
  });
  // On the whole capsule: with the mouse over it, the buttons cover the castle count.
  protected readonly tip = computed<{ key: string; n: number | string }>(() => {
    const s = this.state();
    const hit = this.attacked();
    if (!s?.account || s.status === 'no-war') return { key: 'castles.title', n: 0 };
    if (hit.n) return hit.full;
    if (!s.mine.length) return { key: 'castles.mine.none', n: 0 };
    return { key: s.mine.every((m) => m.safe) ? 'castles.card.safe' : 'castles.side.mine', n: s.mine.length };
  });
  protected readonly dragging = signal(false);

  private readonly off: (() => void)[] = [];
  private ro: ResizeObserver | null = null;
  private stopListening: (() => void) | null = null;

  constructor() {
    document.body.classList.add('hud-mode');
    this.off.push(bridge.castles.onCard((s) => this.state.set(s)));
  }

  ngAfterViewInit(): void {
    this.ro = new ResizeObserver(() => this.reportSize());
    this.ro.observe(this.host.nativeElement);
  }

  ngOnDestroy(): void {
    this.off.forEach((f) => f());
    this.ro?.disconnect();
    this.stopListening?.();
    if (this.dragging()) bridge.castles.dragEnd();
  }

  private reportSize(): void {
    const r = this.host.nativeElement.getBoundingClientRect();
    bridge.castles.size(Math.ceil(r.width) + 8, Math.ceil(r.height) + 8);
  }

  protected openTab(): void {
    bridge.castles.openTab();
  }

  protected setPinned(on: boolean): void {
    this.pinned.set(on);
    bridge.castles.pin(on);
  }

  protected close(): void {
    bridge.castles.close();
  }

  protected down(e: MouseEvent): void {
    if (!startsDrag(e)) return;
    e.preventDefault();
    this.stopListening?.();
    this.stopListening = holdDrag(() => {
      this.stopListening = null;
      this.dragging.set(false);
      bridge.castles.dragEnd();
    });
    this.dragging.set(true);
    bridge.castles.dragStart();
  }
}
