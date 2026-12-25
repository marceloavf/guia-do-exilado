// Is a rare or magic item worth a price check? Only from its own text: no price is searched. Pure: no Angular.
import type { ItemMod, ModPart, ParsedItem } from '../../parser/item-parser';
import { baseRuneSockets, canonicalClass } from '../price-check/filters/item-classes';
import { modScore, weightsFor } from '../price-check/filters/mod-score';
import { lineKey, lineValues, lookupLine, tierCount, type TierIndex } from './mod-tiers';

// maybe = close to it, or something in the item can't be judged from the text.
export type Worth = 'yes' | 'maybe' | 'no';
export type WorthTrait = 'sockets' | 'quality' | 'fractured';

export interface WorthView {
  worth: Worth;
  // Places in item.mods of what makes it worth it, best first.
  mods: number[];
  traits: WorthTrait[];
  // "maybe" because of what can't be judged, not because it is close.
  unsure: boolean;
}

// Points of the whole item: two great modifiers, or a great one and two fair ones.
const NEED = 4;
// A magic item with great modifiers still sells as a base to craft on, if its level takes the best ones.
const MAGIC_NEED = 3;
const MAGIC_LEVEL = 75;

// Points of one modifier.
const TOP = 3;
const HIGH = 2;
const FAIR = 1;

// Share of the tiers below this one: T1 = 1, the last = 0.
const HIGH_SHARE = 0.75;
const FAIR_SHARE = 0.5;
const GOOD_ROLL = 0.75;
// How well the kind of modifier must suit the item: mod-score without tier and roll, which add this much there.
const FIT = 1.5;
const NO_TIER_POINTS = 1.25;
const USUAL_QUALITY = 20;
// Used when the Craft tables don't have the modifier or could not be read.
const USUAL_TIERS = 8;
// "+3 to Level of all Attack Skills" comes without a tier when it is not a common modifier.
const GOOD_LEVELS = 3;

const SKILL_LEVEL = /^# to level of all .*skills$/;
const SPIRIT = /^(# to|#% increased) spirit$/;
// Wanted on any item, whatever the tags say.
const WANTED =
  /^#% to .*resistances?$|^# to maximum (frenzy|power|endurance) charges$|^#% increased (movement|cast|skill) speed$|rarity of items found$|spirit reservation efficiency|^# to all attributes$/;
// Wanted on these, where the tags alone don't tell.
const OWN_DEFENCE = /^(# to|#% increased) (armour|evasion rating|(maximum )?energy shield|armour and evasion|(armour|evasion) and energy shield)$/;
const WANTED_ON: Readonly<Record<string, RegExp>> = {
  Foci: OWN_DEFENCE,
  Gloves: OWN_DEFENCE,
  Helmets: /^#% increased critical (hit chance|damage bonus)$/,
  Sceptres: /^allies in your presence (deal|have) /,
  Jewels: /^#% (increased (maximum energy shield|attack speed)|faster start of energy shield recharge)$|^minions have #% increased attack and cast speed$/,
};
const SHIELD_BLOCK = /^#% increased block chance$/;
// What a Time-Lost jewel writes before each modifier.
const IN_RADIUS = /^(notable|small) passive skills in radius also grant /;
// Rare effects that alone make a price.
const RARE_EFFECT = /^(immune to chill|cannot be frozen|# (prefix|suffix) modifiers? allowed|#% to maximum quality)$/;
// Fills a slot without being what buyers look for.
const LESSER = /^# to (accuracy rating|all attributes)$/;
const JUDGED = new Set(['prefix', 'suffix', 'explicit', 'desecrated']);

const lineText = (parts: ModPart[]): string => parts.map((p) => p.text ?? p.shown ?? '').join('');

// most = the points if what can't be told turned out well.
interface Points {
  points: number;
  most: number;
}
const sure = (points: number): Points => ({ points, most: points });

function isWanted(key: string, itemClass: string): boolean {
  const own = key.replace(IN_RADIUS, '');
  if (WANTED.test(own) || SKILL_LEVEL.test(own) || SPIRIT.test(own)) return true;
  return !!WANTED_ON[itemClass]?.test(own) || (/Shields$|^(Targes|Bucklers)$/.test(itemClass) && SHIELD_BLOCK.test(own));
}

// Two modifiers added up in one line go over the best tier.
function overTop(index: TierIndex, line: string): boolean {
  const values = lineValues(line).map(Math.abs);
  const ladders = index.get(lineKey(line)) ?? [];
  return ladders.length > 0 && ladders.every(({ steps: [t1] }) => t1.ranges.length === values.length && t1.ranges.every((r, i) => values[i] >= Math.abs(r[1])));
}

function tierPoints(key: string, share: number, tier: number): number {
  const high = share >= HIGH_SHARE || (tier <= 2 && share >= FAIR_SHARE);
  if (SKILL_LEVEL.test(key)) return share >= FAIR_SHARE ? TOP : share > 0 ? HIGH : FAIR;
  if (SPIRIT.test(key)) return share >= FAIR_SHARE ? TOP : share > 0 ? FAIR : 0;
  if (LESSER.test(key)) return high ? FAIR : 0;
  return high ? HIGH : share >= FAIR_SHARE ? FAIR : 0;
}

function linePoints(mod: ItemMod, line: string, itemClass: string, index: TierIndex | null, detailed: boolean): Points {
  const key = lineKey(line);
  // Runes are put in by the player and the buyer can do the same; an implicit comes with every copy of the base.
  if (mod.kind !== 'rune' && mod.kind !== 'implicit' && RARE_EFFECT.test(key)) return sure(NEED);
  const weights = weightsFor(itemClass);
  if (!weights || !JUDGED.has(mod.kind)) return sure(0);
  const found = index && lookupLine(index, line);
  const tier = mod.tier ?? found?.tier;
  const tiers = !tier || !index ? null : found?.tier === tier ? found.tiers : tierCount(index, line, tier);
  const suits = isWanted(key, itemClass) || modScore({ key, tags: mod.tags, tiers: null }, weights) - NO_TIER_POINTS >= FIT;
  // A plain copy has no tags, and the effects of the Abyss are too rare to tell who wants them.
  const known = suits || (detailed && mod.kind !== 'desecrated' && mod.origin !== 'desecrated');
  if (!tier) {
    if (SKILL_LEVEL.test(key)) return sure(lineValues(line)[0] >= GOOD_LEVELS ? TOP : FAIR);
    if (index && overTop(index, line)) return { points: suits ? TOP : HIGH, most: TOP };
    return { points: 0, most: known && !suits ? 0 : HIGH };
  }
  const roll = mod.roll ?? found?.roll ?? 0;
  const ladder = tiers ?? Math.max(USUAL_TIERS, tier);
  const full = ladder > 1 || SKILL_LEVEL.test(key) || SPIRIT.test(key) ? tierPoints(key, ladder > 1 ? (ladder - tier) / (ladder - 1) : 1, tier) : roll >= GOOD_ROLL ? HIGH : FAIR;
  // Half of a two-line modifier is Spirit: its best tiers give what the worst of the pure one does.
  const value = mod.lines.length > 1 && SPIRIT.test(key) ? Math.min(full, HIGH) : full;
  if (suits) return { points: index && !tiers ? Math.min(value, FAIR) : value, most: value };
  // A great tier of something this item rarely needs may still find a buyer.
  return { points: 0, most: known ? Math.max(0, value - FAIR) : value };
}

function traitsOf(item: ParsedItem, itemClass: string): WorthTrait[] {
  const traits: WorthTrait[] = [];
  // Some bases come with more sockets than their class.
  const own = item.mods.flatMap((m) => (m.kind === 'implicit' ? m.lines.map(lineText) : [])).find((l) => /^has \d+ sockets?$/i.test(l));
  const usual = own ? lineValues(own)[0] : baseRuneSockets(itemClass);
  if (usual && (item.sockets?.match(/S/g) ?? []).length > usual) traits.push('sockets');
  if ((item.quality ?? 0) > USUAL_QUALITY && !item.corrupted) traits.push('quality');
  return traits;
}

// Identified gear and jewels; not waystones, flasks, currency and the like.
export function hasAnswer(item: ParsedItem): boolean {
  return /^(Magic|Rare|Unique)$/.test(item.rarity) && !item.unidentified && !!weightsFor(canonicalClass(item.itemClass));
}

// null = the text has no say on the price (the price of a unique comes from its name).
export function itemWorth(item: ParsedItem, index: TierIndex | null): WorthView | null {
  if (!hasAnswer(item) || item.rarity === 'Unique') return null;
  const itemClass = canonicalClass(item.itemClass);
  const magic = item.rarity === 'Magic';
  // The best line speaks for a modifier with several.
  const mods = item.mods.map((mod, at) => {
    const lines = mod.lines.map((l) => linePoints(mod, lineText(l), itemClass, index, item.advanced));
    return { at, mod, points: Math.max(0, ...lines.map((l) => l.points)), most: Math.max(0, ...lines.map((l) => l.most)) };
  });
  const total = mods.reduce((sum, m) => sum + m.points, 0);
  const most = mods.reduce((sum, m) => sum + m.most, 0);
  const traits = traitsOf(item, itemClass);
  if (mods.some((m) => m.mod.origin === 'fractured' && m.points >= HIGH)) traits.push('fractured');
  const need = magic && (item.itemLevel ?? 0) >= MAGIC_LEVEL ? MAGIC_NEED : NEED;
  const view = { mods: mods.filter((m) => m.points > 0).sort((a, b) => b.points - a.points).map((m) => m.at), traits };
  if (traits.length || total >= need) return { ...view, worth: 'yes', unsure: false };
  const close = need - 1;
  if (total >= close) return { ...view, worth: 'maybe', unsure: false };
  // Copied without the details, or changed in a way that the tiers don't tell.
  const hidden = !!item.veiled || item.mirrored || item.twiceCorrupted || item.sanctified || (!magic && !item.advanced);
  return hidden || most >= close ? { ...view, worth: 'maybe', unsure: true } : { ...view, worth: 'no', unsure: false };
}
