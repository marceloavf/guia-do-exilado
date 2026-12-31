'use strict';
// Upgrader search for uniques. One weighted search would come full of copies of the same unique, so PoB2 first says which uniques
// are the best for the slot, and the trade site is then asked for the cheapest copies of each.

// Uniques searched on their own: more would use up the site's limit of searches (5 in 10 seconds).
const AUTO_UNIQUES = 5;
const PAGE = 10;
const MAX_PAGES = 10;
const WAIT_MS = 15_000;
// The prices of poe.ninja only help to choose: the search does not wait longer than this for them.
const PRICES_WAIT_MS = 5_000;
// Its price is of a common copy; a cheaper one may still fit the player's limit.
const OVER_LIMIT = 1.5;

// PoB2 writes names without accents ("Mjolner"), the site with them.
const nameKey = (name) => String(name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

const positive = (v) => (Number(v) > 0 ? Number(v) : 0);

/** Site name of each unique, by nameKey. Names left only on old copies ("legacy") are not searched by name alone. */
function siteUniques(data) {
  const names = new Map();
  for (const group of data?.items ?? []) {
    for (const e of group?.entries ?? []) if (e?.flags?.unique && e.name && !e.disc) names.set(nameKey(e.name), e.name);
  }
  return names;
}

/** As the site writes it; as given when its lists cannot be read. */
async function siteUniqueName(trade, name) {
  return siteUniques(await trade.data().catch(() => null)).get(nameKey(name)) ?? String(name);
}

function pricePages(slotName, nodeId) {
  if (nodeId) return ['UniqueJewels'];
  const slot = String(slotName || '');
  if (slot.startsWith('Weapon 1')) return ['UniqueWeapons'];
  if (slot.startsWith('Weapon 2')) return ['UniqueArmours', 'UniqueWeapons', 'UniqueAccessories'];
  return [/^(Ring|Amulet|Belt)/.test(slot) ? 'UniqueAccessories' : 'UniqueArmours'];
}

/** Cheapest version of each unique in Divine: the same name comes once per base (the Runemastered one too). */
function cheapestPrices(pages) {
  const prices = new Map();
  for (const page of pages) {
    for (const line of Object.values(page?.lines ?? {})) {
      const key = nameKey(line.name);
      if (line.value > 0 && !(prices.get(key) <= line.value)) prices.set(key, line.value);
    }
  }
  return prices;
}

/** Search body for copies of one unique. By name only, so every base of it comes; an unidentified copy has nothing to measure. */
function copiesQuery(name, o) {
  const misc = { identified: { option: 'true' } };
  if (o.includeMirrored !== true) misc.mirrored = { option: 'false' };
  if (o.includeCorrupted === false) misc.corrupted = { option: 'false' };
  const filters = { type_filters: { filters: { rarity: { option: 'unique' } } }, misc_filters: { filters: misc } };
  const price = { ...(positive(o.maxPrice) && { max: positive(o.maxPrice) }), ...(o.maxPriceType && { option: String(o.maxPriceType) }) };
  if (Object.keys(price).length) filters.trade_filters = { filters: { price } };
  if (positive(o.maxLevel)) filters.req_filters = { filters: { lvl: { max: Math.floor(positive(o.maxLevel)) } } };
  if (positive(o.sockets)) filters.equipment_filters = { filters: { rune_sockets: { min: Math.floor(positive(o.sockets)) } } };
  const mods = (list) => (Array.isArray(list) ? list : []).filter((m) => m?.id).map((m) => ({ id: String(m.id), value: typeof m.min === 'number' ? { min: m.min } : {} }));
  const stats = [{ type: 'and', filters: mods(o.requiredMods) }];
  const blocked = mods(o.blockedMods);
  if (blocked.length) stats.push({ type: 'not', filters: blocked });
  return { query: { status: { option: String(o.tradeType || 'securable') }, name, stats, filters }, sort: { price: 'asc' } };
}

const within = (promise, ms) => {
  let timer;
  return Promise.race([promise, new Promise((resolve) => (timer = setTimeout(resolve, ms, null)))]).finally(() => clearTimeout(timer));
};

/** What poe.ninja and the site's own list say of each unique of the ranking. */
async function describe(ranked, { trade, league, o, rates }) {
  const [data, ...pages] = await Promise.all([
    within(trade.data().catch(() => null), WAIT_MS),
    ...pricePages(o.slotName, o.nodeId).map((type) => within(trade.ninja(league, type, false, { watch: false }).catch(() => null), PRICES_WAIT_MS)),
  ]);
  const known = siteUniques(data);
  const prices = cheapestPrices(pages);
  // Without a currency the site reads the limit in Exalted Orbs.
  const limit = positive(o.maxPrice) * (rates[o.maxPriceType || 'exalted'] || 0);
  return ranked.map((u) => {
    const price = prices.get(nameKey(u.name)) ?? null;
    return { ...u, price_div: price, on_site: !known.size || known.has(nameKey(u.name)), over_price: !!(limit && price && price > limit * OVER_LIMIT) };
  });
}

const wearable = (u) => !u.wear_warnings?.length;

/** The best ones worth a search. The unique already worn only counts when a better roll of it would be an upgrade. */
function pickForSearch(uniques, count = AUTO_UNIQUES) {
  return uniques.filter((u) => u.on_site && !u.over_price && wearable(u) && (!u.worn || u.top_percent > 0)).slice(0, count);
}

/** Copies of each unique, one after the other. What the site already sent is kept when its limit runs out midway. */
async function fetchCopies(names, { trade, league, o, pages, emit }) {
  const known = siteUniques(await trade.data().catch(() => null));
  await trade.precheck(['search', 'fetch'], WAIT_MS);
  const out = { items: [], found: {}, queryId: '', total: 0, partial: false };
  for (const [i, name] of names.entries()) {
    emit({ stage: 'copies', name, page: i + 1, pages: names.length });
    const siteName = known.get(nameKey(name)) ?? name;
    const seen = { total: 0, shown: 0 };
    try {
      const res = await trade.search(league, copiesQuery(siteName, o), { maxWaitMs: WAIT_MS });
      out.queryId ||= res.id;
      out.total += seen.total = Number(res.total) || 0;
      const ids = res.result.slice(0, pages * PAGE);
      // Registered before the listings: a limit here still says how many copies there are.
      out.found[name] = seen;
      for (let at = 0; at < ids.length; at += PAGE) {
        if (at) emit({ stage: 'fetching', page: at / PAGE + 1, pages: Math.ceil(ids.length / PAGE) });
        const rows = await trade.fetchListings(ids.slice(at, at + PAGE), res.id, { maxWaitMs: WAIT_MS });
        seen.shown += rows.length;
        out.items.push(...rows.map((row) => ({ name, row })));
      }
    } catch (err) {
      // A name the site does not know: only this unique is left out.
      if (err?.status === 400 && names.length > 1) {
        out.found[name] = seen;
        continue;
      }
      if (!err?.retry || !out.items.length) throw err;
      if (!seen.shown) delete out.found[name];
      out.partial = true;
      break;
    }
  }
  return out;
}

/**
 * o.uniqueNames: only these (more copies of one, or one the player picked in the list), without ranking again.
 * Same answer as the search for rares, plus `uniques` (the ranking) and `uniquesFound` (copies seen of each one).
 */
async function searchUniques(o, { worker, trade, emit, ratesOf }) {
  const league = String(o.league || 'Standard');
  const asked = (Array.isArray(o.uniqueNames) ? o.uniqueNames : []).map((n) => String(n)).filter(Boolean).slice(0, AUTO_UNIQUES);
  const rates = await ratesOf(league);
  let uniques;
  let aboveLevel = 0;
  let names = asked;
  if (!asked.length) {
    emit({ stage: 'ranking' });
    const ranking = await worker.traderRankUniques(o);
    if (!ranking.ok) return ranking;
    uniques = await describe(ranking.data.uniques, { trade, league, o, rates });
    aboveLevel = Number(ranking.data.above_level) || 0;
    names = pickForSearch(uniques).map((u) => u.name);
  }
  const pages = asked.length ? Math.max(1, Math.min(MAX_PAGES, Number(o.fetchPages) || 1)) : 1;
  const copies = names.length ? await fetchCopies(names, { trade, league, o, pages, emit }) : { items: [], found: {}, queryId: '', total: 0, partial: false };
  let measured = { equipped_label: '', evaluated_count: 0, filtered_out_count: 0, items: [] };
  if (copies.items.length) {
    emit({ stage: 'evaluating', count: copies.items.length });
    const res = await worker.traderEvaluateResults({
      ...o,
      listings: copies.items.map((c) => c.row),
      // Each listing's own link: PoB2 writes its name, base, price and seller over this one.
      lastQuery: copiesQuery('', o),
      league,
      currencyRates: rates,
    });
    if (!res.ok) return res;
    measured = res.data;
  }
  const uniqueOf = new Map(copies.items.map((c) => [c.row.id, c.name]));
  return {
    ok: true,
    data: {
      queryId: copies.queryId,
      total: copies.total,
      fetchedCount: copies.items.length,
      partial: copies.partial,
      league,
      fullTradeUrl: '',
      usedAnonymousFallback: false,
      sessionExpired: false,
      authenticated: await trade.hasLogin(),
      isWeapon: false,
      minWeight: 0,
      currentStatDiff: 0,
      fullFilterCount: 0,
      anonFilterCount: 0,
      modWeights: [],
      equippedLabel: measured.equipped_label || '',
      evaluatedCount: measured.evaluated_count || 0,
      filteredOutCount: measured.filtered_out_count || 0,
      items: (measured.items || []).map((item) => ({ ...item, unique: uniqueOf.get(item.id) ?? '' })),
      currencyRates: rates,
      ...(uniques && { uniques, uniquesAboveLevel: aboveLevel }),
      uniquesFound: copies.found,
    },
  };
}

module.exports = { AUTO_UNIQUES, nameKey, siteUniques, pricePages, cheapestPrices, copiesQuery, pickForSearch, searchUniques, siteUniqueName };
