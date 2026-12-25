// "Use, sell or leave?": one answer from the item's own text and, with a saved character, PoB's comparison. Pure: no Angular.
import type { CompareSlotEntry, CompareWarning, ComparePresentation } from '../background/bridge';
import type { WorthView } from './item-worth';

export type ComparedSlot = Pick<CompareSlotEntry, 'label' | 'presentation'>;

// off = no character or PoB to compare with; failed = tried and got no answer.
export type Comparison = { state: 'off' | 'busy' | 'failed' } | { state: 'done'; slots: ComparedSlot[] };

export interface Need {
  what: 'level' | 'strength' | 'dexterity' | 'intelligence';
  value: number;
}

export type AnswerKind = 'wear' | 'wearSlight' | 'fills' | 'worn' | 'keep' | 'price' | 'maybe' | 'busy' | 'mixed' | 'same' | 'leave' | 'noSell';

// How the item stands against the equipped one. empty = nothing is there and PoB sees no gain; unsure = PoB answered, but the numbers don't settle it.
export type Versus = 'better' | 'slight' | 'mixed' | 'same' | 'empty' | 'worn' | 'worse' | 'unsure' | 'busy' | 'failed' | 'off';

export interface ItemAnswer {
  kind: AnswerKind;
  versus: Versus;
  // The slot where the item does best.
  slot: ComparedSlot | null;
  // What the game says is missing to wear it.
  needs: Need[];
  // Attributes that the swap itself takes away.
  lost: CompareWarning[];
  // The saved character lacks what the game already accepts: it is an old one.
  behind: boolean;
  // Better than the equipped one and worth pricing too.
  alsoSells: boolean;
}

export interface ItemFacts {
  worth: WorthView['worth'];
  needs: Need[];
  // Some modifier could not be translated: PoB did not count it.
  partial?: boolean;
}

const ATTRS: Readonly<Record<string, Need['what']>> = { Str: 'strength', Dex: 'dexterity', Int: 'intelligence' };
const UNMET_LEVEL = /\bLevel:? (\d+) \(unmet\)/;
const UNMET_ATTR = /(\d+) \(unmet\) (Str|Dex|Int)|\b(Str|Dex|Int)[a-z]*: (\d+) \(unmet\)/g;

// The game marks what the character doesn't meet right now; the saved character may be an old one.
export function unmetNeeds(englishText: string): Need[] {
  const needs: Need[] = [];
  for (const line of englishText.split('\n')) {
    if (!/\(unmet\)/.test(line) || !/^(Requires:|Level:|Str|Dex|Int)/.test(line)) continue;
    const level = UNMET_LEVEL.exec(line);
    if (level) needs.push({ what: 'level', value: Number(level[1]) });
    for (const m of line.matchAll(UNMET_ATTR)) needs.push({ what: ATTRS[m[2] ?? m[3]], value: Number(m[1] ?? m[4]) });
  }
  return needs;
}

// PoB's score saturates: past this much damage or effective life, the size of the change decides.
const BIG_PCT = 25;
// 50 = same as the equipped one; from here on PoB calls it an upgrade.
const UPGRADE_SCORE = 53;

const WORSE = new Set(['MINOR_DOWNGRADE', 'MEANINGFUL_DOWNGRADE', 'NOT_VIABLE']);

const isEmpty = (p: ComparePresentation): boolean => !!p.compared_against && !p.compared_against.name;

function versusOf(p: ComparePresentation): Versus {
  const change = (key: string): number => p.rows.find((r) => r.key === key)?.percent_delta ?? 0;
  const [damage, life] = [change('primary_offense'), change('ehp')];
  const bigLoss = Math.min(damage, life) <= -BIG_PCT;
  const pays = (1 + damage / 100) * (1 + life / 100) >= 1;
  // A lost resistance, mana or Spirit holds the verdict down, and one rune may fix it.
  const heldBack = (p.gain_score ?? 0) >= UPGRADE_SCORE || (Math.max(damage, life) >= BIG_PCT && pays);
  const verdict = p.once_worn?.verdict ?? p.verdict;
  // PoB leaves on the skills that Spirit no longer pays for, so the gain is not all there.
  const spiritShort = !!p.warnings?.some((w) => w.code === 'SPIRIT_SHORTAGE_UNVERIFIED');
  if (spiritShort && (verdict === 'MEANINGFUL_UPGRADE' || verdict === 'MINOR_UPGRADE')) return 'mixed';
  if (verdict === 'MEANINGFUL_UPGRADE') return 'better';
  if (verdict === 'MINOR_UPGRADE') return bigLoss ? 'mixed' : 'slight';
  if (verdict === 'SIDEGRADE') return bigLoss && !pays ? 'worse' : p.conflict || bigLoss || heldBack ? 'mixed' : isEmpty(p) ? 'empty' : 'same';
  if (WORSE.has(verdict)) return heldBack && !(bigLoss && !pays) ? 'mixed' : 'worse';
  return 'unsure';
}

// PoB also tries a second copy of a ring or jewel the character already wears.
const isWorn = ({ compared_against: mine, item_name, base_type, rows }: ComparePresentation): boolean =>
  !!mine?.name && mine.name === item_name && mine.base_type === base_type && rows.length > 0 && rows.every((r) => Math.abs(r.percent_delta ?? r.absolute_delta) < 0.05);

const lostOf = (p: ComparePresentation): CompareWarning[] => p.once_worn?.lost ?? [];

const BEST_FIRST: Versus[] = ['better', 'slight', 'mixed', 'empty', 'same', 'unsure', 'worse'];

// PoB recommends the slot with the fewest side effects; here the one with the most to gain answers.
function bestSlot(slots: ComparedSlot[]): { slot: ComparedSlot | null; versus: Versus } {
  const worn = slots.find((s) => isWorn(s.presentation));
  if (worn) return { slot: worn, versus: 'worn' };
  const rank = ({ slot, versus }: { slot: ComparedSlot; versus: Versus }): number[] => {
    const p = slot.presentation;
    const good = versus === 'better' || versus === 'slight';
    return [good && lostOf(p).length ? 1.5 : BEST_FIRST.indexOf(versus), -(p.once_worn?.score ?? p.score ?? 0)];
  };
  const list = slots.map((slot) => ({ slot, versus: versusOf(slot.presentation) }));
  list.sort((a, b) => rank(a)[0] - rank(b)[0] || rank(a)[1] - rank(b)[1]);
  return list[0] ?? { slot: null, versus: 'failed' };
}

export function itemAnswer({ worth: sells, needs, partial }: ItemFacts, comparison: Comparison): ItemAnswer {
  const best = comparison.state === 'done' ? bestSlot(comparison.slots) : { slot: null, versus: comparison.state };
  // What PoB did not count can only make the item better.
  const versus = partial && /^(worse|same|empty)$/.test(best.versus) ? 'unsure' : best.versus;
  const worth = partial && sells === 'no' ? 'maybe' : sells;
  const p = best.slot?.presentation;
  const lost = p ? lostOf(p) : [];
  const better = versus === 'better' || versus === 'slight';
  const answer = (kind: AnswerKind): ItemAnswer => ({
    kind,
    versus,
    slot: best.slot,
    needs,
    lost,
    behind: !!p?.once_worn?.behind && !needs.length,
    alsoSells: worth === 'yes' && kind !== 'price',
  });
  if (better && (needs.length || lost.length)) return answer('keep');
  if (better) return answer(p && isEmpty(p) ? 'fills' : versus === 'slight' ? 'wearSlight' : 'wear');
  if (worth === 'yes') return answer('price');
  // "Leave it" never shows before the comparison ends.
  if (versus === 'busy') return answer('busy');
  if (versus === 'mixed') return answer('mixed');
  if (worth === 'maybe') return answer('maybe');
  if (versus === 'worn') return answer('worn');
  if (versus === 'empty') return answer('fills');
  if (versus === 'same') return answer('same');
  return answer(versus === 'worse' ? 'leave' : 'noSell');
}
