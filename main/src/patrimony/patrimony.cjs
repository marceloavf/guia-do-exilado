'use strict';
// Net worth of the player's PUBLIC stash tabs: first the ones set up for the app (tracked-stash.cjs), then a few trade searches
// filtered by the account and the listings in pages of 10 for the other tabs.
// Pure: the trade client, the clock and the cancel signal come in, so scripts/test-patrimony.mjs runs it in plain Node.
const tracked = require('./tracked-stash.cjs');

// Hard cap per click, searches and listing pages together (GGG counts every request).
const MAX_REQUESTS = 70;
// Free slots left in every rate rule, so a Ctrl+D in the middle of a reading still goes out at once.
const RESERVE = 2;
// Longest wait for a free slot per request (same as the upgrade search).
const WAIT_MS = 15_000;
const PAGE = 10;
// The site returns at most 100 ids per search.
const SEARCH_IDS = 100;
const MAX_TEXT = 80;
const MAX_TAB = 40;
const MAX_QTY = 1_000_000;
const ICON_HOSTS = ['https://web.poecdn.com/', 'https://assets.poe.ninja/'];
const ACCOUNT_RE = /^[^#\s][^#]{1,40}#\d{4}$/;
const CONTROL = /[\u0000-\u001f\u007f]/;

// `split` = a second search with the order reversed when there are more than 100 (never more than two, so 200 per kind at most).
const SEARCHES = [
  { id: 'currency', filters: { type_filters: { filters: { category: { option: 'currency' } } } }, split: true },
  { id: 'fragment', filters: { type_filters: { filters: { category: { option: 'map.fragment' } } } }, split: true },
  { id: 'unique', filters: { type_filters: { filters: { rarity: { option: 'unique' } } } }, split: true },
  // Everything else; its total is the count of all listed items.
  { id: 'all', filters: {}, split: true },
];
const category = (option) => ({ type_filters: { filters: { category: { option } } } });
// With tabs set up for the app, the searches skip what is in them: those items have a price in Waystones.
const OTHER_TABS = [
  { id: 'currency', filters: category('currency'), split: true, sale: 'unpriced' },
  { id: 'fragment', filters: category('map.fragment'), split: true, sale: 'unpriced' },
  { id: 'unique', filters: { type_filters: { filters: { rarity: { option: 'unique' } } } }, split: true, extra: true },
  { id: 'priced', filters: {}, split: true, priced: true },
  // The exchange has no support gems, so the ones in the Gems tab come from here.
  { id: 'gem', filters: category('gem.supportgem'), split: true, extra: true },
  { id: 'all', filters: {}, split: true, sale: 'unpriced' },
];
// For readings that only want these two kinds.
const PRICED = [
  { id: 'currency-priced', filters: category('currency'), split: true, priced: true },
  { id: 'fragment-priced', filters: category('map.fragment'), split: true, priced: true },
];

class PatrimonyError extends Error {
  constructor(code, message, extra = {}) {
    super(message || code);
    this.code = code;
    Object.assign(this, extra);
  }
}

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

function cleanText(v, max = MAX_TEXT) {
  const s = typeof v === 'string' ? v.trim() : '';
  return s && s.length <= max && !CONTROL.test(s) ? s : '';
}

function cleanAccount(v) {
  const a = cleanText(v, 64);
  return ACCOUNT_RE.test(a) ? a : '';
}

function cleanIcon(v) {
  const s = typeof v === 'string' ? v.trim() : '';
  return ICON_HOSTS.some((h) => s.startsWith(h)) && s.length <= 600 && !/[\s"'<>\\]/.test(s) ? s : '';
}

// A minimum price leaves out prices in Waystones: the site cannot convert them. Without sale_type the site only returns items with a price: a public tab with none would vanish.
function buildQuery(search, account, order) {
  return {
    query: { status: { option: 'any' }, filters: { ...structuredClone(search.filters), trade_filters: { filters: { account: { input: account }, sale_type: { option: search.sale ?? 'any' }, ...(search.priced ? { price: { min: 0 } } : {}) } } } },
    sort: { price: order },
  };
}

// The player names the tab freely: a long name is cut and an empty one gets a dash, so its items still show.
function tabName(stash) {
  if (typeof stash?.name !== 'string') return '';
  const s = [...stash.name].filter((c) => !CONTROL.test(c)).join('').trim();
  const label = tracked.tabLabel(s);
  if (label !== s) return label;
  return cleanText(s.length > MAX_TAB ? `${s.slice(0, MAX_TAB - 1).trimEnd()}…` : s, MAX_TAB) || '—';
}

const UNCUT_GEM = /^Uncut (Skill|Support|Spirit) Gem$/i;

// poe.ninja prices uncut gems per level ("Uncut Skill Gem (Level 20)"); the level may come only as a property.
function uncutName(it, name) {
  if (!UNCUT_GEM.test(name)) return name;
  const prop = Array.isArray(it.properties) ? it.properties.find((x) => x?.name === 'Level') : null;
  const level = Number.parseInt(String(prop?.values?.[0]?.[0] ?? ''), 10);
  return level > 0 && level <= 40 ? `${name} (Level ${level})` : name;
}

// One fetch result -> the item and its tab, or null when it is not a stash listing.
function readListing(r) {
  const it = r?.item;
  const tab = tabName(r?.listing?.stash);
  if (!isObj(it) || !tab) return null;
  const unique = it.rarity === 'Unique' || it.frameType === 3;
  const base = cleanText(it.baseType) || cleanText(it.typeLine);
  // Currency has no name; uniques and rares do.
  const name = uncutName(it, cleanText(it.name) || cleanText(it.typeLine) || base);
  if (!name) return null;
  const stack = Number(it.stackSize);
  const qty = Number.isInteger(stack) && stack > 0 ? Math.min(stack, MAX_QTY) : 1;
  const rarity = cleanText(it.rarity, 16);
  const own = tracked.isTracked(r.listing.stash.name);
  return { name, base, unique, rarity, qty, icon: cleanIcon(it.icon), tab, ...(own ? { own } : {}) };
}

// poe.ninja pages ({ [type]: { lines, rates } }) -> name lookups in Divine.
function buildPriceIndex(pages) {
  const byName = new Map();
  const uniques = new Map();
  const uniqueByName = new Map();
  let exPerDiv = 0;
  for (const [type, page] of Object.entries(isObj(pages) ? pages : {})) {
    if (!isObj(page) || !isObj(page.lines)) continue;
    if (!exPerDiv && Number(page.rates?.exalted) > 0) exPerDiv = Number(page.rates.exalted);
    const unique = type.startsWith('Unique');
    for (const line of Object.values(page.lines)) {
      const div = Number(line?.value);
      const name = cleanText(line?.name).toLowerCase();
      if (!name || !(div > 0) || !Number.isFinite(div)) continue;
      const entry = { div, kind: unique ? 'unique' : type };
      if (!unique) {
        if (!byName.has(name)) byName.set(name, entry);
        continue;
      }
      const base = cleanText(line.base).toLowerCase();
      if (base) uniques.set(`${name}|${base}`, entry);
      // Same unique on several bases: the cheapest, so the total never runs high.
      const old = uniqueByName.get(name);
      if (!old || div < old.div) uniqueByName.set(name, entry);
    }
  }
  return { byName, uniques, uniqueByName, exPerDiv };
}

function priceFor(index, item) {
  const name = item.name.toLowerCase();
  const base = item.base.toLowerCase();
  if (item.unique) return index.uniques.get(`${name}|${base}`) || index.uniqueByName.get(name) || null;
  return index.byName.get(base) || index.byName.get(name) || null;
}

// Same item in the same tab becomes one row; the unit price used is kept with it.
function aggregate(listings, index) {
  const rows = new Map();
  for (const l of listings) {
    if (!l) continue;
    const key = `${l.tab}\u0001${l.unique ? 'u' : ''}\u0001${l.name}\u0001${l.base}`;
    const row = rows.get(key);
    if (row) {
      row.qty = Math.min(MAX_QTY, row.qty + l.qty);
      if (!row.icon && l.icon) row.icon = l.icon;
      continue;
    }
    const p = priceFor(index, l);
    rows.set(key, { name: l.name, base: l.base, icon: l.icon, qty: l.qty, price: p ? p.div : null, tab: l.tab, kind: p ? p.kind : l.unique ? 'unique' : '', unique: l.unique });
  }
  return [...rows.values()];
}

// Totals in Divine for the tabs that count (off = unchecked tab names).
function summarize(items, off = []) {
  const skip = new Set(off);
  const out = { total: 0, unpriced: 0, byTab: {}, byKind: {} };
  for (const it of items) {
    const tab = (out.byTab[it.tab] ??= { value: 0, items: 0, unpriced: 0 });
    tab.items += 1;
    if (it.price == null) tab.unpriced += 1;
    else tab.value += it.price * it.qty;
    if (skip.has(it.tab)) continue;
    if (it.price == null) {
      out.unpriced += 1;
      continue;
    }
    const v = it.price * it.qty;
    out.total += v;
    out.byKind[it.kind] = (out.byKind[it.kind] || 0) + v;
  }
  return out;
}

function addIds(map, ids, queryId) {
  for (const id of Array.isArray(ids) ? ids : []) if (typeof id === 'string' && !map.has(id)) map.set(id, queryId);
}

// Batches of up to 10 ids that share the query id they came from.
function batches(idMap) {
  const byQuery = new Map();
  for (const [id, q] of idMap) {
    if (!byQuery.has(q)) byQuery.set(q, []);
    byQuery.get(q).push(id);
  }
  const out = [];
  for (const [q, ids] of byQuery) for (let i = 0; i < ids.length; i += PAGE) out.push({ queryId: q, ids: ids.slice(i, i + PAGE) });
  return out;
}

// The prices are good enough to count only with the Currency page (Divine and Exalted) and at least half of the pages.
function pricesUsable(pages, asked) {
  const got = Object.keys(isObj(pages) ? pages : {}).length;
  return isObj(pages?.Currency) && got * 2 >= asked;
}

// A tab set up for the app may also show up in a search: what the exchange already read is not counted twice.
function withoutTracked(listings, rows) {
  const known = new Set(rows.map((r) => `${r.tab}|${r.name.toLowerCase()}`));
  return listings.filter((l) => !l.own || (!known.has(`${l.tab}|${l.name.toLowerCase()}`) && !known.has(`${l.tab}|${l.base.toLowerCase()}`)));
}

// `pages` = poe.ninja pages, for the names and prices of the tabs set up for the app; `hasTracked` = the last reading had some.
// `names` = the site's own item list.
// `others` = the searches when there are any.
// `skip` = { tracked, ids }: searches known to find nothing, for a reading with (or without) tabs set up.
// Never repeats a request. Cancel throws; any other error (429 included) ends the reading and returns what was read,
// marked `partial`; an error before any item was read still throws, so an empty reading never replaces a good one.
async function readStash({ trade, league, account, signal, onProgress = () => {}, now = () => Date.now(), budget = MAX_REQUESTS, reserve = RESERVE, waitMs = WAIT_MS, trackedWaitMs = tracked.WAIT_MS, pages: prices = {}, names = [], hasTracked = false, searches = SEARCHES, others = OTHER_TABS, skip = null }) {
  const acc = cleanAccount(account);
  if (!acc) throw new PatrimonyError('account');
  let used = 0;
  let capped = false;
  const take = () => {
    if (used >= budget) {
      capped = true;
      return false;
    }
    used += 1;
    return true;
  };
  const check = () => {
    if (signal?.aborted) throw new PatrimonyError('cancelled');
  };
  // anonRetry: false = a dead login stops the reading instead of sending the same request again signed out.
  const opts = { maxWaitMs: waitMs, reserve, signal, noCache: true, anonRetry: false };
  const ids = new Map();
  const totals = {};
  // Everything but what only the `extra` searches found.
  const counted = new Set();
  const add = (s, r) => {
    addIds(ids, r?.result, r?.id);
    if (!s.extra) for (const id of Array.isArray(r?.result) ? r.result : []) counted.add(id);
  };
  const listings = [];
  let rows = [];
  let list = searches;
  let left = [];
  let missing = [];
  // Why the exchange was left out: there may be tabs set up that this reading does not know about.
  let skipped = null;
  let error = null;

  try {
    check();
    onProgress({ stage: 'search', cat: 'tracked', step: 1, steps: searches.length + 1, items: 0, itemsTotal: 0, etaS: 0 });
    const items = tracked.itemsById(prices, names);
    let asked = 0;
    try {
      const own = await tracked.readOffers({
        account: acc,
        idsFor: (stash) => tracked.idsFor(items, stash),
        take: () => {
          check();
          return asked++ < tracked.MAX_REQUESTS && take();
        },
        ask: (query) => trade.exchange(league, query, { ...opts, maxWaitMs: trackedWaitMs }),
      });
      missing = own.missing;
      rows = tracked.rowsOf(own.offers, items, { text: cleanText, icon: cleanIcon });
      error = own.error;
    } catch (err) {
      // Whoever never set a tab up still gets the usual reading.
      if (error || hasTracked || err?.authExpired || err?.code === 'cancelled' || signal?.aborted) throw err;
      skipped = err;
    }
    if (error) throw error;
    if (rows.length) list = others;
    left = skip && skip.tracked === rows.length > 0 ? list.filter((s) => skip.ids.includes(s.id)) : [];
    list = list.filter((s) => !left.includes(s));
    for (let i = 0; ; i++) {
      // A kind with fewer than before may have moved to a skipped one (a price put on it): without looking there it would seem lost.
      if (i === list.length && list.some((s) => totals[s.id] === 0 || totals[s.id] < skip?.totals?.[s.id])) [list, left] = [[...list, ...left], []];
      if (i >= list.length) break;
      const s = list[i];
      check();
      if (!take()) break;
      onProgress({ stage: 'search', cat: s.id, step: i + 2, steps: list.length + 1, items: 0, itemsTotal: 0, etaS: 0 });
      const first = await trade.search(league, buildQuery(s, acc, 'desc'), opts);
      totals[s.id] = Number(first?.total) || 0;
      add(s, first);
      const got = Array.isArray(first?.result) ? first.result.length : 0;
      if (!s.split || totals[s.id] <= got || got < SEARCH_IDS) continue;
      check();
      if (!take()) break;
      add(s, await trade.search(league, buildQuery(s, acc, 'asc'), opts));
    }

    const pages = batches(ids);
    const t0 = now();
    let done = 0;
    for (const page of pages) {
      check();
      if (!take()) break;
      const etaS = done ? Math.ceil(((now() - t0) / done) * (pages.length - done) / 1000) : 0;
      onProgress({ stage: 'fetch', cat: '', step: done + 1, steps: pages.length, items: listings.length, itemsTotal: ids.size, etaS });
      const results = await trade.fetchListings(page.ids, page.queryId, opts);
      for (const r of Array.isArray(results) ? results : []) {
        const l = readListing(r);
        if (l) listings.push(l);
      }
      done += 1;
    }
    check();
  } catch (err) {
    if (err?.code === 'cancelled' || signal?.aborted || (!listings.length && !rows.length)) throw err;
    error = err;
  }
  const everything = totals.all == null ? Object.values(totals).reduce((a, b) => a + b, 0) : totals.all + (totals.priced ?? 0);
  const none = Object.keys(totals).filter((id) => totals[id] === 0);
  // Nothing found anywhere says nothing about which kinds to skip.
  const empty = rows.length || none.length < Object.keys(totals).length ? none : [];
  // What only the extra searches found is not in those totals.
  const found = Math.max(everything, counted.size) + (ids.size - counted.size);
  return { listings: withoutTracked(listings, rows), rows, empty, totals, searchedAll: !left.length, unread: Math.max(0, found - listings.length), requests: used, skipped, capped: capped || !!skipped || missing.length > 0, missing: missing.map((n) => tracked.STASHES[n - 1]), partial: !!error, error };
}

const GEMS = tracked.STASHES.indexOf('Gems') + 1;
const GEM_SEARCH = OTHER_TABS.find((s) => s.id === 'gem');

// Support gems are not on the exchange: a tab with only those shows up in the item search.
// The site cannot compare a price in Waystones, so those are at one end of the list.
async function gemsListed(trade, league, account, opts) {
  const found = await trade.search(league, buildQuery(GEM_SEARCH, account, 'asc'), opts);
  const ids = Array.isArray(found?.result) ? found.result : [];
  const ends = [...new Set([...ids.slice(-PAGE * 2), ...ids.slice(0, PAGE)])];
  for (let i = 0; i < ends.length; i += PAGE) {
    const rows = await trade.fetchListings(ends.slice(i, i + PAGE), found.id, opts);
    if (rows.some((r) => tracked.trackedNumber(r?.listing?.stash?.name) === GEMS)) return true;
  }
  return false;
}

// Which tabs set up for the app the site lists: { listed, error }.
async function listStashes({ trade, league, account, stashes, signal }) {
  const opts = { noCache: true, reserve: RESERVE, maxWaitMs: tracked.WAIT_MS, anonRetry: false, signal };
  const { listed, error } = await tracked.listedStashes({ account, stashes, ask: (query) => trade.exchange(league, query, opts) });
  if (error || !stashes.includes(GEMS) || listed.includes(GEMS)) return { listed, error };
  try {
    return { listed: (await gemsListed(trade, league, account, opts)) ? [...listed, GEMS] : listed, error: null };
  } catch (err) {
    if (err?.code === 'cancelled' || !listed.length) throw err;
    return { listed, error: err };
  }
}

module.exports = {
  listStashes,
  MAX_REQUESTS,
  RESERVE,
  WAIT_MS,
  SEARCHES,
  OTHER_TABS,
  PRICED,
  PatrimonyError,
  cleanText,
  cleanAccount,
  cleanIcon,
  buildQuery,
  readListing,
  buildPriceIndex,
  priceFor,
  aggregate,
  summarize,
  readStash,
  pricesUsable,
};
