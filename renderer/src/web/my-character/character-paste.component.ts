import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { CharacterImportResult } from '../background/bridge';
import { PobService } from '../background/pob.service';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { CharacterUpdateService } from './character-update.service';

const ERROR_KEYS: Record<string, string> = {
  'not-pob': 'character.err.notPob',
  empty: 'character.err.empty',
  fetch: 'character.err.fetch',
  invalid: 'character.err.invalid',
  file: 'character.err.file',
  disk: 'character.err.disk',
};

// Why a code or a file did not become the character.
export const importErrorKey = (code: string): string => ERROR_KEYS[code] ?? 'character.err.invalid';

// Code, link or file of the player's character: My character and the Upgrader share it.
@Component({
  selector: 'app-character-paste',
  imports: [NgTemplateOutlet, TPipe, FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The file is the way that Update can read again, so it is the main button until a code is typed. -->
    <ng-template #file>
      <button type="button" class="btn file" [class.primary]="!code().trim()" [attr.aria-disabled]="saving() || updates.busy()" (click)="openFile()"><app-icon name="folder" [size]="15" /> {{ 'character.file' | t }}</button>
    </ng-template>
    <ng-template #why>
      <p class="err" role="alert">{{ error() }}</p>
    </ng-template>

    @if (first()) {
      <div class="acts">
        <ng-container [ngTemplateOutlet]="file" />
        @if (error() && fromFile()) {
          <ng-container [ngTemplateOutlet]="why" />
        }
        <p class="tip">{{ 'character.fileTip' | t }}</p>
      </div>
      <h3>{{ 'character.first.paste' | t }}</h3>
    }
    <textarea spellcheck="false" [rows]="first() ? 2 : rows()" [ngModel]="code()" (ngModelChange)="code.set($event)" [placeholder]="'character.placeholder' | t" [attr.aria-label]="'character.paste' | t"></textarea>
    @if (error() && !(first() && fromFile())) {
      <ng-container [ngTemplateOutlet]="why" />
    }
    @if (!first()) {
      <p class="tip">{{ 'character.fileTip' | t }}</p>
    }
    <div class="acts">
      @if (!first()) {
        <ng-container [ngTemplateOutlet]="file" />
      }
      <span></span>
      <ng-content />
      <button type="button" class="btn" [class.primary]="code().trim()" [disabled]="!code().trim()" [attr.aria-disabled]="saving() || updates.busy()" (click)="save()">{{ (saving() ? 'character.saving' : 'character.save') | t }}</button>
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 12px;
      width: 100%;
    }
    textarea {
      width: 100%;
      resize: vertical;
      font-size: var(--fs-sm);
    }
    .err {
      margin: 0;
      color: #f7b3aa;
      font-size: var(--fs-sm);
    }
    .tip {
      margin: 0;
      color: var(--muted);
      font-size: var(--fs-xs);
      line-height: 1.45;
    }
    h3 {
      margin: 6px 0 -4px;
      color: var(--text-2);
      font-size: var(--fs-sm);
      font-weight: 600;
    }
    .acts {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 12px;
      span {
        flex: 1;
      }
    }
  `,
})
export class CharacterPasteComponent {
  private readonly pob = inject(PobService);
  protected readonly updates = inject(CharacterUpdateService);
  private readonly i18n = inject(I18n);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly destroyRef = inject(DestroyRef);
  readonly rows = input(4);
  readonly focus = input<'code' | 'file' | null>(null);
  // The first screen of the app: the file comes first, and pasting is the other way.
  readonly first = input(false);
  readonly saved = output<void>();

  protected readonly code = signal('');
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  // Which button the error is about: it shows beside that one.
  protected readonly fromFile = signal(false);

  constructor() {
    afterNextRender(() => {
      const to = this.focus();
      if (!to) return;
      this.host.querySelector<HTMLElement>(to === 'file' ? '.file' : 'textarea')?.focus({ preventScroll: true });
      // With what the page says above it: why the file is needed.
      this.host.parentElement?.scrollIntoView({ block: 'nearest' });
    });
  }

  protected save(): Promise<void> {
    return this.run(false, () => this.pob.setCharacter(this.code()));
  }

  protected openFile(): Promise<void> {
    return this.run(true, () => this.pob.openCharacterFile());
  }

  private async run(file: boolean, read: () => Promise<CharacterImportResult>): Promise<void> {
    if (this.saving() || this.updates.busy()) return;
    this.saving.set(true);
    this.fromFile.set(file);
    this.error.set('');
    try {
      const res = await read();
      if (res.ok) {
        this.code.set('');
        // The new character may already have replaced the page this was on.
        if (!this.destroyRef.destroyed) this.saved.emit();
      } else if (res.code !== 'cancelled') this.error.set(this.i18n.t(importErrorKey(res.code)));
    } catch {
      this.error.set(this.i18n.t('character.err.invalid'));
    } finally {
      this.saving.set(false);
    }
  }
}
