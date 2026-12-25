import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { ConfigService } from '../background/config.service';
import type { CompareWarning } from '../background/bridge';
import { slotLabel, warningText } from '../compare/compare-text';
import { rowTone, summaryText } from '../compare/compare-view';
import { I18n } from '../i18n/i18n';
import { keyLabel } from '../ui/key-label';
import type { AnswerKind, ItemAnswer, Need } from './item-answer';
import { ItemAnswerState } from './item-answer.state';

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

const GOOD: ReadonlySet<AnswerKind> = new Set(['wear', 'wearSlight', 'fills', 'keep', 'mixed']);
// What the lists of gains and losses don't show.
const COSTS: ReadonlySet<string | undefined> = new Set(['RESOURCE_FAILURE', 'SPIRIT_SHORTAGE', 'SPIRIT_SHORTAGE_UNVERIFIED', 'MAIN_SKILL_INVALID']);

// The answer over the modifier list of the item card (CapsLock).
@Component({
  selector: 'app-item-answer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './item-answer.component.html',
  styleUrl: './item-answer.component.scss',
})
export class ItemAnswerComponent {
  private i18n = inject(I18n);
  private cfg = inject(ConfigService);
  private state = inject(ItemAnswerState);

  protected readonly view = computed(() => {
    const a = this.state.answer();
    if (!a) return null;
    return { kind: a.kind, tone: a.versus === 'empty' && a.kind === 'fills' ? 'even' : TONE[a.kind], title: this.title(a), lines: this.lines(a), next: this.next(a) };
  });

  // A ring, a jewel or a one-hand weapon has more than one place to go.
  private title(a: ItemAnswer): string {
    const title = this.i18n.t('answer.' + a.kind);
    return a.slot && GOOD.has(a.kind) && this.state.slotCount() > 1 ? `${title} · ${slotLabel(this.i18n, a.slot.label)}` : title;
  }

  private versus(a: ItemAnswer): string[] {
    if (a.versus === 'off') return [];
    if (a.versus === 'mixed') return this.both(a);
    return [this.i18n.t('answer.vs.' + (a.versus === 'unsure' && this.state.partial() ? 'partial' : a.versus))];
  }

  // Both sides, also when the lists have no name for one of them (life regeneration, the biggest hit).
  private both(a: ItemAnswer): string[] {
    const costs = (a.slot?.presentation.warnings ?? []).filter((w) => COSTS.has(w.code)).map((w) => warningText(this.i18n, w));
    const has = (tone: string) => a.slot?.presentation.rows.some((r) => r.key !== 'worst_max_hit' && rowTone(r) === tone);
    const missing = !has('pos') ? 'answer.more.gain' : !has('neg') && !costs.length ? 'answer.more.loss' : '';
    return [this.summary(a), ...costs, missing && this.i18n.t(missing)];
  }

  private lines(a: ItemAnswer): string[] {
    const t = (key: string, params?: Record<string, string>) => this.i18n.t(key, params);
    const versus = this.versus(a);
    const worth = this.state.worth();
    const needs = a.needs.length ? t('answer.needs', { needs: this.needsText(a.needs) }) : '';
    const list: Record<AnswerKind, () => string[]> = {
      wear: () => [this.summary(a)],
      wearSlight: () => [this.summary(a)],
      fills: () => (a.versus === 'empty' ? [t('answer.fills.same'), needs, t('answer.noBuyer')] : [this.summary(a)]),
      worn: () => [t('answer.noBuyer')],
      keep: () => [needs ? t('answer.keep.d', { needs: this.needsText(a.needs) }) : this.summary(a), ...a.lost.map((w) => this.lostText(w))],
      price: () => [this.reasons(), ...versus],
      maybe: () => [this.doubt(), ...versus],
      busy: () => [],
      mixed: () => [...versus, needs, worth?.worth === 'maybe' ? t('answer.maybeToo') : ''],
      same: () => [t('answer.noBuyer')],
      leave: () => [t('answer.leave.d')],
      noSell: () => [a.versus === 'off' && !this.state.hasCharacter() ? t('answer.noCharacter') : '', ...versus],
    };
    return [...list[a.kind](), a.behind && GOOD.has(a.kind) ? t('answer.behind') : '', a.alsoSells ? t('answer.alsoPrice') : ''].filter(Boolean);
  }

  // The key that goes on from here.
  private next(a: ItemAnswer): { key: string; label: string } | null {
    const { hotkeys, price } = this.cfg.config();
    const sells = a.alsoSells || a.kind === 'price' || a.kind === 'maybe';
    if (sells) return price.enabled && hotkeys.priceCheck ? { key: keyLabel(hotkeys.priceCheck), label: this.i18n.t('help.hk.priceCheck') } : null;
    return a.slot && a.kind !== 'leave' && a.kind !== 'worn' && hotkeys.pobCompare ? { key: keyLabel(hotkeys.pobCompare), label: this.i18n.t('answer.details') } : null;
  }

  private summary(a: ItemAnswer): string {
    return summaryText(this.i18n, a.slot?.presentation.rows ?? []);
  }

  // PoB's own text says that the item can't be used, but the attribute only goes away with the swap.
  private lostText(w: CompareWarning): string {
    if (w.code !== 'EQUIP_REQUIREMENT_NOT_MET') return warningText(this.i18n, w);
    const { cand = 0, cap = 0 } = w.values ?? {};
    return this.i18n.t('answer.lost', { attr: this.i18n.t('compare.attr.' + w.metric), cand: Math.round(cand), cap: Math.round(cap) });
  }

  private reasons(): string {
    const worth = this.state.worth();
    if (!worth) return this.i18n.t('answer.unique');
    // The fractured one already has its own words.
    const n = worth.mods.length - (worth.traits.includes('fractured') ? 1 : 0);
    const good = n ? [this.i18n.t(n === 1 ? 'answer.mods.one' : 'answer.mods', { n })] : [];
    return [...worth.traits.map((x) => this.i18n.t('answer.trait.' + x)), ...good].join(' · ');
  }

  // Why it only may sell.
  private doubt(): string {
    const worth = this.state.worth();
    if (worth?.worth !== 'maybe') return this.i18n.t('answer.unsure');
    return this.i18n.t('answer.' + (worth.note ?? (worth.unsure ? 'unsure' : 'close')));
  }

  private needsText(needs: Need[]): string {
    const level = needs.find((n) => n.what === 'level');
    const attrs = needs
      .filter((n) => n.what !== 'level')
      .map((n) => this.i18n.t('answer.need.attr', { n: n.value, attr: this.i18n.t('compare.attr.' + n.what) }));
    const all = [...(level ? [this.i18n.t('answer.need.level', { n: level.value })] : []), ...attrs];
    return all.join(this.i18n.t('compare.sum.and'));
  }
}
