// Modifiers the item does not have but its class can, to search for a better copy. Pure: no Angular.
import type { ItemMod, ModPart, ParsedItem } from '../../../parser/item-parser';
import { plainText } from '../../background/plain-text';
import type { CraftRow } from '../../craft/craft-types';
import type { PriceDataService } from '../trade/price-data.service';
import { statIds } from '../trade/pathofexile-trade';
import { createStatFilters } from './create-stat-filters';
import type { AddedMod, ModStep, ModText, PricePlan, StatFilter } from './interfaces';

// own = desecrated.
export type ModRow = CraftRow & { own?: boolean };

export interface AddableMod {
  gen: 1 | 2;
  best: ModText;
  steps: ModStep[];
  any: ModText;
  stat: StatFilter;
}

export interface ModGroup {
  gen: 1 | 2;
  mods: AddableMod[];
}

// T1 leaves few listings; T3 is still a good roll.
const START_TIER = 3;
const RANGE = /\(([+-]?\d+(?:\.\d+)?)[—–-]([+-]?\d+(?:\.\d+)?)\)/g;
const NUMBER = /\d+(?:\.\d+)?/;
const MOD_RARITIES = new Set(['Normal', 'Magic', 'Rare']);

const has = (t: string): boolean => t.search(RANGE) >= 0;
const abs = (n: string): number => Math.abs(Number(n));
const bestRoll = (t: string): string => t.replace(RANGE, (_, a: string, b: string) => (abs(a) > abs(b) ? a : b));
const worstRoll = (t: string): string => t.replace(RANGE, (_, a: string, b: string) => (abs(a) > abs(b) ? b : a));
const blank = (t: string): string => (has(t) ? t.replace(RANGE, '#') : t.replace(NUMBER, '#'));
const both = (t: ModText, f: (s: string) => string): ModText => ({ en: f(t.en), pt: t.pt && f(t.pt) });

export function canAddMods(plan: PricePlan, item: ParsedItem): boolean {
  return plan.mode === 'search' && !plan.unique && !plan.gem && !item.unidentified && MOD_RARITIES.has(item.rarity);
}

function partsOf(line: string): ModPart[] {
  const parts: ModPart[] = [];
  let from = 0;
  for (const m of line.matchAll(RANGE)) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    const value = Math.abs(a) > Math.abs(b) ? a : b;
    parts.push({ text: line.slice(from, m.index) }, { value, min: a, max: b, shown: String(value) });
    from = m.index + m[0].length;
  }
  return [...parts, { text: line.slice(from) }];
}

interface Line {
  gen: 1 | 2;
  text: ModText;
  stat: StatFilter;
  // One line of a mod that has more of them.
  partial: boolean;
}

// Read exactly like a mod of the item, so the filter is the same one the item would have.
function readLines(row: ModRow, lines: ModText[], item: ParsedItem, data: PriceDataService): StatFilter | null {
  const mod: ItemMod = { kind: row.gen === 1 ? 'prefix' : 'suffix', origin: row.own ? 'desecrated' : undefined, lines: lines.map((l) => partsOf(l.en)) };
  const { stats, unmatched } = createStatFilters({ ...item, mods: [mod] }, data, 0, false);
  if (stats.length !== 1 || unmatched.length) return null;
  const [s] = stats;
  // "30% reduced" is -30 on the site: a better roll is a lower number.
  return { ...s, lowerBetter: s.lowerBetter || (s.hi ?? 0) < 0 || undefined };
}

function linesOf(row: ModRow, item: ParsedItem, data: PriceDataService): Line[] {
  const en = row.en.split('\n');
  const pt = (row.pt ?? '').split('\n');
  const texts = en.map((line, i): ModText => ({ en: line, pt: pt.length === en.length ? pt[i] : '' }));
  const whole = readLines(row, texts, item, data);
  if (whole) return [{ gen: row.gen, text: { en: row.en, pt: row.pt ?? '' }, stat: whole, partial: false }];
  if (texts.length === 1) return [];
  return texts.flatMap((text) => {
    const stat = readLines(row, [text], item, data);
    return stat ? [{ gen: row.gen, text, stat, partial: true }] : [];
  });
}

function stepsOf(lines: Line[]): ModStep[] {
  const lower = lines[0].stat.lowerBetter;
  const byValue = new Map<number, ModText>();
  for (const l of lines) {
    const at = lower ? l.stat.hi : l.stat.lo;
    if (at !== undefined && !byValue.has(at)) byValue.set(at, both(l.text, worstRoll));
  }
  return [...byValue].sort(([a], [b]) => (lower ? a - b : b - a)).map(([at, text]) => ({ at, text }));
}

function toAddable(lines: Line[]): AddableMod {
  const steps = stepsOf(lines);
  const reach = (l: Line): number => (l.stat.lowerBetter ? -(l.stat.lo ?? 0) : (l.stat.hi ?? 0));
  const top = lines.reduce((a, b) => (reach(b) > reach(a) ? b : a));
  return { gen: top.gen, best: both(top.text, bestRoll), any: both(top.text, blank), steps, stat: top.stat };
}

// One entry per search and side: the site searches the number, whatever the modifier it came from.
export function addableMods(rows: ModRow[], item: ParsedItem, data: PriceDataService, taken: StatFilter[]): AddableMod[] {
  const lines = rows.flatMap((r) => linesOf(r, item, data));
  const used = new Set(taken.flatMap((s) => (s.kind === 'stat' ? [...statIds(s), s.alt ?? ''] : [])));
  const normal = new Set(lines.filter((l) => !l.stat.origin).map((l) => l.stat.tradeId));
  const simple = new Set(lines.filter((l) => !l.partial).map((l) => l.stat.tradeId));
  const groups = new Map<string, Line[]>();
  for (const l of lines) {
    const { tradeId, alt } = l.stat;
    if (used.has(tradeId) || (alt && (used.has(alt) || normal.has(alt))) || (l.partial && simple.has(tradeId))) continue;
    const key = l.gen + '|' + tradeId;
    groups.set(key, [...(groups.get(key) ?? []), l]);
  }
  return [...groups.values()].map(toAddable);
}

export function toFilter(m: AddableMod): StatFilter {
  const added: AddedMod = { gen: m.gen, steps: m.steps, any: m.any };
  // Only the desecrated version exists on this class: one id keeps the search small.
  const base: StatFilter = { ...m.stat, key: `add:${m.gen}:${m.stat.tradeId}`, enabled: true, alt: undefined, altLocal: undefined, altTwins: undefined, anyOrigin: false, roll: undefined, score: undefined, modsAt: undefined, added };
  if (m.steps.length) return atTier(base, Math.min(START_TIER, m.steps.length));
  return { ...base, text: m.best.en, textPt: m.best.pt };
}

const bound = (s: StatFilter, at: number | null): Pick<StatFilter, 'min' | 'max'> => (s.lowerBetter ? { min: null, max: at } : { min: at, max: null });
const named = (t: ModText): Pick<StatFilter, 'text' | 'textPt'> => ({ text: t.en, textPt: t.pt });

// Tier 1 is the best; null = any value.
export function atTier(s: StatFilter, tier: number | null): StatFilter {
  const step = tier ? s.added?.steps[tier - 1] : undefined;
  if (step) return { ...s, ...bound(s, step.at), ...named(step.text), tier: tier! };
  return { ...s, min: null, max: null, tier: undefined, ...(s.added ? named(s.added.any) : {}) };
}

// The number the player typed: the tier and the text follow it.
export function atValue(s: StatFilter, typed: number | null): StatFilter {
  if (!s.added || typed === null) return atTier(s, null);
  // On a "reduced" modifier, 20 means 20% reduced.
  const at = (s.hi ?? 0) < 0 ? -Math.abs(typed) : typed;
  const i = s.added.steps.findIndex((x) => (s.lowerBetter ? at <= x.at : at >= x.at));
  const exact = s.added.steps[i];
  const single = s.added.any.en.split('#').length === 2;
  const text = exact?.at === at ? exact.text : single ? both(s.added.any, (t) => (typed < 0 && at === typed && (s.hi ?? 0) >= 0 ? t.replace(/\+?#/, String(at)) : t.replace('#', String(Math.abs(at))))) : s.added.any;
  return { ...s, ...bound(s, at), ...named(text), tier: i < 0 ? undefined : i + 1 };
}

// A normal item has no modifiers and a magic one has two: asking for its own rarity would find nothing.
export function withAdded(plan: PricePlan, added: StatFilter[]): PricePlan {
  if (!added.length) return plan;
  const { rarity } = plan.filters;
  const narrow = rarity.enabled && (rarity.value === 'normal' || rarity.value === 'magic');
  const filters = narrow ? { ...plan.filters, rarity: { enabled: true, value: 'nonunique' as const } } : plan.filters;
  return { ...plan, filters, stats: [...plan.stats, ...added] };
}

// "+119 de vida máxima" goes under V: the number and the small word before the name do not count.
const sortName = (text: string): string =>
  plainText(text)
    .replace(/[+-]?\d+(?:[.,]\d+)?%?/g, ' ')
    .trim()
    .replace(/^(?:(?:a|ao|aos|as|o|os|de|do|da|to|of)\s+)+/, '')
    .replace(/\s+/g, ' ');

export function groupMods(mods: AddableMod[], nameOf: (m: AddableMod) => string, query: string): ModGroup[] {
  const words = plainText(query).split(/\s+/).filter(Boolean);
  const found = mods
    .map((mod) => ({ mod, name: nameOf(mod) }))
    .filter(({ mod, name }) => words.every((w) => plainText(`${name} ${mod.best.en} ${mod.best.pt}`).includes(w)))
    .map((x) => ({ ...x, sort: sortName(x.name) }))
    .sort((a, b) => a.sort.localeCompare(b.sort, undefined, { numeric: true }) || b.name.localeCompare(a.name, undefined, { numeric: true }));
  return ([1, 2] as const).map((gen) => ({ gen, mods: found.filter((x) => x.mod.gen === gen).map((x) => x.mod) })).filter((g) => g.mods.length);
}
