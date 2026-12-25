// What a unique usually costs, from the poe.ninja lists the Economy tab shows. Never a search on the trade site.
import { bridge } from '../background/bridge';
import { fold } from '../economy/economy-history';
import { uniquePrice } from '../economy/economy-trade';
import type { I18n } from '../i18n/i18n';
import { canonicalClass } from '../price-check/filters/item-classes';
import { DIV_FROM } from '../price-check/trade/listing-rows';

export interface UniquePrice {
  div: number;
  // null = the list came without the value of the Exalted.
  ex: number | null;
}

export interface UniqueName {
  itemClass: string;
  name: string;
  base: string;
}

type PriceList = Pick<NonNullable<Extract<Awaited<ReturnType<typeof bridge.price.ninja>>, { ok: true }>['data']>, 'lines' | 'rates'>;

// Below this the price check is rarely worth the click. The roll or a rare version may still change it, so it is never "leave it".
const CHEAP_EX = 1;

export const isCheap = (price: UniquePrice | null): boolean => price?.ex != null && price.ex < CHEAP_EX;

export function uniqueList(copiedClass: string): string {
  const itemClass = canonicalClass(copiedClass);
  if (/^(Rings|Amulets|Belts)$/.test(itemClass)) return 'UniqueAccessories';
  if (itemClass === 'Jewels') return 'UniqueJewels';
  return /Armours$|Shields$|^(Helmets|Gloves|Boots|Bucklers|Targes|Foci|Quivers)$/.test(itemClass) ? 'UniqueArmours' : 'UniqueWeapons';
}

export function priceIn(list: PriceList, { name, base }: UniqueName): UniquePrice | null {
  const rows = Object.values(list.lines).flatMap((l) => (fold(l.name) === fold(name) ? [{ div: l.value, base: l.base ?? '' }] : []));
  // The same unique on a Runeforged base costs a hundred times more: the price of the plain one says nothing about it.
  const row = /^(Runeforged|Runemastered) /i.test(base) ? rows.find((r) => r.base === base) : uniquePrice(rows, base);
  const exalted = list.rates['exalted'];
  return row && row.div > 0 ? { div: row.div, ex: exalted ? row.div * exalted : null } : null;
}

export async function loadUniquePrice(item: UniqueName, league: string): Promise<UniquePrice | null> {
  const reply = await bridge.price.ninja(league, uniqueList(item.itemClass)).catch(() => null);
  return reply?.ok && reply.data ? priceIn(reply.data, item) : null;
}

export function uniquePriceText(i18n: I18n, { div, ex }: UniquePrice): string {
  const inDiv = ex === null || div >= DIV_FROM;
  const n = inDiv ? div : ex;
  const amount = n.toLocaleString(i18n.locale(), n < 1 ? { maximumSignificantDigits: 1 } : { maximumFractionDigits: n < 10 ? 1 : 0 });
  return `${amount} ${i18n.t(inDiv ? 'price.currency.divine' : 'price.currency.exalted')}`;
}
