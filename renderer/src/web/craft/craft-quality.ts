import type { ApplyResult, CraftClassData, CraftItem, CraftMod, CraftRow, Material } from './craft-types';
import { clone, decimalsOf, fail, modText, rangesOf } from './craft-core';

// Catalysts: quality of one kind on rings, amulets and jewels, spent by the Omen of Catalysing Exaltation.

const DEFAULT_MAX = 20;
export const MAX_CORRUPTED_QUALITY = 23;

const CATALYSTS: { name: string; kind: string; tags: string[] }[] = [
  { name: 'Flesh', kind: 'life', tags: ['life'] },
  { name: 'Neural', kind: 'mana', tags: ['mana'] },
  { name: 'Carapace', kind: 'defences', tags: ['defences', 'armour', 'evasion', 'energy_shield'] },
  { name: "Uul-Netol's", kind: 'physical', tags: ['physical'] },
  { name: "Xoph's", kind: 'fire', tags: ['fire'] },
  { name: "Tul's", kind: 'cold', tags: ['cold'] },
  { name: "Esh's", kind: 'lightning', tags: ['lightning'] },
  { name: "Chayula's", kind: 'chaos', tags: ['chaos'] },
  { name: 'Reaver', kind: 'attack', tags: ['attack'] },
  { name: 'Sibilant', kind: 'caster', tags: ['caster'] },
  { name: 'Skittering', kind: 'speed', tags: ['speed'] },
  { name: 'Adaptive', kind: 'attribute', tags: ['attribute'] },
  { name: 'Necrotic', kind: 'minion', tags: ['minion'] },
];

// The word the game writes in "Quality (Life Modifiers)".
const word = (kind: string): string => (kind === 'defences' ? 'Defence' : kind[0].toUpperCase() + kind.slice(1));

// Kind of the catalyst quality of a copied item, from its properties.
export function catalystQuality(properties: readonly { label: string; value: string }[]): { kind: string; value: number } | null {
  for (const { label, value } of properties) {
    const asked = /^Quality \((\w+) Modifiers\)$/.exec(label)?.[1];
    const kind = CATALYSTS.find((c) => word(c.kind) === asked)?.kind;
    if (kind) return { kind, value: parseInt(value.replace(/[^\d]/g, ''), 10) };
  }
  return null;
}

export const qualityLabel = (kind?: string): string => (kind ? `Quality (${word(kind)} Modifiers)` : 'Quality');

// The same line, for the catalyst Path of Building names.
export const catalystLabel = (name: string): string => {
  const kind = CATALYSTS.find((c) => c.name === name)?.kind;
  return kind ? qualityLabel(kind) : '';
};

export function catalystMaterials(data: CraftClassData): Material[] {
  const jewel = data.group === 'jewel';
  if (!jewel && data.kind !== 'ring' && data.kind !== 'amulet' && !data.ringBase) return [];
  return CATALYSTS.map((c) => ({ id: 'catalyst:' + c.kind, action: 'catalyst', name: (jewel ? 'Refined ' : '') + c.name + ' Catalyst', minLvl: 0, tier: 'normal', quality: c.kind }));
}

// Belts and quivers have no quality; rings, amulets and jewels only the one of a catalyst.
export type QualityUse = 'plain' | 'catalyst' | '';

export function qualityUse(data: CraftClassData): QualityUse {
  if (catalystMaterials(data).length) return 'catalyst';
  return data.group === 'weapon' || data.group === 'armour' || (data.group === 'offhand' && data.kind !== 'quiver') ? 'plain' : '';
}

export function maxQuality(item: CraftItem): number {
  const lines = [...item.base.implicit, ...item.mods.map((m) => m.row.en)];
  return lines.reduce((n, l) => n + Number(/([+-]\d+)% to Maximum Quality/i.exec(l)?.[1] ?? 0), DEFAULT_MAX);
}

// The most the player can write: corruption goes past the limit, and a copied item may already be there.
export const qualityCap = (item: CraftItem, use: QualityUse): number =>
  Math.max(maxQuality(item), use === 'plain' && item.corrupted ? MAX_CORRUPTED_QUALITY : 0, item.quality?.value ?? 0);

const tagsOf = (kind?: string): string[] => CATALYSTS.find((c) => c.kind === kind)?.tags ?? [];
// The data leaves this one without its tag.
const isGlobalDefence = (r: CraftRow): boolean => /increased Global Armour, Evasion and Energy Shield$/.test(r.en);

export const raisedBy = (r: CraftRow, kind?: string): boolean => {
  const tags = tagsOf(kind);
  return r.tags.some((t) => tags.includes(t)) || (kind === 'defences' && isGlobalDefence(r));
};

// The game drops the fraction and keeps the decimals the modifier has: 3 of a (2.1-3) one goes to 3.6.
function raised(n: string, pct: number, range: readonly number[] = []): string {
  const f = 10 ** decimalsOf(Number(n), ...range);
  return String(Math.trunc(Number(n) * (1 + pct / 100) * f + Math.sign(Number(n)) * 1e-6) / f);
}

// A modifier as the item shows it: the values kept on it are the ones before the catalyst.
export function shownMod(item: CraftItem, m: CraftMod, lang: 'en' | 'pt'): string {
  const q = item.quality;
  if (!q?.value || !raisedBy(m.row, q.kind)) return modText(m, lang);
  const ranges = rangesOf(m.row.en);
  if (m.vals.length) return modText({ ...m, vals: m.vals.map((v, i) => Number(raised(String(v), q.value, ranges[i]))) }, lang);
  return modText(m, lang).replace(/\d+(?:\.\d+)?/g, (n) => raised(n, q.value));
}

// Base implicits come without tags: their kind is read from the English text.
const IMPLICIT_KINDS: Record<string, RegExp> = {
  life: /\bLife\b/,
  mana: /\bMana\b/,
  defences: /\b(?:Armour|Evasion|Energy Shield)\b/,
  physical: /\bPhysical\b/,
  fire: /\b(?:Fire|Elemental Resistances)\b/,
  cold: /\b(?:Cold|Elemental Resistances)\b/,
  lightning: /\b(?:Lightning|Elemental Resistances)\b/,
  chaos: /\bChaos\b/,
  attack: /\b(?:Attacks?|Accuracy)\b/,
  caster: /\b(?:Cast|Spells?)\b/,
  speed: /\bSpeed\b/,
  attribute: /\b(?:Strength|Dexterity|Intelligence|Attributes)\b/,
  minion: /\bMinions?\b/,
};
const NO_KIND = /^Grants |Converted|allowed/;

export const raisedImplicit = (en: string, kind?: string): boolean => !!kind && !NO_KIND.test(en) && !!IMPLICIT_KINDS[kind]?.test(en);

// The implicit lines as the item shows them; `lines` go in the order of the base.
export const shownImplicits = (item: CraftItem, lines: readonly string[]): string[] =>
  lines.map((l, i) => (item.quality?.value && raisedImplicit(item.base.implicit[i] ?? '', item.quality.kind) ? l.replace(/\d+(?:\.\d+)?/g, (n) => raised(n, item.quality!.value, rangesOf(item.base.implicit[i]).flat())) : l));

export function addQuality(src: CraftItem, mat: Material, rnd: () => number): ApplyResult {
  const kind = mat.quality!;
  const now = src.quality?.kind === kind ? src.quality.value : 0;
  const max = maxQuality(src);
  if (now >= max) return fail('craft.err.maxQuality', { n: max });
  // One or two points each.
  const item = { ...clone(src), quality: { kind, value: Math.min(max, now + 1 + Math.floor(rnd() * 2)) } };
  return { ok: true, item, added: [], removed: [], rerolled: false };
}

// How much likelier the matching modifiers get: not an official number.
export function catalysedWeight(item: CraftItem): ((r: CraftRow) => number) | null {
  const q = item.quality;
  if (!q?.value || !q.kind) return null;
  const times = 1 + 0.2 * Math.min(q.value, DEFAULT_MAX) + 0.12 * Math.max(0, q.value - DEFAULT_MAX);
  return (r) => (raisedBy(r, q.kind) ? r.w * times : r.w);
}
