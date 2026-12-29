import type { ItemMod, ParsedItem } from '../../parser/item-parser';
import type { CraftClassData, CraftItem, CraftSocket } from './craft-types';

// What a copied item says about its sockets and quality. The copy has only the lines the runes give, never their names,
// and the game adds equal runes up in one line: "+36% to Cold Resistance" is two runes of 18%.

type Effect = { key: string; nums: number[] };
type Rune = { socket: CraftSocket; effects: Effect[] };

const NUMBER = /\d+(?:\.\d+)?/g;
const keyOf = (t: string): string => t.replace(NUMBER, '#').replace(/\s+/g, ' ').trim();
const numsOf = (t: string): number[] => (t.match(NUMBER) ?? []).map(Number);
const lineText = (m: ItemMod): string[] => m.lines.map((l) => l.map((p) => p.text ?? p.shown ?? String(p.value ?? '')).join(''));
// PoE2DB ends some augments with the name of a hidden stat: "+1 Suffix Modifier allowed, local maximum mods allowed + [1]".
const HIDDEN_STAT = /, (?:local|display) [^,]*\[\d+\]$/;

export function withoutHiddenStats(data: CraftClassData): CraftClassData {
  for (const s of data.sockets ?? []) {
    s.en = s.en.replace(HIDDEN_STAT, '');
    s.pt = s.pt.replace(HIDDEN_STAT, '');
  }
  return data;
}

// The data joins the effects of a rune with ", ", which is also inside some lines ("increased Armour, Evasion and Energy Shield"):
// only a split where every part is a line of this item counts.
function effectsOf(text: string, lines: Set<string>): Effect[] | null {
  const parts = text.split(/\n|, /);
  const from = (i: number): Effect[] | null => {
    if (i === parts.length) return [];
    for (let j = parts.length; j > i; j--) {
      const t = parts.slice(i, j).join(', ');
      if (!lines.has(keyOf(t))) continue;
      const rest = from(j);
      if (rest) return [{ key: keyOf(t), nums: numsOf(t) }, ...rest];
    }
    return null;
  };
  return from(0);
}

const near = (n: number): boolean => Math.abs(n) < 1e-6;

type Lines = Map<string, number[]>;

// What is left of the lines without n of this rune; null when it gives something they don't have.
function without(left: Lines, rune: Rune, n: number): Lines | null {
  const rest = new Map(left);
  for (const e of rune.effects) {
    const after = rest.get(e.key)?.map((v, k) => v - n * e.nums[k]);
    if (!after ? e.nums.length : after.some((v) => v < -1e-6)) return null;
    if (after?.every(near)) rest.delete(e.key);
    else if (after) rest.set(e.key, after);
  }
  return rest;
}

// How many of a rune with these numbers make up the whole line; 0 when no number of them does.
function copies(line: number[], nums: number[]): number {
  if (!nums.length) return 1;
  const n = Math.round(line[0] / nums[0]);
  return nums.every((v, k) => near(line[k] - n * v)) ? n : 0;
}

// The fewest runes whose lines add up to these ones, or null. Equal runes in a line come first, even when two others give
// the same in fewer sockets: that is how most items are socketed.
function solve(goal: Effect[], runes: Rune[], max: number): CraftSocket[] | null {
  const pick = (left: Lines, slots: number, used: CraftSocket[], from: number, equal: boolean): CraftSocket[] | null => {
    const [next] = left;
    if (!next) return used;
    const [key, line] = next;
    for (let i = from; i < runes.length; i++) {
      const { socket, effects } = runes[i];
      const own = effects.find((e) => e.key === key);
      const n = !own ? 0 : equal ? copies(line, own.nums) : 1;
      if (!n || n > slots || (socket.limit && (n > 1 || used.some((s) => s.limit === socket.limit)))) continue;
      const rest = without(left, runes[i], n);
      // Several runes of the same line only in one order; another line starts over.
      const got = rest && pick(rest, slots - n, [...used, ...Array<CraftSocket>(n).fill(socket)], rest.has(key) ? i : 0, equal);
      if (got) return got;
    }
    return null;
  };
  const left: Lines = new Map(goal.map((g) => [g.key, g.nums]));
  for (const equal of [true, false])
    for (let n = 1; n <= max; n++) {
      const got = pick(left, n, [], 0, equal);
      if (got) return got;
    }
  return null;
}

// Runes that explain the lines of the copy. A line nothing explains (an effect made stronger by the item) is left out.
export function runesOf(p: ParsedItem, data: CraftClassData, sockets: number): CraftSocket[] {
  const goal = [...new Map(p.mods.filter((m) => m.kind === 'rune').flatMap(lineText).map((t) => [keyOf(t), { key: keyOf(t), nums: numsOf(t) }])).values()];
  if (!goal.length || !sockets) return [];
  const lines = new Set(goal.map((g) => g.key));
  const runes = data.sockets.flatMap((socket) => {
    const effects = effectsOf(socket.en, lines);
    return effects ? [{ socket, effects }] : [];
  });
  const known = goal.filter((g) => runes.some((r) => r.effects.some((e) => e.key === g.key)));
  const all = solve(known, runes, sockets);
  if (all) return all;
  const found: CraftSocket[] = [];
  for (const g of known) {
    const only = runes.filter((r) => r.effects.every((e) => e.key === g.key));
    found.push(...(solve([g], only, sockets - found.length) ?? []));
  }
  return found;
}

const KINDS = ['life', 'mana', 'defence', 'physical', 'fire', 'cold', 'lightning', 'chaos', 'attack', 'caster', 'speed', 'attribute', 'minion'];

// Catalysts name what they raise: "Quality (Life Modifiers): +20%".
export function qualityOf(p: ParsedItem): CraftItem['quality'] {
  if (p.quality) return { value: p.quality };
  for (const { label, value } of p.properties) {
    const word = /^Quality \((.+)\)$/.exec(label)?.[1].toLowerCase();
    const kind = word && KINDS.find((k) => word.startsWith(k));
    const n = Number(/\d+/.exec(value)?.[0]);
    if (kind && n) return { kind: kind === 'defence' ? 'defences' : kind, value: n };
  }
  return undefined;
}
