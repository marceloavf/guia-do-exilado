import { ChangeDetectionStrategy, Component, inject, model } from '@angular/core';
import { TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { AtlasBonusesComponent } from './atlas-bonuses.component';
import { STAGE_LABEL_MAX } from './atlas-codec';
import { AtlasStore } from './atlas.store';

@Component({
  selector: 'app-atlas-panel',
  imports: [TPipe, IconComponent, AtlasBonusesComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" class="fold" [attr.aria-expanded]="open()" (click)="open.set(!open())">
      {{ 'atlas.bonuses.title' | t }}<span>{{ (open() ? 'atlas.panel.close' : 'atlas.panel.open') | t }}</span>
    </button>
    @if (open()) {
      <div class="scroll">
        @if (store.plan().stages.length > 1) {
          <div class="stage">
            <input
              type="text"
              [maxLength]="labelMax"
              [value]="store.currentStage().label"
              [placeholder]="store.stageName(store.currentStage(), store.plan().stageIndex)"
              [attr.aria-label]="'atlas.stages.rename' | t"
              (change)="rename($event)"
            />
            <button type="button" class="icon-btn" [title]="'atlas.stages.remove' | t" [attr.aria-label]="'atlas.stages.remove' | t" (click)="store.removeStage(store.plan().stageIndex)">
              <app-icon name="trash" [size]="16" />
            </button>
          </div>
        }
        <app-atlas-bonuses [rows]="store.activeBonuses()" />
      </div>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      min-height: 0;
      overflow: hidden;
      border: 1px solid var(--line-2);
      border-radius: 14px;
      background: rgba(24, 20, 17, 0.94);
    }
    .fold {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      flex: none;
      padding: 12px 16px;
      border: 0;
      background: none;
      font: 600 var(--fs-md) var(--font-title);
      color: #f1c97c;
      cursor: pointer;
      span {
        font: 400 var(--fs-xs) var(--font-body);
        color: var(--muted);
      }
      &:hover span {
        color: var(--text);
      }
    }
    .scroll {
      flex: 1;
      min-height: 0;
      overflow: auto;
      padding: 12px 16px 16px;
      border-top: 1px solid var(--line-2);
      scrollbar-gutter: stable;
    }
    .stage {
      display: flex;
      gap: 6px;
      margin-bottom: 14px;
      input {
        flex: 1;
        min-width: 0;
        padding: 6px 10px;
        font-size: var(--fs-sm);
      }
    }
  `,
})
export class AtlasPanelComponent {
  protected readonly store = inject(AtlasStore);
  readonly open = model(true);
  protected readonly labelMax = STAGE_LABEL_MAX;

  protected rename(ev: Event): void {
    const field = ev.target as HTMLInputElement;
    this.store.renameStage(this.store.plan().stageIndex, field.value);
    // A label that did not change is not written back by the template.
    field.value = this.store.currentStage().label;
  }
}
