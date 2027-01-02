import type { Castle, CastleFaction } from '../../../../ipc/types';
import { enemyNeighbours } from './castles-data';

// Full power of one castle by how many castles its faction holds; straight lines between the steps.
const FULL_POWER: readonly (readonly [number, number])[] = [
  [10, 8_285_714],
  [20, 4_000_000],
  [30, 1_000_000],
  [40, 700_000],
  [50, 400_000],
  [60, 300_000],
  [70, 200_000],
  [80, 100_000],
  [90, 55_000],
  [100, 10_000],
];
// At strength 0 a castle still has a tenth of its full power.
const FLOOR = 0.1;
// Points of strength per hour.
const GAIN = 0.5;
const LOSS_PER_ENEMY = 1;
const GAIN_PER_COMMANDER = 0.05;
const FULL = 0.999;

export function fullPower(castles: number): number {
  const last = FULL_POWER.length - 1;
  const n = Math.min(FULL_POWER[last][0], Math.max(FULL_POWER[0][0], castles));
  const i = Math.min(last - 1, FULL_POWER.filter(([at]) => at <= n).length - 1);
  const [n0, p0] = FULL_POWER[i];
  const [n1, p1] = FULL_POWER[i + 1];
  return p0 + ((p1 - p0) * (n - n0)) / (n1 - n0);
}

export const castlePower = (c: Castle, held: ReadonlyMap<CastleFaction, number>): number => Math.round(fullPower(held.get(c.faction) ?? 0) * (FLOOR + (1 - FLOOR) * c.strength));

export interface PowerTrend {
  // Points of strength per hour; 0 when full and not falling.
  perHour: number;
  full: boolean;
  // Hours until the strength runs out, or null when it is not falling.
  emptyIn: number | null;
}

// Every castle gains a little, loses for each enemy castle beside it, and its spare commanders give some back.
export function powerTrend(c: Castle, byIndex: Map<number, Castle>): PowerTrend {
  const enemies = enemyNeighbours(c, byIndex);
  const spare = Math.max(0, c.commanders - enemies.reduce((sum, e) => sum + e.commanders, 0));
  const perHour = GAIN - LOSS_PER_ENEMY * enemies.length + GAIN_PER_COMMANDER * spare;
  if (perHour >= 0) return c.strength >= FULL ? { perHour: 0, full: true, emptyIn: null } : { perHour, full: false, emptyIn: null };
  return { perHour, full: false, emptyIn: (c.strength * 100) / -perHour };
}

// Ring and number colour: strong, weakening, almost gone.
export const strengthColor = (s: number): string => (s >= 0.7 ? '#f3e6ca' : s >= 0.35 ? '#ffb25a' : '#ff6f52');
