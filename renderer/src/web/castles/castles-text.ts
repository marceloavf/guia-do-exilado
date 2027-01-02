import type { Castle } from '../../../../ipc/types';
import type { I18n } from '../i18n/i18n';
import type { PowerTrend } from './castles-power';
import { parseTime, span } from './castles-time';

export const num = (i18n: I18n, n: number): string => n.toLocaleString(i18n.locale());

// "230 mil", "2,3 mi" / "230K", "2.3M".
export const shortNum = (i18n: I18n, n: number): string => n.toLocaleString(i18n.locale(), { notation: 'compact', maximumFractionDigits: n < 1e6 ? 0 : 1 });

export const pct = (share: number): string => `${Math.round(share * 100)}%`;

export function heldFor(i18n: I18n, c: Castle, now: number): string {
  const at = parseTime(c.captured);
  return at ? span(i18n, now - at) : '—';
}

export const enemiesText = (i18n: I18n, n: number): string => (n === 0 ? i18n.t('castles.mine.noEnemies') : i18n.t(n === 1 ? 'castles.mine.enemiesOne' : 'castles.mine.enemies', { n }));

export const castlesText = (i18n: I18n, n: number): string => i18n.t(n === 1 ? 'castles.lords.one' : 'castles.lords.n', { n: num(i18n, n) });

// "+0,5%", "−2% · zera em 9 h", "cheio".
export function trendText(i18n: I18n, t: PowerTrend): string {
  if (t.full) return i18n.t('castles.power.full');
  const rate = `${t.perHour < 0 ? '−' : '+'}${Math.abs(t.perHour).toLocaleString(i18n.locale(), { maximumFractionDigits: 2 })}%`;
  if (t.emptyIn === null) return rate;
  return t.emptyIn > 0 ? `${rate} · ${i18n.t('castles.power.empty', { t: span(i18n, t.emptyIn * 60 * 60 * 1000) })}` : rate;
}
