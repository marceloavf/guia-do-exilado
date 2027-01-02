import type { Castle, CastleFaction, CastleWarHistory } from '../../../../ipc/types';
import { FACTIONS } from './castles-data';

export const HOUR = 60 * 60 * 1000;
export const FACTION_IDS: readonly CastleFaction[] = FACTIONS.map((f) => f.id);

export type Counts = Record<CastleFaction, number>;
const noCounts = (): Counts => ({ Ezomyte: 0, Maraketh: 0, Karui: 0 });

// One faction's time in a castle. faction null = destroyed, nobody holds it; to null = still going.
export interface Hold {
  from: number;
  to: number | null;
  faction: CastleFaction | null;
  account: string;
  // Every account that had it in that time, oldest first; `account` is the last one.
  owners: { from: number; account: string }[];
}

export interface Take {
  at: number;
  index: number;
  faction: CastleFaction;
  account: string;
  fromFaction: CastleFaction;
  fromAccount: string;
  // How long the previous faction had it.
  held: number;
}

export interface WarLog {
  start: number;
  end: number;
  places: { index: number; x: number; y: number }[];
  holds: Map<number, Hold[]>;
  // Oldest first.
  takes: Take[];
  // Castles per faction from each moment on, oldest first; the first entry is the start.
  steps: { at: number; counts: Counts }[];
}

type Change = { at: number; index: number; faction: CastleFaction | null; account: string };

// The saved history plus what the app's own newer reading of the war shows.
export function warLog(h: CastleWarHistory, live: readonly Castle[], destroyed: readonly { index: number }[], readAt: number): WarLog {
  const saved = build(h, h.changes);
  const newer = liveChanges(saved.holds, live, destroyed, readAt);
  // Built again with both in time order: a capture the server missed can be older than its last change.
  const { holds, takes, steps } = newer.length ? build(h, [...h.changes, ...newer]) : saved;
  const known = new Set(h.places.map((p) => p.index));
  const places = [...h.places, ...live.filter((c) => !known.has(c.index)).map(({ index, x, y }) => ({ index, x, y }))];
  return { start: h.start, end: Math.max(h.updated, readAt, steps.at(-1)!.at), places, holds, takes, steps };
}

function build(h: CastleWarHistory, changes: readonly Change[]): Pick<WarLog, 'holds' | 'takes' | 'steps'> {
  const holds = new Map<number, Hold[]>();
  for (const b of h.base) {
    const from = Math.min(b.captured, h.start);
    holds.set(b.index, [{ from, to: null, faction: b.faction, account: b.account, owners: [{ from, account: b.account }] }]);
  }
  const takes: Take[] = [];
  const counts = noCounts();
  for (const b of h.base) if (b.faction) counts[b.faction]++;
  const steps = [{ at: h.start, counts: { ...counts } }];
  const apply = (c: Change): void => {
    const list = holds.get(c.index) ?? [];
    const last = list.at(-1);
    // Same faction, other account: a renamed player or a comrade, not a castle taken.
    if (last && last.faction === c.faction) {
      if (last.account !== c.account) list[list.length - 1] = { ...last, account: c.account, owners: [...last.owners, { from: Math.max(c.at, last.owners.at(-1)!.from), account: c.account }] };
      return;
    }
    const at = Math.max(c.at, last?.from ?? h.start, h.start);
    if (last) list[list.length - 1] = { ...last, to: at };
    list.push({ from: at, to: null, faction: c.faction, account: c.account, owners: [{ from: at, account: c.account }] });
    holds.set(c.index, list);
    if (last?.faction && c.faction) takes.push({ at, index: c.index, faction: c.faction, account: c.account, fromFaction: last.faction, fromAccount: last.account, held: at - last.from });
    if (last?.faction) counts[last.faction]--;
    if (c.faction) counts[c.faction]++;
    steps.push({ at, counts: { ...counts } });
  };
  [...changes].sort((a, b) => a.at - b.at).forEach(apply);
  return { holds, takes, steps };
}

// An older live reading must not hand castles back: only a capture newer than the last known one counts.
function liveChanges(holds: Map<number, Hold[]>, live: readonly Castle[], destroyed: readonly { index: number }[], readAt: number): Change[] {
  const out: Change[] = [];
  for (const c of live) {
    const last = holds.get(c.index)?.at(-1);
    const at = Date.parse(c.captured);
    if (Number.isFinite(at) && (!last || ((last.faction !== c.faction || last.account !== c.account) && at > last.owners.at(-1)!.from))) out.push({ at, index: c.index, faction: c.faction, account: c.account });
  }
  for (const d of destroyed) {
    const last = holds.get(d.index)?.at(-1);
    if (last?.faction && readAt > last.from) out.push({ at: readAt, index: d.index, faction: null, account: '' });
  }
  return out;
}

export function ownersAt(log: WarLog, at: number): Map<number, CastleFaction | null> {
  const out = new Map<number, CastleFaction | null>();
  for (const [index, list] of log.holds) {
    let i = list.length - 1;
    while (i > 0 && list[i].from > at) i--;
    out.set(index, list[i].faction);
  }
  return out;
}

export function countsAt(log: WarLog, at: number): Counts {
  let lo = 0;
  let hi = log.steps.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (log.steps[mid].at <= at) lo = mid;
    else hi = mid - 1;
  }
  return log.steps[lo].counts;
}

export type WarPeriod = 'day' | 'week' | 'all';
const PERIOD_MS: Record<WarPeriod, number> = { day: 24 * HOUR, week: 7 * 24 * HOUR, all: Infinity };

// The leading faction, or null in a tie.
const leader = (c: Counts): CastleFaction | null => {
  const [a, b] = [...FACTION_IDS].sort((x, y) => c[y] - c[x]);
  return c[a] > c[b] ? a : null;
};

export interface ContestedCastle {
  index: number;
  times: number;
  // The last three to hold it, oldest first.
  hops: { faction: CastleFaction | null; ms: number; now: boolean }[];
}

export interface Taker {
  account: string;
  faction: CastleFaction;
  taken: number;
  lost: number;
  has: number;
}

export type HourLevel = 0 | 1 | 2;

export interface WarReport {
  from: number;
  to: number;
  // The history is shorter than the period asked for.
  partial: boolean;
  takes: Take[];
  now: Counts;
  before: Counts;
  leader: CastleFaction | null;
  second: CastleFaction;
  leaderChanged: boolean;
  // Castles taken in the period before this one; null when the history does not reach that far.
  previousTakes: number | null;
  leadChanges: number;
  taken: Counts;
  lost: Counts;
  takers: number;
  owners: number;
  // `rate` is per day; `seen` is false for an hour of the day the history has not covered yet.
  hours: { n: number; rate: number; level: HourLevel; seen: boolean }[];
  peakHour: number;
  contested: ContestedCastle[];
  topTakers: Taker[];
  records: {
    longest: { ms: number; index: number; faction: CastleFaction } | null;
    shortest: { ms: number; index: number; account: string } | null;
    most: { n: number; account: string; faction: CastleFaction } | null;
    busiest: { n: number; at: number } | null;
  };
}

const TOP = 6;
// Below this many captures in the busiest hour, no hour can be called contested.
const MIN_PEAK = 3;

export function warReport(log: WarLog, period: WarPeriod, hourOf: (at: number) => number = (at) => new Date(at).getHours()): WarReport {
  const span = PERIOD_MS[period];
  const from = Math.max(log.start, log.end - span);
  const takes = log.takes.filter((t) => t.at > from);
  const now = countsAt(log, log.end);
  const before = countsAt(log, from);
  const order = [...FACTION_IDS].sort((a, b) => now[b] - now[a]);
  const taken = noCounts();
  const lost = noCounts();
  for (const t of takes) {
    taken[t.faction]++;
    lost[t.fromFaction]++;
  }
  const byHour = new Array<number>(24).fill(0);
  for (const t of takes) byHour[hourOf(t.at)]++;
  const covered = hoursCovered(from, log.end, hourOf);
  // Per day: a short history passes through some hours more times than others.
  const rates = byHour.map((n, h) => n / Math.max(1, covered[h] / HOUR));
  const peak = Math.max(...rates);
  const quiet = Math.max(...byHour) < MIN_PEAK;
  const level = (n: number): HourLevel => (quiet ? 0 : n > (peak * 2) / 3 ? 2 : n > peak / 3 ? 1 : 0);
  const holdings = accountCounts(log);
  const reached = log.end - 2 * span >= log.start;
  return {
    from,
    to: log.end,
    partial: Number.isFinite(span) && log.end - span < log.start,
    takes,
    now,
    before,
    leader: leader(now),
    second: order[1],
    // Out of a tie nobody loses the lead.
    leaderChanged: !!leader(before) && leader(before) !== leader(now),
    previousTakes: reached ? log.takes.filter((t) => t.at > from - span && t.at <= from).length : null,
    leadChanges: leadChanges(log, from),
    taken,
    lost,
    takers: new Set(takes.map((t) => t.account).filter(Boolean)).size,
    owners: holdings.size,
    hours: byHour.map((n, h) => ({ n, rate: rates[h], level: level(rates[h]), seen: n > 0 || covered[h] > 0 })),
    peakHour: peak ? rates.indexOf(peak) : -1,
    contested: contested(log, takes),
    topTakers: topTakers(takes, holdings),
    records: records(log, takes, from),
  };
}

// How long each hour of the day was watched, in ms.
function hoursCovered(from: number, to: number, hourOf: (at: number) => number): number[] {
  const out = new Array<number>(24).fill(0);
  for (let at = from; at < to; ) {
    const next = Math.min(to, new Date(at).setMinutes(60, 0, 0));
    out[hourOf(at)] += next - at;
    at = next;
  }
  return out;
}

// A tie does not take the lead away from who had it.
function leadChanges(log: WarLog, from: number): number {
  let lead = leader(countsAt(log, from));
  let n = 0;
  for (const s of log.steps) {
    if (s.at <= from) continue;
    const next = leader(s.counts);
    if (!next || next === lead) continue;
    if (lead) n++;
    lead = next;
  }
  return n;
}

const groupBy = <K>(takes: readonly Take[], key: (t: Take) => K): Map<K, Take[]> => {
  const out = new Map<K, Take[]>();
  for (const t of takes) {
    const list = out.get(key(t));
    if (list) list.push(t);
    else out.set(key(t), [t]);
  }
  return out;
};

const mostFirst = <K>(groups: Map<K, Take[]>): [K, Take[]][] => [...groups].sort((a, b) => b[1].length - a[1].length || b[1].at(-1)!.at - a[1].at(-1)!.at).slice(0, TOP);

const contested = (log: WarLog, takes: readonly Take[]): ContestedCastle[] =>
  mostFirst(groupBy(takes, (t) => t.index)).map(([index, list]) => ({
    index,
    times: list.length,
    hops: log.holds.get(index)!.slice(-3).map((h) => ({ faction: h.faction, ms: (h.to ?? log.end) - h.from, now: h.to === null })),
  }));

function accountCounts(log: WarLog): Map<string, number> {
  const out = new Map<string, number>();
  for (const list of log.holds.values()) {
    const h = list.at(-1)!;
    if (h.faction && h.account) out.set(h.account, (out.get(h.account) ?? 0) + 1);
  }
  return out;
}

function topTakers(takes: readonly Take[], holdings: Map<string, number>): Taker[] {
  const lost = groupBy(takes, (t) => t.fromAccount);
  const named = takes.filter((t) => t.account);
  return mostFirst(groupBy(named, (t) => t.account)).map(([account, list]) => ({
    account,
    faction: list.at(-1)!.faction,
    taken: list.length,
    lost: lost.get(account)?.length ?? 0,
    has: holdings.get(account) ?? 0,
  }));
}

function records(log: WarLog, takes: readonly Take[], from: number): WarReport['records'] {
  const ended = takes.map((t) => ({ ms: t.held, index: t.index, faction: t.fromFaction, account: t.fromAccount, at: t.at }));
  // A reign that began before the history has its true start, but one cut short by the start does not count as short.
  const whole = ended.filter((e) => e.at - e.ms >= log.start);
  const longest = ended.reduce<(typeof ended)[number] | null>((a, b) => (a && a.ms >= b.ms ? a : b), null);
  const shortest = whole.reduce<(typeof ended)[number] | null>((a, b) => (a && a.ms <= b.ms ? a : b), null);
  const slots = groupByHour(takes);
  const busy = [...slots].reduce<[number, number] | null>((a, b) => (a && a[1] >= b[1] ? a : b), null);
  return {
    longest: longest && { ms: longest.ms, index: longest.index, faction: longest.faction },
    shortest: shortest && { ms: shortest.ms, index: shortest.index, account: shortest.account },
    most: mostAtOnce(log, from),
    busiest: busy && { at: busy[0], n: busy[1] },
  };
}

const groupByHour = (takes: readonly Take[]): Map<number, number> => {
  const out = new Map<number, number>();
  for (const t of takes) {
    // The clock's own hour, like the bars: some time zones are half an hour off.
    const slot = new Date(t.at).setMinutes(0, 0, 0);
    out.set(slot, (out.get(slot) ?? 0) + 1);
  }
  return out;
};

// The most castles one player held at the same moment, inside the period.
function mostAtOnce(log: WarLog, from: number): WarReport['records']['most'] {
  const moves: { at: number; account: string; faction: CastleFaction; d: 1 | -1 }[] = [];
  for (const list of log.holds.values())
    for (const h of list) {
      const faction = h.faction;
      if (!faction) continue;
      h.owners.forEach((o, i) => {
        const to = h.owners[i + 1]?.from ?? h.to;
        if (!o.account || (to !== null && to <= from)) return;
        moves.push({ at: Math.max(o.from, from), account: o.account, faction, d: 1 });
        if (to !== null) moves.push({ at: to, account: o.account, faction, d: -1 });
      });
    }
  // Losses first: a castle handed over in the same instant is never counted twice.
  moves.sort((a, b) => a.at - b.at || a.d - b.d);
  const held = new Map<string, number>();
  let best: WarReport['records']['most'] = null;
  for (const m of moves) {
    const n = (held.get(m.account) ?? 0) + m.d;
    held.set(m.account, n);
    if (n > (best?.n ?? 0)) best = { n, account: m.account, faction: m.faction };
  }
  return best;
}

export interface WarPoint {
  at: number;
  counts: Counts;
}

// Chart points: each is the average around its moment, so the lines read as a trend; the ends keep the exact count.
export function chartPoints(log: WarLog, from: number, to: number, n: number): WarPoint[] {
  const slot = (to - from) / (n - 1);
  return Array.from({ length: n }, (_, i) => {
    const at = from + slot * i;
    if (i === 0 || i === n - 1) return { at, counts: countsAt(log, i ? to : from) };
    const sum = noCounts();
    for (const d of [-0.4, -0.2, 0, 0.2, 0.4]) {
      const c = countsAt(log, at + d * slot);
      for (const f of FACTION_IDS) sum[f] += c[f] / 5;
    }
    return { at, counts: sum };
  });
}
