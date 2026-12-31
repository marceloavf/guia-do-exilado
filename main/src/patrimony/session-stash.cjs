'use strict';
// Readings of the public tabs for the session gain: only currency and trade items, on their own when the game is open.
// Pure rules and checks; the reading itself is in session-stash-ipc.cjs.
const { SEARCHES, OTHER_TABS, PRICED, cleanText, cleanAccount, cleanIcon } = require('./patrimony.cjs');
const { STASHES } = require('./tracked-stash.cjs');

const VERSION = 1;
const SESSION_SEARCHES = SEARCHES.filter((s) => s.id === 'currency' || s.id === 'fragment');
// Next to the tabs set up for the app.
const SESSION_OTHERS = [...OTHER_TABS.filter((s) => s.id === 'currency' || s.id === 'fragment'), ...PRICED];
// The tabs set up for the app take 1 to 8 of these; the rest are searches and pages of 10.
const SESSION_REQUESTS = 48;
const MINUTE_MS = 60_000;
const AUTO_MS = 30 * MINUTE_MS;
// The kinds with nothing for sale, and an account with no public tab, are asked again this often.
const EMPTY_MS = 120 * MINUTE_MS;
const CLICK_MS = 5 * MINUTE_MS;
// The game opened or closed right after a reading: the stash is still that one.
const JUST_READ_MS = 2 * MINUTE_MS;
// After one that failed.
const RETRY_MS = MINUTE_MS;
const MAX_ITEMS = 500;
const MAX_QTY = 1_000_000;
const MAX_PRICE_DIV = 1_000_000;
const MAX_EX_PER_DIV = 100_000;
const MAX_FILE_BYTES = 1024 * 1024;
// More than this share left unread: the gain is shown as an estimate.
const UNREAD_SHARE = 0.05;
const TRIGGERS = new Set(['open', 'timer', 'close', 'click']);
const LEAGUE_RE = /^[\w .'()-]{1,80}$/;

const num = (v, min, max = Number.MAX_SAFE_INTEGER) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);

// Milliseconds until this kind of reading may go out (0 = now). A time in the future (clock set back) does not count.
function waitFor(trigger, { lastAt = 0, triedAt = 0, noTabs = false, now = Date.now() }) {
  const left = (since, ms) => (since && since <= now ? Math.max(0, since + ms - now) : 0);
  // A failed try also waits the whole interval, so a site in trouble is not asked again and again.
  if (trigger === 'timer') return Math.max(left(lastAt, AUTO_MS), left(triedAt, noTabs ? EMPTY_MS : AUTO_MS));
  if (trigger === 'click') return Math.max(left(lastAt, CLICK_MS), left(triedAt, RETRY_MS));
  return Math.max(left(lastAt, JUST_READ_MS), left(triedAt, RETRY_MS));
}

// Only the timer skips searches: the first and the last reading of a session ask for everything.
function toSkip(trigger, full, { account, league, now = Date.now() }) {
  const known = trigger === 'timer' && full && full.account === account && full.league === league && now >= full.at && now - full.at < EMPTY_MS;
  return known ? { tracked: full.tracked, ids: full.empty, totals: full.totals } : null;
}

function snapshotOf({ at, trigger, league, account, exPerDiv, tracked = false, empty = [], rows, unread, capped }) {
  const items = rows.filter((r) => !r.unique).slice(0, MAX_ITEMS).map((r) => ({ name: r.name, icon: r.icon, qty: r.qty, price: r.price, tab: r.tab }));
  return { at, trigger, league, account, exPerDiv, tracked, empty, approx: capped || rows.length > MAX_ITEMS || unread > (rows.length + unread) * UNREAD_SHARE, items };
}

// Tabs set up for the app that the site no longer lists: a tab with nothing in it is not in its answer.
function emptyTabs({ last, league, account, rows, missing }) {
  if (last?.league !== league || last.account !== account) return [];
  const known = new Set([...last.empty, ...(last.tracked ? last.items.map((i) => i.tab) : [])]);
  const here = new Set([...rows.map((r) => r.tab), ...missing]);
  return STASHES.filter((n) => known.has(n) && !here.has(n));
}

function cleanItem(v) {
  const name = cleanText(v?.name);
  const tab = cleanText(v?.tab, 40);
  const qty = Number.isInteger(v?.qty) && v.qty > 0 ? Math.min(v.qty, MAX_QTY) : 0;
  return name && tab && qty ? { name, icon: cleanIcon(v.icon), qty, price: num(v.price, 0, MAX_PRICE_DIV), tab } : null;
}

function cleanSnapshot(v) {
  const account = cleanAccount(v?.account);
  if (!account || !num(v.at, 1) || !Array.isArray(v.items)) return null;
  return {
    at: v.at,
    trigger: TRIGGERS.has(v.trigger) ? v.trigger : 'timer',
    league: typeof v.league === 'string' && LEAGUE_RE.test(v.league) ? v.league : '',
    account,
    exPerDiv: num(v.exPerDiv, 0, MAX_EX_PER_DIV) ?? 0,
    tracked: v.tracked === true,
    empty: Array.isArray(v.empty) ? v.empty.filter((n) => STASHES.includes(n)) : [],
    approx: v.approx === true,
    items: v.items.slice(0, MAX_ITEMS).map(cleanItem).filter(Boolean),
  };
}

function cleanStored(raw) {
  if (!raw || typeof raw !== 'object' || raw.v !== VERSION) return { v: VERSION, last: null };
  return { v: VERSION, last: cleanSnapshot(raw.last) };
}

module.exports = { VERSION, SESSION_SEARCHES, SESSION_OTHERS, SESSION_REQUESTS, MAX_FILE_BYTES, waitFor, toSkip, snapshotOf, emptyTabs, cleanStored };
