// What the sell rules (item-worth.ts) need from the Craft table of a class. Pure: no Angular.
import type { CraftClassData, CraftRow } from '../craft/craft-types';
import { avgRange, num } from '../price-check/filters/util';
import { buildIndex, lineKey, type TierIndex } from './mod-tiers';

export const USUAL_QUALITY = 20;

export interface WorthTable {
  index: TierIndex;
  // Lines that only the league mechanics give (Bloodmark, Genesis Tree and the like).
  league: ReadonlySet<string>;
  // What the Orb of Sacrifice adds to a corrupted item.
  sacrifice: TierIndex;
  // Damage per second of the best base of a weapon class; 0 = not a weapon.
  dps: number;
}

const CORRUPTED = new Set(['corrupted', 'sacrifice']);
// These have up to four times the damage of the other bases, so a poor item on one would set the bar.
const RUNIC = /^Rune(forged|mastered) /;

const linesOf = (rows: readonly CraftRow[]): string[] => rows.flatMap((r) => r.en.split('\n').map(lineKey));

function baseDps(props: readonly string[]): number {
  const speed = num(props.find((p) => p.startsWith('Attacks per Second:'))) ?? 0;
  const sum = (re: RegExp): number => props.filter((p) => re.test(p)).reduce((n, p) => n + avgRange(p), 0);
  return (sum(/^Physical Damage:/) * (1 + USUAL_QUALITY / 100) + sum(/^(Fire|Cold|Lightning|Chaos) Damage:/)) * speed;
}

export function worthTable(d: CraftClassData): WorthTable {
  const own = [...d.mods, ...(d.desecrated ?? [])];
  const sources = d.sources ?? [];
  const league = sources.filter((s) => !CORRUPTED.has(s.id));
  const usual = new Set(linesOf([...own, ...(d.essences ?? []), ...(d.alloys ?? [])]));
  return {
    // Apart from each other: a league modifier must not add tiers to the ladder of the normal one.
    index: buildIndex([own, d.alloys ?? [], ...league.map((s) => s.rows)]),
    league: new Set(linesOf(league.flatMap((s) => s.rows)).filter((key) => !usual.has(key))),
    sacrifice: buildIndex(sources.filter((s) => s.id === 'sacrifice').map((s) => s.rows)),
    dps: Math.max(0, ...d.bases.filter((b) => !RUNIC.test(b.name)).map((b) => baseDps(b.props))),
  };
}
