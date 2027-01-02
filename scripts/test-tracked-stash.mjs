// Usage: npm run test:tracked-stash
// The tabs the player set up for the app, read from the site's exchange: what counts, how many requests it takes and
// how it lives with the other public tabs. The site is fake and follows the real one: 100 offers per answer, sorted by quantity.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { collector } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('baús configurados');
const require = createRequire(import.meta.url);
const t = require('../main/src/patrimony/tracked-stash.cjs');
const p = require('../main/src/patrimony/patrimony.cjs');
const { SESSION_OTHERS } = require('../main/src/patrimony/session-stash.cjs');

const ME = 'Eu#1234';
let next = 0;
const offer = (stash, currency, stock, { account = ME, amount = 99, gives = 1, extra = [] } = {}) => ({
  id: `o${next++}`,
  item: null,
  listing: { account: { name: account }, offers: [{ exchange: { currency: `waystone-${stash}`, amount }, item: { currency, amount: gives, stock } }, ...extra] },
});

function exchangeSite(offers, { broken = null } = {}) {
  const asked = [];
  return {
    asked,
    async exchange(_league, body, opts) {
      asked.push({ ...body, opts });
      if (broken) throw broken;
      const { have, want } = body.query;
      if (want.length > 10) throw new Error('too many');
      const hits = offers
        .filter((o) => have.includes(o.listing.offers[0].exchange.currency) && (!want.length || want.includes(o.listing.offers[0].item.currency)))
        .sort((a, b) => (body.sort.stock === 'asc' ? 1 : -1) * (a.listing.offers[0].item.stock - b.listing.offers[0].item.stock));
      return { total: hits.length, result: hits.slice(0, 100) };
    },
  };
}
const readAll = async (offers, { max = Infinity, idsFor } = {}) => {
  const site = exchangeSite(offers);
  let used = 0;
  const r = await t.readOffers({ ask: (q) => site.exchange('Standard', q), account: ME, take: () => used++ < max, idsFor });
  return { ...r, asked: site.asked };
};
const many = (n, stash, from = 0) => Array.from({ length: n }, (_, i) => offer(stash, `item-${stash}-${from + i}`, i + 1));

// The rate gate of the trade client on a clock of its own.
function realGate() {
  const src = fs.readFileSync(new URL('../main/src/trade/rate-gate.cjs', import.meta.url), 'utf8');
  let time = 1_000_000;
  const file = { exports: {} };
  new Function('Date', 'module', 'require', src)({ now: () => time }, file, () => ({}));
  const { RateGate } = file.exports;
  const g = new RateGate([{ max: 5, period: 16 }, { max: 10, period: 91 }, { max: 30, period: 301 }]);
  const waits = [];
  const gate = async ({ reserve, maxWaitMs }) => {
    const ms = g.waitMs(reserve);
    waits.push(ms);
    if (ms > maxWaitMs) throw Object.assign(new Error('wait'), { retry: Math.ceil(ms / 1000) });
    time += ms;
    g.record();
  };
  return { gate, waits, now: { pass: (ms) => (time += ms) } };
}

// ---------- Names ----------
same(t.STASHES.map((_, i) => t.tabLabel(t.tabCode(i + 1))), t.STASHES, 'cada código volta para o nome do baú');
same(t.tabCode(3), '~price 99 waystone-3', 'o nome que o jogador cola no jogo');
same(['~price 99 waystone-11', '~price 99 waystone-0', '~price 1 waystone-3', '~b/o 99 waystone-3', 'Currency'].map(t.tabLabel), ['~price 99 waystone-11', '~price 99 waystone-0', '~price 1 waystone-3', '~b/o 99 waystone-3', 'Currency'], 'outro nome fica como está');
same([t.isTracked(' ~price 99 waystone-3 '), t.isTracked('Currency'), t.isTracked(null)], [true, false, false], 'aba chamada Currency não é o baú configurado');

// ---------- One offer ----------
same(t.readOffer(offer(3, 'divine', 40), ME), { stash: 3, id: 'divine', qty: 40 }, 'baú, item e quantidade');
same(t.readOffer(offer(3, 'divine', 40), 'eu#1234'), { stash: 3, id: 'divine', qty: 40 }, 'maiúscula na conta não importa');
const bad = {
  'outra conta': offer(3, 'divine', 40, { account: 'Outro#1234' }),
  'outro preço': offer(3, 'divine', 40, { amount: 1 }),
  'preço por mais de um': offer(3, 'divine', 40, { gives: 2 }),
  'duas ofertas juntas': offer(3, 'divine', 40, { extra: [{}] }),
  'waystone que não existe': offer(16, 'divine', 40),
  'sem quantidade': offer(3, 'divine', 0),
  'quantidade quebrada': offer(3, 'divine', 1.5),
  'item estranho': offer(3, '<b>', 4),
  vazio: null,
};
for (const [name, o] of Object.entries(bad)) same(t.readOffer(o, ME), null, `não conta: ${name}`);

// ---------- Requests ----------
{
  const few = await readAll([...many(60, 3), ...many(20, 5)]);
  same([few.offers.length, few.asked.length, few.missing], [80, 1, []], 'até 100 itens: um pedido');
  same([few.asked[0].query.have.length, few.asked[0].query.want, few.asked[0].query.account], [10, [], ME], 'pede os 10 baús de uma vez');
  const two = await readAll([...many(110, 3), ...many(60, 5)]);
  same([two.offers.length, two.asked.length, two.missing], [170, 2, []], 'até 200: dois pedidos');
  const split = await readAll([...many(150, 3), ...many(90, 8)]);
  same([split.offers.length, split.missing], [240, []], 'passou de 200: divide os baús e lê tudo');
  ok(split.asked.length <= 5, `sem gastar demais (${split.asked.length})`);
  const big = many(230, 9);
  const ids = big.map((o) => o.listing.offers[0].item.currency);
  const full = await readAll(big, { idsFor: () => ids });
  same([full.offers.length, full.missing], [230, []], 'um baú com mais de 200: procura o resto pelo nome');
  ok(full.asked.every((a) => a.query.want.length <= 10), 'nunca pede mais de 10 itens pelo nome');
  const capped = await readAll(many(400, 9), { max: 8, idsFor: () => ids });
  same([capped.asked.length, capped.missing], [8, [9]], 'para no limite e avisa que faltou');
  const none = await readAll([]);
  same([none.offers, none.asked.length, none.missing], [[], 1, []], 'nada configurado: um pedido só');
}

// ---------- Names and prices ----------
const PAGES = {
  Currency: { rates: { exalted: 100 }, lines: { divine: { name: 'Divine Orb', value: 1, image: 'https://assets.poe.ninja/d.webp' }, exalted: { name: 'Exalted Orb', value: 0.01 } }, unpriced: { shard: { name: 'Some Shard' } } },
  Runes: { rates: {}, lines: { 'iron-rune': { name: 'Iron Rune', value: 0.001 } } },
};
const items = t.itemsById(PAGES);
same(t.idsFor(items, 3)[0], 'divine', 'procura primeiro o mais caro');
same(t.idsFor(items, 9)[0], 'iron-rune', 'no baú de Runes, primeiro as runas');
{
  const rows = t.rowsOf([{ stash: 3, id: 'divine', qty: 4 }, { stash: 3, id: 'divine', qty: 6 }, { stash: 3, id: 'shard', qty: 1 }, { stash: 3, id: 'orb-of-new', qty: 1 }], items, { text: p.cleanText, icon: p.cleanIcon });
  same(rows[0], { name: 'Divine Orb', base: 'Divine Orb', icon: 'https://assets.poe.ninja/d.webp', qty: 10, price: 1, tab: 'Currency', kind: 'Currency', unique: false }, 'soma o mesmo item do mesmo baú');
  same(rows.slice(1).map((r) => [r.name, r.price]), [['Some Shard', null], ['Orb of New', null]], 'sem preço: aparece mesmo assim');
}

// ---------- Next to the other tabs ----------
function stashSite({ offers = [], tabs = [], broken = null, searchFails = null }) {
  const site = exchangeSite(offers, { broken });
  const searches = [];
  return {
    ...site,
    searches,
    async search(_league, q) {
      searches.push(q.query.filters);
      if (searchFails) throw searchFails;
      return { id: 'q', total: tabs.length, result: tabs.map((_, i) => `${i}`) };
    },
    fetchListings: async (ids) => ids.map((i) => ({ item: { baseType: tabs[i][0], typeLine: tabs[i][0], stackSize: tabs[i][1] }, listing: { stash: { name: tabs[i][2] } } })),
  };
}
const read = (site, more = {}) => p.readStash({ trade: site, league: 'Standard', account: ME, pages: PAGES, ...more });
const short = (r) => [r.rows.map((x) => [x.tab, x.name, x.qty]), r.listings.map((x) => [x.tab, x.name, x.qty])];
{
  const site = stashSite({ offers: [offer(3, 'divine', 40)], tabs: [['Divine Orb', 40, t.tabCode(3)], ['Divine Orb', 2, 'Currency'], ['Rare Lineage Gem', 1, t.tabCode(10)]] });
  const r = await read(site);
  same(short(r), [[['Currency', 'Divine Orb', 40]], [['Currency', 'Divine Orb', 2], ['Gems', 'Rare Lineage Gem', 1]]], 'não conta duas vezes; aba comum de mesmo nome e gema fora da troca continuam');
  const skips = (f) => f.trade_filters.filters.sale_type.option === 'unpriced' || f.trade_filters.filters.price?.min === 0;
  const kind = (f) => f.type_filters?.filters.category?.option ?? f.type_filters?.filters.rarity?.option ?? '';
  same(site.searches.filter((f) => !skips(f)).map(kind), ['unique', 'gem.supportgem'], 'as outras buscas pulam o que já foi lido');
  const session = SESSION_OTHERS.map((s) => p.buildQuery(s, ME, 'desc').query.filters);
  same([session.every(skips), session.map(kind).sort()], [true, ['currency', 'currency', 'map.fragment', 'map.fragment']], 'sessões: moedas e Fragments, com e sem preço');
  ok(site.asked.every((a) => a.opts.noCache && a.opts.reserve === p.RESERVE && a.opts.maxWaitMs === t.WAIT_MS && a.opts.anonRetry === false && 'signal' in a.opts), 'guarda pedidos para o price check');
}
{
  const site = stashSite({ tabs: [['Divine Orb', 2, 'Moedas']] });
  same([short(await read(site)), site.asked.length, site.searches.length], [[[], [['Moedas', 'Divine Orb', 2]]], 1, p.SEARCHES.length], 'sem baú configurado: a leitura de antes, com um pedido a mais');
}
{
  const down = Object.assign(new Error('x'), { status: 500 });
  const site = () => stashSite({ broken: down, tabs: [['Divine Orb', 2, 'Moedas']] });
  const old = await read(site());
  same([short(old), old.capped], [[[], [['Moedas', 'Divine Orb', 2]]], true], 'troca fora do ar e nada configurado: lê do jeito de antes, como estimativa');
  const expired = Object.assign(new Error('x'), { authExpired: true });
  same(await read(stashSite({ broken: expired, tabs: [['Divine Orb', 2, 'Moedas']] })).catch((e) => e), expired, 'login vencido: avisa em vez de seguir sem ele');
  const err = await read(site(), { hasTracked: true }).catch((e) => e);
  same(err, down, 'troca fora do ar e baú configurado: não troca a leitura boa por uma sem ele');
  const half = await read(stashSite({ offers: [offer(3, 'divine', 40)], searchFails: down }));
  same([half.partial, half.rows.length], [true, 1], 'parou depois dos baús: fica o que leu, marcado como parcial');
}
{
  // The app's own queue with the site's limits: the 4th request in a row waits instead of failing.
  const { gate, waits, now } = realGate();
  const site = exchangeSite([...many(150, 3), ...many(90, 8)]);
  const slow = { ...stashSite({}), exchange: async (l, q, opts) => (await gate(opts), now.pass(100), site.exchange(l, q, opts)) };
  const r = await read(slow);
  same([r.rows.length, r.capped, r.partial], [240, false, false], 'com os limites do site: lê tudo');
  ok(waits.some((ms) => ms > 15_000), 'e passou pela espera longa');
}
{
  const down = Object.assign(new Error('x'), { status: 500 });
  const site = stashSite({ offers: [...many(150, 3), ...many(90, 8)] });
  const real = site.exchange;
  let n = 0;
  site.exchange = async (...a) => {
    if (++n === 3) throw down;
    return real(...a);
  };
  const r = await read(site);
  same([r.partial, r.error, r.rows.length > 0, site.searches.length], [true, down, true, 0], 'erro no meio dos baús: fica o que leu, parcial, e não insiste');
}
{
  const site = stashSite({ offers: [offer(3, 'divine', 1), ...many(400, 9)] });
  const r = await read(site);
  same([r.missing, r.capped], [['Runes'], true], 'diz qual baú não coube');
}

done();
