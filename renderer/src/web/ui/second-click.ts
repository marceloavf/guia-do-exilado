// Windows' own time for a double click, and how far the hand may slip.
const TIME_MS = 500;
const SLIP_PX = 8;
const EVENTS = ['pointerdown', 'mousedown', 'click', 'dblclick'] as const;

// A list that closes on the first click of a double click: the second one must not press what was under it.
export function ignoreSecondClick(first?: Event): void {
  // `detail` is the click count: 0 when the choice came from the keyboard.
  const { clientX, clientY, detail } = (first ?? {}) as MouseEvent;
  if (!detail) return;
  const stop = (ev: Event): void => {
    const at = ev as MouseEvent;
    if (Math.abs(at.clientX - clientX) > SLIP_PX || Math.abs(at.clientY - clientY) > SLIP_PX) return;
    ev.stopPropagation();
    ev.preventDefault();
  };
  for (const name of EVENTS) document.addEventListener(name, stop, true);
  setTimeout(() => EVENTS.forEach((name) => document.removeEventListener(name, stop, true)), TIME_MS);
}
