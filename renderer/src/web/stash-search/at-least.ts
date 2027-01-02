// The stash search only knows AND and OR: an item with N of M mods has at least one of any M-N+1 of them. Tests: npm run test:mod-search.

export interface WantedTerm {
  t: string;
  // 1 prefix, 2 suffix, 0 unknown (or both).
  side: number;
}

export interface AtLeast {
  terms: string[];
  // Not everything fit: items with fewer mods can still light up, but no right one is hidden.
  loose: boolean;
}

// Past these, only some groups are tried.
const MAX_MODS = 24;
const MAX_GROUPS = 1500;
const MAX_SAMPLES = 1500;
// Rough chance ratio of an item having one more of the wanted mods: groups that drop the common misses come first.
const ONE_MORE = 0.25;
// Quotes and the space before them.
const TERM_EXTRA = 3;

const bitsOf = (mask: number): number[] => Array.from({ length: MAX_MODS }, (_, i) => i).filter((i) => mask & (1 << i));

// Every group of `size` out of `from`, or null past `max`.
function groupsOf(from: readonly number[], size: number, max: number): number[] | null {
  const out: number[] = [];
  const walk = (at: number, left: number, mask: number): boolean => {
    if (!left) return out.push(mask) <= max;
    for (let i = at; i <= from.length - left; i++) if (!walk(i + 1, left - 1, mask | (1 << from[i]))) return false;
    return true;
  };
  return walk(0, size, 0) ? out : null;
}

const windowsOf = (n: number, size: number): number[] =>
  Array.from({ length: n }, (_, from) => Array.from({ length: size }, (_v, i) => 1 << ((from + i) % n)).reduce((a, b) => a | b, 0));

// With at most `sideMax` mods on one side, the other side must bring the rest.
function sideGroups(want: readonly WantedTerm[], n: number, sideMax: number): number[] {
  const need = n - sideMax;
  if (!sideMax || need <= 0) return [];
  return [1, 2].flatMap((side) => {
    const own = want.flatMap((w, i) => (w.side === side || !w.side ? [i] : []));
    return own.length < need ? [] : (groupsOf(own, own.length - need + 1, MAX_GROUPS) ?? []);
  });
}

const withoutWider = (groups: readonly number[]): number[] => {
  const unique = [...new Set(groups)];
  return unique.filter((g) => !unique.some((o) => o !== g && (o & g) === o));
};

// What an item with too few of the mods could have.
function shortItems(count: number, n: number): { mask: number; weight: number }[] {
  const all = Array.from({ length: count }, (_, i) => i);
  const out: { mask: number; weight: number }[] = [];
  for (let size = 1; size < n; size++) {
    const masks = groupsOf(all, size, MAX_SAMPLES - out.length);
    if (!masks) break;
    out.push(...masks.map((mask) => ({ mask, weight: ONE_MORE ** size })));
  }
  return out;
}

/** `room` = characters left for these terms; `sideMax` = most prefixes (or suffixes) the item can have, 0 = unknown. */
export function atLeastTerms(want: readonly WantedTerm[], need: number, room: number, sideMax = 0): AtLeast {
  const n = Math.max(1, Math.min(want.length, need));
  const any = { terms: [want.map((w) => w.t).join('|')], loose: n > 1 };
  if (n === 1 || want.length > MAX_MODS) return any;
  const all = want.map((_, i) => i);
  const size = want.length - n + 1;
  const exact = groupsOf(all, size, MAX_GROUPS);
  const groups = withoutWider([...sideGroups(want, n, sideMax), ...(exact ?? windowsOf(want.length, size))]);
  const text = (g: number) => bitsOf(g).map((i) => want[i].t).join('|');
  const options = groups.map((mask) => ({ mask, t: text(mask) }));
  const length = (list: readonly { t: string }[]) => list.reduce((sum, o) => sum + o.t.length + TERM_EXTRA, 0);
  if (exact && length(options) <= room) return { terms: options.map((o) => o.t), loose: false };

  const chosen: typeof options = [];
  let left = shortItems(want.length, n);
  let free = room;
  for (;;) {
    let best: (typeof options)[number] | null = null;
    let bestScore = 0;
    for (const o of options) {
      const cost = o.t.length + TERM_EXTRA;
      if (cost > free) continue;
      const score = left.reduce((sum, s) => (s.mask & o.mask ? sum : sum + s.weight), 0) / cost;
      if (score > bestScore) [best, bestScore] = [o, score];
    }
    if (!best) break;
    const { mask, t } = best;
    chosen.push(best);
    free -= t.length + TERM_EXTRA;
    left = left.filter((s) => s.mask & mask);
  }
  return chosen.length ? { terms: chosen.map((o) => o.t), loose: true } : any;
}
