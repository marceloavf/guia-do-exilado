import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { ModalComponent } from '../ui/modal.component';
import { SlideIndicatorDirective } from '../ui/slide-indicator.directive';
import { AtlasBuildComponent } from './atlas-build.component';
import { NAME_MAX, NOTES_MAX } from './atlas-codec';
import { AtlasModelsComponent } from './atlas-models.component';
import { AtlasSummaryComponent } from './atlas-summary.component';
import { ATLAS_SAVED_MAX, AtlasStore, type AtlasTab } from './atlas.store';

const TABS: readonly AtlasTab[] = ['build', 'summary', 'presets'];

@Component({
  selector: 'app-atlas-planner',
  imports: [TPipe, IconComponent, ModalComponent, SlideIndicatorDirective, AtlasBuildComponent, AtlasModelsComponent, AtlasSummaryComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './atlas-planner.component.html',
  styleUrl: './atlas-planner.component.scss',
})
export class AtlasPlannerComponent {
  protected readonly store = inject(AtlasStore);
  protected readonly tabs = TABS;
  protected readonly nameMax = NAME_MAX;
  protected readonly notesMax = NOTES_MAX;
  protected readonly savedMax = ATLAS_SAVED_MAX;

  protected readonly dialog = signal<'save' | 'import' | null>(null);
  protected readonly nameInput = signal('');
  protected readonly notesInput = signal('');
  protected readonly importInput = signal('');
  protected readonly badImport = signal(false);

  protected openSave(): void {
    this.nameInput.set(this.store.openSaved()?.name ?? this.store.plan().name);
    this.notesInput.set(this.store.plan().notes);
    this.dialog.set('save');
  }

  protected save(asNew: boolean): void {
    if (this.store.save(this.nameInput(), asNew, this.notesInput())) this.dialog.set(null);
  }

  protected openImport(): void {
    this.importInput.set('');
    this.badImport.set(false);
    this.dialog.set('import');
  }

  protected doImport(): void {
    if (this.store.importCode(this.importInput())) this.dialog.set(null);
    else this.badImport.set(true);
  }

  protected typed(ev: Event): string {
    return (ev.target as HTMLInputElement | HTMLTextAreaElement).value;
  }
}
