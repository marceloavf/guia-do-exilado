// "Use, sell or leave?": one answer from the item's own text and, with a saved character, PoB's comparison. Pure: no Angular.
import type { CompareSlotEntry, CompareWarning, ComparePresentation } from '../background/bridge';
import type { WorthView } from './item-worth';

export type ComparedSlot = Pick<CompareSlotEntry, 'label' | 'presentation' | 'matched'>;

// What the worn item has and a fresh drop doesn't.
export type Copied = NonNullable<CompareSlotEntry['matched']>['copied'];

// off = no character or PoB to compare with; failed = tried and got no answer; noSlot = the character has nowhere to put it.
export type Comparison =
  | { state: 'off' | 'busy' | 'failed' | 'noSlot' }
  // unread = lines PoB does not read; otherSet = the weapon set not in use has an item of this kind.
  | { state: 'done'; slots: ComparedSlot[]; unread?: string[]; otherSet?: boolean };

export interface Need {
  what: 'level' | 'strength' | 'dexterity' | 'intelligence';
  value: number;
}

export type AnswerKind = 'wear' | 'wearSlight' | 'fills' | 'worn' | 'keep' | 'price' | 'maybe' | 'busy' | 'mixed' | 'same' | 'leave' | 'noSell';

// How the item stands against the equipped one. empty = nothing is there and PoB sees no gain; unsure = PoB answered, but the numbers don't settle it.
export type Versus = 'better' | 'slight' | 'mixed' | 'same' | 'empty' | 'worn' | 'worse' | 'unsure' | 'busy' | 'failed' | 'noSlot' | 'off';

export interface ItemAnswer {
  kind: AnswerKind;
  versus: Versus;
  // The slot where the item does best, with the numbers that gave the answer.
  slot: ComparedSlot | null;
  // Not empty = the answer holds with these on it too, as the worn one has them.
  copied: Copied;
  // Who has a line that PoB does not count and that changes the answer.
  uncounted: 'item' | 'mine' | '';
  // It lost only to the weapon set in use.
  otherSet: boolean;
  // What the game says is missing to wear it.
  needs: Need[];
  // Attributes that the swap itself takes away.
  lost: CompareWarning[];
  // The saved character lacks what the game already accepts: it is an old one.
  behind: boolean;
  sells: WorthView['worth'];
  // Better than the equipped one and worth pricing too.
  alsoSells: boolean;
}

export interface ItemFacts {
  worth: WorthView['worth'];
  needs: Need[];
  // Some modifier could not be translated: PoB did not count it.
  partial?: boolean;
  // The price of this unique is on its way: only a gain can answer before it.
  pricing?: boolean;
}

const ATTRS: Readonly<Record<string, Need['what']>> = { Str: 'strength', Dex: 'dexterity', Int: 'intelligence' };
const UNMET_LEVEL = /\bLevel:? (\d+) \(unmet\)/;
const UNMET_ATTR = /(\d+) \(unmet\) (Str|Dex|Int)|\b(Str|Dex|Int)[a-z]*: (\d+) \(unmet\)/g;

// The game marks what the character doesn't meet right now; the saved character may be an old one.
export function unmetNeeds(englishText: string): Need[] {
  const needs: Need[] = [];
  for (const line of englishText.split('\n')) {
    if (!/^(Requires:|Level:|Str|Dex|Int)/.test(line)) continue;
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

// Of the lines PoB does not read, the ones worth a lot of damage.
const MATTERS = /additional (projectile|arrow)s?\b|maximum number of (elemental infusions|summoned totems)/i;

const isEmpty = (p: ComparePresentation): boolean => !!p.compared_against && !p.compared_against.name;
const change = (p: ComparePresentation, key: string): number => p.rows.find((r) => r.key === key)?.percent_delta ?? 0;
const isGood = (versus: Versus): boolean => versus === 'better' || versus === 'slight';

function versusOf(p: ComparePresentation): Versus {
  const [damage, life] = [change(p, 'primary_offense'), change(p, 'ehp')];
  const bigLoss = Math.min(damage, life) <= -BIG_PCT;
  const pays = (1 + damage / 100) * (1 + life / 100) >= 1;
  // A lost resistance, mana or Spirit holds the verdict down, and one rune may fix it.
  const heldBack = (p.gain_score ?? 0) >= UPGRADE_SCORE || (Math.max(damage, life) >= BIG_PCT && pays);
  const verdict = p.once_worn?.verdict ?? p.verdict;
  // PoB leaves on the skills that Spirit no longer pays for, so the gain is not all there.
  const spiritShort = !!p.warnings?.some((w) => w.code === 'SPIRIT_SHORTAGE_UNVERIFIED');
  if (spiritShort && (verdict === 'MEANINGFUL_UPGRADE' || verdict === 'MINOR_UPGRADE')) return 'mixed';
  if (verdict === 'MEANINGFUL_UPGRADE') return 'better';
  // Any real loss turns PoB's verdict down to "minor", also when the gain is several times larger.
  const wins = !!p.conflict && Math.max(damage, life) >= BIG_PCT && change(p, 'worst_max_hit') > -BIG_PCT;
  if (verdict === 'MINOR_UPGRADE') return bigLoss ? 'mixed' : wins ? 'better' : 'slight';
  if (verdict === 'SIDEGRADE') return bigLoss && !pays ? 'worse' : p.conflict || heldBack ? 'mixed' : isEmpty(p) ? 'empty' : 'same';
  if (WORSE.has(verdict)) return heldBack && !(bigLoss && !pays) ? 'mixed' : 'worse';
  return 'unsure';
}

// PoB also tries a second copy of a ring or jewel the character already wears.
const isWorn = ({ compared_against: mine, item_name, base_type, rows }: ComparePresentation): boolean =>
  !!mine?.name && mine.name === item_name && mine.base_type === base_type && rows.length > 0 && rows.every((r) => Math.abs(r.percent_delta ?? r.absolute_delta) < 0.05);

const lostOf = (p: ComparePresentation): CompareWarning[] => p.once_worn?.lost ?? [];

const BEST_FIRST: Versus[] = ['better', 'slight', 'mixed', 'empty', 'same', 'unsure', 'worse'];

interface Judged {
  slot: ComparedSlot | null;
  versus: Versus;
  copied: Copied;
}

// As the item is and, when that is no gain, as it would be with what the worn one has.
function judge({ label, presentation, matched }: ComparedSlot): Judged {
  const versus = versusOf(presentation);
  const fair = matched ? versusOf(matched) : versus;
  if (!matched || isGood(versus) || BEST_FIRST.indexOf(fair) >= BEST_FIRST.indexOf(versus)) return { slot: { label, presentation }, versus, copied: [] };
  return { slot: { label, presentation: matched }, versus: fair, copied: matched.copied };
}

// Smaller is better. PoB's score saturates, so the numbers themselves break a tie.
function rankOf({ slot, versus, copied }: Judged): number[] {
  const p = slot!.presentation;
  // A gain with a condition (an attribute to make up for, quality or runes to put on) comes after a clean one and before a mix.
  const condition = isGood(versus) && copied.length + lostOf(p).length > 0;
  return [condition ? 1.5 : BEST_FIRST.indexOf(versus), -(p.once_worn?.score ?? p.score ?? 0), -(1 + change(p, 'primary_offense') / 100) * (1 + change(p, 'ehp') / 100)];
}

// PoB recommends the slot with the fewest side effects; here the one with the most to gain answers.
function bestSlot(slots: ComparedSlot[]): Judged {
  const worn = slots.find((s) => isWorn(s.presentation));
  if (worn) return { slot: worn, versus: 'worn', copied: [] };
  const byRank = (a: Judged, b: Judged): number => {
    const other = rankOf(b);
    return rankOf(a).map((x, i) => x - other[i]).find(Boolean) ?? 0;
  };
  return slots.map(judge).sort(byRank)[0] ?? { slot: null, versus: 'failed', copied: [] };
}

export function itemAnswer({ worth: sells, needs, partial, pricing }: ItemFacts, comparison: Comparison): ItemAnswer {
  const done = comparison.state === 'done' ? comparison : null;
  const best: Judged = comparison.state === 'done' ? bestSlot(comparison.slots) : { slot: null, versus: comparison.state, copied: [] };
  const p = best.slot?.presentation;
  // What PoB did not count can only make the item better, or the worn one.
  const noGain = /^(worse|same|empty)$/.test(best.versus);
  const uncounted = (isGood(best.versus) || best.versus === 'mixed') && p?.compared_against?.unread?.length ? 'mine' : noGain && done?.unread?.some((l) => MATTERS.test(l)) ? 'item' : '';
  const versus = uncounted === 'mine' ? 'mixed' : uncounted || (partial && noGain) ? 'unsure' : best.versus;
  const worth = partial && sells === 'no' ? 'maybe' : sells;
  const otherSet = versus === 'worse' && !!done?.otherSet;
  const lost = p ? lostOf(p) : [];
  const answer = (kind: AnswerKind): ItemAnswer => ({
    kind,
    versus,
    slot: best.slot,
    copied: best.copied,
    uncounted,
    otherSet,
    needs,
    lost,
    behind: !!p?.once_worn?.behind && !needs.length,
    sells: worth,
    alsoSells: worth === 'yes' && !pricing && kind !== 'price',
  });
  if (isGood(versus) && (needs.length || lost.length || best.copied.length)) return answer('keep');
  if (isGood(versus)) return answer(p && isEmpty(p) ? 'fills' : versus === 'slight' ? 'wearSlight' : 'wear');
  if (pricing) return answer('busy');
  if (worth === 'yes') return answer('price');
  // "Leave it" never shows before the comparison ends.
  if (versus === 'busy') return answer('busy');
  if (versus === 'mixed') return answer('mixed');
  if (worth === 'maybe') return answer('maybe');
  if (versus === 'worn') return answer('worn');
  if (versus === 'empty') return answer('fills');
  if (versus === 'same') return answer('same');
  return answer(versus === 'worse' && !otherSet ? 'leave' : 'noSell');
}
