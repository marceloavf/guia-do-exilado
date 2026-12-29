import type { ItemMod, ModPart, ParsedItem } from '../../parser/item-parser';
import { catalystMaterials, dataFor, defaultSockets, essenceRow, newUid, rareCap, sideMax, tierMap, tierOf, unrevealedMod, variantOf } from './craft-engine';
import type { CraftBase, CraftClassData, CraftItem, CraftMod, CraftRow, CraftSocket, Rarity } from './craft-types';

const RANGE = /\(([+-]?\d+(?:\.\d+)?)[—–-]([+-]?\d+(?:\.\d+)?)\)/g;
const RARITY: Record<string, Rarity> = { Normal: 'normal', Magic: 'magic', Rare: 'rare' };

export interface ImportResult {
  item: CraftItem;
  // Explicit modifiers that matched no row of this class (left out of the item).
  missed: number;
  // How far the base is from the copied item (0 = the same).
  off: number;
}

// Classes that may hold this base: same item class title, or the base itself for jewels ("Ruby").
export function importCandidates(p: Pick<ParsedItem, 'itemClass' | 'base'>, classes: { slug: string; title: { en: string } }[]): string[] {
  const cls = p.itemClass.trim().toLowerCase();
  const base = p.base.trim().toLowerCase();
  return classes.filter((c) => c.title.en.toLowerCase() === cls || c.title.en.toLowerCase() === base).map((c) => c.slug);
}

export const canImport = (p: ParsedItem): boolean => !!RARITY[p.rarity] && !!p.base;

// Tablets, waystones, relics and flasks have no class in the simulator.
export const canSimulate = (p: ParsedItem, classes: Parameters<typeof importCandidates>[1]): boolean => canImport(p) && importCandidates(p, classes).length > 0;

const partText = (p: ModPart): string => p.text ?? p.shown ?? String(p.value ?? '');
const lineText = (l: ModPart[]): string => l.map(partText).join('');
// Tiers and ranges are the ones before a catalyst's bonus.
const ownLines = (m: ItemMod): ModPart[][] => m.baseLines ?? m.lines;
const modLine = (m: ItemMod): string => ownLines(m).map(lineText).join('\n');
const lineKey = (m: ItemMod): string => modLine(m).replace(/\d+(?:\.\d+)?/g, '#');
const numbers = (t: string): string => (t.match(/\d+(?:\.\d+)?/g) ?? []).map(Number).join();
const rolled = (m: ItemMod): number[] => ownLines(m).flat().filter((p) => p.min !== undefined && p.value !== undefined).map((p) => p.value!);

function fits(row: CraftRow, m: ItemMod): boolean {
  const vals = rolled(m);
  const rs = [...row.en.matchAll(RANGE)].map((x) => [Number(x[1]), Number(x[2])]);
  if (!rs.length) return numbers(row.en) === numbers(modLine(m));
  if (rs.length !== vals.length) return false;
  return rs.every(([a, b], i) => vals[i] >= Math.min(a, b) && vals[i] <= Math.max(a, b));
}

// Prefers a row whose ranges hold the rolled values in any source, then falls back to the first source with that line.
function pickRow(m: ItemMod, data: CraftClassData, ilvl: number, tm: Map<string, number>): CraftRow | null {
  const gen = m.kind === 'prefix' ? 1 : m.kind === 'suffix' ? 2 : 0;
  if (!gen) return null;
  const key = lineKey(m);
  const essences = data.essences.map((r) => essenceRow(r, data));
  const crafted = [data.alloys ?? [], data.liquids ?? []];
  const others = (data.sources ?? []).map((s) => s.rows);
  const sources = m.origin === 'desecrated' ? [data.desecrated, data.mods, ...others] : m.origin === 'essence' || m.origin === 'crafted' ? [essences, ...crafted, data.mods] : [data.mods, data.desecrated, essences, ...others, ...crafted];
  const lists = sources.map((list) => list.filter((r) => r.gen === gen && variantOf(r) === key)).filter((rows) => rows.length);
  for (const rows of lists) {
    const hit = rows.find((r) => m.tier && tierOf(tm, r) === m.tier && fits(r, m)) ?? rows.find((r) => fits(r, m));
    if (hit) return hit;
  }
  const rows = lists[0];
  if (!rows) return null;
  return rows.find((r) => m.tier && tierOf(tm, r) === m.tier) ?? [...rows].filter((r) => r.lvl <= ilvl).sort((a, b) => b.lvl - a.lvl)[0] ?? rows[0];
}

// The game allows one desecrated modifier: a second one is kept as a normal modifier. Reforged items have several fractured ones.
function toMod(m: ItemMod, row: CraftRow, mods: CraftMod[]): CraftMod {
  const vals = rolled(m);
  const ranges = [...row.en.matchAll(RANGE)];
  const desecrated = m.origin === 'desecrated' && !mods.some((x) => x.src === 'desecrated');
  const src: CraftMod['src'] = desecrated ? 'desecrated' : m.origin === 'essence' || m.origin === 'crafted' ? 'essence' : 'explicit';
  return {
    uid: newUid(),
    row,
    vals: vals.length === ranges.length ? vals : ranges.map((x) => Math.round((Number(x[1]) + Number(x[2])) / 2)),
    src,
    fractured: m.origin === 'fractured' && !desecrated,
  };
}

const bare = (t: string): string => t.toLowerCase().replace(/^(grants skill: )level \d+ /, '$1').replace(RANGE, '0').replace(/[+-]?\d+(?:\.\d+)?/g, '#').replace(/\s+/g, ' ').trim();
const DEFENCES = ['Armour', 'Evasion Rating', 'Energy Shield'];

// A name can belong to several bases (Two-Stone Ring, the Runemastered ones). The implicit, the kind of defence and the attributes asked
// for tell them apart; a property modifiers can raise (damage, amount of defence) only breaks a tie.
function baseOff(p: ParsedItem, b: CraftBase): number {
  const own = new Set(p.mods.flatMap((m) => m.lines.map(lineText).filter((t) => m.kind === 'implicit' || /^Grants Skill: /.test(t)).map(bare)));
  const lines = b.implicit.filter((l) => !/hidden/i.test(l)).map(bare);
  const props = new Map(b.props.map((l) => [l.slice(0, l.indexOf(': ')), numbers(l)]));
  const shown = new Map(p.properties.map((x) => [x.label, numbers(x.value)]));
  const attr = (a: string): string => new RegExp(`(\\d+) ${a}`).exec(b.req)?.[1] ?? '';
  const wrong = lines.filter((l) => !own.has(l)).length + [...own].filter((l) => !lines.includes(l)).length + DEFENCES.filter((d) => props.has(d) !== shown.has(d)).length + ['Str', 'Dex', 'Int'].filter((a) => attr(a) !== (p.attrs.find((x) => x.label === a)?.value ?? '')).length;
  return wrong * 100 + [...props].filter(([k, v]) => shown.has(k) && shown.get(k) !== v).length;
}

// "Quality (Life Modifiers): +20%"
function catalysed(p: ParsedItem, data: CraftClassData): CraftItem['quality'] {
  for (const x of p.properties) {
    const word = /^Quality \((\w+) Modifiers\)$/.exec(x.label)?.[1].toLowerCase();
    const kind = word && catalystMaterials(data).find((c) => c.quality!.startsWith(word))?.quality;
    if (kind) return { kind, value: Number(numbers(x.value)) };
  }
  return undefined;
}

const times = (text: string, n: number): string => text.replace(/\d+(?:\.\d+)?/g, (x) => String(Math.round(Number(x) * n * 100) / 100));

// The copy has the text of what is socketed, not the names; equal ones come added up in one line.
function socketedIn(p: ParsedItem, data: CraftClassData, sockets: number): CraftSocket[] {
  const out: CraftSocket[] = [];
  for (const text of p.mods.filter((m) => m.kind === 'rune').flatMap((m) => m.lines.map(lineText)))
    for (let n = 1; n <= sockets - out.length; n++) {
      const found = data.sockets?.find((s) => (n === 1 || !s.limit) && [s.en, s.en.split(', ')[0]].some((line) => times(line, n) === text));
      if (!found) continue;
      out.push(...Array<CraftSocket>(n).fill(found));
      break;
    }
  return out;
}

// Builds the simulator item from a copied item: base, item level, rarity, sockets and every modifier found in the class data.
export function importItem(p: ParsedItem, cls: CraftClassData): ImportResult | null {
  const [base] = cls.bases.filter((b) => b.name === p.base).sort((a, b) => baseOff(p, a) - baseOff(p, b));
  const rarity = RARITY[p.rarity];
  if (!base || !rarity) return null;
  const data = dataFor(cls, base);
  const ilvl = p.itemLevel ?? 82;
  const tm = tierMap(data);
  const cap = rareCap(data);
  const rowOf = new Map(p.mods.map((m) => [m, pickRow(m, data, ilvl, tm)]));
  const sockets = Math.max((p.sockets ?? '').split(/\s+/).filter(Boolean).length, 0) || defaultSockets(data);
  const socketed = socketedIn(p, data, sockets);
  const found = [...rowOf].flatMap(([m, row]) => (row ? [toMod(m, row, [])] : []));
  // Some bases, runes and modifiers hold more on one side ("+2 Prefix Modifiers allowed").
  const sideCap = (gen: 1 | 2): number => sideMax({ slug: data.slug, base, ilvl, rarity: 'rare', mods: found, sockets, socketed, cap }, gen);
  const mods: CraftMod[] = [];
  const enchants = p.mods.flatMap((m) => {
    const rows = m.kind === 'enchant' ? (data.sources ?? []).filter((s) => s.id === 'corrupted' || s.id === 'sacrifice').flatMap((s) => s.rows.filter((r) => variantOf(r) === lineKey(m))) : [];
    const row = rows.find((r) => fits(r, m)) ?? rows[0];
    return row ? [toMod(m, row, [])] : [];
  });
  let missed = 0;
  for (const m of p.mods) {
    if (m.kind !== 'prefix' && m.kind !== 'suffix') continue;
    // A desecrated modifier the player has not revealed yet has no text, but takes a place.
    if (p.veiled && !m.lines.length) {
      const gen = m.kind === 'prefix' ? 1 : 2;
      if (mods.filter((x) => x.row.gen === gen).length < sideCap(gen)) mods.push(unrevealedMod(gen));
      else missed++;
      continue;
    }
    const row = rowOf.get(m);
    // Never more modifiers on a side than a rare item holds.
    if (!row || mods.some((x) => x.row.fam === row.fam) || mods.filter((x) => x.row.gen === row.gen).length >= sideCap(row.gen)) {
      missed++;
      continue;
    }
    mods.push(toMod(m, row, mods));
  }
  const quality = catalysed(p, data);
  const magicFits = mods.length <= 2 && ([1, 2] as const).every((g) => mods.filter((x) => x.row.gen === g).length <= 1);
  return {
    item: { slug: data.slug, base, ilvl, rarity: rarity === 'magic' && !magicFits ? 'rare' : rarity, mods, sockets, socketed, cap, corrupted: p.corrupted || undefined, ...(enchants.length ? { enchants } : {}), ...(quality ? { quality } : {}), sanctified: p.sanctified || undefined },
    missed,
    off: baseOff(p, base),
  };
}
