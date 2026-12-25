import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, effect, inject, input, output, resource, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import type { FollowItem } from '../../../../ipc/models';
import { bridge, type CharacterFacts } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { PobService } from '../background/pob.service';
import { FollowGemData } from '../builds/follow/card/follow-gem-data';
import { FollowArtService } from '../builds/follow/follow-art.service';
import { fallbackIcon, slotKind } from '../builds/follow/follow-doll-layout';
import { RES_ICON } from '../compare/compare-model';
import { I18n, TPipe } from '../i18n/i18n';
import { RewardsService } from '../leveling/rewards.service';
import { VendorChoicesStore } from '../stash-search/vendor-choices.store';
import { BusyDirective } from '../ui/busy.directive';
import { IconComponent } from '../ui/icon.component';
import { gearSlotKey } from '../upgrader/gear-slots';
import { UpgradeSearchService } from '../upgrader/upgrade-search.service';
import { CharacterUpdateService } from './character-update.service';
import { CharacterService } from './character.service';
import { MAX_LINES, checkup, improved, type CheckupLine } from './checkup';
import { CheckupService } from './checkup.service';
import { POB2_DOWNLOAD, checkupText, gainList, unsureText, wantText, type CheckupText } from './checkup-text';

interface Picture {
  img: string;
  icon: string;
  tone: '' | 'gem' | 'none';
}

interface Row extends CheckupText {
  id: string;
  line: CheckupLine;
  pic: Picture;
  // Just hidden by the player: it keeps its place, with the way back.
  gone: boolean;
}

// At most three things to fix first, each with one button to a screen that already exists.
@Component({
  selector: 'app-checkup',
  imports: [NgTemplateOutlet, TPipe, BusyDirective, IconComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './checkup.component.html',
  styleUrls: ['../builds/follow/follow-box.scss', './checkup.component.scss'],
})
export class CheckupComponent {
  protected readonly pob = inject(PobService);
  private readonly cfg = inject(ConfigService);
  private readonly i18n = inject(I18n);
  private readonly gems = inject(FollowGemData);
  private readonly art = inject(FollowArtService);
  private readonly service = inject(CheckupService);
  private readonly vendor = inject(VendorChoicesStore);
  private readonly upgrades = inject(UpgradeSearchService);
  private readonly rewards = inject(RewardsService);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly character = inject(CharacterService);
  protected readonly updates = inject(CharacterUpdateService);

  // What the character wears, for the pictures.
  readonly items = input<readonly FollowItem[]>([]);
  // Panel of the same page to go to; gem = the one the line is about.
  readonly show = output<{ panel: 'gems' | 'tree'; gem: string }>();
  readonly update = output<void>();
  readonly openFile = output<void>();

  protected readonly maxLines = MAX_LINES;
  protected readonly resIcon = RES_ICON;

  // What was wrong with the folder the player picked here: before that, the title already says that PoB2 is missing.
  protected readonly wrongFolder = signal('');
  // The player asked for it with a click: the question about the PoB2 folder may open.
  private readonly asked = signal(false);
  private readonly dismissed = computed(() => this.cfg.config().checkup?.dismissed ?? []);

  // A new object on every settings save: only what changes the numbers reads them again.
  private readonly pastedAt = computed(() => this.character.info()?.pastedAt ?? 0);
  private readonly who = computed(() => {
    const c = this.character.info();
    const p = this.pob.characterProfile();
    // The first Update writes '' for a set that was never picked: it is the same choice.
    return JSON.stringify([c?.className, c?.ascendancy, this.pob.characterFile(), p?.context, p?.itemSetId || '', p?.treeSetId || '', p?.loadoutId || '', p?.skillId || '', this.pob.pobConfig().pobPath]);
  });
  private readonly reply = resource({
    // The build that was loaded: what failed before it (a folder not confirmed yet, for example) is tried again.
    params: () => ({ who: this.who(), pastedAt: this.pastedAt(), quiet: !this.asked(), build: this.pob.loadedBuild() }),
    loader: ({ params }) => this.service.facts(params.who, params.pastedAt, params.quiet),
  });

  protected readonly loading = computed(() => this.reply.isLoading());
  private readonly facts = computed((): CharacterFacts | null => {
    // The same character on another day: what was there stays in place until the new numbers come.
    if (this.loading()) return this.service.good()?.who === this.who() ? this.service.good()!.facts : null;
    const r = this.reply.hasValue() ? this.reply.value() : null;
    return r?.ok ? r.data : null;
  });
  protected readonly waiting = computed(() => this.loading() && !!this.facts());
  protected readonly failure = computed((): 'folder' | 'confirm' | 'read' | null => {
    if (this.loading() || this.facts()) return null;
    const r = this.reply.hasValue() ? this.reply.value() : null;
    const code = r && !r.ok ? r.code : '';
    if (code === 'POB_PATH_INVALID') return 'folder';
    return code === 'POB_PATH_UNTRUSTED' ? 'confirm' : 'read';
  });
  protected readonly level = computed(() => this.facts()?.level ?? 0);

  // Both only hold for the numbers they were clicked on: a new check starts closed and without what was hidden.
  private readonly justHidden = signal<{ of: CharacterFacts | null; keys: readonly string[] }>({ of: null, keys: [] });
  private readonly openOn = signal<CharacterFacts | null>(null);
  private readonly gone = computed(() => (this.justHidden().of === this.facts() ? this.justHidden().keys : []));
  protected readonly open = computed(() => !!this.openOn() && this.openOn() === this.facts());

  protected readonly result = computed(() => {
    const facts = this.facts();
    if (!facts) return null;
    const gone = this.gone();
    const shown = checkup(
      facts,
      this.dismissed().filter((key) => !gone.includes(key)),
    );
    return { ...shown, hidden: gone.length ? checkup(facts, this.dismissed()).hidden : shown.hidden };
  });
  protected readonly rows = computed(() => (this.result()?.lines ?? []).map((line) => this.row(line)));
  protected readonly rest = computed(() => (this.result()?.rest ?? []).map((line) => this.row(line)));
  protected readonly unsure = computed(() => {
    const r = this.result();
    return r ? unsureText(this.i18n, r) : [];
  });
  protected readonly better = computed(() => {
    const now = this.facts();
    const before = this.service.before();
    if (!now || !before || this.waiting()) return '';
    const gains = improved(before, now, this.dismissed());
    return gains.length ? gainList(this.i18n, gains, (name) => this.gems.name(name)) : '';
  });
  protected readonly none = computed(() => (this.unsure().length ? 'checkup.noneSure' : this.result()?.hidden ? 'checkup.noneLeft' : 'checkup.none'));

  // For screen readers: what the check found, in one sentence.
  protected readonly status = computed(() => {
    if (this.loading()) return this.i18n.t('checkup.loading');
    const failure = this.failure();
    if (failure) return this.i18n.t(`checkup.fail.${failure}`);
    const r = this.result();
    if (!r) return '';
    if (r.notice) return this.i18n.t(`checkup.notice.${r.notice.kind}`, { n: r.notice.n, level: this.level() });
    const better = this.better();
    const left = [...this.rows(), ...this.rest()].filter((row) => !row.gone);
    const found = left.length ? this.i18n.t('checkup.status', { n: left.length, title: left[0].title }) : this.i18n.t(this.none());
    return better ? `${this.i18n.t('checkup.better', { list: better })} ${found}` : found;
  });

  constructor() {
    this.gems.load();
    this.art.load();
    // Back here, whatever the player went to fix is over.
    this.service.setErrand(null);
    // A new reading replaces the lines, or makes them wait: the button that was pressed there cannot keep the focus.
    effect(() => {
      if (this.loading() && this.host.nativeElement.querySelector('.body')?.contains(document.activeElement)) this.focus('h3');
    });
  }

  private row(line: CheckupLine): Row {
    const gone = this.gone();
    return { line, id: line.keys.join(' '), pic: this.picture(line), gone: line.keys.some((key) => gone.includes(key)), ...checkupText(this.i18n, line, (name) => this.gems.name(name)) };
  }

  private picture(line: CheckupLine): Picture {
    const icon = (name: string): Picture => ({ img: '', icon: name, tone: '' });
    switch (line.kind) {
      case 'empty':
        return { ...this.piece(line.slots[0]), img: '', tone: 'none' };
      case 'resist':
      case 'chaos':
        return line.weakSlot ? this.piece(line.weakSlot) : icon('shield');
      case 'attribute':
        return line.gem ? this.gem(line.name) : this.piece(line.name);
      case 'gem':
        return this.gem(line.name);
      case 'points':
        return icon('branch');
      case 'reward':
        return icon('gift');
      case 'spirit':
        return icon('spark');
    }
  }

  private gem(name: string): Picture {
    return { img: this.gems.icon(name), icon: 'gem', tone: 'gem' };
  }

  private piece(slotName: string): Picture {
    const slot = gearSlotKey(slotName);
    const item = this.items().find((i) => i.slot === slot);
    return { img: item ? this.art.itemIcon(item) : '', icon: fallbackIcon(item ?? { name: '', base: '' }, slotKind(slot)), tone: '' };
  }

  // The button that had the focus is gone with the click.
  private focus(selector: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true }), { injector: this.injector });
  }

  protected toggleOpen(): void {
    this.openOn.set(this.open() ? null : this.facts());
  }

  protected async retry(): Promise<void> {
    const folder = this.failure() === 'folder';
    this.focus('h3');
    // The program may have been installed after the app opened.
    if (folder) await this.pob.discover(true);
    if (this.asked()) this.reply.reload();
    else this.asked.set(true);
  }

  protected async pickFolder(): Promise<void> {
    if (this.pob.picking()) return;
    this.pob.clearError();
    if (await this.pob.pickPobFolder()) {
      this.focus('h3');
      this.asked.set(true);
      this.reply.reload();
    }
    this.wrongFolder.set(this.pob.error());
  }

  protected download(): void {
    void bridge.files.openExternal(POB2_DOWNLOAD);
  }

  protected dismiss(row: Row, index: number): void {
    this.cfg.patch('checkup', { dismissed: [...new Set([...this.dismissed(), ...row.line.keys])] });
    this.justHidden.set({ of: this.facts(), keys: [...this.gone(), ...row.line.keys] });
    this.focus(`[data-row="${index}"]`);
  }

  protected undo(row: Row, index: number): void {
    this.cfg.patch('checkup', { dismissed: this.dismissed().filter((key) => !row.line.keys.includes(key)) });
    this.justHidden.set({ of: this.facts(), keys: this.gone().filter((key) => !row.line.keys.includes(key)) });
    this.focus(`[data-row="${index}"]`);
  }

  protected restore(): void {
    this.cfg.patch('checkup', { dismissed: [] });
    this.justHidden.set({ of: null, keys: [] });
    this.focus('h3');
  }

  protected go(line: CheckupLine): void {
    const { go } = line;
    switch (go.to) {
      case 'vendor':
        this.service.setErrand(line);
        this.vendor.open({ options: go.options, classes: go.classes, maxReqLevel: go.maxReqLevel });
        void this.router.navigate(['/regex'], { queryParams: { type: 'vendor', view: 'create' } });
        break;
      case 'upgrader':
        this.service.setErrand(line);
        this.upgrades.askFor(go.slot, go.want && { ...go.want, text: wantText(this.i18n, go.want) });
        void this.router.navigate(['/upgrader'], { queryParams: { sub: 'gear' } });
        break;
      case 'rewards':
        this.rewards.list.query.set(go.query);
        this.rewards.list.act.set(go.act);
        this.rewards.list.status.set('all');
        void this.router.navigate(['/campanha'], { queryParams: { tab: 'rewards' } });
        break;
      default:
        this.show.emit({ panel: go.to, gem: line.kind === 'gem' ? line.name : '' });
    }
  }
}
