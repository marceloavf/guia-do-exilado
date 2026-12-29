import type { Content, ContentKind } from '../background/bridge';

export interface SavedDraft {
  // "guide", "build", or with the number of what is being changed: "guide:12".
  key: string;
  id: number | null;
  body: Content;
  // WebP in base64, by hash.
  images: Record<string, string>;
  message: string;
  savedAt: number;
}

export const draftKey = (kind: ContentKind, id: number | null): string => (id === null ? kind : `${kind}:${id}`);

const DB = 'gde-drafts';
const STORE = 'drafts';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'key' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = tx.onabort = () => reject(tx.error ?? req.error);
    });
  } finally {
    db.close();
  }
}

// IndexedDB instead of localStorage: the images of one guide would fill it.
export const drafts = {
  all: (): Promise<SavedDraft[]> => run('readonly', (s) => s.getAll() as IDBRequest<SavedDraft[]>),
  save: (d: SavedDraft): Promise<unknown> => run('readwrite', (s) => s.put(d)),
  remove: (key: string): Promise<unknown> => run('readwrite', (s) => s.delete(key)),
};
