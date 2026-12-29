'use strict';
// Up to 21:9 (12:5) the game fills the window; wider than that it puts a black bar at each side.
const MAX_RATIO = 12 / 5;
const WIDE = 16 / 9;
const MODES = ['auto', 'never'];

function ultrawideMode(cfg) {
  const m = cfg?.display?.ultrawide;
  return MODES.includes(m) ? m : 'auto';
}

// The rect itself when there are no bars.
function uiRect(rect, mode) {
  if (!rect || !(rect.height > 0) || mode === 'never' || rect.width <= rect.height * MAX_RATIO) return rect;
  const width = Math.round(rect.height * MAX_RATIO);
  return { x: rect.x + Math.round((rect.width - width) / 2), y: rect.y, width, height: rect.height };
}

// Decided by the whole screen (a side taskbar must not count as a bar), then cut out of the usable area.
function uiRectIn(bounds, area, mode) {
  const ui = uiRect(bounds, mode);
  if (!area || ui === bounds) return area;
  const x = Math.max(area.x, ui.x);
  const right = Math.min(area.x + area.width, ui.x + ui.width);
  return { x, y: area.y, width: Math.max(0, right - x), height: area.height };
}

// Width of the black bar, in the same units as width/height. The stash and the other side panels start after it.
function sideBand(width, height, mode) {
  return uiRect({ x: 0, y: 0, width, height }, mode).x;
}

// The Ritual and Well windows sit in the middle of what the inventory leaves free, so they follow the screen's width.
// How far to the right of their 16:9 place (negative on a narrower screen).
function middleShift(width, height) {
  return Math.round((width - height * WIDE) / 2);
}

module.exports = { ultrawideMode, uiRect, uiRectIn, sideBand, middleShift };
