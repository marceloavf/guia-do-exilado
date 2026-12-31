import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { I18n, TPipe } from '../i18n/i18n';
import { CharacterService } from '../my-character/character.service';
import { IconComponent } from '../ui/icon.component';
import { SelectComponent, type SelectOption } from '../ui/select.component';
import { CraftDataService } from './craft-data.service';
import { CATEGORIES, type CraftCategory, baseHint, categoryOf, maxSockets } from './craft-engine';
import { catalystMaterials, qualityCap, qualityUse } from './craft-quality';
import { CraftState, shownRange } from './craft.state';

const capitalized = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

@Component({
  selector: 'app-craft-setup',
  host: { style: 'display: contents' },
  imports: [NgTemplateOutlet, TPipe, IconComponent, SelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './craft-setup.component.html',
  styleUrls: ['./shared.scss', './craft-setup.component.scss'],
})
export class CraftSetupComponent {
  protected readonly cd = inject(CraftDataService);
  protected readonly i18n = inject(I18n);
  protected readonly state = inject(CraftState);
  protected readonly character = inject(CharacterService);

  private readonly classes = computed(() => this.cd.index()?.classes ?? []);

  protected readonly category = computed<CraftCategory>(() => {
    const c = this.classes().find((x) => x.slug === this.state.slug());
    return c ? categoryOf(c) : 'weapon2';
  });

  protected readonly categoryOptions = computed<SelectOption[]>(() => {
    const have = new Set(this.classes().map(categoryOf));
    return CATEGORIES.filter((c) => have.has(c)).map((c) => ({ value: c, label: this.i18n.t('craft.cat.' + c) }));
  });

  protected readonly classOptions = computed<SelectOption[]>(() =>
    this.classes()
      .filter((c) => categoryOf(c) === this.category())
      .map((c) => ({ value: c.slug, label: this.i18n.t('craft.class.' + c.slug) })),
  );

  // The material in hand is put down: it follows the mouse, under the list.
  protected openCharacter(): void {
    this.state.cancel();
    this.state.picking.set(true);
  }

  protected pickCategory(cat: CraftCategory): void {
    const first = this.classes().find((c) => categoryOf(c) === cat);
    if (first && cat !== this.category()) void this.state.pickClass(first.slug);
  }

  protected readonly baseOptions = computed<SelectOption[]>(() => {
    const d = this.state.data();
    if (!d) return [];
    const lang = this.state.lang();
    return d.bases
      .map((b, i) => ({ b, i }))
      .sort((x, y) => y.b.lvl - x.b.lvl)
      .map(({ b, i }) => {
        const hint = shownRange(baseHint(b, d, lang));
        return { value: i, label: (lang === 'pt' ? b.pt : b.name) + (b.lvl ? ` (${b.lvl})` : '') + (hint ? ` · ${hint}` : '') };
      });
  });

  protected readonly baseValue = computed(() => {
    const base = this.state.item()?.base;
    return base ? (this.state.data()?.bases.indexOf(base) ?? null) : null;
  });

  protected readonly socketMax = computed(() => (this.state.data() ? maxSockets(this.state.data()!) : 0));

  protected readonly qualityUse = computed(() => (this.state.data() ? qualityUse(this.state.data()!) : ''));
  protected readonly qualityMax = computed(() => (this.state.item() ? qualityCap(this.state.item()!, this.qualityUse()) : 0));

  protected readonly kindOptions = computed<SelectOption[]>(() => [
    { value: '', label: this.i18n.t('craft.quality.none') },
    ...(this.state.data() ? catalystMaterials(this.state.data()!) : []).map((m) => ({ value: m.quality!, label: capitalized(this.i18n.t('craft.kind.' + m.quality)) })),
  ]);

  // A kind picked on an item without quality starts at the most it can have.
  protected setKind(kind: string): void {
    const it = this.state.item();
    if (it) this.state.setQuality(kind ? { kind, value: it.quality?.value || this.qualityMax() } : undefined);
  }

  protected setQuality(field: HTMLInputElement): void {
    const it = this.state.item();
    if (!it) return;
    const value = Math.max(0, Math.min(this.qualityMax(), Math.round(Number(field.value)) || 0));
    field.value = String(value);
    this.state.setQuality(value ? { ...it.quality, value } : undefined);
  }

  protected pickBase(i: number): void {
    this.state.resetItem(this.state.data()?.bases[i]);
  }

  // The field gets the number in use back: a kept value would leave the typed text there.
  protected setIlvl(field: HTMLInputElement): void {
    const n = Math.max(1, Math.min(100, Math.round(Number(field.value)) || 82));
    field.value = String(n);
    this.state.ilvl.set(n);
    const it = this.state.item();
    if (it) this.state.item.set({ ...it, ilvl: n });
  }

  // Not in the history: it can't take away a socket that has something in it.
  protected setSockets(field: HTMLInputElement): void {
    const it = this.state.item();
    if (!it) return;
    const n = Math.max(it.socketed.length, Math.min(this.socketMax(), Math.round(Number(field.value)) || 0));
    field.value = String(n);
    this.state.item.set({ ...it, sockets: n });
  }
}
