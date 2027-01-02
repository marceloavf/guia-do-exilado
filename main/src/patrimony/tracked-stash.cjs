'use strict';
// Stash tabs the player set up for the app: public, each named with its own price ("~price 99 waystone-3").
// The site's exchange does not say the tab, but it says the price: Waystones of tier N = tab N. One request brings 100 items with their quantity.
// Pure: the trade client comes in, so scripts/test-tracked-stash.mjs runs it in plain Node.

// The order is the Waystone tier: changing it would mix up tabs already named in the game.
const STASHES = ['Abyss', 'Breach', 'Currency', 'Delirium', 'Essence', 'Expedition', 'Fragment', 'Ritual', 'Runes', 'Gems'];
// Nobody sells for this, so the price is only a mark.
const AMOUNT = 99;
// The site allows 10 in 90 s; the reserve keeps 2 for the price check.
const MAX_REQUESTS = 8;
// Longer than the site's 15 s window plus the app's slack, so the 4th request waits instead of failing.
const WAIT_MS = 20_000;
// The site returns at most 100 offers per request, and refuses a long list of wanted items.
const PAGE = 100;
const WANTED = 10;
const MAX_QTY = 1_000_000;
const TAB_RE = new RegExp(`^~price ${AMOUNT} waystone-(\\d{1,2})$`);
const CURRENCY_RE = /^waystone-(\d{1,2})$/;
const ITEM_ID_RE = /^[a-z0-9-]{1,80}$/;

const currencyOf = (n) => `waystone-${n}`;
const tabCode = (n) => `~price ${AMOUNT} ${currencyOf(n)}`;

const validNumber = (m) => (m && STASHES[Number(m[1]) - 1] ? Number(m[1]) : 0);

// The app's name for a tab named with a code, or the tab's own name.
function tabLabel(name) {
  const n = validNumber(TAB_RE.exec(name));
  return n ? STASHES[n - 1] : name;
}

const trackedNumber = (name) => (typeof name === 'string' ? validNumber(TAB_RE.exec(name.trim())) : 0);
const isTracked = (name) => trackedNumber(name) > 0;

function trackedQuery(account, stashes, order, want = []) {
  return {
    engine: 'new',
    query: { status: { option: 'any' }, have: stashes.map(currencyOf), want, account, collapse: false },
    sort: { stock: order },
  };
}

// One offer -> stash, item id and quantity, or null when it is not from a tab set up for the app.
function readOffer(r, account) {
  const offers = r?.listing?.offers;
  if (!Array.isArray(offers) || offers.length !== 1) return null;
  if (String(r.listing.account?.name ?? '').toLowerCase() !== account.toLowerCase()) return null;
  const { exchange, item } = offers[0] ?? {};
  const stash = validNumber(CURRENCY_RE.exec(exchange?.currency));
  const qty = Number(item?.stock);
  if (!stash || Number(exchange.amount) !== AMOUNT || Number(item?.amount) !== 1) return null;
  if (!ITEM_ID_RE.test(item.currency) || !Number.isInteger(qty) || qty <= 0) return null;
  return { stash, id: item.currency, qty: Math.min(qty, MAX_QTY) };
}

// Which of these stashes the site lists. A full page may hide some of them, so the ones not seen are asked again.
// An error after the first answer comes back with what was seen.
async function listedStashes({ ask, account, stashes }) {
  let left = stashes;
  let error = null;
  for (let i = 0; i < MAX_REQUESTS && left.length; i++) {
    let r;
    try {
      r = await ask(trackedQuery(account, left, 'desc'));
    } catch (err) {
      if (err?.code === 'cancelled' || left.length === stashes.length) throw err;
      error = err;
      break;
    }
    const rows = Array.isArray(r?.result) ? r.result : [];
    const seen = new Set(rows.map((row) => readOffer(row, account)?.stash));
    const next = left.filter((n) => !seen.has(n));
    const more = rows.length >= PAGE && next.length < left.length;
    left = next;
    if (!more) break;
  }
  return { listed: stashes.filter((n) => !left.includes(n)), error };
}

// Asks for all the stashes at once and splits only what does not fit in two pages. `take` spends one request (false = no more).
// `missing`: stashes not read to the end. An error after the first answer comes back with what was read.
// `idsFor`: item ids to look for in a stash with more than 200, in order.
async function readOffers({ ask, account, take, idsFor = () => [] }) {
  const offers = new Map();
  const missing = new Set();
  const big = [];
  const skip = (stashes) => stashes.forEach((s) => missing.add(s));
  const page = async (stashes, order, want) => {
    if (!take()) return null;
    const r = await ask(trackedQuery(account, stashes, order, want));
    const rows = Array.isArray(r?.result) ? r.result : [];
    for (const row of rows) {
      const offer = typeof row?.id === 'string' ? readOffer(row, account) : null;
      if (offer) offers.set(row.id, offer);
    }
    return { total: Number(r?.total) || 0, rows: rows.map((x) => x?.id) };
  };
  const read = async (stashes) => {
    const first = await page(stashes, 'desc');
    if (!first) return skip(stashes);
    if (first.total <= first.rows.length || first.rows.length < PAGE) return;
    const last = first.total <= PAGE * 2 || stashes.length === 1 ? await page(stashes, 'asc') : { rows: [] };
    if (!last) return skip(stashes);
    const left = () => first.total - new Set([...first.rows, ...last.rows]).size;
    if (left() <= 0) return;
    if (stashes.length > 1) {
      const half = Math.ceil(stashes.length / 2);
      await read(stashes.slice(0, half));
      await read(stashes.slice(half));
      return;
    }
    big.push({ stash: stashes[0], left, found: (ids) => last.rows.push(...ids) });
  };
  // By item, only after every stash had its turn.
  const search = async ({ stash, left, found }) => {
    const have = new Set([...offers.values()].filter((o) => o.stash === stash).map((o) => o.id));
    const rest = idsFor(stash).filter((id) => !have.has(id));
    for (let i = 0; i < rest.length && left() > 0; i += WANTED) {
      const more = await page([stash], 'desc', rest.slice(i, i + WANTED));
      if (!more) break;
      found(more.rows);
    }
    if (left() > 0) skip([stash]);
  };
  let error = null;
  try {
    await read(STASHES.map((_, i) => i + 1));
    for (const stash of big) await search(stash);
  } catch (err) {
    if (err?.code === 'cancelled' || !offers.size) throw err;
    error = err;
  }
  return { offers: [...offers.values()], missing: [...missing], error };
}

// poe.ninja pages -> item id of the site: name, picture, price in Divine and page. `names`: the site's own list, for what has no price.
function itemsById(pages, names = []) {
  const out = new Map();
  for (const [kind, page] of Object.entries(pages || {})) {
    for (const [id, line] of Object.entries(page?.lines || {})) if (!out.has(id)) out.set(id, { name: line?.name, image: line?.image, div: Number(line?.value) > 0 ? Number(line.value) : null, kind });
    for (const [id, it] of Object.entries(page?.unpriced || {})) if (!out.has(id)) out.set(id, { name: it?.name, image: it?.image, div: null, kind: '' });
  }
  for (const it of names) if (!out.has(it.id)) out.set(it.id, { name: it.name, image: it.image, div: null, kind: '' });
  return out;
}

// The only tab that can hold more than 200 different items.
const RUNES = STASHES.indexOf('Runes') + 1;
const RUNE_KINDS = new Set(['Runes', 'SoulCores', 'Idols']);

// The most valuable first: what the request cap leaves out is the cheapest.
function idsFor(items, stash) {
  const rank = (it) => (stash === RUNES && RUNE_KINDS.has(it.kind) ? 1 : 0);
  return [...items].sort(([, a], [, b]) => rank(b) - rank(a) || (b.div ?? 0) - (a.div ?? 0)).map(([id]) => id);
}

const nameFromId = (id) => id.replace(/-/g, ' ').replace(/\b(?!(?:of|the)\b)[a-z]/g, (c) => c.toUpperCase());

// Same shape as the rows of the other tabs (patrimony.cjs aggregate). `clean`: its text and picture checks.
function rowsOf(offers, items, clean) {
  const rows = new Map();
  for (const o of offers) {
    const key = `${o.stash}|${o.id}`;
    const old = rows.get(key);
    if (old) {
      old.qty = Math.min(MAX_QTY, old.qty + o.qty);
      continue;
    }
    const it = items.get(o.id);
    const name = clean.text(it?.name) || nameFromId(o.id);
    rows.set(key, { name, base: name, icon: clean.icon(it?.image), qty: o.qty, price: it?.div ?? null, tab: STASHES[o.stash - 1], kind: it?.div ? it.kind : '', unique: false });
  }
  return [...rows.values()];
}

module.exports = { STASHES, MAX_REQUESTS, WAIT_MS, tabCode, tabLabel, isTracked, trackedNumber, listedStashes, idsFor, trackedQuery, readOffer, readOffers, itemsById, rowsOf };
