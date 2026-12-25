import { Injectable, OnDestroy, computed, effect, inject, resource, signal, untracked } from '@angular/core';
import { untranslatedMods } from '../../parser/item-lang';
import { modifiersPage, parseItem } from '../../parser/item-parser';
import { bridge, type PobEvaluateData, type PobReply } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { PobService } from '../background/pob.service';
import { itemAnswer, unmetNeeds, type Comparison } from './item-answer';
import { ItemInfoState } from './item-info.state';
import { ItemLangService } from './item-lang.service';
import { isCheap, loadUniquePrice, type UniquePrice } from './item-unique-price';
import { hasAnswer, itemWorth } from './item-worth';
import { classWorth, craftSlug } from './mod-tiers-data';

// Failures of the computer or of the saved character, not of the item: every try would search the disk or open the engine again.
const NOT_THE_ITEM = new Set(['POB_PATH_INVALID', 'POB_BOOT_FAILED', 'BUILD_NOT_FOUND', 'BUILD_PARSE_FAILED']);
const RETRY_AFTER_MS = 60_000;

function outcome(res: PobReply<PobEvaluateData> | null): Comparison {
  if (res && !res.ok && res.code === 'ITEM_UNSUPPORTED' && res.details?.['reason'] === 'no_slot') return { state: 'noSlot' };
  if (!res?.ok) return { state: 'failed' };
  const slots = (res.data.slots ?? []).filter((s) => s.presentation.verdict !== 'NOT_EVALUATED');
  return slots.length ? { state: 'done', slots, unread: res.data.unread, otherSet: res.data.other_weapon_set } : { state: 'failed' };
}

// "Use, sell or leave?" for the item on the card. The trade site is never searched here.
// Lives in the card's window, not in the card: a waystone in between must not start a second comparison.
@Injectable()
export class ItemAnswerState implements OnDestroy {
  private info = inject(ItemInfoState);
  private lang = inject(ItemLangService);
  private cfg = inject(ConfigService);
  private pob = inject(PobService);

  readonly item = computed(() => {
    const it = this.info.item();
    return it && this.cfg.config().itemInfo.answer !== false && hasAnswer(it) ? it : null;
  });
  private readonly english = computed(() => (this.item() ? this.lang.translate(this.info.raw()) : ''));
  // Without the lists a Portuguese item is no item at all.
  private readonly waits = computed(() => !this.lang.ready() && this.lang.isPt(this.info.raw()));
  readonly partial = computed(() => this.lang.isPt(this.info.raw()) && untranslatedMods(this.info.raw(), this.english()) > 0);

  private readonly slug = computed(() => {
    const it = this.item();
    return it ? craftSlug(modifiersPage(it)) : '';
  });
  private readonly table = resource({ params: () => this.slug() || undefined, loader: ({ params }) => classWorth(params) });

  // null while the table loads, and on a unique: its price comes from the name.
  readonly worth = computed(() => {
    const it = this.item();
    return it && !this.table.isLoading() ? itemWorth(it, this.table.value() ?? null) : null;
  });

  // What the unique on the card usually costs; null = not a unique, or no price for it.
  private readonly unique = computed(() => (this.item()?.rarity === 'Unique' && this.cfg.config().price.enabled ? this.english() : ''));
  private readonly chosenLeague = computed(() => this.cfg.config().price.league);
  private readonly priced = resource({
    params: () => (this.unique() ? { text: this.unique(), league: this.chosenLeague() } : undefined),
    // A list that does not come, or comes in another shape, only leaves the price out.
    loader: ({ params }) => this.priceOf(params.text, params.league).catch(() => null),
  });
  readonly price = computed(() => this.priced.value() ?? null);
  // A second try for a price that did not come leaves the answer as it is.
  readonly pricing = computed(() => this.priced.isLoading() && this.priced.value() === undefined);

  // Counts the presses: the same item again retries a comparison that failed.
  private readonly shows = signal(0);
  private readonly unsub = bridge.item.onShow(() => this.shows.update((n) => n + 1));
  private readonly asked = signal(-1);
  private readonly last = signal<{ text: string; is: Comparison }>({ text: '', is: { state: 'off' } });
  // The answer of one item is never shown on another.
  private readonly compared = computed<Comparison>(() => {
    const { text, is } = this.last();
    if (text === this.english()) return is;
    // Turned on in Settings with an item already on the card: nothing was asked.
    return { state: this.asked() === this.shows() ? 'off' : 'busy' };
  });

  readonly answer = computed(() => {
    const it = this.item();
    if (!it) return null;
    const worth = it.rarity !== 'Unique' ? this.worth()?.worth : isCheap(this.price()) ? 'maybe' : 'yes';
    return worth ? itemAnswer({ worth, needs: unmetNeeds(this.english()), partial: this.partial(), pricing: this.pricing() }, this.compared()) : null;
  });
  readonly hasCharacter = computed(() => !!this.pob.characterProfile());
  readonly slotCount = computed(() => {
    const c = this.compared();
    return c.state === 'done' ? c.slots.length : 0;
  });

  private league = '';
  private wanted = '';
  private shown = '';
  private running = false;
  private resting = { asked: '', until: 0 };

  constructor() {
    // Only a key press starts a comparison (the lists of a Portuguese item may come a little later), never a change of settings or character.
    effect(() => {
      this.shows();
      if (this.waits()) return;
      untracked(() => {
        this.asked.set(this.shows());
        // What failed to load is asked again with the next key press.
        if (this.table.value() === null) this.table.reload();
        if (this.priced.value() === null) this.priced.reload();
        void this.compare(this.english());
      });
    });
  }

  ngOnDestroy(): void {
    this.unsub();
    this.wanted = '';
  }

  private async priceOf(text: string, chosen: string): Promise<UniquePrice | null> {
    if (!chosen && !this.league) {
      const reply = await bridge.price.leagues();
      this.league = reply?.ok ? reply.data.suggested : '';
    }
    const league = chosen || this.league;
    const item = parseItem(text);
    return league && item ? loadUniquePrice(item, league) : null;
  }

  // One comparison at a time; of the items copied meanwhile only the last one is compared.
  private async compare(text: string): Promise<void> {
    const { pob } = this.cfg.config();
    const mine = pob?.enabled ? this.pob.characterProfile() : null;
    if (!text || !mine) {
      this.wanted = this.shown = '';
      this.last.set({ text, is: { state: 'off' } });
      return;
    }
    const whom = JSON.stringify([mine, pob.pobPath]);
    this.wanted = whom + text;
    if (this.wanted === this.shown) return;
    this.shown = '';
    if (this.resting.asked === whom && Date.now() < this.resting.until) {
      this.last.set({ text, is: { state: 'failed' } });
      return;
    }
    this.last.set({ text, is: { state: 'busy' } });
    if (this.running) return;
    this.running = true;
    const asked = this.wanted;
    const res = await this.pob.compareWithMine(text).catch(() => null);
    this.running = false;
    if (res && !res.ok && NOT_THE_ITEM.has(res.code ?? '')) this.resting = { asked: whom, until: Date.now() + RETRY_AFTER_MS };
    if (this.wanted && this.wanted !== asked) return this.compare(this.english());
    if (!this.wanted) return;
    const is = outcome(res);
    if (is.state !== 'failed') this.shown = asked;
    this.last.set({ text, is });
  }
}
