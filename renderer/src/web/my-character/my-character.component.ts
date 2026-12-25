import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, resource, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { CharacterStage } from '../../../../ipc/models';
import { bridge } from '../background/bridge';
import { DataService } from '../background/data.service';
import { CHARACTER_PROFILE_ID, PobService } from '../background/pob.service';
import { FollowGemData } from '../builds/follow/card/follow-gem-data';
import { FollowDollComponent } from '../builds/follow/follow-doll.component';
import { FollowGemsComponent } from '../builds/follow/follow-gems.component';
import { FollowTreeComponent } from '../builds/follow/follow-tree.component';
import { FollowService } from '../builds/follow/follow.service';
import { I18n, TPipe } from '../i18n/i18n';
import { nodeFor } from '../passive-tree/node-for';
import { BusyDirective } from '../ui/busy.directive';
import { classArt } from '../ui/class-art';
import { IconComponent } from '../ui/icon.component';
import { MotionService } from '../ui/motion.service';
import { characterDiff, type CharacterDiff } from './character-diff';
import { DEMO_CHARACTER } from './character-demo';
import { CharacterPasteComponent, importErrorKey } from './character-paste.component';
import { CharacterUpdateService } from './character-update.service';
import { CharacterService } from './character.service';
import { CheckupComponent } from './checkup.component';
import { POB2_DOWNLOAD } from './checkup-text';

type DiffRowId = 'gems' | 'notables' | 'small' | 'extra';
interface DiffRow {
  id: DiffRowId;
  label: string;
  count: number;
  bad: boolean;
  icon: string;
  // Art in the place of the icon, when there is one.
  img?: string;
  // What the row has, shown while it is closed.
  names: string;
}

@Component({
  selector: 'app-my-character',
  imports: [NgTemplateOutlet, TPipe, BusyDirective, IconComponent, RouterLink, CharacterPasteComponent, CheckupComponent, FollowDollComponent, FollowGemsComponent, FollowTreeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './my-character.component.html',
  styleUrls: ['../patrimony/patrimony.component.scss', '../builds/follow/follow-side.scss', './my-character.component.scss'],
})
export class MyCharacterComponent {
  protected readonly pob = inject(PobService);
  protected readonly character = inject(CharacterService);
  protected readonly updates = inject(CharacterUpdateService);
  protected readonly follow = inject(FollowService);
  private readonly doc = inject(DOCUMENT);
  private readonly motion = inject(MotionService);
  private readonly data = inject(DataService);
  private readonly gems = inject(FollowGemData);
  private readonly i18n = inject(I18n);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly confirmRemove = signal(false);
  // What gets the focus in the open paste panel: the file is what an update that failed needs.
  protected readonly pasting = signal<'code' | 'file' | null>(null);
  // Gem that the check-up talked about, in English.
  protected readonly marked = signal('');
  private readonly opened = signal<ReadonlySet<DiffRowId>>(new Set<DiffRowId>(['gems']));

  // Browser test: #/meu-personagem?demo=1 shows a sample character (character-demo.ts).
  private readonly demo = !bridge.isElectron && /[?&]demo=1\b/.test(location.hash);
  private readonly demoPastedAt = Date.now();
  protected readonly active = computed(() => this.demo || this.character.active());
  protected readonly pastedDate = computed(() => (this.demo ? this.character.formatDate(this.demoPastedAt) : this.character.pastedDate()));

  private readonly info = computed(() => (this.demo ? DEMO_CHARACTER : this.character.info()));
  // The ascendancy names the character; the class stands in while there is none.
  protected readonly classTitle = computed(() => {
    const c = this.info();
    return c ? this.data.gameName(c.ascendancy || c.className, 'classes') : '';
  });
  protected readonly classLine = computed(() => {
    const c = this.info();
    return c?.ascendancy ? this.data.gameName(c.className, 'classes') : '';
  });
  protected readonly portrait = computed(() => {
    const c = this.info();
    return c ? classArt(c.className, c.ascendancy ?? '') : null;
  });
  protected readonly levelText = computed(() => {
    const level = this.info()?.level;
    return level ? `${this.i18n.t('level.char')} ${level}` : '';
  });

  private readonly stage = computed(() => {
    const b = this.follow.build();
    return b ? (b.stages[Math.max(0, this.follow.current())] ?? null) : null;
  });

  // Re-read when the code is pasted again or the followed build or its stage changes.
  // The character info is a new object on every settings save; only a new paste loads the panels again.
  private readonly pastedAt = computed(() => this.character.info()?.pastedAt ?? 0);
  private readonly diffData = resource({
    params: () => {
      const pastedAt = this.pastedAt();
      if (!this.active() || (!bridge.isElectron && !this.demo)) return undefined;
      return { pastedAt, stage: this.stage(), kind: this.follow.build()?.source.kind ?? null };
    },
    loader: async ({ params }): Promise<CharacterDiff | null> => {
      const res = await this.pob.buildData(CHARACTER_PROFILE_ID);
      if (!res.ok) return null;
      const spec = res.data.treeSpecs.find((s) => s.active) ?? res.data.treeSpecs[0];
      const tree = spec && params.stage?.tree ? await this.pob.pob2Tree(spec.treeVersion || undefined).then((r) => (r.ok ? r.data : null), () => null) : null;
      return characterDiff(res.data, params.stage, params.kind, (id) => nodeFor(tree, id, spec?.classId, spec?.ascendClassId) ?? null);
    },
  });
  // The item set and the tree picked in the Upgrader, the same ones of the check-up; empty = the ones active in the file.
  private readonly picked = computed(
    () => {
      const p = this.pob.characterProfile();
      // A loadout changes both.
      const on = p?.loadoutId ? this.pob.presets() : null;
      return {
        items: String(p?.itemSetId || on?.item_sets?.active_id || ''),
        tree: String(p?.treeSetId || on?.tree_sets?.tree_sets?.find((s) => s.active)?.id || ''),
      };
    },
    { equal: (a, b) => a.items === b.items && a.tree === b.tree },
  );
  // Items, gems and tree of the pasted character, drawn by the Build do guia panels.
  private readonly mineData = resource({
    params: () => (this.active() ? { pastedAt: this.pastedAt(), ...this.picked() } : undefined),
    loader: ({ params }) => bridge.character.stage(params.items, params.tree).catch(() => null),
  });
  // While an update is read, the pieces of before stay: without them the panels would blink and the page go back to the top.
  private lastMine: { of: string; stage: CharacterStage | null } | null = null;
  protected readonly mine = computed(() => {
    const of = `${this.info()?.className} ${this.info()?.ascendancy} ${this.pob.characterFile()}`;
    if (this.mineData.hasValue()) this.lastMine = { of, stage: this.mineData.value() };
    return this.lastMine?.of === of && this.active() ? this.lastMine.stage : null;
  });
  protected readonly mineLoading = computed(() => this.mineData.isLoading() && !this.mine());
  protected readonly mineGems = computed(() => !!this.mine()?.groups.some((g) => g.gems.length));
  protected readonly mineTree = computed(() => (this.mine()?.tree?.nodes.length ? this.mine()!.tree : null));

  protected readonly diff = computed(() => (this.diffData.hasValue() ? this.diffData.value() : null));
  protected readonly diffLoading = computed(() => this.diffData.isLoading());
  protected readonly diffEmpty = computed(() => {
    const d = this.diff();
    return !!d && !d.missingSkills.length && !d.missingSupports.length && !d.missingNotables.length && !d.extraNotables.length && !d.missingSmall && !d.extraSmall;
  });

  // Comparison rows of the side column; each one opens its list on click.
  protected readonly rows = computed((): DiffRow[] => {
    const d = this.diff();
    if (!d) return [];
    const gems = d.missingSkills.length + d.missingSupports.reduce((n, s) => n + s.supports.length, 0);
    const skills = [...d.missingSkills, ...d.missingSupports.map((s) => s.skill)];
    const rows: DiffRow[] = [
      { id: 'gems', label: 'character.diff.gems', count: gems, bad: true, icon: 'gem', img: skills.map((s) => this.gems.icon(s)).find(Boolean), names: this.gemNames(skills) },
    ];
    if (d.hasTree) {
      rows.push(
        { id: 'notables', label: 'character.side.notables', count: d.missingNotables.length, bad: true, icon: 'star', names: d.missingNotables.join(', ') },
        { id: 'small', label: 'character.side.small', count: d.missingSmall, bad: false, icon: 'branch', names: '' },
        { id: 'extra', label: 'character.diff.treeExtra', count: d.extraNotables.length + d.extraSmall, bad: false, icon: 'minus', names: d.extraNotables.join(', ') },
      );
    }
    return rows;
  });

  // One message at a time, above the buttons: the answer to the click, then what makes the click worth it.
  protected readonly message = computed((): { tone: 'ok' | 'warn' | 'note'; text: string } | null => {
    const note = this.updates.note();
    if (note) return { tone: note.good ? 'ok' : 'warn', text: note.text };
    const source = this.updates.source();
    if (source?.newer) return { tone: 'note', text: this.i18n.t('character.savedAgain', { date: this.character.formatDate(source.savedAt) }) };
    const stale = this.character.stale();
    if (stale) return { tone: 'warn', text: this.i18n.t(source === null ? 'character.stale.file' : 'character.stale', { ...stale }) };
    return source === null ? { tone: 'note', text: this.i18n.t('character.update.unlinked') } : null;
  });

  // The character came as a code: there is nothing that Update could read again.
  protected readonly noFile = computed(() => this.updates.source() === null);

  constructor() {
    this.gems.load();
    this.updates.watch(inject(DestroyRef));
    // The first file replaces the panel that opened it.
    effect(() => {
      this.pastedAt();
      untracked(() => void this.updates.look());
    });
    // The first character takes the place of the button that brought it.
    let had = this.active();
    effect(() => {
      const has = this.active();
      if (has && !had) this.focusOn('app-checkup h3');
      had = has;
    });
  }

  protected isOpen(id: DiffRowId): boolean {
    return this.opened().has(id);
  }

  protected toggle(id: DiffRowId): void {
    const next = new Set(this.opened());
    if (!next.delete(id)) next.add(id);
    this.opened.set(next);
  }

  // The panel takes the place of the buttons, so the focus goes back to them.
  protected closePaste(to = '.go .btn:last-child'): void {
    this.pasting.set(null);
    this.focusOn(to);
  }

  private focusOn(to: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(to)?.focus(), { injector: this.injector });
  }

  protected async renew(): Promise<void> {
    if (this.noFile()) return this.openFile();
    const read = await this.updates.update();
    this.pasting.set(!read && this.active() ? 'file' : null);
  }

  protected async openFile(): Promise<void> {
    const code = await this.updates.open();
    if (code) this.updates.note.set({ good: false, text: this.i18n.t(importErrorKey(code)), reopen: true });
  }

  protected saved(): void {
    this.closePaste('.go .btn');
    void this.updates.changed();
  }

  protected download(): void {
    void bridge.files.openExternal(POB2_DOWNLOAD);
  }

  // The check-up points at a panel further down.
  protected reveal({ panel, gem }: { panel: 'gems' | 'tree'; gem: string }): void {
    this.marked.set(gem);
    const el = this.doc.getElementById(`char-${panel}`);
    el?.focus({ preventScroll: true });
    const behavior = this.motion.level() === 'off' ? 'auto' : 'smooth';
    // With many skills, the gem can be below the fold of its own panel.
    afterNextRender(
      () => {
        const gemName = el?.querySelector('.mark');
        if (gemName) gemName.scrollIntoView({ behavior, block: 'center' });
        else el?.scrollIntoView({ behavior, block: 'start' });
      },
      { injector: this.injector },
    );
  }

  protected async remove(): Promise<void> {
    this.confirmRemove.set(false);
    await this.pob.clearCharacter();
    await this.updates.changed();
  }

  protected gemNames(names: readonly string[]): string {
    return names.map((n) => this.gems.name(n)).join(', ');
  }
}
