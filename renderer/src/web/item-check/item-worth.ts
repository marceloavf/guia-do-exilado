// Is a rare or magic item worth a price check? Only from its own text: no price is searched. Pure: no Angular.
import type { ItemMod, ParsedItem } from '../../parser/item-parser';
import { SPECIAL_BASE } from '../economy/economy-trade';
import { baseRuneSockets, canonicalClass } from '../price-check/filters/item-classes';
import { kindPoints, USUAL_TIERS, weightsFor } from '../price-check/filters/mod-score';
import { avgRange, lineText, num } from '../price-check/filters/util';
import { USUAL_QUALITY, type WorthTable } from './item-worth-table';
import { lineKey, lineValues, lookupLine, tierCount, type TierIndex } from './mod-tiers';

// maybe = close to it, or something in the item can't be judged from the text.
export type Worth = 'yes' | 'maybe' | 'no';
export type WorthTrait = 'sockets' | 'quality' | 'fractured' | 'dps';
// slow = boots without movement speed; base = the base itself has buyers.
export type WorthNote = 'slow' | 'base';

export interface WorthView {
  worth: Worth;
  // Places in item.mods of what makes it worth it, best first.
  mods: number[];
  traits: WorthTrait[];
  // "maybe" because of what can't be judged, not because it is close.
  unsure: boolean;
  note?: WorthNote;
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
// How well the kind of modifier must suit the item (kindPoints).
const FIT = 1.5;
// "+3 to Level of all Attack Skills" comes without a tier when it is not a common modifier.
const GOOD_LEVELS = 3;

// A weapon with this many times the damage per second of the best base of its class is among the best 1%, whatever its tiers.
const GREAT_DPS = 3;
const GOOD_DPS = 2.5;

const SKILL_LEVEL = /^# to level of all .*skill(s| gems)$/;
const SPIRIT = /^(# to|#% increased) spirit$/;
const MOVE_SPEED = /^#% increased movement speed$/;
// Wanted on any item, whatever the tags say.
const WANTED = /^#% to .*resistances?$|^#% increased (movement|cast|skill) speed$|rarity of items found$|spirit reservation efficiency|^# to all attributes$/;
// Wanted on these, where the tags alone don't tell.
const OWN_DEFENCE = /^(# to|#% increased) (armour|evasion rating|(maximum )?energy shield|armour and evasion|(armour|evasion) and energy shield)$/;
const MINIONS = /^minions (deal|have) /;
const WANTED_ON: Readonly<Record<string, RegExp>> = {
  Amulets: /^#% increased global armour, evasion and energy shield$/,
  Rings: MINIONS,
  Belts: MINIONS,
  'Tower Shields': /^#% additional physical damage reduction$/,
  Foci: OWN_DEFENCE,
  Gloves: OWN_DEFENCE,
  Helmets: /^#% increased critical (hit chance|damage bonus)$/,
  Sceptres: /^allies in your presence (deal|have) /,
  Jewels:
    /^#% (increased (maximum energy shield|attack speed)|faster (start of energy shield recharge|curse activation))$|^minions have #% increased attack and cast speed$|^#% increased effect of (notable|small) passive skills in radius$|^# to maximum rage$|^gain # rage on melee hit$|^recover #% of maximum mana on kill$/,
};
const SHIELD_BLOCK = /^#% increased block chance$/;
// What a Time-Lost jewel writes before each modifier.
const IN_RADIUS = /^(notable|small) passive skills in radius also grant /;
const RADIUS = /^upgrades radius to (medium|large)$/;
// Rare effects that alone make a price.
const RARE_EFFECT = /^(immune to chill|cannot be frozen|# (prefix|suffix) modifiers? allowed|#% to maximum quality)$/;
// Fills a slot without being what buyers look for.
const LESSER =
  /^# to (accuracy rating|all attributes)$|^#% increased (flammability magnitude|freeze buildup|chance to shock|flask life recovery rate|projectile speed|presence area of effect)$|^leech(es)? #% of physical (attack )?damage as life$|^#% faster curse activation$|^gain # rage on melee hit$|^recover #% of maximum mana on kill$/;
const LESSER_ON: Readonly<Record<string, RegExp>> = { Belts: /^# to armour$/ };
// Few tiers, and buyers want even the last one.
const PRIZED =
  /^#% to (maximum (fire|cold|lightning|chaos) resistance|all maximum (elemental )?resistances)$|^bow attacks have #% surpassing chance to fire an additional projectile$|^# to maximum number of elemental infusions$|^#% chance for spell skills to fire # additional projectiles$/;
// What only a corruption gives, at any value.
const CORRUPTED_BEST = /^# to maximum (frenzy|power|endurance) charges$|^bow attacks fire # additional arrows?$|^loads (#|an) additional bolts?$/;
// Bases that sell whatever is on them: the exotic ones of NeverSink's filter (github.com/NeverSinkDev/NeverSink-Filter-for-PoE2, MIT).
const WANTED_BASE =
  /^((Dusk|Gloam|Penumbra|Tenebrous) (Ring|Amulet)|(Twisted|Distorted|Absent|Portent|Lament|Corona) Amulet|(Refined Breach|Grasping|Vitalic|Mnemonic|Kinetic|Biostatic|Oneiric) Ring|Grasping Mail|(Stalking|Invoking|Sinew|Forking) Belt)$/;
const JUDGED = new Set(['prefix', 'suffix', 'explicit', 'desecrated']);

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

const isLesser = (key: string, itemClass: string): boolean => LESSER.test(key) || !!LESSER_ON[itemClass]?.test(key);

function tierPoints(key: string, share: number, tier: number, itemClass: string): number {
  const high = share >= HIGH_SHARE || (tier <= 2 && share >= FAIR_SHARE);
  if (SKILL_LEVEL.test(key)) return share >= FAIR_SHARE ? TOP : share > 0 ? HIGH : FAIR;
  if (SPIRIT.test(key)) return share >= FAIR_SHARE ? TOP : share > 0 ? FAIR : 0;
  if (isLesser(key, itemClass)) return high ? FAIR : 0;
  if (PRIZED.test(key)) return high ? HIGH : FAIR;
  return high ? HIGH : share >= FAIR_SHARE ? FAIR : 0;
}

// The Orb of Sacrifice adds several times what a normal corruption does, and nothing else on the item tells them apart.
function corruptedPoints(line: string, key: string, suits: boolean, table: WorthTable | null): Points {
  if (SKILL_LEVEL.test(key)) return sure(lineValues(line)[0] > 1 ? TOP : HIGH);
  if (CORRUPTED_BEST.test(key)) return sure(HIGH);
  if (!suits) return sure(0);
  if (!table) return { points: 0, most: HIGH };
  return sure(lookupLine(table.sacrifice, line) ? HIGH : SPIRIT.test(key) || PRIZED.test(key) ? FAIR : 0);
}

function linePoints(mod: ItemMod, line: string, itemClass: string, table: WorthTable | null, detailed: boolean): Points {
  const index = table && table.index;
  const key = lineKey(line);
  // Runes are put in by the player and the buyer can do the same; an implicit comes with every copy of the base.
  if (mod.kind !== 'rune' && mod.kind !== 'implicit' && RARE_EFFECT.test(key)) return sure(NEED);
  const weights = weightsFor(itemClass);
  if (!weights || !(JUDGED.has(mod.kind) || mod.kind === 'enchant')) return sure(0);
  const found = index && lookupLine(index, line);
  const tier = mod.tier ?? found?.tier;
  const tiers = tier && index ? tierCount(index, line, tier) : null;
  const suits = isWanted(key, itemClass) || kindPoints({ key, tags: mod.tags }, weights) >= FIT;
  if (mod.kind === 'enchant') return corruptedPoints(line, key, suits, table);
  if (RADIUS.test(key)) return sure(/large$/.test(key) ? HIGH : FAIR);
  // A plain copy has no tags, and the effects of the Abyss are too rare to tell who wants them.
  const known = detailed && mod.kind !== 'desecrated' && mod.origin !== 'desecrated';
  if (!tier) {
    if (SKILL_LEVEL.test(key)) return sure(lineValues(line)[0] >= GOOD_LEVELS ? TOP : FAIR);
    if (index && overTop(index, line)) return { points: suits ? TOP : HIGH, most: TOP };
    return { points: 0, most: known && !suits ? 0 : HIGH };
  }
  const roll = mod.roll ?? found?.roll ?? 0;
  const ladder = tiers ?? Math.max(USUAL_TIERS, tier);
  const byTier = ladder > 1 || SKILL_LEVEL.test(key) || SPIRIT.test(key) || isLesser(key, itemClass);
  const full = byTier ? tierPoints(key, ladder > 1 ? (ladder - tier) / (ladder - 1) : 1, tier, itemClass) : roll >= GOOD_ROLL ? HIGH : FAIR;
  // Half of a two-line modifier is Spirit: its best tiers give what the worst of the pure one does.
  const value = mod.lines.length > 1 && SPIRIT.test(key) ? Math.min(full, HIGH) : full;
  if (suits) return { points: index && !tiers ? Math.min(value, FAIR) : value, most: value };
  // A great tier of something this item rarely needs may still find a buyer.
  return { points: 0, most: known ? Math.max(0, value - FAIR) : value };
}

function hasExtraSocket(item: ParsedItem, itemClass: string): boolean {
  // Some bases come with more sockets than their class.
  const implicits = item.mods.flatMap((m) => (m.kind === 'implicit' ? m.lines.map(lineText) : []));
  const value = (re: RegExp): number | undefined => implicits.filter((l) => re.test(l)).map((l) => lineValues(l)[0])[0];
  const usual = value(/^has \d+ sockets?$/i) ?? baseRuneSockets(itemClass) + (value(/^\+\d+ to maximum sockets$/i) ?? 0);
  return usual > 0 && (item.sockets?.match(/S/g) ?? []).length > usual;
}

const hit = (item: ParsedItem, label: RegExp): number => item.properties.filter((p) => label.test(p.label)).reduce((sum, p) => sum + avgRange(p.value), 0);

// Damage per second as the buyer gets it: at the usual quality, when it can still be given, and without the runes, which anyone can put in.
function weaponDps(item: ParsedItem, fixed: boolean): number {
  const speed = num(item.properties.find((p) => p.label === 'Attacks per Second')?.value) ?? 0;
  const runes = { increased: 0, physical: 0, added: 0 };
  let increased = 0;
  for (const mod of item.mods) {
    for (const line of mod.lines.map(lineText)) {
      const key = lineKey(line);
      const [a = 0, b = 0] = lineValues(line);
      if (key === '#% increased physical damage') increased += a;
      if (mod.kind !== 'rune') continue;
      if (key === '#% increased physical damage') runes.increased += a;
      else if (key === 'adds # to # physical damage') runes.physical += (a + b) / 2;
      else if (/^adds # to # (fire|cold|lightning|chaos) damage$/.test(key)) runes.added += (a + b) / 2;
    }
  }
  const quality = item.quality ?? 0;
  const flat = hit(item, /^Physical Damage$/) / ((100 + increased) / 100) / ((100 + quality) / 100) - runes.physical;
  const physical = (Math.max(0, flat) * (100 + increased - runes.increased) * (100 + (fixed ? quality : Math.max(quality, USUAL_QUALITY)))) / 10_000;
  return (physical + Math.max(0, hit(item, /^(Elemental|Fire|Cold|Lightning|Chaos) Damage$/) - runes.added)) * speed;
}

// Identified gear and jewels; not waystones, flasks, currency and the like.
export function hasAnswer(item: ParsedItem): boolean {
  return /^(Magic|Rare|Unique)$/.test(item.rarity) && !item.unidentified && !!weightsFor(canonicalClass(item.itemClass));
}

// null = the text has no say on the price (the price of a unique comes from its name).
export function itemWorth(item: ParsedItem, table: WorthTable | null): WorthView | null {
  if (!hasAnswer(item) || item.rarity === 'Unique') return null;
  const itemClass = canonicalClass(item.itemClass);
  const magic = item.rarity === 'Magic';
  // The best line speaks for a modifier with several.
  const mods = item.mods.map((mod, at) => {
    const lines = mod.lines.map((l) => ({ key: lineKey(lineText(l)), ...linePoints(mod, lineText(l), itemClass, table, item.advanced) }));
    // Few have seen a league modifier yet, so the text can't tell who wants it.
    const rare = JUDGED.has(mod.kind) && lines.some((l) => table?.league.has(l.key));
    return { at, mod, fast: lines.some((l) => l.points > 0 && MOVE_SPEED.test(l.key)), points: Math.max(0, ...lines.map((l) => l.points)), most: Math.max(rare ? NEED : 0, ...lines.map((l) => l.most)) };
  });
  const need = magic && (item.itemLevel ?? 0) >= MAGIC_LEVEL ? MAGIC_NEED : NEED;
  const close = need - 1;
  // Nobody can craft on it any more: more sockets, quality or a fractured modifier only help what is already good.
  const fixed = !!(item.corrupted || item.mirrored || item.sanctified);
  // A Runemastered base alone does what takes good modifiers on the others.
  const bar = (SPECIAL_BASE.test(item.base) ? table?.bestDps : table?.dps) ?? 0;
  const dps = bar ? weaponDps(item, fixed) / bar : 0;
  const traits: WorthTrait[] = [];
  const sockets = hasExtraSocket(item, itemClass);
  if (sockets && !fixed) traits.push('sockets');
  if ((item.quality ?? 0) > USUAL_QUALITY && !fixed) traits.push('quality');
  if (dps >= GREAT_DPS) traits.push('dps');
  if (!fixed && mods.some((m) => m.mod.origin === 'fractured' && m.points >= HIGH)) traits.push('fractured');
  const extra = sockets ? FAIR : 0;
  const total = mods.reduce((sum, m) => sum + m.points, extra);
  const most = mods.reduce((sum, m) => sum + m.most, extra);
  const view = { mods: mods.filter((m) => m.points > 0).sort((a, b) => b.points - a.points).map((m) => m.at), traits };
  if (traits.length) return { ...view, worth: 'yes', unsure: false };
  if (total >= need) {
    // Almost every buyer passes over boots without movement speed, unless a modifier alone makes the price.
    const slow = itemClass === 'Boots' && !mods.some((m) => m.fast || m.points >= NEED);
    return slow ? { ...view, worth: 'maybe', unsure: false, note: 'slow' } : { ...view, worth: 'yes', unsure: false };
  }
  if (total >= close || dps >= GOOD_DPS) return { ...view, worth: 'maybe', unsure: false };
  // Copied without the details, or changed in a way that the tiers don't tell.
  const hidden = !!item.veiled || item.mirrored || item.twiceCorrupted || item.sanctified || (!magic && !item.advanced);
  if (hidden || most >= close) return { ...view, worth: 'maybe', unsure: true };
  return !item.corrupted && WANTED_BASE.test(item.base) ? { ...view, worth: 'maybe', unsure: false, note: 'base' } : { ...view, worth: 'no', unsure: false };
}
