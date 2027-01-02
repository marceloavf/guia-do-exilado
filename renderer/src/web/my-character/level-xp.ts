// What the last completed level took, from Client.txt. Pure.
import type { LastLevel } from '../../../../ipc/types';
import { areaKind, isInsideMap } from '../map-check/session-core';

// Total experience at the start of each level (poe2db.tw/us/Experience).
const TOTAL_XP = [
  0, 525, 1760, 3781, 7184, 12186, 19324, 29377, 43181, 61693, 85990, 117506, 157384, 207736, 269997, 346462, 439268, 551295, 685171, 843709,
  1030734, 1249629, 1504995, 1800847, 2142652, 2535122, 2984677, 3496798, 4080655, 4742836, 5490247, 6334393, 7283446, 8348398, 9541110, 10874351,
  12361842, 14018289, 15859432, 17905634, 20171471, 22679999, 25456123, 28517857, 31897771, 35621447, 39721017, 44225461, 49176560, 54607467,
  60565335, 67094245, 74247659, 82075627, 90631041, 99984974, 110197515, 121340161, 133497202, 146749362, 161191120, 176922628, 194049893,
  212684946, 232956711, 255001620, 278952403, 304972236, 333233648, 363906163, 397194041, 433312945, 472476370, 514937180, 560961898, 610815862,
  664824416, 723298169, 786612664, 855129128, 929261318, 1009443795, 1096169525, 1189918242, 1291270350, 1400795257, 1519130326, 1646943474,
  1784977296, 1934009687, 2094900291, 2268549086, 2455921256, 2658074992, 2876116901, 3111280300, 3364828162, 3638186694, 3932818530, 4250334444,
];

// Fewer maps than this say little about the average.
const MIN_MAPS = 5;
// Left right after entering: not a map played.
const MIN_MAP_SECS = 45;
// The game left open in one area.
const MAX_AREA_SECS = 3600;

export interface LevelSummary {
  level: number;
  maps: number;
  secs: number;
  xpPerMap: number;
}

// The class in the log against the one of the pasted code: true only when they cannot be the same character.
export function isOtherHero(log: { base: string; ascendancy: string } | null, pasted: { className?: string; ascendancy?: string } | null | undefined): boolean {
  if (!log || !pasted?.className) return false;
  const ascendancy = /^none$/i.test(pasted.ascendancy ?? '') ? '' : pasted.ascendancy;
  return log.base !== pasted.className || (!!log.ascendancy && !!ascendancy && log.ascendancy !== ascendancy);
}

export const xpOfLevel = (level: number): number => (TOTAL_XP[level] ?? 0) - (TOTAL_XP[level - 1] ?? 0);

export function levelSummary(last: LastLevel | null): LevelSummary | null {
  const xp = last ? xpOfLevel(last.level) : 0;
  if (!last || xp <= 0) return null;
  // The same map entered again (portal, hideout in between) has the same seed.
  const maps = new Map<string, number>();
  let current = '';
  for (const { areaId, seed, secs } of [...(last.started ? [last.started] : []), ...last.areas]) {
    if (areaKind(areaId) !== 'map') {
      current = '';
      continue;
    }
    if (!isInsideMap(areaId) || !current) current = `${areaId}|${seed}`;
    maps.set(current, (maps.get(current) ?? 0) + Math.min(secs, MAX_AREA_SECS));
  }
  const played = [...maps].filter(([, secs]) => secs >= MIN_MAP_SECS);
  // The first and the last map only have a part of theirs in this level: together they count as one.
  const first = last.started ? `${last.started.areaId}|${last.started.seed}` : '';
  const count = played.filter(([key]) => key !== first).length;
  if (count < MIN_MAPS) return null;
  return { level: last.level, maps: count, secs: played.reduce((sum, [, secs]) => sum + secs, 0), xpPerMap: xp / count };
}
