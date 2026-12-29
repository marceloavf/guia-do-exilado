// The price note of an item for sale ("Note: ~b/o 10 divine") is searched like any other line, so no token may hit it.
const CURRENCIES = [
  'divine', 'exalted', 'chaos', 'regal', 'annul', 'vaal', 'alch', 'chance', 'aug', 'transmute', 'mirror', 'gcp',
  'wisdom', 'artificers', 'whetstone', 'scrap', 'etcher', 'bauble', 'fracturing-orb', 'hinekoras-lock',
  'greater-exalted-orb', 'perfect-exalted-orb', 'greater-chaos-orb', 'perfect-chaos-orb', 'greater-regal-orb', 'perfect-regal-orb',
  'greater-orb-of-augmentation', 'perfect-orb-of-augmentation', 'greater-orb-of-transmutation', 'perfect-orb-of-transmutation',
  'lesser-jewellers-orb', 'greater-jewellers-orb', 'perfect-jewellers-orb',
];
const notes = (label: string): string[] => ['~b/o', '~price'].flatMap((kind) => CURRENCIES.map((c) => `${label}: ${kind} # ${c}`));

/** "#" marks the number, as in the modifier lines. */
export const PRICE_NOTES = { en: notes('note'), pt: notes('nota') };

export interface RegexPrice {
  max: number;
  // Id of the trade site, the same one the note uses ("chaos").
  currency: string;
}

const MAX_PRICE = 99999;
const CURRENCY_ID = /^[a-z][a-z0-9-]{0,39}$/;
// Also accepted as a price, only here to tell the names apart.
const OTHER_CURRENCIES = ['cryptic-key', 'mark-of-silas', 'transmutation-shard', 'chance-shard', 'regal-shard', 'artificers-shard'];

export function validPrice(v: unknown): RegexPrice | null {
  const o = (v ?? {}) as Partial<Record<keyof RegexPrice, unknown>>;
  if (typeof o.max !== 'number' || !(o.max >= 1) || typeof o.currency !== 'string' || !CURRENCY_ID.test(o.currency)) return null;
  return { max: Math.min(MAX_PRICE, Math.floor(o.max)), currency: o.currency };
}

// 137 → "(\d{1,2}|1[0-2]\d|13[0-7])".
function numberAtMost(n: number): string {
  const s = String(n);
  const digits = (k: number) => (k === 0 ? '' : k === 1 ? '\\d' : `\\d{${k}}`);
  const parts = s.length === 1 ? [] : [s.length === 2 ? '\\d' : `\\d{1,${s.length - 1}}`];
  for (let i = 0; i < s.length; i++) {
    const from = i === 0 ? 1 : 0;
    const to = Number(s[i]) - (i === s.length - 1 ? 0 : 1);
    if (to >= from) parts.push(s.slice(0, i) + (from === to ? String(to) : `[${from}-${to}]`) + digits(s.length - 1 - i));
  }
  return parts.length > 1 ? `(${parts.join('|')})` : parts[0];
}

function shortCurrency(id: string): string {
  const others = [...CURRENCIES, ...OTHER_CURRENCIES].filter((c) => c !== id);
  for (let n = 1; n < id.length; n++) if (!others.some((c) => c.startsWith(id.slice(0, n)))) return id.slice(0, n);
  return id;
}

/** Items for sale up to the price, only in that currency: 8 chaos → "(/o|ice) [1-8] chao" ("" with no price). */
export function priceTerm(price: RegexPrice | null | undefined): string {
  const p = validPrice(price);
  return p ? `(/o|ice) ${numberAtMost(p.max)} ${shortCurrency(p.currency)}` : '';
}
