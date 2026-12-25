import { ChangeDetectionStrategy, Component, computed, inject, output, resource, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ConfigService } from '../background/config.service';
import { PobService } from '../background/pob.service';
import { FollowGemData } from '../builds/follow/card/follow-gem-data';
import { I18n, TPipe } from '../i18n/i18n';
import { RewardsService } from '../leveling/rewards.service';
import { VendorChoicesStore } from '../stash-search/vendor-choices.store';
import { IconComponent } from '../ui/icon.component';
import { UpgradeSearchService } from '../upgrader/upgrade-search.service';
import { CharacterService } from './character.service';
import { checkup, type CheckupLine, type CheckupTopic } from './checkup';
import { CheckupService } from './checkup.service';
import { checkupText, topicList } from './checkup-text';

// At most three things to fix first, each with one button to a screen that already exists.
@Component({
  selector: 'app-checkup',
  imports: [TPipe, IconComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './checkup.component.html',
  styleUrls: ['../builds/follow/follow-box.scss', './checkup.component.scss'],
})
export class CheckupComponent {
  private readonly pob = inject(PobService);
  private readonly cfg = inject(ConfigService);
  private readonly i18n = inject(I18n);
  private readonly gems = inject(FollowGemData);
  private readonly service = inject(CheckupService);
  private readonly vendor = inject(VendorChoicesStore);
  private readonly upgrades = inject(UpgradeSearchService);
  private readonly rewards = inject(RewardsService);
  private readonly router = inject(Router);
  protected readonly character = inject(CharacterService);

  // Panel of the same page to scroll to.
  readonly show = output<'gems' | 'tree'>();
  readonly update = output<void>();

  // The player asked for it with a click: the question about the PoB2 folder may open.
  private readonly asked = signal(false);
  private readonly dismissed = computed(() => this.cfg.config().checkup?.dismissed ?? []);

  // A new object on every settings save: only what changes the numbers reads them again.
  private readonly key = computed(() => {
    const p = this.pob.characterProfile();
    return JSON.stringify([this.character.info()?.pastedAt ?? 0, p?.context, p?.itemSetId, p?.treeSetId, p?.loadoutId, p?.skillId, this.pob.pobConfig().pobPath]);
  });
  private readonly reply = resource({
    // The build that was loaded: what failed before it (a folder not confirmed yet, for example) is tried again.
    params: () => ({ key: this.key(), quiet: !this.asked(), build: this.pob.loadedBuild() }),
    loader: ({ params }) => this.service.facts(params.key, params.quiet),
  });

  protected readonly loading = computed(() => this.reply.isLoading());
  private readonly facts = computed(() => {
    const r = this.reply.hasValue() ? this.reply.value() : null;
    return r?.ok ? r.data : null;
  });
  protected readonly failure = computed((): 'folder' | 'confirm' | 'read' | null => {
    if (this.loading() || this.facts()) return null;
    const r = this.reply.hasValue() ? this.reply.value() : null;
    const code = r && !r.ok ? r.code : '';
    if (code === 'POB_PATH_INVALID') return 'folder';
    return code === 'POB_PATH_UNTRUSTED' ? 'confirm' : 'read';
  });
  protected readonly level = computed(() => this.facts()?.level ?? 0);

  protected readonly result = computed(() => {
    const facts = this.facts();
    return facts ? checkup(facts, this.dismissed()) : null;
  });
  protected readonly lines = computed(() =>
    (this.result()?.lines ?? []).map((line) => ({ line, id: line.keys.join(' '), ...checkupText(this.i18n, line, (name) => this.gems.name(name)) })),
  );

  protected topics(list: readonly CheckupTopic[]): string {
    return topicList(this.i18n, list);
  }

  protected retry(): void {
    if (this.asked()) this.reply.reload();
    else this.asked.set(true);
  }

  protected dismiss(line: CheckupLine): void {
    this.cfg.patch('checkup', { dismissed: [...new Set([...this.dismissed(), ...line.keys])] });
  }

  protected restore(): void {
    this.cfg.patch('checkup', { dismissed: [] });
  }

  protected go(line: CheckupLine): void {
    const { go } = line;
    switch (go.to) {
      case 'vendor':
        this.vendor.open({ options: go.options });
        void this.router.navigate(['/regex'], { queryParams: { type: 'vendor', view: 'create' } });
        break;
      case 'upgrader':
        this.upgrades.pickSlot(go.slot, null);
        void this.router.navigate(['/upgrader'], { queryParams: { sub: 'gear' } });
        break;
      case 'rewards':
        this.rewards.list.query.set(go.query);
        this.rewards.list.act.set(go.act);
        this.rewards.list.status.set('all');
        void this.router.navigate(['/campanha'], { queryParams: { tab: 'rewards' } });
        break;
      default:
        this.show.emit(go.to);
    }
  }
}
