import type { CharacterFacts, CheckupElement, CheckupSlot } from '../background/bridge';

// The check-up of My character: at most three things to fix first, from what PoB2 calculated (character_facts in bridge.lua).
// A wrong line costs more trust than a missing one, so whatever PoB2 cannot tell for sure stays quiet.

export const MAX_LINES = 3;

type Attribute = 'str' | 'dex' | 'int';

// Where the button of the line takes the player.
type CheckupGo =
  | { to: 'vendor'; options: string[] }
  | { to: 'upgrader'; slot: string }
  | { to: 'rewards'; query: string; act: number }
  | { to: 'gems' }
  | { to: 'tree' };

interface ElementGap {
  element: CheckupElement;
  total: number;
  goal: number;
}

type CheckupFinding =
  | { kind: 'empty'; slots: string[] }
  // maybeMaps = the campaign ends around this level, so the goal may already be the one of maps.
  | { kind: 'resist'; gaps: ElementGap[]; campaign: boolean; maybeMaps: boolean; weakSlot: string | null }
  // name = the gem, or the slot of the item.
  // oldTree = part of the points of this level are not on the tree, so it may be from another day.
  | { kind: 'attribute'; attribute: Attribute; short: number; name: string; gem: boolean; oldTree: boolean }
  | { kind: 'points'; points: number }
  | { kind: 'gem'; name: string; level: number; allowed: number }
  | { kind: 'reward'; reward: string; amount: number; what: 'spirit' | CheckupElement; act: number }
  | { kind: 'chaos'; total: number }
  | { kind: 'spirit'; free: number };

export type CheckupLine = CheckupFinding & {
  // What "does not apply to me" hides: one per element, slot or attribute.
  keys: string[];
  // Something is wrong now; the others are a good next step.
  now: boolean;
  go: CheckupGo;
};

// Codes that cannot be checked: a plan made by hand, one that came without items or without the tree, or with one of them from
// long ago (PoB2 imports each one by itself, and either of them brings the level of today).
// n = points on the old tree, or the level that the newest of the old items asks for.
interface CheckupNotice {
  kind: 'plan' | 'no-items' | 'no-tree' | 'old-tree' | 'old-items';
  n: number;
}

// What the panel says that it checked; the other rules are only extra tips.
export type CheckupTopic = 'empty' | 'resist' | 'attribute' | 'points' | 'gem';

export interface Checkup {
  notice: CheckupNotice | null;
  lines: CheckupLine[];
  checked: CheckupTopic[];
  // PoB2 does not know enough of this character to tell.
  unsure: CheckupTopic[];
  // Lines after the third.
  more: number;
  // Lines the player said do not apply.
  hidden: number;
}

// Area penalty of -60% from here on: the campaign is over (same level as ENDGAME_LEVEL in bridge.lua).
const MAPS_LEVEL = 65;
// The last area of the campaign is of level 59: from here on many are already in maps.
const MAYBE_MAPS_LEVEL = 60;

// The act, and so its penalty, is a guess from the level: one act of margin.
const RESIST_MARGIN = 10;
const CAMPAIGN_RESIST = 30;
const CAMPAIGN_RESIST_FROM = 20;
// An element that already takes about as much as the best capped one is protected some other way.
const COVERED_HIT = 0.85;
// The Act 4 tattoo gives 5 of one resistance or attribute, and a code without quest rewards does not say which.
const TATTOO = 5;
const TATTOO_FROM = 54;

// Complete ladder characters read up to 13 short in PoB2 (supports and tattoos it cannot see).
const ATTRIBUTE_SHORT = 15;

const POINTS_LEFT = 3;
// Points from the quests of the acts that ended by each level, one act late on purpose.
const QUEST_POINTS = [
  { from: 65, points: 20 },
  { from: 61, points: 16 },
  { from: 54, points: 12 },
  { from: 46, points: 8 },
  { from: 33, points: 4 },
];
// Fewer points than this part of the level: the tree was not imported.
const TREE_PART = 0.25;
const TREE_FROM = 15;
// A beginner can hold almost half of the points; from here on that is a tree from another day.
const OLD_TREE_PART = 0.6;
const OLD_TREE_FROM = 40;
// Every piece asks for less than this part of the level: the items are from another day.
const OLD_ITEMS_PART = 0.5;
const OLD_ITEMS_FROM = 20;
// Part of the points without a place on PoB2's tree. A few are normal: notables that a jewel or an anoint gives.
const TREE_LOST = 0.15;

const GEM_BEHIND = 3;
// Uncut gems above this are rare: being behind them is not a mistake.
const GEM_TOP = 18;

// The cheapest persistent skill, but for one, costs 30.
const SPIRIT_FREE = 30;

const CHAOS_FROM = 75;
const CHAOS_LOW = 25;
// Of the next weakest hit: closer than this, chaos is not what kills the character.
const CHAOS_WEAKER = 0.8;

const ARMOUR = ['Boots', 'Gloves', 'Helmet', 'Body Armour'];
const JEWELLERY = ['Ring 1', 'Ring 2', 'Belt', 'Amulet'];
const ARMOUR_FROM = 12;
const JEWELLERY_FROM = 20;

const RESIST_OPTION: Record<CheckupElement, string> = { fire: 'res:fire', cold: 'res:cold', lightning: 'res:light', chaos: 'res:chaos' };
const ELEMENTS = ['fire', 'cold', 'lightning'] as const;
const ALL_ELEMENTS = [...ELEMENTS, 'chaos'] as const;

// Permanent rewards of the campaign, by their name on PoB2's tree; `from` is a level past the end of the act.
const REWARDS: { reward: string; amount: number; what: 'spirit' | CheckupElement; act: number; from: number }[] = [
  { reward: 'Gembloom Skull', amount: 30, what: 'spirit', act: 1, from: 25 },
  { reward: 'Gemrot Skull', amount: 30, what: 'spirit', act: 3, from: 52 },
  { reward: 'Gemcrust Skull', amount: 40, what: 'spirit', act: 5, from: MAPS_LEVEL },
  { reward: 'Head of the Winter Wolf', amount: 10, what: 'cold', act: 1, from: 25 },
  { reward: 'Sisters of Garukhan', amount: 10, what: 'lightning', act: 2, from: 40 },
  { reward: 'The Flame Core', amount: 10, what: 'fire', act: 3, from: 52 },
];
const REWARD_QUERY: Record<'spirit' | CheckupElement, string> = { spirit: 'Spirit', fire: 'Fire Resistance', cold: 'Cold Resistance', lightning: 'Lightning Resistance', chaos: 'Chaos Resistance' };

const RANK = { empty: 100, resistFar: 95, attribute: 90, resist: 70, points: 65, attributeOldTree: 60, gem: 50, resistCampaign: 45, reward: 40, chaos: 30, spirit: 20 };
const RESIST_FAR = 30;

type Ranked = CheckupLine & { rank: number };

const worn = (f: CharacterFacts) => f.slots.filter((s) => s.equipped);
const wears = (f: CharacterFacts, name: string) => worn(f).some((s) => s.name?.startsWith(name));
const FISTS_OF_STONE = 'Way of the Stonefist';

// A piece that is worn, but not in the numbers: its base is not in this PoB2. Way of the Stonefist turns the gloves into one that
// older versions left out of the file too.
const missesPiece = (f: CharacterFacts) =>
  f.slots.some((s) => s.unread) || (f.passives.includes(FISTS_OF_STONE) && f.slots.some((s) => s.slot === 'Gloves' && !s.equipped));

// PoB2 leaves out of the numbers the lines it cannot read; resistance of enemies, minions and allies is another subject, and
// "Possessed by Spirit of the Wolf" is not about Spirit.
const unreadOn = (f: CharacterFacts, subject: RegExp) => f.unread.filter((line) => subject.test(line) && !/penetrat|enem|minion|allies|exposure|curse|possessed/i.test(line));

// Resistance promised by the lines PoB2 could not read, as if all of it were on; Infinity when a line does not say how much.
function unreadResist(f: CharacterFacts): number {
  const lines = unreadOn(f, /resistance/i);
  return lines.reduce((sum, line) => sum + (/\bper\b/i.test(line) ? Infinity : Number(/(\d+)%/.exec(line)?.[1] ?? Infinity)), 0);
}

function noticeOf(f: CharacterFacts): CheckupNotice | null {
  const items = worn(f);
  const own = items.filter((s) => s.from_game);
  if (!items.length) return { kind: 'no-items', n: 0 };
  if (!own.length) return { kind: 'plan', n: 0 };
  const newest = Math.max(...own.map((s) => s.level ?? 0));
  const spent = f.points + f.points_lost;
  const noTree: CheckupNotice = { kind: 'no-tree', n: 0 };
  // Without the tree PoB2 goes back to level 1, and nobody wears a piece above their level.
  if (!f.level_known) return newest > f.level ? noTree : null;
  if (f.points_lost > spent * TREE_LOST || (f.level >= TREE_FROM && spent < f.level * TREE_PART)) return noTree;
  if (f.level >= OLD_TREE_FROM && spent < f.level * OLD_TREE_PART) return { kind: 'old-tree', n: spent };
  return f.level >= OLD_ITEMS_FROM && newest > 0 && newest < f.level * OLD_ITEMS_PART ? { kind: 'old-items', n: newest } : null;
}

// Points from quests are left out, so the real number is this one or more.
const pointsLeft = (f: CharacterFacts) => f.level - 1 + f.extra_points - f.points - f.points_lost;

// Also true for who skipped those quests: it only softens what is said.
const treeBehind = (f: CharacterFacts) => pointsLeft(f) + (QUEST_POINTS.find((q) => f.level >= q.from)?.points ?? 0) >= POINTS_LEFT;

// The piece that gives the least of these resistances, among the ones where a common item would give more.
function weakestSlot(f: CharacterFacts, elements: readonly CheckupElement[]): string | null {
  const given = (s: CheckupSlot, of: readonly CheckupElement[]) => of.reduce((n, e) => n + (s.resists?.[e] ?? 0), 0);
  const order = [...ARMOUR, ...JEWELLERY];
  // A Normal body armour is what Smith's Masterwork asks for, Way of the Stonefist changes any gloves, and with Necromantic
  // Talisman the amulet only helps the minions.
  const kept = [f.passives.includes("Smith's Masterwork") ? 'Body Armour' : '', f.passives.includes(FISTS_OF_STONE) ? 'Gloves' : '', f.passives.includes('Necromantic Talisman') ? 'Amulet' : ''];
  const pieces = worn(f).filter((s) => order.includes(s.slot) && !kept.includes(s.slot) && s.rarity !== 'UNIQUE' && s.rarity !== 'RELIC');
  // Of two that give none of it, the one that holds up less of the rest.
  return pieces.sort((a, b) => given(a, elements) - given(b, elements) || given(a, ALL_ELEMENTS) - given(b, ALL_ELEMENTS) || order.indexOf(a.slot) - order.indexOf(b.slot))[0]?.slot ?? null;
}

function goForResist(f: CharacterFacts, elements: readonly CheckupElement[], weakSlot: string | null): CheckupGo {
  if (f.level >= MAPS_LEVEL && weakSlot) return { to: 'upgrader', slot: weakSlot };
  return { to: 'vendor', options: elements.map((e) => RESIST_OPTION[e]) };
}

function emptySlots(f: CharacterFacts, hidden: ReadonlySet<string>): Ranked[] {
  // Bare hands are a build of their own: while they deal damage, or with what only works with them.
  const bareHands = f.damage || wears(f, 'Facebreaker') || f.passives.includes('Hollow Palm Technique') || f.passives.includes(FISTS_OF_STONE);
  const weapon = !bareHands && f.gem ? ['Weapon 1'] : [];
  const slots = [...(f.level >= ARMOUR_FROM ? [...weapon, ...ARMOUR] : []), ...(f.level >= JEWELLERY_FROM ? JEWELLERY : [])].filter((name) => {
    if (name === 'Helmet' && wears(f, 'Sorrowshroud')) return false;
    if (name === 'Gloves' && f.passives.includes(FISTS_OF_STONE)) return false;
    return !hidden.has(`empty:${name}`) && f.slots.some((s) => s.slot === name && !s.equipped && !s.closed && !s.unread);
  });
  if (!slots.length) return [];
  // Without a weapon the Upgrader does not know which one the build uses: the player picks it in the vendor search.
  const slot = slots.find((s) => s !== 'Weapon 1');
  return [{ kind: 'empty', slots, keys: slots.map((s) => `empty:${s}`), now: true, go: slot ? { to: 'upgrader', slot } : { to: 'vendor', options: [] }, rank: RANK.empty }];
}

function resistances(f: CharacterFacts, hidden: ReadonlySet<string>): Ranked[] | null {
  const unread = unreadResist(f);
  if (f.quests === 'unknown' || unread === Infinity || missesPiece(f)) return null;
  const campaign = f.level < MAPS_LEVEL;
  if (campaign && f.level < CAMPAIGN_RESIST_FROM) return [];
  const tattoo = f.quests === 'lent' && f.level >= TATTOO_FROM ? TATTOO : 0;
  const rows = ELEMENTS.flatMap((element) => {
    const r = f.resists[element];
    if (!r) return [];
    const total = r.total - r.chosen;
    return [{ element, total, goal: campaign ? CAMPAIGN_RESIST : r.cap, fixed: r.fixed, capped: total >= r.cap, hit: f.hits[element] ?? 0 }];
  });
  const best = Math.max(0, ...rows.filter((r) => r.capped).map((r) => r.hit));
  const gaps = rows.filter((r) => {
    if (r.fixed || hidden.has(`resist:${r.element}`)) return false;
    if (best && r.hit >= best * COVERED_HIT) return false;
    return r.goal - r.total - tattoo - unread >= RESIST_MARGIN;
  });
  if (!gaps.length) return [];
  const elements = gaps.map((g) => g.element);
  const weakSlot = weakestSlot(f, elements);
  const far = Math.max(...gaps.map((g) => g.goal - g.total)) >= RESIST_FAR;
  const now = !campaign || gaps.some((g) => g.total < -RESIST_MARGIN);
  const rank = !now ? RANK.resistCampaign : far ? RANK.resistFar : RANK.resist;
  return [
    {
      kind: 'resist',
      gaps: gaps.map(({ element, total, goal }) => ({ element, total, goal })),
      campaign,
      maybeMaps: campaign && f.level >= MAYBE_MAPS_LEVEL,
      weakSlot,
      keys: elements.map((e) => `resist:${e}`),
      now,
      go: goForResist(f, elements, weakSlot),
      rank,
    },
  ];
}

function attributes(f: CharacterFacts, hidden: ReadonlySet<string>): Ranked[] | null {
  if (!f.level_known || f.quests === 'unknown' || f.open_attributes > 0 || unreadOn(f, /attribute/i).length || missesPiece(f)) return null;
  const oldTree = treeBehind(f);
  const lines: Ranked[] = [];
  for (const attribute of ['str', 'dex', 'int'] as const) {
    const a = f.attributes[attribute];
    const short = a.need - a.have;
    // The supports of every weapon set are summed by PoB2, even the ones that are never on together.
    if (short < ATTRIBUTE_SHORT || (a.source !== 'Item' && a.source !== 'Gem') || hidden.has(`attribute:${attribute}`)) continue;
    lines.push({
      kind: 'attribute',
      attribute,
      short,
      name: (a.source === 'Gem' ? a.name : a.slot) ?? '',
      gem: a.source === 'Gem',
      oldTree,
      keys: [`attribute:${attribute}`],
      now: !oldTree,
      go: { to: 'vendor', options: [`attr:${attribute}`] },
      rank: oldTree ? RANK.attributeOldTree : RANK.attribute,
    });
  }
  return lines;
}

function passivePoints(f: CharacterFacts, hidden: ReadonlySet<string>): Ranked[] | null {
  const points = pointsLeft(f);
  if (!f.level_known) return null;
  if (points < POINTS_LEFT || hidden.has('points')) return [];
  // Not "now": they may be spent already, on a tree that was not imported again.
  return [{ kind: 'points', points, keys: ['points'], now: false, go: { to: 'tree' }, rank: RANK.points }];
}

function mainGem(f: CharacterFacts, hidden: ReadonlySet<string>): Ranked[] | null {
  const g = f.gem;
  // PoB2 guesses the main skill when it imports. One far below the others is a small helper left low on purpose.
  if (!g || !f.damage || g.top - g.level >= GEM_BEHIND) return null;
  const allowed = f.level >= MAPS_LEVEL ? Math.min(g.allowed, GEM_TOP) : g.allowed;
  if (g.corrupted || allowed - g.level < GEM_BEHIND || hidden.has('gem')) return [];
  return [{ kind: 'gem', name: g.name, level: g.level, allowed, keys: ['gem'], now: false, go: { to: 'gems' }, rank: RANK.gem }];
}

// Only when the code lists the rewards: one that lists none says nothing about them.
function rewards(f: CharacterFacts, hidden: ReadonlySet<string>): Ranked[] {
  if (f.quests !== 'listed') return [];
  // Reserving more Spirit than PoB2 sees means that some of it was not ticked there.
  const noSpirit = (f.spirit.free ?? 0) < 0 || f.passives.includes('Embrace the Night');
  return REWARDS.filter((r) => f.level >= r.from && !f.quests_taken.includes(r.reward) && !(r.what === 'spirit' && noSpirit) && !hidden.has(`reward:${r.reward}`)).map(({ from: _from, ...r }) => ({
    kind: 'reward' as const,
    ...r,
    keys: [`reward:${r.reward}`],
    now: false,
    go: { to: 'rewards' as const, query: REWARD_QUERY[r.what], act: r.act },
    rank: RANK.reward,
  }));
}

// Some hit is always the weakest; chaos below physical is the one that is not normal, and resistance fixes it.
function chaos(f: CharacterFacts, hidden: ReadonlySet<string>): Ranked[] {
  const r = f.resists.chaos;
  const hit = f.hits.chaos;
  if (!r || !hit || f.chaos_immune || r.fixed || f.level < CHAOS_FROM || hidden.has('chaos') || unreadOn(f, /chaos resistance/i).length || missesPiece(f)) return [];
  const total = r.total - r.chosen;
  const others = [f.hits.physical, f.hits.fire, f.hits.cold, f.hits.lightning].filter((h): h is number => !!h);
  if (total >= CHAOS_LOW || others.length < 4 || hit >= Math.min(...others) * CHAOS_WEAKER) return [];
  return [{ kind: 'chaos', total, keys: ['chaos'], now: false, go: goForResist(f, ['chaos'], weakestSlot(f, ['chaos'])), rank: RANK.chaos }];
}

function spareSpirit(f: CharacterFacts, hidden: ReadonlySet<string>): Ranked[] {
  const free = f.spirit.free ?? 0;
  if (f.quests !== 'listed' || !f.spirit.sure || free < SPIRIT_FREE || hidden.has('spirit') || unreadOn(f, /spirit|reserv/i).length) return [];
  return [{ kind: 'spirit', free, keys: ['spirit'], now: false, go: { to: 'gems' }, rank: RANK.spirit }];
}

// null = the rule cannot tell with what PoB2 knows of this character.
type Rule = (f: CharacterFacts, hidden: ReadonlySet<string>) => Ranked[] | null;
const TOPICS: Record<CheckupTopic, Rule> = { empty: emptySlots, resist: resistances, attribute: attributes, points: passivePoints, gem: mainGem };
const RULES: Rule[] = [...Object.values(TOPICS), rewards, chaos, spareSpirit];

export function checkup(f: CharacterFacts, dismissed: readonly string[] = []): Checkup {
  const notice = noticeOf(f);
  if (notice) return { notice, lines: [], checked: [], unsure: [], more: 0, hidden: 0 };
  const hidden = new Set(dismissed);
  const all = (without: ReadonlySet<string>) => RULES.flatMap((rule) => rule(f, without) ?? []);
  const found = all(hidden).sort((a, b) => b.rank - a.rank);
  const topics = Object.keys(TOPICS) as CheckupTopic[];
  const unsure = topics.filter((topic) => !TOPICS[topic](f, hidden));
  return {
    notice: null,
    lines: found.slice(0, MAX_LINES).map(({ rank: _rank, ...line }) => line as CheckupLine),
    checked: topics.filter((topic) => !unsure.includes(topic)),
    unsure,
    more: Math.max(0, found.length - MAX_LINES),
    hidden: all(new Set()).filter((line) => line.keys.some((k) => hidden.has(k))).length,
  };
}

interface Who {
  className: string;
  ascendancy: string;
  level: number | null;
}

// The same character on a later day keeps its "does not apply to me", but for the ones given during the campaign: in maps the
// goals are other.
export function keepsDismissed(before: Who, now: Who): boolean {
  const from = before.level ?? 0;
  const to = now.level ?? 0;
  // Another ascendancy is another character, or the same one with another build.
  const same = before.className === now.className && (!before.ascendancy || before.ascendancy === now.ascendancy);
  return !!before.className && same && to >= from && !(from < MAPS_LEVEL && to >= MAPS_LEVEL);
}
