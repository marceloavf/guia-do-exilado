'use strict';
// Mod texts written with a range, "(65-74)% increased Spell Damage", with the rolled number in its place.
const RE_RANGE = /\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g;

// valueOf(low, high, index) gives the rolled number; null keeps the range.
function fillRanges(line, valueOf) {
  let index = 0;
  return line
    .replace(RE_RANGE, (whole, low, high) => {
      const value = valueOf(low, high, index++);
      return value === null ? whole : String(value);
    })
    .replace(/\+-(?=\d)/g, '-');
}

const OPPOSITE = { increased: 'reduced', reduced: 'increased', more: 'less', less: 'more' };
const decimalsOf = (n) => (n.split('.')[1] || '').length;

// Stats that roll in smaller steps than their range is written with, "(3-5)%": the steps in 1 and the decimals PoB shows.
const FINE_STATS = [
  [/ charges per Second|^Regenerate \S+ of maximum Life per second$/i, 60, 2],
  [/^(?=.*\bRegenerat(?:e|ion) (?!\w+ equal )).* per second/i, 60, 1],
  [/% to [\w ]*Critical Hit Chance|% of [\w ]*Damage(?: Leeched)? as (?:Life|Mana)\b| seconds? to /, 100, 2],
];

function valueAt(fine, low, high, share) {
  const decimals = Math.max(decimalsOf(low), decimalsOf(high));
  const [, steps, shown] = fine ?? [null, 10 ** decimals, decimals];
  const exact = Number(low) + share * (Number(high) - Number(low));
  const rolled = Math.floor(exact * steps + 0.5) / steps;
  return Math.round(rolled * 10 ** shown) / 10 ** shown;
}

// PoB keeps where in the range the roll is, from 0 to 1: one share for the whole line or one for each range.
function fillShares(line, shares) {
  if (!shares.length || shares.some((s) => !Number.isFinite(s))) return line;
  const fine = FINE_STATS.find(([re]) => re.test(line));
  return fillRanges(line, (low, high, i) => valueAt(fine, low, high, shares.length === 1 ? shares[0] : shares[i] ?? 0.5)).replace(
    /-(\d+(?:\.\d+)?%) (increased|reduced|more|less)\b/g,
    (_, value, word) => `${value} ${OPPOSITE[word]}`,
  );
}

module.exports = { fillRanges, fillShares };
