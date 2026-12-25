// The words of "Use, sell or leave?": title, lines and keys of one answer. Pure: no Angular.
import type { CompareWarning } from '../background/bridge';
import type { AppConfig } from '../background/models';
import { slotLabel, stripBase, warningText } from '../compare/compare-text';
import { joinList, rowTone, summaryText } from '../compare/compare-view';
import type { I18n } from '../i18n/i18n';
import { keyLabel } from '../ui/key-label';
import type { AnswerKind, ItemAnswer, Need } from './item-answer';
import { uniquePriceText, type UniquePrice } from './item-unique-price';
import type { WorthView } from './item-worth';

type Tone = 'good' | 'sell' | 'even' | 'low';

const TONE: Readonly<Record<AnswerKind, Tone>> = {
  wear: 'good',
  wearSlight: 'good',
  fills: 'good',
  worn: 'even',
  keep: 'good',
  price: 'sell',
  maybe: 'sell',
  busy: 'low',
  mixed: 'even',
  same: 'even',
  leave: 'low',
  noSell: 'low',
};

const GAINS: ReadonlySet<AnswerKind> = new Set(['wear', 'wearSlight', 'fills', 'keep', 'mixed']);
// What the lists of gains and losses don't show.
const COSTS: ReadonlySet<string | undefined> = new Set(['RESOURCE_FAILURE', 'SPIRIT_SHORTAGE', 'SPIRIT_SHORTAGE_UNVERIFIED', 'MAIN_SKILL_INVALID']);

export interface AnswerKey {
  key: string;
  label: string;
}

export interface AnswerView {
  kind: AnswerKind;
  tone: Tone;
  title: string;
  lines: string[];
  next: AnswerKey[];
}

export interface AnswerFacts {
  // null on a unique.
  worth: WorthView | null;
  // Of a unique, when its price is known; pricing = it is on its way.
  price: UniquePrice | null;
  pricing: boolean;
  // Some modifier could not be translated.
  partial: boolean;
  slotCount: number;
  hasCharacter: boolean;
  config: Pick<AppConfig, 'hotkeys' | 'price' | 'pob'>;
}

export function answerView(i18n: I18n, a: ItemAnswer, facts: AnswerFacts): AnswerView {
  const tone = a.versus === 'empty' && a.kind === 'fills' ? 'even' : TONE[a.kind];
  return { kind: a.kind, tone, title: title(i18n, a, facts), lines: lines(i18n, a, facts).filter(Boolean), next: next(i18n, a, facts) };
}

const JEWEL_SOCKET = /^Socket \d+$/;

// A ring or a one-hand weapon has more than one place to go.
function title(i18n: I18n, a: ItemAnswer, { slotCount }: AnswerFacts): string {
  const text = i18n.t(a.kind === 'busy' && a.versus !== 'busy' ? 'answer.pricing' : 'answer.' + a.kind);
  const named = a.slot && GAINS.has(a.kind) && slotCount > 1 && !JEWEL_SOCKET.test(a.slot.label);
  return named ? `${text} · ${slotLabel(i18n, a.slot!.label)}` : text;
}

// The game has no number for the sockets of the tree: the jewel that goes out tells which one it is.
function jewelOut(i18n: I18n, a: ItemAnswer, { slotCount }: AnswerFacts): string {
  const mine = a.slot?.presentation.compared_against;
  if (!mine?.name || !GAINS.has(a.kind) || slotCount < 2 || !JEWEL_SOCKET.test(a.slot!.label)) return '';
  return i18n.t('answer.place', { name: stripBase(mine.name, mine.base_type ?? '') });
}

function lines(i18n: I18n, a: ItemAnswer, facts: AnswerFacts): string[] {
  const t = (key: string): string => i18n.t(key);
  const against = [...versusLines(i18n, a, facts.partial), ...(a.versus === 'mixed' ? a.lost.map((w) => lostText(i18n, w)) : []), a.copied.length ? i18n.t('answer.matched', { what: copiedText(i18n, a) }) : ''];
  const needs = needsText(i18n, a.needs);
  const lacks = needs && i18n.t('answer.needs', { needs });
  const list: Record<AnswerKind, () => string[]> = {
    wear: () => gains(i18n, a),
    wearSlight: () => gains(i18n, a),
    fills: () => (a.versus === 'empty' ? [t('answer.fills.same'), lacks, t('answer.noBuyer')] : gains(i18n, a)),
    worn: () => [t('answer.noBuyer')],
    keep: () => [
      needs && i18n.t('answer.keep.d', { needs }),
      a.copied.length ? i18n.t('answer.matched.better', { what: copiedText(i18n, a) }) : '',
      ...(needs ? [] : gains(i18n, a)),
      ...a.lost.map((w) => lostText(i18n, w)),
    ],
    price: () => [reasons(i18n, facts), ...against],
    maybe: () => [doubt(i18n, facts), ...against],
    busy: () => (a.versus !== 'busy' ? against : [facts.pricing ? t('answer.pricing') : facts.price ? uniqueText(i18n, facts.price) : t(a.sells === 'maybe' ? 'answer.maybeToo' : 'answer.noBuyer')]),
    mixed: () => [...against, lacks],
    same: () => [...against.slice(1), t('answer.noBuyer')],
    leave: () => [t('answer.leave.d')],
    noSell: () => [a.versus === 'off' && !facts.hasCharacter ? t('answer.noCharacter') : '', ...against],
  };
  return [...list[a.kind](), jewelOut(i18n, a, facts), a.behind && GAINS.has(a.kind) ? t('answer.behind') : '', GAINS.has(a.kind) ? sellsToo(i18n, a, facts) : ''];
}

// The other half of an answer about wearing it.
function sellsToo(i18n: I18n, a: ItemAnswer, { price }: AnswerFacts): string {
  if (price) return uniqueText(i18n, price);
  return a.alsoSells ? i18n.t('answer.alsoPrice') : a.kind === 'mixed' && a.sells === 'maybe' ? i18n.t('answer.maybeToo') : '';
}

function versusLines(i18n: I18n, a: ItemAnswer, partial: boolean): string[] {
  const p = a.slot?.presentation;
  if (a.versus === 'off') return [];
  if (a.versus === 'mixed') return both(i18n, a, 'compare.sum.both');
  if (a.versus === 'same') return [i18n.t('answer.vs.same'), summary(i18n, a)];
  if (a.versus === 'worse' && a.otherSet) return [i18n.t('answer.vs.otherSet')];
  if (a.versus !== 'unsure') return [i18n.t('answer.vs.' + a.versus)];
  if (a.uncounted) return [i18n.t('answer.vs.uncounted')];
  if (partial) return [i18n.t('answer.vs.partial')];
  // Without a damage skill in the saved character PoB is never sure of anything.
  return p && !p.rows.some((r) => r.key === 'primary_offense') ? [i18n.t('answer.vs.noSkill'), summary(i18n, a)] : [i18n.t('answer.vs.unsure')];
}

const summary = (i18n: I18n, a: ItemAnswer, key?: string): string => summaryText(i18n, a.slot?.presentation.rows ?? [], key);

// A good answer starts with the gain, and still says when something real is lost.
const gains = (i18n: I18n, a: ItemAnswer): string[] => (a.slot?.presentation.conflict ? both(i18n, a, 'answer.sum.both') : [summary(i18n, a, 'answer.sum.both')]);

// Both sides, also when the lists have no name for one of them (life regeneration, the biggest hit).
function both(i18n: I18n, a: ItemAnswer, key: string): string[] {
  const costs = (a.slot?.presentation.warnings ?? []).filter((w) => COSTS.has(w.code)).map((w) => sentence(warningText(i18n, w)));
  if (a.uncounted === 'mine') return [summary(i18n, a, key), ...costs, i18n.t('answer.uncounted.mine')];
  const has = (tone: string) => a.slot?.presentation.rows.some((r) => r.key !== 'worst_max_hit' && rowTone(r) === tone);
  const loses = has('neg') || costs.length > 0;
  const missing = !has('pos') ? (loses ? 'answer.more.gain' : 'answer.more.both') : loses ? '' : 'answer.more.loss';
  return [summary(i18n, a, key), ...costs, missing && i18n.t(missing)];
}

// The keys that go on from here: only the ones that work now.
function next(i18n: I18n, a: ItemAnswer, { pricing, config: { hotkeys, price, pob } }: AnswerFacts): AnswerKey[] {
  const sells = a.kind === 'price' || a.kind === 'maybe' || (a.kind === 'busy' && pricing);
  const failed = a.versus === 'failed';
  const compares = failed || (!!a.slot && (GAINS.has(a.kind) || a.versus === 'mixed' || a.kind === 'same' || a.kind === 'noSell'));
  const priceKey = (sells || a.alsoSells) && price.enabled ? hotkeys.priceCheck || hotkeys.priceLocked : '';
  const compareKey = compares && pob?.enabled ? hotkeys.pobCompare : '';
  const keys = [
    { key: compareKey, label: failed ? 'answer.why' : a.copied.length ? 'answer.details.plain' : 'answer.details' },
    { key: priceKey, label: 'help.hk.priceCheck' },
  ];
  return (sells ? keys.reverse() : keys).flatMap(({ key, label }) => (key ? [{ key: keyLabel(key), label: i18n.t(label) }] : []));
}

const sentence = (text: string): string => text + '.';

// PoB's own text says that the item can't be used, but the attribute only goes away with the swap.
function lostText(i18n: I18n, w: CompareWarning): string {
  if (w.code !== 'EQUIP_REQUIREMENT_NOT_MET') return sentence(warningText(i18n, w));
  const { cand = 0, cap = 0 } = w.values ?? {};
  return i18n.t('answer.lost', { attr: i18n.t('compare.attr.' + w.metric), cand: Math.round(cand), cap: Math.round(cap) });
}

function uniqueText(i18n: I18n, price: UniquePrice | null): string {
  return price ? i18n.t('answer.unique.price', { price: uniquePriceText(i18n, price) }) : i18n.t('answer.unique');
}

function reasons(i18n: I18n, { worth, price }: AnswerFacts): string {
  if (!worth) return uniqueText(i18n, price);
  // The fractured one already has its own words.
  const n = worth.mods.length - (worth.traits.includes('fractured') ? 1 : 0);
  const good = n ? [i18n.t(n === 1 ? 'answer.mods.one' : 'answer.mods', { n })] : [];
  return [...worth.traits.map((x) => i18n.t('answer.trait.' + x)), ...good].join(' · ');
}

// Why it only may sell.
function doubt(i18n: I18n, { worth, price }: AnswerFacts): string {
  if (!worth) return uniqueText(i18n, price);
  if (worth.worth !== 'maybe') return i18n.t('answer.unsure');
  return i18n.t('answer.' + (worth.note ?? (worth.unsure ? 'unsure' : 'close')));
}

const copiedText = (i18n: I18n, a: ItemAnswer): string => joinList(i18n, a.copied.map((x) => i18n.t('answer.copied.' + x)));

function needsText(i18n: I18n, needs: Need[]): string {
  const one = ({ what, value: n }: Need): string => (what === 'level' ? i18n.t('answer.need.level', { n }) : i18n.t('answer.need.attr', { n, attr: i18n.t('compare.attr.' + what) }));
  return joinList(i18n, needs.map(one));
}
