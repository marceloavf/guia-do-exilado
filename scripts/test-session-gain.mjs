// Usage: npm run test:session-gain
// Gain of a play session: comparison of two stash readings, the reading rules of the main process and the real services together.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { collector, installTsHarness, provide } from './fixtures/test-harness.mjs';

const require = createRequire(import.meta.url);
const { ok, same, done } = collector('ganho da sessão');
const S = require('../main/src/patrimony/session-stash.cjs');
const { readStash } = require('../main/src/patrimony/patrimony.cjs');

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 27, 20, 0);
const ACC = 'Exilado#1234';
const item = (name, qty, price, tab = 'A') => ({ name, icon: '', qty, price, tab });
const snap = (at, items, more = {}) => ({ at, trigger: 'timer', league: 'L', account: ACC, exPerDiv: 300, tracked: false, empty: [], approx: false, items, ...more });

// --- main process: when a reading may go out ---
same(S.waitFor('timer', { now: T0 }), 0, 'primeira leitura sai na hora');
same(S.waitFor('timer', { lastAt: T0 - 29 * MIN, now: T0 }), MIN, 'a cada 30 min');
same(S.waitFor('timer', { lastAt: T0 - 60 * MIN, triedAt: T0 - 10 * MIN, now: T0 }), 20 * MIN, 'depois de uma falha espera o intervalo inteiro');
same(S.waitFor('click', { lastAt: T0 - 2 * MIN, now: T0 }), 3 * MIN, 'Atualizar: uma vez a cada 5 min');
same(S.waitFor('click', { triedAt: T0 - 30_000, now: T0 }), 30_000, 'clique que falhou: 1 min');
same(S.waitFor('close', { lastAt: T0 - MIN, now: T0 }), MIN, 'acabou de ler: não lê de novo ao fechar');
same(S.waitFor('close', { lastAt: T0 - 5 * MIN, triedAt: T0 - MIN, now: T0 }), 0, 'ao fechar lê mesmo depois de uma falha');
same(S.waitFor('timer', { lastAt: T0 + 9 * 60 * MIN, triedAt: T0 - MIN, now: T0 }), 29 * MIN, 'nem deixa pedir sem parar');
same(S.waitFor('close', { triedAt: T0 - 20_000, now: T0 }), 40_000, 'falhou agora: nem ao fechar insiste');
same(S.waitFor('timer', { lastAt: T0 + 9 * 60 * MIN, now: T0 }), 0, 'relógio atrasado não trava');

// --- light reading: two kinds only, inside the budget ---
{
  const asked = [];
  let pages = 0;
  const trade = {
    exchange: async () => ({ total: 0, result: [] }),
    search: async (_l, q) => {
      asked.push(q.query.filters.type_filters.filters.category.option);
      const base = asked.length * 1000;
      return { id: 'q', total: 500, result: Array.from({ length: 100 }, (_, i) => (base + i).toString(16)) };
    },
    fetchListings: async (ids) => (pages++, ids.map(() => ({ listing: { stash: { name: 'A' } }, item: { typeLine: 'Chaos Orb', baseType: 'Chaos Orb', stackSize: 2 } }))),
  };
  const r = await readStash({ trade, league: 'L', account: ACC, budget: S.SESSION_REQUESTS, searches: S.SESSION_SEARCHES });
  same([...new Set(asked)], ['currency', 'map.fragment'], 'só moedas e itens de troca');
  same([asked.length, pages, r.capped], [4, 40, false], 'no máximo 44 pedidos');
  same(r.unread, 600, 'o que ficou de fora é contado');
  const s = S.snapshotOf({ at: 1, trigger: 'open', league: 'L', account: ACC, exPerDiv: 1, rows: [{ ...item('Chaos Orb', 5, 0.1), base: 'x', unique: false }, { ...item('Headhunter', 1, 40), unique: true }], unread: r.unread, capped: false });
  same([s.items.length, s.approx], [1, true], 'único fica de fora; baú grande demais vira valor aproximado');
}

// --- saved file ---
{
  const last = snap(T0, [item('Chaos Orb', 5, 0.1)]);
  same(S.cleanStored({ v: 1, last, sales: [] }), { v: 1, last }, 'arquivo volta igual');
  same(S.cleanStored({ v: 1, last: { ...last, items: [null, { name: 'x' }, { ...item('a', 1, -5), icon: 'http://x' }] } }).last.items, [item('a', 1, null)], 'item estragado sai');
  for (const bad of [null, [], { v: 2, last }, { v: 1, last: { ...last, account: 'x' } }]) same(S.cleanStored(bad).last, null, 'arquivo de outro formato');
}

// --- renderer ---
let onStash;
let stash = { account: ACC, reading: false, last: null, problem: '', noTabs: false, readyAt: 0 };
class ConfigService {}
class IconsService {}
class SessionTrackerService {}
class I18n {}
const sig = (v) => Object.assign(() => v, { set: (n) => (v = n), update: (f) => (v = f(v)) });
installTsHarness({
  virtual: {
    '../background/bridge': { bridge: { sessionStash: { onUpdate: (f) => (onStash = f), state: async () => stash, refresh: async () => ({ state: stash }) } } },
    '../background/config.service': { ConfigService },
    '../background/icons.service': { IconsService },
    '../i18n/i18n': { I18n },
    './session-tracker.service': { SessionTrackerService },
  },
});
const G = await import('../renderer/src/web/map-check/session-gain.ts');
const core = await import('../renderer/src/web/map-check/session-core.ts');

{
  const a = snap(T0, [item('Exalted Orb', 100, 0.01), item('Divine Orb', 5, 1), item('Vaal Orb', 9, 0.1), item('Chaos Orb', 50, 0.02, 'B')]);
  const b = snap(T0 + MIN, [item('Exalted Orb', 60, 0.02), item('Exalted Orb', 90, 0.02), item('Divine Orb', 5, 1), item('Omen', 1, 3), item('Nada', 4, null), item('Divine Orb', 99, 1, 'C')]);
  same(G.diffStash(a, b).map((i) => [i.name, i.qty, i.price]), [['Omen', 1, 3], ['Exalted Orb', 50, 0.02], ['Vaal Orb', -9, 0.1]], 'soma as pilhas, usa o último preço e só as abas das duas leituras');
  same(G.diffStash(a, { ...b, league: 'M' }), null, 'outra liga não se compara');
  same(G.diffStash(a, { ...b, account: 'Outro#1234' }), null, 'outra conta também não');
  same(G.diffStash(a, { ...b, tracked: true }), null, 'baú recém-configurado: o que já estava nele não é ganho');
  same(G.diffStash(a, snap(1, [item('x', 1, 1, 'Z')])), null, 'nenhuma aba em comum');
  // Moved between tabs: an emptied tab looks like a private one.
  const two = (x, y, tab = 'A') => snap(1, [...(x ? [item('Divine Orb', x, 1, tab)] : []), item('Divine Orb', y, 1, 'B'), item('Vaal Orb', 1, 0.1, 'B')]);
  same(G.diffStash(two(50, 5), two(0, 55)), [], 'esvaziar uma aba em outra não é ganho');
  same(G.diffStash(two(50, 5), two(0, 60)).map((i) => i.qty), [5], 'só o que entrou a mais');
  same(G.diffStash(two(0, 55), two(50, 5)), [], 'encher uma aba vazia não é perda');
  same(G.diffStash(two(50, 5), two(50, 5, 'Outro nome')), [], 'aba com nome novo');
  same(G.diffStash(two(50, 5), two(50, 25, 'Outro nome')).map((i) => i.qty), [20], 'aba com nome novo não esconde o ganho das outras');
  // The same stash with new prices is not a gain.
  same(G.diffStash(a, { ...a, items: a.items.map((i) => ({ ...i, price: i.price * 3 })) }), [], 'preço que subiu não é ganho');
}

{
  const target = (o = {}) => ({ id: 's', start: T0, end: T0, open: true, secs: 0, maps: 0, counted: false, ...o });
  const base = snap(T0 - 5 * MIN, [item('Divine Orb', 5, 1)]);
  const plus = (at, n, more) => snap(at, [item('Divine Orb', 5 + n, 1)], more);
  const start = G.takeReading(target({ secs: 9 }), base, null);
  same([start.base.secs, start.gain], [0, null], 'leitura de antes de começar vale como começo');
  same(G.takeReading(target(), snap(T0 - 40 * MIN, base.items), null), null, 'leitura de horas antes não vale');
  const g = G.takeReading(target({ secs: 3600, maps: 10 }), plus(T0 + 60 * MIN, 6), start.base).gain;
  same([g.total, G.gainRates(g)], [6, { perHour: 6 }], 'por hora jogada');
  same(G.gainRates({ total: 5, secs: 60 }), { perHour: null }, 'pouco tempo: sem média');
  const late = G.takeReading(target({ secs: 1800, maps: 4 }), plus(T0 + 30 * MIN, 0), null);
  same([late.base.secs, late.base.maps, late.gain], [1800, 4, null], 'primeira leitura no meio da sessão');
  const g2 = G.takeReading(target({ secs: 5400, maps: 9 }), plus(T0 + 90 * MIN, 5), late.base).gain;
  same([g2.secs, g2.maps], [3600, 5], 'conta só o que veio depois dela');
  same(G.takeReading(target({ secs: 60 }), plus(T0 + MIN, 3, { trigger: 'open' }), start.base).gain, null, 'a leitura de abrir o jogo vira o começo');
  same(G.takeReading(target(), plus(T0 + MIN, 3, { league: 'M' }), start.base).base.snap.league, 'M', 'trocou de liga: começa de novo');
  same(G.takeReading(target({ gain: g }), plus(T0 + MIN, 3, { league: 'M' }), start.base), null, 'com ganho já contado, ele fica');
  // Same, when none of the tabs set up had anything in it.
  {
    const from = snap(T0, [item('Vaal Orb', 3, 0.1)], { empty: ['Currency', 'Ritual'] });
    const to = snap(T0 + MIN, [item('Vaal Orb', 3, 0.1), item('Divine Orb', 4, 1, 'Currency')], { tracked: true });
    same(G.diffStash(from, to)?.map((i) => [i.name, i.qty]), [['Divine Orb', 4]], 'baú configurado que começou todo vazio conta');
  }
  // Regression: a tab set up for the app that started empty stayed out of the gain for the whole session.
  {
    const own = (at, items, more) => snap(at, items, { tracked: true, ...more });
    const omens = (n) => [item('Divine Orb', 10, 1, 'Currency'), item('Omen of Light', n, 3, 'Ritual')];
    const from = own(T0, [item('Divine Orb', 10, 1, 'Currency')], { empty: ['Ritual', 'Breach'] });
    same(G.diffStash(from, own(T0 + MIN, omens(9))).map((i) => [i.name, i.qty]), [['Omen of Light', 9]], 'baú configurado que estava vazio entra no ganho');
    same(G.diffStash({ ...from, empty: ['Breach'] }, own(T0 + MIN, omens(9))), [], 'baú que o app não conhecia fica de fora');
  }
  // Every tab set up for the app empty for one reading: the gain goes on from the start of the session.
  {
    const own = (at, n) => snap(at, [item('Divine Orb', n, 1, 'Currency'), item('Chaos Orb', 1, 0.01)], { tracked: true });
    const none = (at) => snap(at, [item('Chaos Orb', 1, 0.01)]);
    let at = T0;
    const step = (s, last) => ((at += 30 * MIN), G.takeReading(target({ gain: last?.gain, secs: 1800 }), s(at), last?.base ?? null));
    const first = G.takeReading(target(), own(T0, 10), null);
    const second = step((t) => own(t, 12), first);
    same(step(none, second), null, 'baús configurados vazios numa leitura: fica o ganho que tinha');
    same(step((t) => own(t, 40), second).gain.total, 30, 'e a leitura seguinte conta desde o começo');
  }
  // Regression: tabs set up in the middle of a session with a gain froze it until the end.
  {
    const own = (at, n, more) => plus(at, n, { tracked: true, ...more });
    const before = G.takeReading(target({ secs: 1800, maps: 3 }), plus(T0 + 30 * MIN, 1), start.base);
    const setUp = G.takeReading(target({ secs: 3600, maps: 6, gain: before.gain }), own(T0 + 60 * MIN, 95), before.base);
    same([setUp.gain.total, setUp.gain.approx, setUp.gain.at], [1, true, T0 + 60 * MIN], 'baús configurados no meio: o que já estava neles não é ganho, e o de antes fica');
    const later = G.takeReading(target({ secs: 5400, maps: 9, gain: setUp.gain }), own(T0 + 90 * MIN, 115), setUp.base);
    same([later.gain.total, later.gain.items.map((i) => i.qty), later.gain.secs, later.gain.maps, later.gain.approx], [21, [21], 5400, 9, true], 'e o que entra depois soma no de antes');
    const more = G.takeReading(target({ secs: 7200, maps: 12, gain: later.gain }), own(T0 + 120 * MIN, 105), later.base);
    same(more.gain.total, 11, 'sem contar duas vezes');
    same(G.takeReading(target({ open: false, end: T0 + 61 * MIN, gain: before.gain }), own(T0 + 62 * MIN, 95, { trigger: 'close' }), before.base), null, 'com a sessão encerrada, fica o ganho que já tinha');
  }
  const ended = target({ open: false, end: T0 + 60 * MIN, secs: 3600, maps: 5 });
  same(G.takeReading(ended, plus(T0 + 61 * MIN, 7, { trigger: 'close' }), start.base).gain.total, 7, 'leitura ao fechar o jogo entra na sessão que acabou');
  for (const [why, s] of [['timer', plus(T0 + 95 * MIN, 7)], ['open', plus(T0 + 61 * MIN, 7, { trigger: 'open' })], ['tarde', plus(T0 + 95 * MIN, 7, { trigger: 'click' })]]) same(G.takeReading(ended, s, start.base), null, `sessão que acabou não muda: ${why}`);
  same(G.takeReading(ended, plus(T0 + 61 * MIN, 7), start.base).gain.total, 7, 'parou de jogar com o jogo aberto: a leitura seguinte fecha a conta');
  same(G.takeReading({ ...ended, id: 'z' }, plus(T0 + 61 * MIN, 7, { trigger: 'close' }), start.base), null, 'começo de outra sessão não serve');
}

{
  const s = { id: 'a', start: 1, end: 2, time: {}, maps: [], gain: { at: 1, total: NaN, items: [] }, sales: [null] };
  const n = core.normalizeSession(s);
  same(['gain' in n, 'sales' in n], [false, false], 'ganho estragado sai sem derrubar a sessão');
  same(G.cleanGain({ at: 1, total: 2, items: [{ name: 'a', qty: 1, price: 2, icon: 'javascript:x' }, { name: 'b', qty: 0, price: 1 }] }).items, [{ name: 'a', icon: '', qty: 1, price: 2 }], 'imagem só do site do jogo');
}

// The service with a fake tracker: open, readings, close.
{
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) };
  const realInterval = globalThis.setInterval;
  const realNow = Date.now;
  let now = T0;
  Date.now = () => now;
  globalThis.setInterval = () => 0;
  let opened;
  const session = (id, start) => ({ id, start, end: start, time: { map: 1800, hideout: 0, town: 0, loading: 0, other: 0 }, maps: [] });
  const cur = sig(null);
  const list = sig([]);
  provide(ConfigService, { config: () => ({ sessions: {} }), patch: async () => true });
  provide(I18n, { t: (k, p) => (p?.n ? `${k}:${p.n}` : k), locale: () => 'pt-BR' });
  provide(IconsService, { load: async () => {}, get: (n) => (n === 'Divine Orb' ? 'local.png' : '') });
  provide(SessionTrackerService, {
    current: cur,
    sessions: list,
    opened$: { subscribe: (f) => (opened = f) },
    isOpen: (s) => cur()?.id === s.id,
    mapsOf: () => [1, 2],
    patchSessions: (ps) => {
      for (const p of ps) {
        if (cur()?.id === p.id) cur.set({ ...cur(), ...p });
        list.update((l) => l.map((s) => (s.id === p.id ? { ...s, ...p } : s)));
      }
    },
  });
  globalThis.__harnessModules['@angular/core'].effect = (fn) => fn();
  const { SessionGainService } = await import('../renderer/src/web/map-check/session-gain.service.ts');
  stash = { ...stash, last: snap(T0 - MIN, [{ ...item('Divine Orb', 5, 1), icon: 'https://web.poecdn.com/x.png' }], { trigger: 'open' }) };
  const svc = new SessionGainService();
  await new Promise((r) => setImmediate(r));
  same(svc.base(), null, 'sem sessão nada muda');
  cur.set(session('s1', T0));
  opened();
  same(svc.base().session, 's1', 'a sessão começa com a última leitura');
  const send = (at, n, trigger) => {
    now = at;
    stash = { ...stash, last: snap(at, [{ ...item('Divine Orb', 5 + n, 1), icon: 'https://web.poecdn.com/x.png' }], { trigger }) };
    onStash(stash);
  };
  send(T0 + 30 * MIN, 4, 'timer');
  same([cur().gain.total, cur().gain.items[0].icon], [4, ''], 'ganho durante a sessão; imagem que o app já tem não é guardada');
  ok(svc.canRead(cur()), 'sessão aberta pode ser lida');
  const noteWith = (more) => (onStash({ ...stash, ...more }), svc.noteOf(cur()));
  same([noteWith({}), noteWith({ reading: true }), noteWith({ problem: 'error', readyAt: now + 3 * MIN }), noteWith({})], ['sess.gain.at', 'sess.gain.reading', 'sess.gain.partial sess.gain.wait:3', 'sess.gain.at'], 'o aviso diz se está lendo e se falhou');
  // Same state again (a push with nothing new): the numbers stay.
  const before = cur().gain;
  onStash({ ...stash, reading: true });
  ok(cur().gain === before, 'aviso sem leitura nova não refaz a conta');
  // App closed and opened: the start of the session is still there.
  const again = new SessionGainService();
  await new Promise((r) => setImmediate(r));
  same(again.base().session, 's1', 'o começo volta depois de reabrir o app');
  list.set([{ ...cur(), end: T0 + 40 * MIN }]);
  cur.set(null);
  send(T0 + 41 * MIN, 9, 'close');
  same([list()[0].gain.total, list()[0].gain.atClose], [9, true], 'leitura ao fechar completa a sessão');
  ok(again.canRead(list()[0]), 'logo depois ainda dá para atualizar');
  now = T0 + 90 * MIN;
  const last = new SessionGainService();
  same([last.canRead(list()[0]), last.noteOf(list()[0]), last.noteOf({ ...list()[0], gain: undefined })], [false, '', 'sess.gain.unread'], 'mais tarde não');
  // The game crashed and was opened again before the last reading arrived.
  now = T0 + 100 * MIN;
  cur.set(session('s2', now));
  opened();
  send(now + 30 * MIN, 10, 'timer');
  list.set([{ ...cur(), end: now }, ...list()]);
  onStash({ ...stash, reading: true });
  cur.set(session('s3', now + MIN));
  opened();
  same(last.base().session, 's2', 'sessão nova espera a leitura que está a caminho');
  send(now + 2 * MIN, 13, 'close');
  same([list()[0].gain.total, last.base().session, 'gain' in cur() && cur().gain], [3, 's3', undefined], 'a leitura de fechar fica na sessão que acabou e começa a nova');
  onStash({ ...stash, reading: true });
  cur.set(session('s4', now + 5 * MIN));
  opened();
  onStash({ ...stash, reading: false, problem: 'error' });
  same(last.base().session, 's4', 'e usa a última se ela falhar');
  Date.now = realNow;
  globalThis.setInterval = realInterval;
}

done();
