import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { I18n, TPipe } from '../i18n/i18n';
import { sameAccount } from './castles-data';
import { castlesText, num } from './castles-text';
import { CastlesService } from './castles.service';

const SHOWN = 7;

// "Warlords": most castles; a click lights that player's castles on the map.
@Component({
  selector: 'app-castles-ranking',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="pn bx">
      <h3 class="h">{{ 'castles.lords' | t }} <small>{{ 'castles.lords.d' | t }}</small></h3>
      @for (l of lords(); track l.account; let i = $index) {
        <button type="button" class="li" [class.on]="isPicked(l.account)" [attr.aria-pressed]="isPicked(l.account)" [title]="'castles.lords.pickHint' | t" (click)="svc.toggleQuery(l.account)">
          <span class="pos">{{ i + 1 }}</span>
          <span>
            <b>{{ l.account }}
              @if (l.mine) {
                <span class="pill good">{{ 'castles.you' | t }}</span>
              }
            </b>
            <small class="fc" [class]="l.faction">{{ l.faction }}</small>
          </span>
          <span class="r">{{ count(l.castles) }}<small>{{ 'castles.lords.cmd' | t: { n: num(l.commanders) } }}</small></span>
        </button>
      } @empty {
        <p class="empty">{{ 'castles.lords.empty' | t }}</p>
      }
    </section>
  `,
  styleUrl: './castles-ui.scss',
})
export class CastlesRankingComponent {
  protected readonly svc = inject(CastlesService);
  private i18n = inject(I18n);
  protected readonly lords = computed(() => this.svc.lords().slice(0, SHOWN));

  protected isPicked(account: string): boolean {
    return sameAccount(this.svc.query(), account);
  }

  protected count(n: number): string {
    return castlesText(this.i18n, n);
  }

  protected num(n: number): string {
    return num(this.i18n, n);
  }
}
