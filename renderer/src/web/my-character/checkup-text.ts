import type { I18n } from '../i18n/i18n';
import { slotLabel } from '../compare/compare-text';
import type { CheckupLine, CheckupTopic } from './checkup';

export interface CheckupText {
  title: string;
  detail: string;
  button: string;
}

const ATTRIBUTE = { str: 'compare.attr.strength', dex: 'compare.attr.dexterity', int: 'compare.attr.intelligence' } as const;

// gemName: PoB2 writes English names, and the player reads them in the language of their game.
export function checkupText(i18n: I18n, line: CheckupLine, gemName: (name: string) => string): CheckupText {
  const slot = (name: string) => slotLabel(i18n, name);
  const button = i18n.t(`checkup.go.${line.go.to}`);
  switch (line.kind) {
    case 'empty':
      return { title: i18n.t('checkup.empty', { slots: line.slots.map(slot).join(', ') }), detail: i18n.t('checkup.empty.d'), button };
    case 'resist': {
      const list = line.gaps.map((g) => i18n.t('checkup.resist.one', { element: i18n.t(`compare.resShort.${g.element}`), n: g.total })).join(', ');
      // The limit is the same number for every element of a line, but for the rare build that raises only one.
      const goal = Math.max(...line.gaps.map((g) => g.goal));
      if (line.campaign) return { title: i18n.t('checkup.resist', { list }), detail: i18n.t(line.maybeMaps ? 'checkup.resist.late' : 'checkup.resist.campaign', { goal }), button };
      return { title: i18n.t('checkup.resist', { list }), detail: line.weakSlot ? i18n.t('checkup.resist.maps', { goal, slot: slot(line.weakSlot) }) : i18n.t('checkup.resist.mapsAny', { goal }), button };
    }
    case 'attribute': {
      const name = line.gem ? gemName(line.name) : slot(line.name);
      const detail = i18n.t(line.gem ? 'checkup.attribute.gem' : 'checkup.attribute.item', { name });
      return { title: i18n.t('checkup.attribute', { n: line.short, attribute: i18n.t(ATTRIBUTE[line.attribute]) }), detail: line.oldTree ? `${detail} ${i18n.t('checkup.oldTree')}` : detail, button };
    }
    case 'points':
      return { title: i18n.t('checkup.points', { n: line.points }), detail: i18n.t('checkup.points.d'), button };
    case 'gem':
      return { title: i18n.t('checkup.gem', { name: gemName(line.name), level: line.level }), detail: i18n.t('checkup.gem.d', { allowed: line.allowed }), button };
    case 'reward':
      return { title: i18n.t('checkup.reward', { n: line.what === 'spirit' ? line.amount : `${line.amount}%`, what: i18n.t(line.what === 'spirit' ? 'compare.noun.spirit' : `compare.noun.${line.what}_res`), act: line.act }), detail: i18n.t('checkup.reward.d'), button };
    case 'chaos':
      return { title: i18n.t('checkup.chaos'), detail: i18n.t('checkup.chaos.d', { n: line.total }), button };
    case 'spirit':
      return { title: i18n.t('checkup.spirit', { n: line.free }), detail: i18n.t('checkup.spirit.d'), button };
  }
}

// "Resistances, attributes and main gem", for the panel with nothing to fix.
export function topicList(i18n: I18n, topics: readonly CheckupTopic[]): string {
  return new Intl.ListFormat(i18n.locale(), { type: 'conjunction' }).format(topics.map((topic) => i18n.t(`checkup.topic.${topic}`)));
}
