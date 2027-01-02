import { qualityLabel, shownImplicits, shownMod } from './craft-quality';
import { craftProps, itemRuneLines, rolledImplicits } from './craft-stats';
import type { CraftItem } from './craft-types';

const RARITY = { normal: 'Normal', magic: 'Magic', rare: 'Rare' } as const;

const nameLines = (it: CraftItem): string[] => {
  if (it.rarity === 'rare') return [it.base.name, it.base.name];
  const affix = (gen: number): string | undefined => it.mods.find((m) => m.row.gen === gen)?.row.name?.en;
  return [it.rarity === 'magic' ? [affix(1), it.base.name, affix(2)].filter(Boolean).join(' ') : it.base.name];
};

const marked = (text: string, mark: string): string[] => text.split('\n').map((l) => `${l} (${mark})`);

// The item as the game copies it, always in English. Pure.
export function craftItemText(it: CraftItem, itemClass: string): string {
  const quality = it.quality?.value ? [`${qualityLabel(it.quality.kind)}: +${it.quality.value}% (augmented)`] : [];
  // The game doesn't print the movement penalty of the base.
  const props = craftProps(it, 'en').filter((p) => !/Movement Speed/i.test(p)).map((p) => (it.base.props.includes(p) ? p : `${p} (augmented)`));
  const implicits = shownImplicits(it, rolledImplicits(it, it.base.implicit)).filter((l) => !/hidden/i.test(l));
  const mods = it.mods.flatMap((m) => {
    if (m.mark) return [`(${m.mark.name})`];
    if (m.unrevealed) return ['(unrevealed desecrated modifier)'];
    return m.fractured ? marked(shownMod(it, m, 'en'), 'fractured') : [shownMod(it, m, 'en')];
  });
  return [
    [`Item Class: ${itemClass}`, `Rarity: ${RARITY[it.rarity]}`, ...nameLines(it)],
    [...quality, ...props],
    it.base.req ? [it.base.req] : [],
    it.sockets ? [`Sockets: ${'S '.repeat(it.sockets)}`] : [],
    [`Item Level: ${it.ilvl}`],
    (it.enchants ?? []).flatMap((m) => marked(shownMod(it, m, 'en'), 'enchant')),
    itemRuneLines(it, 'en').flatMap((r) => marked(r.text, 'rune')),
    implicits.flatMap((l) => (l.startsWith('Grants Skill: ') ? [l] : marked(l, 'implicit'))),
    mods,
    it.sanctified ? ['Sanctified'] : [],
    it.corrupted ? ['Corrupted'] : [],
  ]
    .filter((part) => part.length)
    .map((part) => part.join('\n'))
    .join('\n--------\n');
}
