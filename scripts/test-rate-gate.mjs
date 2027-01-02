// Usage: npm run test:rate-gate
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { requireMain } from './fixtures/test-harness.mjs';

const require = createRequire(import.meta.url);
const { TradeClient, TradeError, RateGate, LIVE_LIMITS } = require('../main/src/trade/trade.cjs');
const { SavedLimits, waitText } = require('../main/src/trade/rate-gate.cjs');

let errors = 0;
let checked = 0;
const realNow = Date.now;
let clock = 1_800_000_000_000;
Date.now = () => clock;
const test = async (name, fn) => {
  checked++;
  clock = 1_800_000_000_000;
  try {
    await fn();
  } catch (err) {
    errors++;
    console.log(`ERRO: ${name}\n  ${String(err.message).split('\n').join('\n  ')}`);
  }
};

const fill = (gate, n) => {
  for (let i = 0; i < n; i++) gate.record();
};

function fakeClient() {
  const c = Object.create(TradeClient.prototype);
  c.log = () => {};
  c.cache = new Map();
  c.searching = new Map();
  c.gates = {
    search: new RateGate([{ max: 5, period: 10 }, { max: 15, period: 60 }]),
    fetch: new RateGate([{ max: 12, period: 4 }, { max: 16, period: 12 }]),
    exchange: new RateGate([{ max: 5, period: 15 }, { max: 10, period: 90 }]),
  };
  c.hasLogin = async () => false;
  c.calls = [];
  c.httpOrAnonymous = async (url, init) => {
    c.calls.push(init.gate);
    c.gates[init.gate].record();
    return { id: 'q', result: [], total: 0 };
  };
  return c;
}

await test('livre: não espera', () => {
  const g = new RateGate([{ max: 5, period: 10 }]);
  fill(g, 4);
  assert.equal(g.waitMs(), 0);
});

await test('cheio: espera até o pedido mais antigo sair da janela', () => {
  const g = new RateGate([{ max: 2, period: 10 }]);
  g.record();
  clock += 3000;
  g.record();
  assert.equal(g.waitMs(), 7000);
  clock += 7000;
  assert.equal(g.waitMs(), 0);
});

await test('peekMs dá a mesma resposta e não muda as listas', () => {
  const g = new RateGate([{ max: 2, period: 10 }, { max: 3, period: 60 }]);
  fill(g, 2);
  clock += 11_000;
  const before = g.rules.map((r) => r.hits.length);
  assert.equal(g.peekMs(), 0);
  assert.deepEqual(g.rules.map((r) => r.hits.length), before);
  g.record();
  assert.equal(g.peekMs(), 49_000);
  assert.equal(g.peekMs(), g.waitMs());
});

await test('sync: troca as regras pelas do site e soma os pedidos que ele contou', () => {
  const g = new RateGate([{ max: 99, period: 99 }]);
  g.sync(new Headers({ 'x-rate-limit-rules': 'Ip', 'x-rate-limit-ip': '3:10:60,10:60:300', 'x-rate-limit-ip-state': '3:10:0,1:60:0' }));
  assert.deepEqual(g.rules.map((r) => [r.max, r.period, r.hits.length]), [[3, 11, 3], [10, 61, 1]]);
  assert.equal(g.waitMs(), 11_000);
});

await test('sync: o mesmo limite guarda os pedidos já anotados', () => {
  const g = new RateGate([]);
  const h = new Headers({ 'x-rate-limit-rules': 'Ip', 'x-rate-limit-ip': '5:10:60', 'x-rate-limit-ip-state': '1:10:0' });
  g.sync(h);
  g.record();
  g.record();
  g.sync(h);
  assert.equal(g.rules[0].hits.length, 3);
});

await test('sync: restrito bloqueia pelo tempo pedido', () => {
  const g = new RateGate([{ max: 5, period: 10 }]);
  g.sync(new Headers({ 'x-rate-limit-rules': 'Ip,Account', 'x-rate-limit-ip': '5:10:60', 'x-rate-limit-ip-state': '6:10:60', 'x-rate-limit-account': '8:10:60', 'x-rate-limit-account-state': '1:10:0' }));
  assert.equal(g.rules.length, 2);
  assert.equal(g.waitMs(), 60_000);
  assert.equal(g.peekMs(), 60_000);
});

// ---------- The site's 6-hour limit (300 searches signed out, 600 signed in) ----------
const SIX_H = 21_600;
const siteLimit = (max, hits, restricted = 0) => new Headers({ 'x-rate-limit-rules': 'Ip', 'x-rate-limit-ip': `5:10:60,${max}:${SIX_H}:3600`, 'x-rate-limit-ip-state': `1:10:0,${hits}:${SIX_H}:${restricted}` });
const longRule = (g) => g.rules.find((r) => r.period > 3600);

await test('6 h: pesquisas feitas antes de abrir o app não contam como feitas agora', () => {
  const g = new RateGate([{ max: 5, period: 10 }]);
  g.record();
  g.sync(siteLimit(300, 300));
  assert.ok(g.waitMs() < 10 * 60_000, `esperaria ${g.waitMs() / 1000} s`);
  assert.equal(longRule(g).hits.length, 300);
});

await test('6 h: quando o site conta menos, a conta do app desce junto', () => {
  const g = new RateGate([{ max: 5, period: 10 }]);
  g.sync(siteLimit(300, 299));
  for (let i = 0; i < 40; i++) {
    clock += 60_000;
    g.record();
    g.sync(siteLimit(300, 250));
  }
  assert.ok(longRule(g).hits.length <= 251, `${longRule(g).hits.length} contadas`);
  assert.equal(g.waitMs(), 0);
});

await test('6 h: pedidos que o site ainda não contou não somem da conta', () => {
  const g = new RateGate([{ max: 5, period: 10 }]);
  g.sync(siteLimit(300, 100));
  clock += 60_000;
  fill(g, 3);
  g.sync(siteLimit(300, 101)); // the answer to the first of the three
  assert.equal(longRule(g).hits.length, 103);
});

await test('6 h: limite cheio de verdade espera a pesquisa mais antiga sair', () => {
  const g = new RateGate([{ max: 5, period: 10 }]);
  for (let i = 1; i <= 300; i++) {
    g.record();
    g.sync(siteLimit(300, i));
    if (i < 300) clock += 60_000;
  }
  assert.equal(Math.round(g.waitMs() / 60_000), 61, 'a primeira foi há 299 min');
});

await test('6 h: entrar na conta troca o limite de 300 pelo de 600 sem ficar preso', () => {
  const g = new RateGate([{ max: 5, period: 10 }]);
  g.as(false);
  for (let i = 1; i <= 300; i++) {
    g.record();
    g.sync(siteLimit(300, i));
    clock += 11_000;
  }
  assert.ok(g.waitMs() > 3_600_000, 'sem login está cheio');
  g.as(true);
  assert.equal(g.waitMs(), 0, 'com login a próxima pesquisa sai');
  g.record();
  g.sync(siteLimit(600, 301));
  assert.deepEqual([longRule(g).max, longRule(g).hits.length, g.waitMs()], [600, 301, 0]);
});

await test('busca: acabou de entrar na conta, a pesquisa sai na hora', async () => {
  const c = fakeClient();
  let signed = false;
  c.hasLogin = async () => signed;
  await c.search('Standard', { q: 20 });
  c.gates.search.sync(siteLimit(300, 300));
  await assert.rejects(c.search('Standard', { q: 21 }), (err) => err.retry > 0);
  signed = true;
  clock += 60_000;
  c.gates.search.rules.forEach((r) => r.period < 3600 && (r.hits = []));
  await c.search('Standard', { q: 22 });
  assert.equal(c.calls.length, 2);
});

await test('6 h: fechar e abrir o app guarda os horários e o limite', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-limites-'));
  const open = () => {
    const gates = { search: new RateGate([{ max: 5, period: 10 }]), exchange: new RateGate([{ max: 5, period: 15 }]) };
    return { gates, limits: new SavedLimits(dir, gates) };
  };
  const a = open();
  a.gates.search.as(false);
  for (let i = 1; i <= 300; i++) {
    a.gates.search.record();
    a.gates.search.sync(siteLimit(300, i));
    clock += 30_000;
  }
  const before = a.gates.search.waitMs();
  a.limits.flush();
  const b = open();
  assert.equal(b.gates.search.waitMs(), before, 'a espera é a mesma depois de abrir de novo');
  clock += before;
  assert.equal(open().gates.search.waitMs(), 0, 'e acaba na hora certa');
  const c = open();
  c.gates.search.record();
  c.gates.search.sync(siteLimit(300, 300));
  const others = c.gates.search.waitMs();
  c.limits.flush();
  assert.ok(others > 0 && Math.abs(open().gates.search.waitMs() - others) < 1000, 'as pesquisas feitas fora do app também ficam guardadas');
  c.gates.search.sync(siteLimit(300, 301, 3600));
  c.limits.flush();
  assert.equal(open().gates.search.waitMs(), 3_600_000, 'o bloqueio do site continua valendo');
  c.gates.search.as(true);
  c.limits.flush();
  assert.equal(open().gates.search.past.length, 301, 'entrou na conta e fechou antes de pesquisar: os horários ficam');
  fs.writeFileSync(path.join(dir, 'limits.json'), JSON.stringify({ search: { blockedUntil: clock + 9e12, past: ['x', -5, clock + 9e9, null], long: [{ key: 5, max: 'a', period: 1e9 }, null], signed: 'sim' }, exchange: 7 }));
  assert.equal(open().gates.search.waitMs(), 0, 'arquivo estragado não trava a pesquisa');
  fs.rmSync(dir, { recursive: true });
});

await test('abrir o app de novo ou trocar de login: os limites curtos do site já são conhecidos', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-limites-'));
  const open = () => {
    const gates = { search: new RateGate([{ max: 5, period: 10 }]) };
    return { g: gates.search, limits: new SavedLimits(dir, gates) };
  };
  const limit = (text) => new Headers({ 'x-rate-limit-rules': 'Ip', 'x-rate-limit-ip': text });
  const a = open();
  a.g.as(false);
  a.g.sync(limit('30:300:1800,300:21600:3600'));
  a.g.as(true);
  a.g.sync(limit('60:300:1800,600:21600:3600'));
  for (let i = 0; i < 30; i++, clock += 6000) a.g.record();
  a.limits.flush();
  const b = open();
  assert.deepEqual(b.g.rules.map((r) => [r.max, r.hits.length]), [[60, 30], [600, 30]]);
  assert.equal(b.g.waitMs(), 0, 'com login ainda cabe');
  b.g.as(false);
  assert.ok(b.g.waitMs() > 60_000, 'sem login os 30 em 5 min já foram');
  const file = path.join(dir, 'limits.json');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  const search = (saved.data ?? saved).search;
  search.known = { in: [{ key: 1 }, null, { key: 'x', max: -1, period: 5 }], out: 'x' };
  fs.writeFileSync(file, JSON.stringify(saved));
  assert.deepEqual(open().g.rules.map((r) => r.max), [5, 600], 'arquivo estragado: ficam as regras de fábrica');
  fs.rmSync(dir, { recursive: true });
});

await test('reserva: nas janelas longas a busca ao vivo e o baú deixam 20% para o jogador', () => {
  const g = new RateGate([{ max: 100, period: 300 }, { max: 1000, period: 10_800 }, { max: 6, period: 5 }]);
  for (let i = 0; i < 800; i++, clock += 10_000) g.record();
  assert.ok(g.waitMs(1) > 60_000, 'com 800 de 1000 a busca ao vivo espera');
  assert.equal(g.waitMs(), 0, 'e o price check não');
});

await test('busca: filtro desligado não faz pesquisar de novo; o ligado faz', async () => {
  const c = fakeClient();
  const q = (min, off = 1, extra = {}) => ({ query: { stats: [{ type: 'and', filters: [{ id: 'a', value: { min } }, { id: 'b', value: { min: off }, disabled: true }] }], ...extra } });
  await c.search('Standard', q(10));
  await c.search('Standard', q(10, 99));
  assert.equal(c.calls.length, 1, 'só o desligado mudou');
  await c.search('Standard', q(11));
  await c.search('Standard', q(10, 1, { type: 'Ruby' }));
  await c.search('Hardcore', q(10));
  assert.equal(c.calls.length, 4);
});

await test('busca: a mesma pesquisa pedida duas vezes juntas sai uma vez, e a que falhou pode repetir', async () => {
  const c = fakeClient();
  await Promise.all([c.search('Standard', { q: 1 }), c.search('Standard', { q: 1 })]);
  assert.equal(c.calls.length, 1);
  await Promise.all([c.search('Standard', { q: 3 }, { reserve: 2 }), c.search('Standard', { q: 3 })]);
  assert.equal(c.calls.length, 3, 'o clique não depende da busca de fundo, que deixa vaga para ele');
  c.calls.length = 1;
  const ask = c.httpOrAnonymous;
  c.httpOrAnonymous = async () => {
    throw new TradeError('x', { status: 500 });
  };
  await assert.rejects(c.search('Standard', { q: 2 }));
  c.httpOrAnonymous = ask;
  await c.search('Standard', { q: 2 });
  assert.equal(c.calls.length, 2);
});

await test('relógio do PC voltou: a espera não aumenta', () => {
  const g = new RateGate([{ max: 2, period: 10 }]);
  fill(g, 2);
  clock -= 7_200_000;
  assert.equal(g.waitMs(), 0);
});

await test('tempo de espera em horas e minutos', () => {
  assert.deepEqual([1, 45, 90, 91, 300, 3599, 3600, 3660, 19_800, 20_000, 21_600].map(waitText), ['1 s', '45 s', '90 s', '2 min', '5 min', '1 h', '1 h', '1 h 1 min', '5 h 30 min', '5 h 34 min', '6 h']);
  const screen = fs.readFileSync(new URL('../renderer/src/web/ui/wait-text.ts', import.meta.url), 'utf8');
  const body = (text) => /waitText\(seconds[^{]*\{([\s\S]*?)\n\}/.exec(text)[1].replace(/\s+/g, ' ');
  assert.equal(body(screen), body(fs.readFileSync(new URL('../main/src/trade/rate-gate.cjs', import.meta.url), 'utf8')), 'a tela e o app escrevem o tempo igual');
});

await test('o aviso da pesquisa usa horas e minutos', async () => {
  const c = fakeClient();
  c.gates.search.blockedUntil = clock + 19_800_000;
  await assert.rejects(c.search('Standard', { q: 30 }), (err) => /5 h 30 min/.test(err.message) && err.retry === 19_800);
});

await test('sync sem cabeçalhos não muda nada', () => {
  const g = new RateGate([{ max: 5, period: 10 }]);
  g.sync(new Headers({}));
  assert.equal(g.rules[0].max, 5);
});

await test('busca: anúncios sem vaga recusam antes de gastar a busca', async () => {
  const c = fakeClient();
  fill(c.gates.fetch, 12);
  await assert.rejects(c.search('Standard', { q: 1 }), (err) => err instanceof TradeError && err.retry === 4);
  assert.equal(c.calls.length, 0);
  assert.equal(c.gates.search.rules[0].hits.length, 0, 'nenhuma vaga de busca usada');
});

await test('busca: limite de buscas cheio recusa na hora', async () => {
  const c = fakeClient();
  fill(c.gates.search, 5);
  await assert.rejects(c.search('Standard', { q: 1 }), (err) => err.retry === 10);
  assert.equal(c.calls.length, 0);
});

await test('busca: espera curta (< 1,5 s) segue normalmente', async () => {
  const c = fakeClient();
  fill(c.gates.fetch, 12);
  clock += 3000; // fetch window frees in 1 s
  await c.search('Standard', { q: 1 });
  assert.deepEqual(c.calls, ['search']);
});

await test('busca do upgrader não usa a checagem (espera própria)', async () => {
  const c = fakeClient();
  fill(c.gates.fetch, 12);
  await c.search('Standard', { q: 2 }, { maxWaitMs: 15_000 });
  assert.deepEqual(c.calls, ['search']);
});

await test('busca em cache não é recusada', async () => {
  const c = fakeClient();
  await c.search('Standard', { q: 3 });
  fill(c.gates.fetch, 12);
  await c.search('Standard', { q: 3 });
  assert.equal(c.calls.length, 1);
});

await test('noCache: leitura do patrimônio não grava no cache do price check', async () => {
  const c = fakeClient();
  c.cache.set('search:Standardprice', { at: clock, value: { id: 'p' } });
  await c.search('Standard', { q: 9 }, { noCache: true, maxWaitMs: 15_000 });
  c.httpOrAnonymous = async () => ({ result: [{ id: 'a' }] });
  await c.fetchListings(['ab'], 'q1', { noCache: true });
  assert.deepEqual([...c.cache.keys()], ['search:Standardprice']);
  await c.search('Standard', { q: 9 }, { maxWaitMs: 15_000 });
  assert.equal(c.cache.size, 2, 'sem noCache continua gravando');
});

await test('troca: só olha o limite da troca', async () => {
  const c = fakeClient();
  fill(c.gates.fetch, 12);
  await c.exchange('Standard', { e: 1 });
  fill(c.gates.exchange, 4);
  await assert.rejects(c.exchange('Standard', { e: 2 }), (err) => err.retry === 15);
  assert.deepEqual(c.calls, ['exchange']);
});

await test('reserva: a leitura longa deixa vagas livres em cada regra', () => {
  const g = new RateGate([{ max: 5, period: 10 }, { max: 15, period: 60 }]);
  fill(g, 3);
  assert.equal(g.waitMs(2), 10_000, 'com reserva 2, 3 de 5 já é cheio');
  assert.equal(g.waitMs(), 0, 'sem reserva (price check) continua livre');
  assert.equal(g.peekMs(Date.now(), 2), 10_000);
  assert.equal(g.peekMs(), 0);
});

await test('reserva: regra pequena ainda deixa um pedido passar', () => {
  const g = new RateGate([{ max: 2, period: 10 }]);
  assert.equal(g.waitMs(5), 0);
  g.record();
  assert.equal(g.waitMs(5), 10_000);
});

await test('reserva: muitas buscas ao vivo não tiram a lista do price check', async () => {
  const c = Object.create(TradeClient.prototype);
  c.hostBlockedUntil = new Map();
  c.hasLogin = async () => true;
  c.gates = { fetch: new RateGate([{ max: 6, period: 10 }]) };
  // The two ways live search reads a new listing.
  const live = [() => c.fetchLiveBatch('a'.repeat(16), 'q1'), () => c.fetchListings(['ab12'], 'q1', LIVE_LIMITS)];
  c.cache = new Map();
  fill(c.gates.fetch, 4);
  assert.equal(c.gates.fetch.waitMs(LIVE_LIMITS.reserve), 0, 'o quinto anúncio da busca ao vivo sai na hora');
  fill(c.gates.fetch, 1);
  for (const read of live) await assert.rejects(read(), (err) => err.retry === 10);
  assert.equal(c.gates.fetch.waitMs(), 0, 'a primeira página do price check sai na hora');
});

await test('price check: a segunda página espera a busca ao vivo; o clique de viagem não', async () => {
  const c = fakeClient();
  c.spentTokens = new Set(['usado']);
  c.gates.travel = new RateGate([{ max: 1, period: 5 }]);
  const waits = [];
  c.httpOrAnonymous = async (url, init) => {
    waits.push(init.maxWaitMs);
    return { result: [{ id: 'ab12', listing: { hideout_token: 'novo' } }] };
  };
  await c.fetchListings(['ab12'], 'q1');
  await c.freshHideoutToken('usado', { id: 'ab12', queryId: 'q1' });
  assert.ok(waits[0] >= 5000, 'a janela mais curta do site tem 5 s');
  assert.equal(waits[1], 1500);
});

await test('gemas do Remnant: a busca pelo app deixa duas vagas, o price check não', async () => {
  const handlers = new Map();
  const { registerTradeIpc } = requireMain('trade/trade-ipc.cjs', { electron: { ipcMain: { handle: (name, fn) => handlers.set(name, fn), on: () => undefined } }, real: ['app/shared.cjs'] });
  const shared = require('../main/src/app/shared.cjs');
  const seen = [];
  shared.onGameFocused ??= [];
  shared.trade = { search: async (...a) => seen.push(a.at(-1)), fetchListings: async (...a) => seen.push(a.at(-1)) };
  registerTradeIpc();
  for (const opts of [{ background: true }, undefined, { background: 'x', reserve: 99 }]) {
    await handlers.get('price:search')({}, 'L', {}, opts);
    await handlers.get('price:fetch')({}, ['ab'], 'q', opts);
  }
  assert.deepEqual(seen, [{ reserve: 2 }, { reserve: 2 }, {}, {}, {}, {}]);
});

await test('reserva: bloqueio do site vale para todos', () => {
  const g = new RateGate([{ max: 5, period: 10 }]);
  g.blockedUntil = clock + 30_000;
  assert.equal(g.waitMs(2), 30_000);
});

await test('http: espera cancelada para na hora e não gasta vaga', async () => {
  const c = Object.create(TradeClient.prototype);
  c.log = () => {};
  c.hostBlockedUntil = new Map();
  c.hasLogin = async () => false;
  c.gates = { fetch: new RateGate([{ max: 1, period: 10 }]) };
  Date.now = realNow;
  c.gates.fetch.record();
  const ctl = new AbortController();
  const p = c.http('https://pathofexile2.com/api/trade/fetch/ab?query=q&realm=poe2', { gate: 'fetch', maxWaitMs: 60_000, signal: ctl.signal });
  setTimeout(() => ctl.abort(), 20);
  await assert.rejects(p, (err) => err instanceof TradeError && err.code === 'cancelled');
  assert.equal(c.gates.fetch.rules[0].hits.length, 1);
});

await test('janela de verificação: só a página da checagem e as do Cloudflare', async () => {
  const { isSiteUrl } = require('../main/src/trade/trade-check-window.cjs');
  const ok = ['https://pathofexile2.com/api/trade/data/static', 'https://pathofexile2.com/api/trade/data/static?x=1', 'https://pathofexile2.com/cdn-cgi/challenge-platform/h/b', 'https://challenges.cloudflare.com/turnstile/v0/x'];
  const no = ['http://pathofexile2.com/api/trade/data/static', 'https://pathofexile2.com/login', 'https://pathofexile2.com/trade/search/poe2/Standard', 'https://pathofexile2.com.attacker.io/api/trade/data/static', 'https://evilpathofexile2.com/api/trade/data/static', 'https://www.pathofexile.com/api/trade/data/static', 'not a url'];
  for (const u of ok) assert.equal(isSiteUrl(u), true, u);
  for (const u of no) assert.equal(isSiteUrl(u), false, u);
});

await test('login vencido: com anonRetry false o pedido não sai de novo sem login', async () => {
  const c = Object.create(TradeClient.prototype);
  const sent = [];
  c.http = async (url, init) => {
    sent.push(!!init.forceAnonymous);
    throw Object.assign(new TradeError('401'), { status: 401, authExpired: true });
  };
  await assert.rejects(c.httpOrAnonymous('u', { gate: 'search' }, false), (e) => e.authExpired);
  assert.deepEqual(sent, [false]);
  sent.length = 0;
  await assert.rejects(c.httpOrAnonymous('u', { gate: 'search' }));
  assert.deepEqual(sent, [false, true], 'os outros chamadores continuam repetindo sem login');
});

await test('anúncios: noCache sempre pede e anonRetry chega no pedido', async () => {
  const c = fakeClient();
  c.spentTokens = new Set();
  const retries = [];
  c.httpOrAnonymous = async (url, init, anonRetry = true) => {
    c.calls.push(init.gate);
    retries.push(anonRetry);
    return { result: [{ id: 'a' }] };
  };
  await c.fetchListings(['ab12'], 'q1');
  await c.fetchListings(['ab12'], 'q1');
  assert.equal(c.calls.length, 1, 'sem noCache usa a memória');
  await c.fetchListings(['ab12'], 'q1', { noCache: true, anonRetry: false });
  assert.equal(c.calls.length, 2);
  assert.deepEqual(retries, [true, false]);
});

await test('poe.ninja com watch false não fica renovando em segundo plano', async () => {
  const c = Object.create(TradeClient.prototype);
  c.prices = new Map();
  let timers = 0;
  c.watchPrices = () => timers++;
  c.downloadPrices = async (entry) => (entry.value = { at: Date.now(), lines: {} });
  await c.ninja('Standard', 'Currency', false, { watch: false });
  assert.equal(timers, 0);
  assert.equal(c.prices.get('Standard:Currency').interest, 0);
  await c.ninja('Standard', 'Currency');
  assert.equal(timers, 1);
  assert.ok(c.prices.get('Standard:Currency').interest > 0);
});

await test('checagem de login tem limite próprio e respeita bloqueio do site', async () => {
  Date.now = () => clock;
  const c = Object.create(TradeClient.prototype);
  c.hostBlockedUntil = new Map();
  c.gates = { search: new RateGate([{ max: 5, period: 10 }]), auth: new RateGate([{ max: 3, period: 10 }]) };
  assert.equal(c.beginAuthCheck(), true, 'livre');
  assert.equal(c.gates.search.waitMs(), 0, 'não gasta vaga do price check');
  fill(c.gates.auth, 2);
  assert.equal(c.beginAuthCheck(), false, 'limite próprio');
  clock += 11_000;
  c.hostBlockedUntil.set('pathofexile2.com', clock + 5000);
  assert.equal(c.beginAuthCheck(), false, 'host bloqueado');
  clock += 6000;
  c.gates.search.blockedUntil = clock + 5000;
  assert.equal(c.beginAuthCheck(), false, 'busca bloqueada (429)');
  clock += 6000;
  assert.equal(c.beginAuthCheck(), true, 'liberado');
  c.endAuthCheck({ status: 429, headers: new Headers({ 'retry-after': '30' }) });
  assert.ok(c.gates.auth.blockedUntil >= clock + 30_000);
});

await test('aviso do limite: diz se foi o site que mandou esperar ou se as pesquisas acabaram', async () => {
  Date.now = () => clock;
  const { setLang, getLang } = require('../main/src/app/lang.cjs');
  const before = getLang();
  const said = async (lang, signed, setup) => {
    setLang(lang);
    const c = Object.create(TradeClient.prototype);
    c.hostBlockedUntil = new Map();
    c.hasLogin = async () => signed;
    c.gates = { search: new RateGate([{ max: 5, period: 10 }]) };
    c.gates.search.as(signed);
    setup(c.gates.search);
    const [err, before] = [await c.http('https://pathofexile2.com/api/trade/search/poe2/L', { gate: 'search' }).then(() => null, (e) => e), await c.precheck(['search']).then(() => null, (e) => e)];
    assert.equal(before?.message, err?.message, 'a barreira antes da busca diz o mesmo');
    return err?.message;
  };
  const headers = (rule, state) => new Headers({ 'x-rate-limit-rules': 'Ip', 'x-rate-limit-ip': rule, 'x-rate-limit-ip-state': state });
  const short = (g) => fill(g, 5);
  const byTheSite = (g) => g.sync(headers('60:300:1800', '61:300:1800'));
  const usedUp = (g) => {
    fill(g, 1);
    g.sync(headers('300:21600:3600', '300:21600:0'));
  };
  assert.equal(await said('pt-BR', true, short), 'Aguarde 10 s para pesquisar de novo.');
  assert.equal(await said('en', true, short), 'Wait 10 s before searching again.');
  assert.equal(await said('pt-BR', true, byTheSite), 'O site de trade pediu para esperar 30 min.');
  assert.equal(await said('en', true, byTheSite), 'The trade site asked to wait 30 min.');
  assert.match(await said('pt-BR', true, usedUp), /^O site de trade aceita 300 pesquisas a cada 6 h por internet, e elas acabaram\. Volta em cerca de \d+ min\.$|^O site de trade aceita 300 pesquisas a cada 6 h por internet, e elas acabaram\. Volta em cerca de \d+ s\.$/);
  assert.match(await said('pt-BR', false, usedUp), /Com a conta do trade conectada, o limite é maior\.$/);
  assert.match(await said('en', false, usedUp), /^The trade site allows 300 searches every 6 h per internet connection, and they ran out\. Back in about .+\. Signed in to the trade site, the limit is higher\.$/);
  setLang('pt-BR');
  const almost = new RateGate([]);
  almost.rules = [{ key: 'ip|300:21601', max: 300, period: 21601, hits: Array(298).fill(clock) }];
  const { limitText } = require('../main/src/trade/limit-text.cjs');
  assert.match(limitText(almost.holding(clock, 2).rule, 60, { gate: 'search', signed: true }), /^Aguarde/, 'com duas sobrando não diz que acabaram');
  const c = Object.create(TradeClient.prototype);
  c.hostBlockedUntil = new Map([['poe.ninja', clock + 20_000]]);
  await assert.rejects(c.http('https://poe.ninja/x'), { message: 'O poe.ninja pediu para esperar 20 s.' });
  setLang(before);
});

await test('busca ao vivo espera 429 do site, da busca e das páginas', async () => {
  Date.now = () => clock;
  const c = Object.create(TradeClient.prototype);
  c.hostBlockedUntil = new Map();
  c.gates = { search: new RateGate([{ max: 5, period: 10 }]), fetch: new RateGate([{ max: 12, period: 4 }]) };
  assert.ok(c.liveBlockedUntil() <= clock);
  c.gates.search.blockedUntil = clock + 9000;
  assert.equal(c.liveBlockedUntil(), clock + 9000, 'busca');
  c.gates.fetch.blockedUntil = clock + 12_000;
  c.hostBlockedUntil.set('pathofexile2.com', clock + 3000);
  assert.equal(c.liveBlockedUntil(), clock + 12_000);
});

Date.now = realNow;
console.log(`${checked - errors}/${checked} ok`);
if (errors) process.exit(1);
