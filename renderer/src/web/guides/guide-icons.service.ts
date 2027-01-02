import { Injectable, inject, signal } from '@angular/core';
import { bridge } from '../background/bridge';
import { IconsService } from '../background/icons.service';
import { ninjaImage } from '../ui/ninja-image';

// "constructor" and the like are in every object without being a name in the list.
const named = (names: Record<string, string>, name: string): string => (Object.hasOwn(names, name) ? names[name] : '');

@Injectable({ providedIn: 'root' })
export class GuideIconsService {
  private readonly map = signal<Record<string, string>>({});
  private readonly uniques = signal<Record<string, string>>({});
  private started = false;
  private priced = false;
  private readonly local = inject(IconsService);

  icon(name: string): string {
    const inside: unknown = this.local.get(name);
    return (typeof inside === 'string' && inside) || named(this.map(), name.toLowerCase());
  }

  // Name as written in the guide: "Sinistral Erasure" is the omen, and tablets may be uniques.
  item(name: string): string {
    const n = name.trim().toLowerCase();
    return n && (this.icon(n) || named(this.uniques(), n) || this.icon(`omen of ${n}`));
  }

  load(): void {
    if (!this.priced) {
      this.priced = true;
      // Tried again on the next visit when something did not come.
      void this.fetch().then((ok) => (this.priced = ok));
    }
    if (this.started) return;
    this.started = true;
    void this.local.load();
    fetch('data/unique-icons.json')
      .then((r) => (r.ok ? r.json() : { names: {} }))
      .then((j: { names?: Record<string, string> }) => this.uniques.set(j.names ?? {}))
      .catch(() => (this.started = false));
  }

  private async fetch(): Promise<boolean> {
    try {
      const l = await bridge.price.leagues();
      if (!l.ok) return false;
      const league = l.data.suggested;
      const kinds = ['Currency', 'Essences', 'Runes'];
      const out: Record<string, string> = {};
      const came = await Promise.all(
        kinds.map(async (k) => {
          const r = await bridge.price.ninja(league, k);
          if (!r.ok || !r.data) return r.ok;
          for (const line of Object.values(r.data.lines)) if (line.image) out[line.name.toLowerCase()] = ninjaImage(line.image);
          return true;
        }),
      );
      this.map.update((old) => ({ ...old, ...out }));
      return came.every(Boolean);
    } catch {
      return false;
    }
  }
}
