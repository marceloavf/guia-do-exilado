import { Injectable, inject, signal, type DestroyRef } from '@angular/core';
import { bridge, type CharacterChanges, type CharacterRefreshResult, type CharacterSourceView } from '../background/bridge';
import { PobService } from '../background/pob.service';
import { I18n } from '../i18n/i18n';
import { CharacterService } from './character.service';

interface UpdateNote {
  good: boolean;
  text: string;
}

// A new point or two may not be spent yet: only from here on the same tree means it was not imported.
const TREE_LEFT_LEVELS = 3;
// Nothing the paste panel would solve.
const STAYS = new Set(['same', 'file', 'disk', 'busy']);

// The Update button of My character and of the Upgrader: reads again the PoB2 file the player opened once.
@Injectable({ providedIn: 'root' })
export class CharacterUpdateService {
  private readonly pob = inject(PobService);
  private readonly character = inject(CharacterService);
  private readonly i18n = inject(I18n);

  readonly source = signal<CharacterSourceView | null>(null);
  readonly busy = signal(false);
  readonly note = signal<UpdateNote | null>(null);

  // For as long as a page is open: the player comes back from PoB2 with the file saved again.
  watch(page: DestroyRef): void {
    const look = () => void this.look();
    window.addEventListener('focus', look);
    page.onDestroy(() => window.removeEventListener('focus', look));
    look();
  }

  // The file as it is now.
  async look(): Promise<void> {
    const before = this.source();
    const now = await bridge.character.source().catch(() => null);
    this.source.set(now);
    // Saved again after what the note says ("nothing new"): what matters now is the new file.
    if (now?.newer && before && now.savedAt !== before.savedAt) this.note.set(null);
  }

  // The character came from the paste panel or was removed: what was said about the file no longer holds.
  async changed(): Promise<void> {
    this.note.set(null);
    await this.look();
  }

  // false = there is no file to read, so the page opens the paste panel.
  async update(): Promise<boolean> {
    if (this.busy()) return true;
    this.busy.set(true);
    this.note.set(null);
    try {
      const res = await this.pob.refreshCharacter().catch((): CharacterRefreshResult => ({ ok: false, code: 'file' }));
      const name = this.source()?.name ?? '';
      await this.look();
      if (res.ok) this.note.set(this.done(res.changed));
      else if (res.code !== 'unlinked') this.note.set({ good: false, text: this.i18n.t(`character.update.${res.code}`, { date: this.character.formatDate(res.savedAt ?? 0), name }) });
      return res.ok || STAYS.has(res.code);
    } finally {
      this.busy.set(false);
    }
  }

  private done(c: CharacterChanges): UpdateNote {
    const list = [c.level ? this.i18n.t('character.changed.level', { before: c.level[0], now: c.level[1] }) : '', c.items ? this.i18n.t('character.changed.items') : '', c.gems ? this.i18n.t('character.changed.gems') : '', c.tree ? this.i18n.t('character.changed.tree') : ''].filter(Boolean);
    if (!list.length) return { good: true, text: this.i18n.t('character.changed.nothing') };
    // PoB2 takes the level from either import: a new level over the same tree tells that the tree was left out.
    const leveled = !!c.level && c.level[1] - c.level[0] >= TREE_LEFT_LEVELS;
    const text = this.i18n.t('character.changed.done', { list: list.join(', ') });
    return leveled && !c.tree ? { good: false, text: `${text} ${this.i18n.t('character.changed.noTree')}` } : { good: true, text };
  }
}
