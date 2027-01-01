import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { Content } from '../background/bridge';
import { DataService } from '../background/data.service';
import { TPipe } from '../i18n/i18n';
import { classArt } from '../ui/class-art';
import { IconComponent } from '../ui/icon.component';
import { langsOf } from './content-blocks';

// How the guide or build looks in the list.
@Component({
  selector: 'app-content-card',
  imports: [TPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: '../ui/library.scss',
  styles: ':host{display:block;flex:none} .cd{pointer-events:none}',
  template: `
    @let b = body();
    <article class="cd">
      <div class="pic" [class.round]="b.kind === 'build'">
        @if (art(); as src) {
          <img [src]="src" alt="" />
        } @else {
          <app-icon [name]="b.kind === 'build' ? 'swords' : 'book'" [size]="48" [stroke]="1.1" />
        }
      </div>
      <div class="bd">
        @if (b.kind === 'guide') {
          <small class="kd">{{ 'guides.cat.' + b.category | t }} · {{ 'guides.lvl.' + b.level | t }}</small>
          <h3>{{ b.title || ('content.f.title' | t) }}</h3>
          <p>{{ b.desc || ('content.f.desc' | t) }}</p>
        } @else {
          <small class="kd">{{ b.class ? game.gameName(b.class, 'classes') : ('builds.pick.class' | t) }}@if (b.ascendancy) { · {{ game.gameName(b.ascendancy, 'classes') }} }</small>
          <h3>{{ b.name || ('content.f.name' | t) }}</h3>
          <p>{{ b.summary || ('content.f.summary' | t) }}</p>
        }
        <div class="ft">
          <span>{{ b.own?.by?.name ?? by() }}@for (l of langs(); track l) { · {{ 'builds.l.' + l | t }} }</span>
          @if (partner()) {
            <i class="ptag">{{ 'content.partner' | t }}</i>
          }
        </div>
      </div>
    </article>
  `,
})
export class ContentCardComponent {
  protected readonly game = inject(DataService);
  readonly body = input.required<Content>();
  readonly images = input<Record<string, string>>({});
  readonly by = input('');
  readonly partner = input(false);
  protected readonly langs = computed(() => langsOf(this.body()));
  protected readonly art = computed(() => {
    const b = this.body();
    return b.kind === 'guide' ? this.images()[b.cover] : classArt(b.class, b.ascendancy)?.src;
  });
}
