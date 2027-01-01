// Usage: npm run test:session-stash
// When the app reads the public tabs on its own (game open, every 30 min, game closed), who goes first and what a bad reading leaves behind.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { mock } from 'node:test';
import { ROOT, collector, requireMain } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('leitura automática do baú');
const require = createRequire(import.meta.url);
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-session-'));
process.on('exit', () => fs.rmSync(userData, { recursive: true, force: true, maxRetries: 5 }));
const MIN = 60_000;
mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 27, 20) });
process.uptime = () => 100;
const settle = async () => {
  for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
};

const ME = 'Eu#1234';
const site = {};
const offers = (own) => own.map(([currency, stock, n]) => ({ id: `${n}-${currency}`, listing: { account: { name: ME }, offers: [{ exchange: { currency: `waystone-${n}`, amount: 99 }, item: { currency, amount: 1, stock } }] } }));
const trade = {
  forgetFailures() {},
  leagues: async () => ({ suggested: 'Standard', list: [] }),
  ninja: async (_l, type) => ({ lines: type === 'Currency' ? { divine: { name: 'Divine Orb', value: 1 }, exalted: { name: 'Exalted Orb', value: 0.01 } } : {}, rates: { exalted: 100 }, at: Date.now() }),
  exchange: async (_l, { query }) => {
    if (site.fail === 'exchange') throw Object.assign(new Error('x'), { status: 500 });
    const own = site.tracked.filter(([id, , n]) => query.have.includes(`waystone-${n}`) && (!query.want.length || query.want.includes(id)));
    return { total: own.length, result: offers(own).slice(0, 100) };
  },
  search: async (_l, _q, opts) => {
    site.asked++;
    await site.gate;
    if (opts.signal.aborted) throw Object.assign(new Error('x'), { code: 'cancelled' });
    if (site.fail === 'search') throw Object.assign(new Error('x'), { retry: site.retry, status: 429 });
    return { id: 'q', total: site.stash.length, result: site.stash.map((_, i) => `${i}`) };
  },
  fetchListings: async (ids) => {
    if (site.fail === 'fetch' && site.fetched++) throw Object.assign(new Error('x'), { status: 500 });
    return ids.map((i) => ({ item: { baseType: site.stash[i][0], typeLine: site.stash[i][0], stackSize: site.stash[i][1] }, listing: { stash: { name: 'Moedas' } } }));
  },
};

let handlers;
let tick;
let sent;
let shared;
let source;
const realInterval = globalThis.setInterval;
function openApp({ keep = false, config = {} } = {}) {
  if (!keep) fs.rmSync(path.join(userData, 'session-stash.json'), { force: true });
  if (!keep) fs.rmSync(path.join(userData, 'session-stash.bak.json'), { force: true });
  for (const file of Object.keys(require.cache)) if (file.startsWith(path.join(ROOT, 'main', 'src'))) delete require.cache[file];
  Object.assign(site, { asked: 0, fetched: 0, fail: '', retry: 60, gate: null, stash: [['Divine Orb', 5]], tracked: [] });
  handlers = {};
  sent = [];
  const electron = { app: { getPath: () => userData }, ipcMain: { handle: (c, fn) => (handlers[c] = fn), on: () => {} } };
  const real = ['app/shared.cjs', 'app/lang.cjs', 'host-files/store.cjs', 'patrimony/patrimony.cjs', 'patrimony/tracked-stash.cjs', 'patrimony/session-stash.cjs', 'patrimony/stash-source.cjs', 'trade/league.cjs'];
  globalThis.setInterval = (fn) => ((tick = fn), { unref() {} });
  const ipc = requireMain('patrimony/session-stash-ipc.cjs', { electron, real, stubs: { 'windowing/overlays.cjs': { send: (_w, _c, s) => sent.push(s) } } });
  shared = require(path.join(ROOT, 'main/src/app/shared.cjs'));
  source = require(path.join(ROOT, 'main/src/patrimony/stash-source.cjs'));
  Object.assign(shared, { trade, config: { price: { accountName: ME }, ...config }, lastFg: { available: true, poeFocused: false }, gameMissing: true });
  ipc.registerSessionStashIpc();
  globalThis.setInterval = realInterval;
}
const state = () => handlers['session-stash:state']();
const step = async (ms = 0) => {
  mock.timers.tick(ms);
  tick();
  await settle();
};
const closeGame = async () => {
  shared.gameMissing = true;
  shared.onGameGone.forEach((f) => f());
  await settle();
};

openApp();
await step(40 * MIN);
await closeGame();
same(site.asked, 0, 'jogo fechado: nada é pedido');
shared.gameMissing = false;
await step();
same([state().last.trigger, state().last.items, site.asked], ['open', [{ name: 'Divine Orb', icon: '', qty: 5, price: 1, tab: 'Moedas' }], 2], 'lê ao abrir o jogo');
ok(sent.some((s) => s.reading) && !sent.at(-1).reading, 'a tela sabe quando está lendo');
await step(29 * MIN);
same(site.asked, 2, 'antes dos 30 min não lê');
await step(MIN);
same([site.asked, state().last.trigger], [4, 'timer'], 'com 30 min lê de novo');
await closeGame();
same(site.asked, 4, 'fechou logo depois de ler: não repete');
mock.timers.tick(10 * MIN);
shared.gameMissing = false;
await step();
mock.timers.tick(10 * MIN);
site.stash = [['Divine Orb', 9]];
await closeGame();
same([state().last.trigger, state().last.items[0].qty], ['close', 9], 'lê ao fechar o jogo');
await step(60 * MIN);
same(site.asked, 8, 'fechado, para de ler');

// A bad reading keeps the last whole one and waits its turn.
shared.gameMissing = false;
site.fail = 'search';
const good = state().last.at;
await step();
same([state().last.at, state().problem], [good, 'wait'], 'site pediu para esperar: fica a leitura anterior');
const asked = site.asked;
await step(5 * MIN);
same(site.asked, asked, 'e não insiste');
site.fail = 'fetch';
site.fetched = 0;
site.stash = Array.from({ length: 15 }, () => ['Exalted Orb', 1]);
await step(30 * MIN);
same([state().last.at, state().problem], [good, 'error'], 'leitura pela metade não vale');
site.fail = '';
await step(30 * MIN);
same([state().problem, state().last.items[0].qty], ['', 15], 'a seguinte, inteira, vale');

// Tabs set up for the app: one that empties is still known, because the site does not list it.
{
  openApp();
  shared.gameMissing = false;
  site.stash = [];
  site.tracked = [['divine', 10, 3], ['exalted', 5, 8]];
  await step();
  site.tracked = [['divine', 10, 3]];
  await step(30 * MIN);
  same([state().last.tracked, state().last.empty], [true, ['Ritual']], 'baú esvaziado continua conhecido');
  openApp({ keep: true });
  shared.gameMissing = false;
  site.stash = [];
  site.tracked = [['divine', 10, 3]];
  same(state().last.empty, ['Ritual'], 'também depois de reabrir o app');
  shared.trade = { ...trade, leagueList: null, leagues: async () => ({ suggested: 'Softcore', list: [{ id: 'Softcore' }] }) };
  shared.config.price.league = 'HC Teste';
  await step(30 * MIN);
  same([state().last.league, state().last.empty], ['HC Teste', []], 'lista de ligas de reserva não troca a liga escolhida; outra liga começa sem baús conhecidos');
  shared.trade = { ...shared.trade, leagueList: { value: { suggested: 'Softcore', list: [{ id: 'Softcore' }] } } };
  await step(30 * MIN);
  same(state().last.league, 'Softcore', 'liga que a lista do site não tem mais dá lugar à atual');
  openApp();
  await step(40 * MIN);
  await closeGame();
  shared.gameMissing = false;
  site.stash = Array.from({ length: 15 }, () => ['Exalted Orb', 1]);
  await step();
}

// The button.
same((await handlers['session-stash:refresh']()).code, 'cooldown', 'Atualizar logo depois de ler');
ok(state().readyAt > Date.now(), 'a tela sabe quando libera');
mock.timers.tick(5 * MIN);
same([(await handlers['session-stash:refresh']()).code, state().last.trigger], ['', 'click'], 'Atualizar');

// The Stash Tracker's click goes first; the session reading comes back after it.
let release;
site.gate = new Promise((r) => (release = r));
await step(30 * MIN);
ok(state().reading, 'lendo');
const tracker = new AbortController();
source.takeTurn(tracker, { first: true });
release();
site.gate = null;
await settle();
same([state().reading, state().problem], [false, ''], 'o Stash Tracker passa na frente');
ok(!state().reading, 'leitura automática na fila não aparece');
const before = state().last.at;
await step(10_000);
same(state().last.at, before, 'espera ele terminar');
source.endTurn(tracker);
await step(10_000);
ok(state().last.at > before, 'e lê depois');

// The same with Update, 5 min after a reading: it still goes out, and the screen shows it waiting.
mock.timers.tick(6 * MIN);
const other = new AbortController();
source.takeTurn(other, { first: true });
const old = state().last.at;
same([(await handlers['session-stash:refresh']()).code, state().reading], ['busy', true], 'Atualizar espera o Stash Tracker');
await step(10_000);
source.endTurn(other);
await step(10_000);
ok(state().last.at > old && state().last.trigger === 'click' && !state().reading, 'e lê quando ele termina');

// The game closes in the middle of a reading.
site.gate = new Promise((r) => (release = r));
await step(30 * MIN);
await closeGame();
release();
site.gate = null;
await settle();
same(state().last.trigger, 'close', 'fechou o jogo no meio: vale como a última leitura');

// Off, no account, another account.
openApp({ config: { sessions: { stash: false } } });
shared.gameMissing = false;
await step(40 * MIN);
await closeGame();
same(site.asked, 0, 'desligado: nada sozinho');
await handlers['session-stash:refresh']();
same(site.asked, 2, 'desligado: só no Atualizar');
openApp({ keep: true });
same(state().last.items[0].qty, 5, 'a leitura volta depois de reabrir o app');
shared.config.price.accountName = 'Outro#1234';
same(state().last, null, 'outra conta não vê a leitura');
shared.config.price.accountName = '';
shared.gameMissing = false;
await step(40 * MIN);
same([site.asked, (await handlers['session-stash:refresh']()).code], [0, 'account'], 'sem a conta nada é pedido');
openApp();
site.stash = [];
shared.gameMissing = false;
await step();
same([state().noTabs, state().last], [true, null], 'nenhuma aba pública com moedas');
{
  const first = site.asked;
  site.stash = [['Divine Orb', 5]];
  await step(90 * MIN);
  same(site.asked, first, 'sem aba pública não pergunta a cada 30 min');
  await step(30 * MIN);
  same([state().noTabs, state().last?.items[0].qty], [false, 5], 'depois de 2 h acha a aba que ficou pública');
}

// The timer asks only for the kinds that found something; opening, closing and Update ask for all.
{
  openApp();
  shared.gameMissing = false;
  const kinds = [];
  site.stash = [['Divine Orb', 5]];
  const { search } = trade;
  const order = [];
  let onSale = 0;
  shared.trade = { ...trade, search: async (...a) => {
    const kind = JSON.stringify(a[1]);
    if (!order.includes(kind)) order.push(kind);
    kinds.push(order.indexOf(kind));
    return order.indexOf(kind) === onSale ? search(...a) : { id: 'q', total: 0, result: [] };
  } };
  await step();
  const asks = () => kinds.splice(0);
  same(asks(), [0, 1], 'a primeira leitura pergunta tudo');
  await step(30 * MIN);
  same(asks(), [0], 'a dos 30 min só o que tinha algo à venda');
  onSale = 1;
  await step(30 * MIN);
  same([asks(), state().last.items[0]?.qty, state().problem], [[0, 1], 5, ''], 'o que mudou de tipo não parece perdido');
  await step(30 * MIN);
  same(asks(), [1], 'e a seguinte já sabe onde está');
  await step(5 * MIN);
  await handlers['session-stash:refresh']();
  same(asks(), [0, 1], 'Atualizar pergunta tudo');
}

// The site asks for a long wait: no reading of any kind before it.
openApp();
shared.gameMissing = false;
Object.assign(site, { fail: 'search', retry: 3600 });
await step();
same(Math.round((state().readyAt - Date.now()) / MIN), 60, 'a espera pedida pelo site aparece');
site.fail = '';
const held = site.asked;
await step(31 * MIN);
await closeGame();
await handlers['session-stash:refresh']();
same(site.asked, held, 'e é respeitada');
await handlers['session-stash:refresh']();
mock.timers.tick(30 * MIN);
await handlers['session-stash:refresh']();
ok(state().last, 'depois dela lê');

// Another account in the middle of a reading.
openApp();
shared.gameMissing = false;
site.gate = new Promise((r) => (release = r));
await step();
shared.config.price.accountName = 'Outro#1234';
await handlers['session-stash:refresh']();
release();
site.gate = null;
await settle();
same(state().last, null, 'a leitura da outra conta para');
await step(10_000);
same(state().last.account, 'Outro#1234', 'e a conta nova é lida');
openApp();
shared.gameMissing = false;
shared.lastFg = { available: false };
await step(40 * MIN);
same(site.asked, 0, 'sem saber se o jogo está aberto, não lê');

// Tabs set up for the app.
openApp();
site.stash = [];
site.tracked = [['divine', 7, 3]];
shared.gameMissing = false;
await step();
same([state().last.items, state().noTabs], [[{ name: 'Divine Orb', icon: '', qty: 7, price: 1, tab: 'Currency' }], false], 'só com baú configurado: lê e não diz que faltam abas');
// The exchange is down: the reading made with it stays, or everything in those tabs would look lost.
site.stash = [['Exalted Orb', 1]];
site.fail = 'exchange';
await step(30 * MIN);
same([state().last.items[0].qty, state().problem], [7, 'error'], 'troca fora do ar: fica a leitura anterior');
site.fail = '';
site.tracked = [['divine', 9, 3], ...Array.from({ length: 400 }, (_, i) => [`rune-${i}`, 1, 9])];
await step(120 * MIN);
same([[...new Set(state().last.items.map((i) => i.tab))], state().last.approx], [['Currency', 'Moedas'], true], 'baú que não coube inteiro fica fora da conta');

done();
