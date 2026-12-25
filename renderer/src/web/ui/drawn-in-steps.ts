import { type Signal, computed, effect, linkedSignal } from '@angular/core';

// More than any window shows.
const FIRST = 40;
const STEP = 30;
// Comes even when an animation leaves no idle moment.
const LATEST_MS = 100;

// A list of a thousand rows held the window while it was drawn: the top comes at once and the rest right after, between the clicks and keys.
// `restart`: another text here (what was searched, the category) starts again from the top; new rows for the same one do not.
export function drawnInSteps<T>(rows: Signal<readonly T[]>, restart: () => string): Signal<readonly T[]> {
  const count = linkedSignal({ source: restart, computation: () => FIRST });
  effect((onCleanup) => {
    if (count() >= rows().length) return;
    const next = requestIdleCallback(() => count.update((n) => n + STEP), { timeout: LATEST_MS });
    onCleanup(() => cancelIdleCallback(next));
  });
  return computed(() => (count() >= rows().length ? rows() : rows().slice(0, count())));
}
