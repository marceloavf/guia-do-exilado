// Usage: npm run test:upgrader-uniques
// Upgrader search for uniques: which ones are searched, what the trade site is asked and what stays when it stops answering.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { AUTO_UNIQUES, copiesQuery, cheapestPrices, pickForSearch, pricePages, searchUniques, siteUniqueName, siteUniques } = createRequire(import.meta.url)('../main/src/pob/unique-search.cjs');

const entry = (name, extra = {}) => ({ name, type: 'Base', flags: { unique: true }, ...extra });
const DATA = { items: [{ entries: [entry('Mjölner'), entry("Alpha's Howl"), entry('Guiding Palm', { disc: 'legacy' }), { type: 'Iron Hat' }] }, { entries: ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((n) => entry(n)) }] };

// ---------- Names and prices ----------
assert.equal(await siteUniqueName({ data: async () => DATA }, 'Mjolner'), 'Mjölner', 'o site só acha o nome com acento');
assert.equal(await siteUniqueName({ data: async () => Promise.reject(new Error('sem internet')) }, 'Mjolner'), 'Mjolner');
assert.ok(!siteUniques(DATA).has('guiding palm'), 'nome que só existe em cópias antigas não é buscado');
const prices = cheapestPrices([{ lines: { a: { name: 'Mjölner', value: 9 }, b: { name: 'Mjolner', value: 4 }, c: { name: 'A', value: 0 } } }, null]);
assert.deepEqual([...prices], [['mjolner', 4]], 'a versão mais barata de cada nome');
const spectrum = cheapestPrices([{ lines: { a: { name: 'Grand Spectrum', base: 'Sapphire', value: 3 }, b: { name: 'Grand Spectrum', base: 'Emerald', value: 0.01 } } }]);
assert.deepEqual([spectrum.get('grand spectrum|Sapphire'), spectrum.get('grand spectrum')], [3, 0.01], 'e também por base: são três joias com o mesmo nome');
assert.deepEqual([pricePages('Helmet'), pricePages('Ring 2'), pricePages('Weapon 1 Swap'), pricePages('Jewel 11', 11)], [['UniqueArmours'], ['UniqueAccessories'], ['UniqueWeapons'], ['UniqueJewels']]);

// ---------- What the site is asked ----------
{
  const plain = copiesQuery('A', {});
  assert.deepEqual([plain.query.name, plain.query.type, plain.query.status, plain.sort], ['A', undefined, { option: 'securable' }, { price: 'asc' }], 'só pelo nome: vêm todas as bases dele, da mais barata para a mais cara');
  assert.deepEqual(plain.query.filters, { type_filters: { filters: { rarity: { option: 'unique' } } }, misc_filters: { filters: { identified: { option: 'true' }, mirrored: { option: 'false' } } } }, 'cópia sem identificar não tem o que medir');
  const all = copiesQuery('A', { includeMirrored: true, includeCorrupted: false, maxPrice: 5, maxPriceType: 'divine', maxLevel: 60, sockets: 2, tradeType: 'online', requiredMods: [{ id: 'x', min: 3 }, {}], blockedMods: [{ id: 'y' }] }).query;
  assert.deepEqual([all.status.option, all.filters.misc_filters.filters.mirrored, all.filters.misc_filters.filters.corrupted, all.filters.trade_filters.filters.price, all.filters.req_filters.filters.lvl, all.filters.equipment_filters.filters.rune_sockets], ['online', undefined, { option: 'false' }, { max: 5, option: 'divine' }, { max: 60 }, { min: 2 }]);
  assert.deepEqual(all.stats, [{ type: 'and', filters: [{ id: 'x', value: { min: 3 } }] }, { type: 'not', filters: [{ id: 'y', value: {} }] }], 'mods obrigatórios e proibidos também valem');
}

// ---------- Which ones are searched ----------
const ranked = (name, extra = {}) => ({ name, score_percent: 5, top_percent: 8, on_site: true, over_price: false, wear_warnings: [], ...extra });
{
  const list = [ranked('A', { wear_warnings: [{ code: 'X' }] }), ranked('B', { over_price: true }), ranked('C', { on_site: false }), ranked('D', { worn: true, top_percent: 0 }), ranked('E', { worn: true }), ...['F', 'G', 'H', 'I', 'J'].map((n) => ranked(n))];
  assert.deepEqual(pickForSearch(list).map((u) => u.name), ['E', 'F', 'G', 'H', 'I'], 'os cinco melhores que dá para usar, comprar e que não são iguais ao que já usa');
}

// ---------- The whole search ----------
const row = (id) => ({ id, item: {}, listing: {} });
const failure = (props) => Object.assign(new Error('site'), props);
async function run(o = {}, { search, list, ninja, cached = () => null, signedIn = () => true, uniques = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((n) => ranked(n)) } = {}) {
  const log = { searches: [], pages: [], ranked: 0, progress: [], evaluated: null, prechecks: 0 };
  const trade = {
    data: async () => DATA,
    ninja: async (_league, type) => (ninja ? ninja(type) : { lines: {} }),
    hasLogin: async () => signedIn(),
    precheck: async () => void log.prechecks++,
    cachedSearch: (_league, body) => cached(body.query),
    search: async (_league, body) => {
      log.searches.push(body.query);
      const custom = await search?.(body.query, log.searches.length);
      return custom ?? { id: `q${log.searches.length}`, total: 40, result: Array.from({ length: 25 }, (_, i) => `${body.query.name}${i}`) };
    },
    fetchListings: async (ids) => (log.pages.push(ids), (await list?.(ids, log.pages.length)) ?? ids.map(row)),
  };
  const worker = {
    traderRankUniques: async () => (log.ranked++, { ok: true, data: { uniques, above_level: 2 } }),
    traderEvaluateResults: async (p) => ((log.evaluated = p), { ok: true, data: { evaluated_count: p.listings.length, items: p.listings.map((l) => ({ id: l.id })).reverse() } }),
  };
  const res = await searchUniques({ slotName: 'Helmet', league: 'Dawn', ...o }, { worker, trade, emit: (p) => log.progress.push(p.stage), ratesOf: async () => ({ rates: { divine: 1, exalted: 0.01 }, known: true }) });
  return { ...log, res, data: res.data };
}
{
  const { data, searches, pages, progress, evaluated } = await run();
  assert.deepEqual(searches.map((q) => q.name), ['A', 'B', 'C', 'D', 'E'], 'cinco buscas, que é o que o site aceita em dez segundos');
  assert.equal(AUTO_UNIQUES, 5);
  assert.ok(pages.length === 5 && pages.every((p) => p.length === 10), 'as dez cópias mais baratas de cada um');
  assert.deepEqual([data.uniques.length, data.uniquesAboveLevel, data.uniquesFound.A, data.uniquesFound.F, data.total, data.items.length], [7, 2, { total: 40, shown: 10, pages: 1, more: true }, undefined, 200, 50]);
  assert.equal(data.items.find((x) => x.id === 'C3').unique, 'C', 'cada anúncio sabe de que único é, em qualquer ordem que o PoB2 devolva');
  assert.deepEqual(['A0', 'A9', 'C3'].map((id) => data.items.find((x) => x.id === id).site_rank), [0, 9, 23], 'e em que lugar o site o mandou');
  assert.deepEqual([progress[0], progress[1], progress.at(-1)], ['ranking', 'copies', 'evaluating']);
  assert.equal(evaluated.league, 'Dawn');
}
{
  const asks = async (cached) => (await run({}, { cached })).prechecks;
  assert.deepEqual([await asks(() => ({})), await asks((q) => q.name !== 'C'), await asks()], [0, 1, 1], 'voltar a uma peça de há pouco vem da memória, mesmo com o limite do site cheio');
}
{
  const { data, searches, pages, ranked: again } = await run({ uniqueNames: ['Mjolner'], fetchPages: 2 });
  assert.deepEqual([again, searches.map((q) => q.name), pages.length, data.uniques, data.uniquesFound], [0, ['Mjölner'], 2, undefined, { Mjolner: { total: 40, shown: 20, pages: 2, more: true } }], 'mais cópias de um: sem montar a lista de novo');
  const all = await run({ uniqueNames: ['A'], fetchPages: 10 });
  assert.deepEqual(all.data.uniquesFound.A, { total: 40, shown: 25, pages: 10, more: false }, 'o site não tem mais para mandar');
}
{
  const { data } = await run({ maxPrice: 100, maxPriceType: 'exalted' }, { ninja: () => ({ lines: { a: { name: 'A', value: 3 }, b: { name: 'B', value: 1.2 }, c: { name: 'C', value: 0.5 } } }) });
  assert.deepEqual(data.uniques.slice(0, 4).map((u) => [u.price_div, u.over_price]), [[3, true], [1.2, false], [0.5, false], [null, false]], 'bem acima do preço máximo não gasta busca; perto dele pode ter cópia mais barata');
  assert.ok(!data.uniquesFound.A && data.uniquesFound.B);
}
{
  const { searches } = await run({}, { uniques: [ranked('A', { mirrored: true }), ranked('B')] });
  assert.deepEqual(searches.map((q) => q.filters.misc_filters.filters.mirrored), [undefined, { option: 'false' }], 'único que só existe espelhado é buscado assim');
}

// ---------- The site stops answering ----------
{
  const { data } = await run({}, { search: (_q, n) => (n === 3 ? Promise.reject(failure({ status: 429, retry: 30 })) : null) });
  assert.deepEqual([data.partial, Object.keys(data.uniquesFound), data.items.length], [true, ['A', 'B'], 20], 'limite no meio: fica o que já veio, e os outros continuam para buscar');
}
{
  const { data } = await run({ uniqueNames: ['A'], fetchPages: 3 }, { list: (_ids, n) => (n === 2 ? Promise.reject(failure({ status: 429, retry: 30 })) : null) });
  assert.deepEqual([data.partial, data.uniquesFound.A], [true, { total: 40, shown: 10, pages: 3, more: true }]);
}
for (const why of [{ status: 502 }, { network: true }]) {
  const { data } = await run({}, { search: (_q, n) => (n === 3 ? Promise.reject(failure(why)) : null) });
  assert.deepEqual([data.partial, data.uniques.length, data.items.length], [true, 7, 20], 'site fora do ar no meio: fica a lista e o que já veio');
}
{
  const uniques = [ranked('A', { base_name: 'Sapphire', search_base: 'Sapphire' }), ranked('B', { base_name: 'Ruby' })];
  const first = await run({}, { uniques, ninja: () => ({ lines: { a: { name: 'A', base: 'Sapphire', value: 3 }, b: { name: 'A', base: 'Ruby', value: 1 }, c: { name: 'B', base: 'Emerald', value: 2 } } }) });
  assert.deepEqual([first.searches.map((q) => q.type), first.data.uniques.map((u) => u.price_div)], [['Sapphire', undefined], [3, 2]], 'nome repetido em outra joia: a base vai na busca e no preço, só para ele');
  assert.deepEqual((await run({ uniqueNames: ['A'], uniqueBase: 'Sapphire' })).searches.map((q) => [q.name, q.type]), [['A', 'Sapphire']], 'e também em mais cópias');
}
await assert.rejects(run({}, { search: (_q, n) => (n === 3 ? Promise.reject(failure({ status: 403, blocked: true })) : null) }), /site/, 'a verificação do site é com o jogador');
{
  let logins = 0;
  const { data } = await run({}, { signedIn: () => !logins++ });
  assert.deepEqual([data.sessionExpired, data.authenticated], [true, false], 'login que venceu no meio da busca: a tela fica sabendo');
}
{
  const { data } = await run({}, { search: (q) => (q.name === 'B' ? Promise.reject(failure({ status: 400 })) : null) });
  assert.deepEqual([data.partial, data.uniquesFound.B, data.items.length], [false, { total: 0, shown: 0, pages: 1, more: false }, 40], 'nome que o site não aceita deixa só ele de fora');
}
await assert.rejects(run({}, { search: () => Promise.reject(failure({ status: 429, retry: 30 })) }), /site/, 'sem nada na mão, o erro aparece');
{
  const { data, searches, evaluated } = await run({}, { uniques: [ranked('A', { wear_warnings: [{ code: 'X' }] })] });
  assert.deepEqual([searches.length, evaluated, data.items, data.uniques.length], [0, null, [], 1], 'nenhum que dê para usar: a lista aparece sem gastar busca');
}
console.log('busca de únicos do Upgrader: ok');
