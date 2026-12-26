import type { ParsedItem } from '../../../parser/item-parser';
import { augCategoryOf } from '../filters/item-classes';
import { lineText } from '../filters/util';
import type { Augment } from '../trade/price-data.service';
import { normalizeStat, statCandidates, tradeKey } from '../trade/stat-match';

export interface RuneLine {
  key: string;
  values: number[];
}

const MAX_RUNES = 6;
const TOLERANCE = 0.01;

const isTimes = (line: number[], rune: number[], k: number): boolean => line.length === rune.length && line.every((v, i) => Math.abs(v - rune[i] * k) <= TOLERANCE);

// Fewest runes (equal or not) that add up to the line; null = none do.
function fewest(line: number[], runes: number[][], from = 0, left = MAX_RUNES): number | null {
  if (line.every((v) => Math.abs(v) <= TOLERANCE)) return 0;
  if (!left) return null;
  let best: number | null = null;
  for (let i = from; i < runes.length; i++) {
    const rest = line.map((v, n) => v - runes[i][n]);
    if (rest.some((v) => v < -TOLERANCE)) continue;
    const more = fewest(rest, runes, i, left - 1);
    if (more !== null && (best === null || more + 1 < best)) best = more + 1;
  }
  return best;
}

// One value per "#" of the text (an effect without "#" has a number too).
export const effectLine = (e: Augment['effects'][number]): RuneLine => ({ key: tradeKey(e.text), values: e.values.slice(0, (e.text.match(/#/g) ?? []).length) });

// The rune lines of the item, written like the effects of `pool` ("20% less" is "#% more" with -20). An effect the game writes in two lines counts as one.
export function runeLines(item: ParsedItem, pool: RuneLine[]): RuneLine[] {
  const keys = new Set(pool.map((e) => e.key));
  const known = (text: string) => statCandidates(text).find((c) => keys.has(c.key));
  const texts = item.mods.filter((m) => m.kind === 'rune').flatMap((m) => m.lines.map(lineText));
  const out: RuneLine[] = [];
  for (let i = 0; i < texts.length; i++) {
    const two = i + 1 < texts.length ? known(`${texts[i]}\n${texts[i + 1]}`) : undefined;
    out.push(two ?? known(texts[i]) ?? normalizeStat(texts[i]));
    if (two) i++;
  }
  return out;
}

// The game sums runes with the same effect in one line, and a rune with several effects fills several lines.
function socketedCount(item: ParsedItem, augments: Augment[]): number {
  const cats = augCategoryOf(item.itemClass);
  const pool = augments.map((a) => a.effects.filter((e) => e.cats.some((c) => cats?.includes(c))).map(effectLine));
  let lines = runeLines(item, pool.flat());
  let count = 0;
  for (const effects of pool.filter((e) => e.length > 1).sort((a, b) => b.length - a.length)) {
    for (let k = MAX_RUNES; k > 0; k--) {
      const used = effects.map((e) => lines.find((l) => l.key === e.key && isTimes(l.values, e.values, k)));
      if (used.some((l) => !l)) continue;
      lines = lines.filter((l) => !used.includes(l));
      count += k;
      break;
    }
  }
  const single = pool.flat();
  for (const line of lines) {
    // Negative effects add up the same way, turned around.
    const sign = line.values.some((v) => v < 0) ? -1 : 1;
    const turn = (values: number[]) => values.map((v) => v * sign);
    const runes = single.filter((e) => e.key === line.key && e.values.length === line.values.length).map((e) => turn(e.values)).filter((l) => l.some((v) => v > 0));
    // An unknown line, or one without a number, is one rune.
    count += (line.values.length ? fewest(turn(line.values), runes) : null) ?? 1;
  }
  return count;
}

export function emptySockets(item: ParsedItem, augments: Augment[]): number {
  // Only "S" takes runes ("J" holds jewels).
  const total = (item.sockets?.match(/S/g) ?? []).length;
  if (!item.mods.some((m) => m.kind === 'rune')) return total;
  return Math.max(0, total - socketedCount(item, augments));
}
