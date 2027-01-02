import { Injectable, inject, signal } from '@angular/core';
import { bridge } from './bridge';
import { DataService } from './data.service';
import { ptQuery, tradeLinkQuery, withTradeQuery, type NameKind, type TradeQuery } from './trade-link';
import { tradeSiteUrl } from './trade-site';

// The trade site kept the old name of this gem; the game and PoE2DB say "Chama Eterna III" (28/12/2026).
const SITE_ONLY: Record<string, string> = { Inferno: 'Inferno' };

// The Portuguese site lists it on another base, so the pair would be refused.
const ENGLISH_ONLY = new Set(['Palm of the Dreamer']);

const HAS_SEARCH = /\/poe2\/[^/?]+[/?]./;

// Trade links in the language of the game names.
@Injectable({ providedIn: 'root' })
export class TradeSiteService {
  private readonly data = inject(DataService);
  private readonly gems = signal<Record<string, string>>({});
  private loading: Promise<void> | null = null;

  // Without the gem names a gem search opens the English site, so a failed load is tried again on the next call.
  prepare(): Promise<void> {
    if (this.data.namesMode() === 'en') return Promise.resolve();
    return (this.loading ??= fetch('data/gem-names-pt.json')
      .then((r) => r.json())
      .then((j) => this.gems.set(j.gems ?? {}))
      .catch(() => void (this.loading = null)));
  }

  // `query` is the search the link opens, with English names; one that cannot be read stays on the English site.
  localize(url: string, query: TradeQuery | null | undefined): string {
    if (this.data.namesMode() === 'en') return url;
    if (!query && HAS_SEARCH.test(url)) return url;
    if (!query?.['name'] && !query?.['type']) return tradeSiteUrl(url, 'pt');
    const pt = ptQuery(query, (en, kind) => this.ptName(en, kind));
    return pt ? tradeSiteUrl(withTradeQuery(url, pt), 'pt') : url;
  }

  async open(url: string): Promise<void> {
    const [query] = await Promise.all([tradeLinkQuery(url), this.prepare()]);
    await bridge.files.openExternal(this.localize(url, query));
  }

  private ptName(en: string, kind: NameKind): string | undefined {
    if (kind === 'uniques') return ENGLISH_ONLY.has(en) ? undefined : this.data.ptName(en, 'uniques');
    return SITE_ONLY[en] ?? this.data.ptName(en, 'bases') ?? this.data.ptName(en, 'items') ?? this.gems()[en];
  }
}
