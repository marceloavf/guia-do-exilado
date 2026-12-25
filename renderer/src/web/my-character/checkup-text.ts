import type { CheckupElement } from '../background/bridge';
import { slotLabel } from '../compare/compare-text';
import type { I18n } from '../i18n/i18n';
import type { Checkup, CheckupGain, CheckupLine, CheckupTopic, ResistWant } from './checkup';

// What the title is about: an element with its number, or an empty slot.
interface CheckupChip {
  text: string;
  value: string;
  element: CheckupElement | null;
}

export interface CheckupText {
  // The whole title in one piece, for screen readers and for "Hidden: …".
  title: string;
  head: string;
  chips: CheckupChip[];
  detail: string;
  button: string;
}

// Where the program is published; the same project of NOTICE.md.
export const POB2_DOWNLOAD = 'https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases/latest';

const ATTRIBUTE = { str: 'compare.attr.strength', dex: 'compare.attr.dexterity', int: 'compare.attr.intelligence' } as const;
const RESIST = { fire: 'compare.noun.fire_res', cold: 'compare.noun.cold_res', lightning: 'compare.noun.lightning_res', chaos: 'compare.noun.chaos_res' } as const;

// "Weapon", not "Weapon 1": nothing here is about the second one.
const slotName = (i18n: I18n, slot: string) => (slot === 'Weapon 1' ? i18n.t('checkup.weapon') : slotLabel(i18n, slot));
const list = (i18n: I18n, parts: readonly string[]) => new Intl.ListFormat(i18n.locale(), { type: 'conjunction' }).format(parts);
const elementName = (i18n: I18n, element: CheckupElement) => i18n.t(`compare.resShort.${element}`);

// gemName: PoB2 writes English names, and the player reads them in the language of their game.
export function checkupText(i18n: I18n, line: CheckupLine, gemName: (name: string) => string): CheckupText {
  const button = i18n.t(`checkup.go.${line.go.to}`);
  const plain = (title: string, detail: string): CheckupText => ({ title, head: title, chips: [], detail, button });
  const withChips = (head: string, chips: CheckupChip[], detail: string): CheckupText => ({ title: `${head}: ${chips.map((c) => `${c.text} ${c.value}`.trim()).join(', ')}`, head, chips, detail, button });
  switch (line.kind) {
    case 'empty':
      return withChips(
        i18n.t('checkup.empty'),
        line.slots.map((slot) => ({ text: slotName(i18n, slot), value: '', element: null })),
        i18n.t('checkup.empty.d'),
      );
    case 'resist': {
      const chips = line.gaps.map((g) => ({ text: elementName(i18n, g.element), value: `${g.total}%`, element: g.element }));
      // The limit is the same number for every element of a line, but for the rare build that raises only one.
      const goal = Math.max(...line.gaps.map((g) => g.goal));
      if (line.campaign) return withChips(i18n.t('checkup.resist'), chips, i18n.t(line.maybeMaps ? 'checkup.resist.late' : 'checkup.resist.campaign', { goal }));
      const weak = line.weakSlot ? ` ${i18n.t('checkup.resist.weak', { slot: slotName(i18n, line.weakSlot) })}` : '';
      return withChips(i18n.t('checkup.resist'), chips, i18n.t('checkup.resist.maps', { goal }) + weak);
    }
    case 'attribute': {
      const name = line.gem ? gemName(line.name) : slotName(i18n, line.name);
      const attribute = i18n.t(ATTRIBUTE[line.attribute]);
      return plain(i18n.t('checkup.attribute', { n: line.short, attribute }), i18n.t(line.oldTree ? 'checkup.attribute.oldTree' : 'checkup.attribute.d', { name, attribute }));
    }
    case 'points':
      return plain(i18n.t('checkup.points', { n: line.points }), i18n.t('checkup.points.d'));
    case 'gem':
      return plain(i18n.t('checkup.gem', { name: gemName(line.name), level: line.level }), i18n.t('checkup.gem.d', { allowed: line.allowed }));
    case 'reward': {
      const spirit = line.what === 'spirit';
      return plain(i18n.t('checkup.reward', { n: spirit ? line.amount : `${line.amount}%`, what: i18n.t(line.what === 'spirit' ? 'compare.noun.spirit' : RESIST[line.what]), act: line.act }), i18n.t('checkup.reward.d'));
    }
    case 'chaos':
      return plain(i18n.t('checkup.chaos'), i18n.t('checkup.chaos.d', { n: line.total }));
    case 'spirit':
      return plain(i18n.t('checkup.spirit', { n: line.free }), i18n.t('checkup.spirit.d'));
  }
}

// Why the player came, on the screen that the button opened: short enough to stay on one line with the way back.
export function errandText(i18n: I18n, line: CheckupLine, gemName: (name: string) => string): { reason: string; hint: string } {
  const reason = `${checkupText(i18n, line, gemName).title}.`;
  if (line.go.to !== 'vendor') return { reason, hint: '' };
  return { reason, hint: i18n.t(line.kind === 'empty' && line.slots.includes('Weapon 1') ? 'checkup.errand.weapon' : 'checkup.errand.vendor') };
}

// "Fire Resistance", for the filter that the Upgrader opens with.
export const wantText = (i18n: I18n, want: ResistWant): string => i18n.t(RESIST[want.element]);

// "Resistances, attributes and main gem", for what could not be checked.
export function topicList(i18n: I18n, topics: readonly CheckupTopic[]): string {
  return list(
    i18n,
    topics.map((topic) => i18n.t(`checkup.topic.${topic}`)),
  );
}

// Topics that a piece PoB2 does not know leaves without an answer; the others have reasons of their own.
const BY_PIECE: readonly CheckupTopic[] = ['resist', 'attribute'];

export function unsureText(i18n: I18n, { unsure, unread }: Checkup): string[] {
  const byPiece = unread.length ? unsure.filter((topic) => BY_PIECE.includes(topic)) : [];
  const others = unsure.filter((topic) => !byPiece.includes(topic));
  return [
    ...(byPiece.length ? [i18n.t('checkup.unread', { slot: list(i18n, unread.map((slot) => slotName(i18n, slot))), list: topicList(i18n, byPiece) })] : []),
    ...(others.length ? [i18n.t('checkup.unsure', { list: topicList(i18n, others) })] : []),
  ];
}

const MAX_GAINS = 3;

// "Fire 41% → 75%, Strength 61 → 80 and Belt".
export function gainList(i18n: I18n, gains: readonly CheckupGain[], gemName: (name: string) => string): string {
  const one = (g: CheckupGain): string => {
    switch (g.kind) {
      case 'resist':
        return `${elementName(i18n, g.element)} ${g.from}% → ${g.to}%`;
      case 'attribute': {
        const name = i18n.t(ATTRIBUTE[g.attribute]);
        return g.to > g.from ? `${name} ${g.from} → ${g.to}` : name;
      }
      case 'empty':
        return slotName(i18n, g.slot);
      case 'gem':
        return `${gemName(g.name)} ${g.from} → ${g.to}`;
    }
  };
  return list(i18n, gains.slice(0, MAX_GAINS).map(one));
}
