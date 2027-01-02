import { Injectable, computed, inject, signal } from '@angular/core';
import { bridge, type GuideContent, type PublicBuild, type PublicCreator, type PublicGuide } from '../background/bridge';
import { I18n } from '../i18n/i18n';
import { imagesOf } from './content-blocks';

const IMAGES_AT_ONCE = 4;

// Guides and builds of creators, already checked by the main process. Asked when Guides or Builds is opened, never on a timer.
@Injectable({ providedIn: 'root' })
export class ContentFeedService {
  private readonly i18n = inject(I18n);
  // Whether this copy of the app can receive (and so also send) them.
  readonly enabled = signal(false);
  readonly guides = signal<PublicGuide[]>([]);
  readonly builds = signal<PublicBuild[]>([]);
  readonly creators = signal<PublicCreator[]>([]);
  readonly gone = signal<string[]>([]);
  readonly loading = signal(false);
  readonly readAt = signal(0);
  // When the newest item of this list was published.
  readonly newest = computed(() => Math.max(0, ...[...this.guides(), ...this.builds()].map((i) => i.at)));
  readonly images = signal<Record<string, string>>({});
  readonly bodies = signal<Record<string, GuideContent>>({});
  readonly bodyErrors = signal<Record<string, string>>({});
  private readonly asked = new Set<string>();

  // false: the list could not be read now.
  async load(force = false): Promise<boolean> {
    this.loading.set(true);
    const r = await bridge.content.list(force).catch(() => null);
    this.loading.set(false);
    if (!r?.ok) return false;
    this.enabled.set(r.data.enabled);
    this.readAt.set(r.data.readAt);
    this.guides.set(r.data.guides);
    this.builds.set(r.data.builds);
    this.creators.set(r.data.creators);
    this.gone.set(r.data.gone);
    // Another try for what did not come. Not when a text that failed is what asked for the list: it would go around forever.
    if (!force) this.bodyErrors.set({});
    await this.loadImages(r.data.guides.map((g) => g.cover));
    return !r.data.offline;
  }

  async loadBody(hash: string): Promise<void> {
    const have = this.bodies()[hash];
    // Again for the images that failed the first time.
    if (have) return this.loadImages(imagesOf(have));
    this.bodyErrors.update((e) => ({ ...e, [hash]: '' }));
    const r = await bridge.content.guide(hash).catch(() => null);
    if (r?.ok && r.data) {
      const body = r.data;
      this.bodies.update((b) => ({ ...b, [hash]: body }));
      await this.loadImages(imagesOf(body));
      return;
    }
    this.bodyErrors.update((e) => ({ ...e, [hash]: this.i18n.t(r?.ok ? 'content.gone' : 'content.offline') }));
    // Changed or taken down since the list was read.
    if (r?.ok) await this.load(true);
  }

  private async loadImages(hashes: string[]): Promise<void> {
    const queue = hashes.filter((h) => h && !this.asked.has(h));
    for (const h of queue) this.asked.add(h);
    const next = async (): Promise<void> => {
      for (let h = queue.shift(); h; h = queue.shift()) {
        const hash = h;
        const r = await bridge.content.image(hash).catch(() => null);
        const src = r?.ok ? r.data : null;
        if (src) this.images.update((m) => ({ ...m, [hash]: src }));
        else this.asked.delete(hash);
      }
    };
    await Promise.all(Array.from({ length: IMAGES_AT_ONCE }, next));
  }
}
