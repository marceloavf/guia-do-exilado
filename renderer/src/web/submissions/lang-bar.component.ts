import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import type { ContentLanguage } from '../background/bridge';
import { TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';

const ARM_MS = 4000;

// Languages the text is written in: one or both.
@Component({
  selector: 'app-lang-bar',
  imports: [TPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './forms.scss',
  styles: `
    :host {
      flex: none;
      height: auto;
    }
    .bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      padding: 8px 14px;
      border: 1px solid var(--glass-line);
      border-radius: 10px;
      background: var(--glass);
    }
    .name {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      margin-right: 4px;
      color: var(--text-2);
      font-size: var(--fs-xs);
      font-weight: 600;
      app-icon {
        color: var(--copper-2);
      }
    }
    .box-mark {
      display: grid;
      place-items: center;
      width: 14px;
      height: 14px;
      border: 1px solid var(--line-2);
      border-radius: 4px;
    }
    .on .box-mark {
      border-color: var(--copper);
      background: var(--copper);
      color: #1a120b;
    }
  `,
  template: `
    <div class="bar" role="group" [attr.aria-label]="'content.lang' | t">
      <span class="name"><app-icon name="globe" [size]="16" /> {{ 'content.lang' | t }}</span>
      @for (l of all; track l) {
        <button type="button" class="chip" role="checkbox" [class.on]="langs().includes(l)" [attr.aria-checked]="langs().includes(l)" [disabled]="fixed()" (click)="click(l)">
          <span class="box-mark">@if (langs().includes(l)) { <app-icon name="check" [size]="11" [stroke]="3" /> }</span>
          {{ (armed() === l ? 'content.lang.drop.' + l : 'builds.l.' + l) | t }}
        </button>
      }
      @if (langs().length < 2) {
        <span class="hint">{{ 'content.lang.hint' | t }}</span>
      }
    </div>
  `,
})
export class LangBarComponent {
  protected readonly all = ['pt-BR', 'en'] as const;
  readonly langs = input.required<readonly ContentLanguage[]>();
  readonly fixed = input(false);
  // Taking one of these out would lose what was written in it.
  readonly asks = input<readonly ContentLanguage[]>([]);
  readonly add = output<ContentLanguage>();
  readonly drop = output<ContentLanguage>();
  protected readonly armed = signal<ContentLanguage | null>(null);
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.disarm());
  }

  private disarm(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.armed.set(null);
  }

  protected click(l: ContentLanguage): void {
    const sure = this.armed() === l;
    this.disarm();
    if (!this.langs().includes(l)) return this.add.emit(l);
    // One always stays.
    if (this.langs().length < 2) return;
    if (sure || !this.asks().includes(l)) return this.drop.emit(l);
    this.armed.set(l);
    this.timer = setTimeout(() => this.armed.set(null), ARM_MS);
  }
}
