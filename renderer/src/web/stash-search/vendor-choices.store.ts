import { Injectable, signal } from '@angular/core';
import type { SavedString, SavedVendorSel } from '../background/models';

// The Vendor choices, kept while the app is open like the other categories (mod-regex.store.ts).
@Injectable({ providedIn: 'root' })
export class VendorChoicesStore {
  readonly classes = signal<Set<string>>(new Set());
  readonly options = signal<Set<string>>(new Set());
  readonly modMode = signal<'any' | 'all'>('any');
  readonly moveSpeed = signal(0);
  readonly minItemLevel = signal(0);
  readonly maxReqLevel = signal(0);
  readonly saveName = signal('');
  readonly fromSaved = signal<string | null>(null);
  // Saving again with other choices makes a new search instead of replacing it.
  justSavedId: string | null = null;

  // Only these choices, with nothing left of the last search: a saved one, or a new one for a button of another page.
  open(sel: Partial<SavedVendorSel>, from: SavedString | null = null): void {
    this.classes.set(new Set(sel.classes));
    this.options.set(new Set(sel.options));
    this.modMode.set(sel.modMode ?? 'any');
    this.moveSpeed.set(sel.moveSpeed ?? 0);
    this.minItemLevel.set(sel.minItemLevel ?? 0);
    this.maxReqLevel.set(sel.maxReqLevel ?? 0);
    this.saveName.set(from?.name ?? '');
    this.fromSaved.set(from?.id ?? null);
    this.justSavedId = null;
  }
}
