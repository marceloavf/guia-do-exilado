// Gain of a play session: the public tabs of two readings compared, both at the prices of the last one. Values in Divine.
import type { StashItem, StashSnapshot } from '../../../../ipc/types';

export interface GainItem {
  name: string;
  icon: string;
  // Difference between the readings.
  qty: number;
  price: number;
}

export interface SessionGain {
  at: number;
  total: number;
  // Play time and maps between the two readings.
  secs: number;
  maps: number;
  exPerDiv: number;
  approx: boolean;
  // Read when the game closed.
  atClose: boolean;
  items: GainItem[];
}

export interface GainBase {
  session: string;
  secs: number;
  maps: number;
  snap: StashSnapshot;
  // Gain of before the tabs were set up for the app, in the same session.
  earlier?: SessionGain;
}

export interface GainTarget {
  id: string;
  start: number;
  end: number;
  open: boolean;
  secs: number;
  maps: number;
  // What it has counted so far.
  gain?: SessionGain;
}

const MINUTE_MS = 60_000;
// Readings come every 30 min, so an older one is from before another sitting.
const BASE_AGE_MS = 35 * MINUTE_MS;
// The reading made when the game opens may end after the session began.
const OPENING_MS = 10 * MINUTE_MS;
export const LATE_MS = 30 * MINUTE_MS;
const MAX_ITEMS = 60;
// A rate over less time than this says nothing.
const MIN_RATE_SECS = 5 * 60;
const ICON_HOSTS = ['https://web.poecdn.com/', 'https://assets.poe.ninja/'];

export const itemValue = (it: GainItem): number => it.qty * it.price;

function totals(items: readonly StashItem[], tabs: ReadonlySet<string>): Map<string, { qty: number; price: number | null; icon: string }> {
  const out = new Map<string, { qty: number; price: number | null; icon: string }>();
  for (const it of items) {
    if (!tabs.has(it.tab)) continue;
    const old = out.get(it.name);
    if (old) old.qty += it.qty;
    else out.set(it.name, { qty: it.qty, price: it.price, icon: it.icon });
  }
  return out;
}

const tabsOf = (s: StashSnapshot): Set<string> => new Set(s.items.map((i) => i.tab));
const without = (a: ReadonlySet<string>, b: ReadonlySet<string>): Set<string> => new Set([...a].filter((t) => !b.has(t)));
const sameTabs = (from: StashSnapshot, to: StashSnapshot): boolean => {
  const [a, b] = [tabsOf(from), tabsOf(to)];
  return a.size === b.size && !without(a, b).size;
};

// Tabs set up for the app, even with nothing in any of them.
const isSetUp = (s: StashSnapshot): boolean => !!s.tracked || !!s.empty?.length;

const setUpBetween = (from: StashSnapshot, to: StashSnapshot): boolean => from.league === to.league && from.account === to.account && !isSetUp(from) && isSetUp(to);

const byValue = (x: GainItem, y: GainItem): number => Math.abs(itemValue(y)) - Math.abs(itemValue(x)) || x.name.localeCompare(y.name);

function addItems(a: readonly GainItem[], b: readonly GainItem[]): GainItem[] {
  const out = new Map(a.map((it) => [it.name, it]));
  for (const it of b) out.set(it.name, { ...it, qty: it.qty + (out.get(it.name)?.qty ?? 0) });
  return [...out.values()].filter((it) => it.qty).sort(byValue);
}

// Only tabs in both readings: one made public or private in between is not a gain or a loss. Null = nothing to compare.
export function diffStash(from: StashSnapshot, to: StashSnapshot): GainItem[] | null {
  if (from.league !== to.league || from.account !== to.account) return null;
  // The tabs set up for the app are read whole, the others only in part: one kind next to the other would look like a gain.
  if (isSetUp(from) !== isSetUp(to)) return null;
  const after = tabsOf(to);
  const before = new Set([...tabsOf(from), ...(from.empty ?? []).filter((t) => after.has(t))]);
  const gone = without(before, after);
  const tabs = without(before, gone);
  if (!tabs.size) return null;
  // An emptied tab looks like a private one: what was in it and shows up in another was only moved.
  const left = totals(from.items, gone);
  const came = totals(to.items, without(after, before));
  const a = totals(from.items, tabs);
  const b = totals(to.items, tabs);
  return [...new Set([...a.keys(), ...b.keys()])]
    .flatMap((name) => {
      const old = a.get(name);
      const cur = b.get(name);
      const change = (cur?.qty ?? 0) - (old?.qty ?? 0);
      const moved = (left.get(name)?.qty ?? 0) - (came.get(name)?.qty ?? 0);
      const qty = change > 0 ? Math.max(0, change - Math.max(0, moved)) : Math.min(0, change - Math.min(0, moved));
      const price = cur?.price ?? old?.price;
      return qty && price ? [{ name, icon: cur?.icon || old?.icon || '', qty, price }] : [];
    })
    .sort(byValue);
}

// What a reading changes in a session. Null = nothing (it belongs to another sitting).
export function takeReading(s: GainTarget, snap: StashSnapshot, base: GainBase | null): { base: GainBase; gain: SessionGain | null } | null {
  const mine = base?.session === s.id ? base : null;
  if (!s.open) {
    // The game opened again: what changed in between may be from another sitting.
    if (!mine || snap.trigger === 'open' || snap.at - s.end > LATE_MS) return null;
  }
  const early = snap.at <= s.start;
  const fresh: GainBase = { session: s.id, secs: early ? 0 : s.secs, maps: early ? 0 : s.maps, snap };
  if (!mine) return snap.at >= s.start - BASE_AGE_MS ? { base: fresh, gain: null } : null;
  if (snap.at <= mine.snap.at) return null;
  if (snap.trigger === 'open' && snap.at - s.start <= OPENING_MS) return { base: fresh, gain: null };
  const items = diffStash(mine.snap, snap);
  if (!items) {
    if (!s.open) return null;
    if (!s.gain) return { base: fresh, gain: null };
    // Tabs set up in the middle: counts from here on, on top of what it had.
    if (setUpBetween(mine.snap, snap)) return { base: { ...fresh, secs: mine.secs, maps: mine.maps, earlier: s.gain }, gain: { ...s.gain, at: snap.at, approx: true } };
    // Another league, or no tab in common: a gain already counted stays.
    return null;
  }
  const { earlier } = mine;
  return {
    base: mine,
    gain: {
      at: snap.at,
      total: items.reduce((sum, it) => sum + itemValue(it), earlier?.total ?? 0),
      secs: Math.max(0, s.secs - mine.secs),
      maps: Math.max(0, s.maps - mine.maps),
      exPerDiv: snap.exPerDiv,
      approx: !!earlier || snap.approx || mine.snap.approx || !sameTabs(mine.snap, snap),
      atClose: snap.trigger === 'close',
      items: (earlier ? addItems(earlier.items, items) : items).slice(0, MAX_ITEMS),
    },
  };
}

export function gainRates(g: Pick<SessionGain, 'total' | 'secs'>): { perHour: number | null } {
  return { perHour: g.secs >= MIN_RATE_SECS ? g.total / (g.secs / 3600) : null };
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const icon = (v: unknown): string => (typeof v === 'string' && ICON_HOSTS.some((h) => v.startsWith(h)) ? v : '');

// Saved values: a damaged one is dropped instead of breaking the screen.
export function cleanGain(v: unknown): SessionGain | undefined {
  const g = v as Partial<SessionGain> | null | undefined;
  if (!g || typeof g !== 'object' || !num(g.at) || typeof g.total !== 'number' || !Number.isFinite(g.total) || !Array.isArray(g.items)) return undefined;
  const items = g.items.filter((i) => !!i && typeof i.name === 'string' && num(i.qty) !== 0 && num(i.price) > 0).map((i) => ({ name: i.name, icon: icon(i.icon), qty: i.qty, price: i.price }));
  return { at: num(g.at), total: g.total, secs: num(g.secs), maps: num(g.maps), exPerDiv: num(g.exPerDiv), approx: g.approx === true, atClose: g.atClose === true, items };
}
