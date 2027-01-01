import { DestroyRef, Injectable, Signal, effect, inject, signal, untracked } from '@angular/core';
import { bridge } from './bridge';
import { FOCUS_MARK, RecordedNode, absoluteUrls, blankHints, restoreCss } from './obs-css';

/** Only counts while the window changes: an idle window sends nothing. */
const FULL_FRAME_EVERY_MS = 10 * 60 * 1000;
// OBS copy of a drawing: at most this often while it moves, at most this wide (OBS rarely shows it bigger).
const CANVAS_MS = 250;
const CANVAS_MAX_W = 1600;
const CANVAS_QUALITY = 0.85;

/** Fields inside [data-obs-private] (a password, a folder with the Windows user) show as asterisks in OBS; everything else shows as typed. */
export const maskPrivate = (text: string, el?: Element | null): string => (el?.closest('[data-obs-private]') ? '*'.repeat(text.length) : text);

const markFocus = (el: Element | null): void => {
  document.querySelector(`[${FOCUS_MARK}]`)?.removeAttribute(FOCUS_MARK);
  if (el && el !== document.body) el.setAttribute(FOCUS_MARK, el.matches(':focus-visible') ? 'key' : '');
};
const onFocus = (e: FocusEvent): void => markFocus(e.type === 'focusin' ? (e.target as Element) : null);

export interface CanvasCopy {
  src: Signal<string>;
  update: () => void;
}

// Streams this window's DOM to OBS via rrweb (no images); only on demand.
@Injectable({ providedIn: 'root' })
export class ObsAppViewService {
  /** True while OBS replays this window (a canvas page mirrors its drawing into the DOM only then). */
  readonly recording = signal(false);
  private stop: (() => void) | undefined;
  // Counts even if it arrives while rrweb is loading.
  private wanted = false;
  private rr: typeof import('rrweb') | null = null;
  // Original text of the <link> style sheets, by address.
  private readonly sheets = new Map<string, string>();

  start(): void {
    bridge.obs.onAppView((on) => {
      this.wanted = on;
      // A failed start used to vanish (async, nobody awaits it): main writes it to debug.log.
      void (on ? this.begin() : Promise.resolve().then(() => this.end())).catch((err: unknown) =>
        bridge.obs.appEvent({ base: '', event: null, error: String((err as Error)?.message ?? err).slice(0, 160) }),
      );
    });
    // Only while recording: rrweb throws when asked for a full frame while stopped.
    bridge.obs.onAppSnapshot(() => {
      if (this.stop) this.rr?.record.takeFullSnapshot(true);
    });
  }

  // OBS cannot replay a canvas: while it records, the drawing is copied into an `img.obs-frame` that only OBS shows.
  copyCanvas(canvas: () => HTMLCanvasElement | undefined): CanvasCopy {
    const src = signal('');
    let timer = 0;
    let small: HTMLCanvasElement | null = null;
    const draw = (): string => {
      const cv = canvas();
      // A canvas not sized yet gives "data:,", a broken image in OBS.
      if (!cv?.width || !cv.height) return '';
      const k = Math.min(1, CANVAS_MAX_W / cv.width);
      if (k === 1) return cv.toDataURL('image/webp', CANVAS_QUALITY);
      small ??= document.createElement('canvas');
      small.width = Math.max(1, Math.round(cv.width * k));
      small.height = Math.max(1, Math.round(cv.height * k));
      small.getContext('2d')?.drawImage(cv, 0, 0, small.width, small.height);
      return small.toDataURL('image/webp', CANVAS_QUALITY);
    };
    const update = (): void => {
      if (!this.recording() || timer) return;
      timer = window.setTimeout(() => {
        timer = 0;
        if (this.recording()) src.set(draw());
      }, CANVAS_MS);
    };
    effect(() => {
      const on = this.recording();
      untracked(() => (on ? update() : src.set('')));
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(timer));
    return { src, update };
  }

  private async begin(): Promise<void> {
    // Asked again while recording: main lost the first frame (page reset or event dropped), so send a new one.
    if (this.stop) return this.rr?.record.takeFullSnapshot(true);
    this.rr ??= await import('rrweb');
    await this.readSheets();
    if (this.stop || !this.wanted) return;
    markFocus(document.activeElement);
    document.addEventListener('focusin', onFocus);
    document.addEventListener('focusout', onFocus);
    this.stop = this.rr.record({
      emit: (event) => {
        // Full frame or added nodes (0 = DOM change).
        const data = event.data as { node?: RecordedNode; source?: number; adds?: { node: RecordedNode }[]; attributes?: RecordedNode[] };
        const change = event.type === 3 && data.source === 0;
        const nodes = event.type === 2 && data.node ? [data.node] : change ? (data.adds ?? []).map((add) => add.node) : [];
        for (const node of nodes) restoreCss(node, this.cssOf);
        for (const node of change ? [...nodes, ...(data.attributes ?? [])] : nodes) blankHints(node, this.isPrivate);
        bridge.obs.appEvent({ base: document.baseURI, event });
      },
      // Sends every field through maskPrivate.
      maskAllInputs: true,
      maskInputFn: maskPrivate,
      recordCanvas: false,
      collectFonts: false,
      checkoutEveryNms: FULL_FRAME_EVERY_MS,
      sampling: { mousemove: false, mouseInteraction: false, scroll: 80 },
    });
    if (!this.stop) throw new Error('rrweb record returned nothing');
    this.recording.set(true);
  }

  private readonly isPrivate = (id: number): boolean => {
    const el = this.rr?.record.mirror.getNode(id);
    return el instanceof Element && !!el.closest('[data-obs-private]');
  };

  private readonly cssOf = (id: number): string => {
    const el = this.rr?.record.mirror.getNode(id);
    if (el instanceof HTMLLinkElement) return this.sheets.get(el.href) ?? '';
    return el instanceof HTMLStyleElement ? absoluteUrls(el.textContent ?? '', document.baseURI) : '';
  };

  private async readSheets(): Promise<void> {
    const links = [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].filter((l) => !this.sheets.has(l.href));
    await Promise.all(
      links.map(async ({ href }) => {
        // Not read: the sheet goes as rrweb recorded it.
        const text = await fetch(href).then((r) => r.text(), () => '');
        if (text) this.sheets.set(href, absoluteUrls(text, href));
      }),
    );
  }

  private end(): void {
    this.stop?.();
    this.stop = undefined;
    document.removeEventListener('focusin', onFocus);
    document.removeEventListener('focusout', onFocus);
    markFocus(null);
    this.recording.set(false);
  }
}
