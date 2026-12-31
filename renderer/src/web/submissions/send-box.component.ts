import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { bridge } from '../background/bridge';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { blankPart, otherLang, unevenChapter, untranslated } from './content-blocks';
import { SubmissionsStore } from './submissions.store';

const CHECK_MS = 300;
// Fields that each language has of its own.
const TEXT_FIELDS = ['title', 'desc', 'summary', 'about', 'chapters', 'chapter', 'block'];

// Last step of both editors: what is missing, a note for who approves, and the send button.
@Component({
  selector: 'app-send-box',
  imports: [TPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './forms.scss',
  styles: ':host{height:auto}',
  template: `
    <div class="box">
      @if (problem(); as p) {
        <div class="row">
          <span class="chk no" role="status"><app-icon name="info" [size]="16" /> {{ p }}</span>
          @if (steps()) {
            <button type="button" class="btn sm" (click)="fix.emit(where())">{{ 'content.fix' | t }}</button>
          }
        </div>
      } @else if (checked()) {
        <span class="chk"><app-icon name="check" [size]="16" /> {{ 'content.ready' | t }}</span>
        @if (uneven(); as c) {
          <p class="hint">{{ 'content.uneven' | t: { c } }}</p>
        }
      }
      <label class="f">
        <span>{{ 'content.message' | t }}</span>
        <textarea rows="2" maxlength="300" [value]="store.draft()?.message ?? ''" (input)="store.setMessage($any($event.target).value)"></textarea>
      </label>
      <label class="chk"><input type="checkbox" [checked]="agreed()" (change)="agreed.set($any($event.target).checked)" /> {{ 'content.agree' | t }}</label>
      <div class="row">
        <button type="button" class="btn primary" [disabled]="!checked() || !!where() || !agreed() || !!store.busy()" [attr.aria-busy]="store.busy() === 'send' || null" (click)="store.send()">
          <app-icon name="check" [size]="16" /> {{ (store.busy() === 'send' ? 'content.sending' : 'content.send') | t }}
        </button>
      </div>
    </div>
  `,
})
export class SendBoxComponent {
  protected readonly store = inject(SubmissionsStore);
  private readonly i18n = inject(I18n);
  // The field may be in another step: the editor opens where the first problem is.
  readonly steps = input(false);
  readonly fix = output<string>();
  protected readonly where = signal('');
  // The problem is only a text left in the other language.
  private readonly same = signal(false);
  protected readonly checked = signal(false);
  protected readonly agreed = signal(false);

  protected readonly uneven = computed(() => {
    const body = this.store.draft()?.body;
    return body ? unevenChapter(body) : 0;
  });
  protected readonly problem = computed(() => {
    const [field, a, b] = this.where().replace(/^other:/, '').split(':');
    if (!field) return '';
    const text = this.i18n.t(this.same() ? 'content.fix.same' : `content.fix.${field}`, { c: a ?? '', b: b ?? '' });
    const body = this.store.draft()?.body;
    if (!body?.other || !TEXT_FIELDS.includes(field)) return text;
    return `${this.i18n.t(`builds.l.${this.where().startsWith('other:') ? otherLang(body.lang) : body.lang}`)}: ${text}`;
  });

  constructor() {
    effect((cleanup) => {
      const body = this.store.draft()?.body;
      if (!body) return;
      let current = true;
      // The same rules the server applies, checked by the main process.
      const timer = setTimeout(async () => {
        const wrong = await bridge.content.check(body).catch(() => 'size');
        if (!current) return;
        const missing = wrong || blankPart(body);
        this.same.set(!missing);
        this.where.set(missing || untranslated(body));
        this.checked.set(true);
      }, CHECK_MS);
      cleanup(() => {
        current = false;
        this.checked.set(false);
        clearTimeout(timer);
      });
    });
  }
}
