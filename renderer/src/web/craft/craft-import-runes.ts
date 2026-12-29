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
// Internal stat names the data still carries: "local maximum mods allowed + [1]".
const RAW_STAT = /^[a-z][a-z +%]*\[[-\d,]+\]$/;

// The data joins the effects of a rune with ", ", which is also inside some lines ("increased Armour, Evasion and Energy Shield"):
// only a split where every part is a line of this item counts.
function effectsOf(text: string, lines: Set<string>): Effect[] | null {
  const parts = text.split(/\n|, /).filter((t) => !RAW_STAT.test(t));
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
  return parts.length ? from(0) : null;
}

const near = (n: number): boolean => Math.abs(n) < 1e-6;

// The fewest runes whose lines add up to these ones, or null. Equal runes come first: that is how most items are socketed.
function solve(goal: Effect[], runes: Rune[], max: number): CraftSocket[] | null {
  const pick = (left: Map<string, number[]>, slots: number, used: CraftSocket[], last: number): CraftSocket[] | null => {
    const [next] = left;
    if (!next) return used;
    if (!slots) return null;
    const [key, want] = next;
    const own = runes
      .map((r, i) => ({ r, i, e: r.effects.find((x) => x.key === key) }))
      .filter(({ r, i, e }) => e && i >= last && !(r.socket.limit && used.some((s) => s.limit === r.socket.limit)))
      .sort((a, b) => Number(!even(want, a.e!.nums)) - Number(!even(want, b.e!.nums)));
    for (const { r, i } of own) {
      const rest = new Map(left);
      const fits = r.effects.every((e) => {
        const now = rest.get(e.key);
        if (!now) return !e.nums.length;
        const after = now.map((n, k) => n - e.nums[k]);
        if (after.some((n) => n < -1e-6)) return false;
        if (after.every(near)) rest.delete(e.key);
        else rest.set(e.key, after);
        return true;
      });
      // Several runes of the same line only in one order; another line starts over.
      const got = fits && pick(rest, slots - 1, [...used, r.socket], rest.has(key) ? i : 0);
      if (got) return got;
    }
    return null;
  };
  const even = (want: number[], nums: number[]): boolean => nums.length > 0 && Number.isInteger(want[0] / nums[0]) && nums.every((n, k) => near(want[k] / n - want[0] / nums[0]));
  const left = new Map(goal.map((g) => [g.key, g.nums]));
  for (let n = 1; n <= max; n++) {
    const got = pick(left, n, [], 0);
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
