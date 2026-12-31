// Usage: npm run test:game-notices
// Windows notices of the castles, the live search and the trade requests: when one comes, what it says and where a click takes the player.
import { createRequire } from 'node:module';
import { mock } from 'node:test';
import v8 from 'node:v8';
import vm from 'node:vm';
import { gzipSync } from 'node:zlib';
import { collector, requireMain } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('avisos do Windows');
const require = createRequire(import.meta.url);
const shared = require('../main/src/app/shared.cjs');
const { SITE } = require('../main/src/trade/trade-site.cjs');
const { RUN_MS, WARN_MS } = require('../main/src/trade/trade-live.cjs');
v8.setFlagsFromString('--expose-gc');
const gc = vm.runInNewContext('gc');
// Time only moves when the test says so.
mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.UTC(2026, 11, 24, 12) });
const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
};
const pass = async (ms) => {
  mock.timers.tick(ms);
  await settle();
};

// ---------- The desktop ----------
const desk = { front: 'browser', shown: [], handlers: {} };
// Windows keeps the notice on screen but not our object: the click only works while the app still holds it.
class Notification {
  static isSupported() {
    return true;
  }
  constructor(options) {
    this.options = options;
    this.listeners = {};
  }
  on(event, fn) {
    this.listeners[event] = fn;
  }
  show() {
    const { title, body, silent } = this.options;
    desk.shown.push({ title, body, silent, notice: new WeakRef(this) });
  }
}
const newNotices = () => desk.shown.splice(0);
const texts = (list) => list.map((n) => [n.title, n.body]);
// The player comes back minutes later, after the app cleaned its memory.
async function clickLater(n) {
  await settle();
  gc();
  n.notice.deref()?.listeners.click?.();
  await settle();
}
const page = { hash: '#/campanha' };
// What the app's pages received.
const screens = [];
shared.mainWin = {
  isDestroyed: () => false,
  webContents: { send: (...sent) => screens.push(sent), isLoading: () => false, executeJavaScript: async (code) => new Function('location', code)(page) },
};
const opens = async (n) => {
  desk.front = 'browser';
  page.hash = '#/campanha';
  await clickLater(n);
  return [desk.front, page.hash];
};

class MemoryStore {
  read() {
    return null;
  }
  write() {
    return true;
  }
}
const electron = {
  app: { getPath: () => 'nowhere' },
  ipcMain: { handle: (channel, fn) => (desk.handlers[channel] = fn), on() {} },
  net: { fetch: async () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify({ data: castles }) }) },
  Notification,
};
const stubs = {
  'app/win32.cjs': { foregroundInfo: () => ({ poeFocused: desk.front === 'game' }), focusGameWindow: () => (desk.front = 'game') },
  'host-files/store.cjs': { JsonStore: MemoryStore },
  'windowing/main-window.cjs': { showMain: () => (desk.front = 'app') },
};
const REAL = ['app/shared.cjs', 'app/lang.cjs', 'app/notify.cjs'];
const load = (file, real, more = {}) => requireMain(file, { electron, real: [...REAL, ...real], stubs: { ...stubs, ...more } });
const ask = (channel, ...args) => desk.handlers[channel]({}, ...args);

// ---------- Castles ----------
let castles = [];
{
  const plain = { block_x: 0, block_y: 0, adjacent_castle_indices: [], flags: [], captured: '2026-12-20T10:00:00Z', faction: 'Ezomyte', relative_strength: 0.5, commanders: 10 };
  const row = (index, account, extra = {}) => ({ ...plain, index, account, ...extra });
  const taken = { faction: 'Karui', account: 'Rival#1234', captured: '2026-12-24T10:00:00Z' };
  const mine = (extra) => row(5, 'Eu#1234', { adjacent_castle_indices: [6], ...extra });
  const [near, friend] = [row(6, 'Outro#1234'), row(7, 'Amigo#1234')];
  shared.config = { castles: { account: 'Eu#1234', league: 'Conquerors of Wraeclast', follow: ['Amigo#1234'] } };
  const war = load('castles/castles-ipc.cjs', ['castles/castles.cjs', 'app/read-capped.cjs', 'castles/castles-history.cjs', 'castles/castle-names.cjs', 'castles/castles-report.cjs']);
  war.registerCastlesIpc();
  const read = async (...rows) => {
    castles = rows;
    await pass(2 * 60 * 1000);
    await ask('castles:refresh');
    return newNotices();
  };
  same(texts(await read(mine(), near, friend)), [], 'castelos: a primeira leitura não avisa nada');
  const attacked = await read(mine({ flags: ['under_attack'] }), near, friend);
  same(texts(attacked), [['Seu castelo está sob ataque', 'Greatwolf Hold (Ezomyte).']], 'castelos: castelo atacado avisa');
  same(texts(await read(mine({ flags: ['under_attack'] }), near, friend)), [], 'castelos: o mesmo ataque não avisa de novo');
  const close = await read(mine(), { ...near, ...taken }, { ...friend, ...taken });
  same(
    texts(close),
    [['A guerra chegou perto', 'Khatal Bastion, vizinho do seu, agora é dos Karui.'], ['Amigo#1234 perdeu um castelo', 'Khatal Keep agora é dos Karui.']],
    'castelos: vizinho tomado e castelo de amigo perdido avisam',
  );
  const lost = await read(mine(taken), { ...near, ...taken }, { ...friend, ...taken });
  same(texts(lost), [['Você perdeu um castelo', 'Greatwolf Hold agora é dos Karui.']], 'castelos: castelo perdido avisa');
  for (const n of [...attacked, ...close, ...lost]) same(await opens(n), ['app', '#/castelos'], `castelos: clicar em "${n.title}" abre a aba Castelos`);
  await read(mine({ captured: '2026-12-24T10:30:00Z' }));
  same(texts(await read(mine({ flags: { Destroyed: true } }))), [['Seu castelo foi destruído', 'Greatwolf Hold saiu da guerra.']], 'castelos: castelo destruído avisa');
  Object.assign(shared.config.castles, { notifyLost: false });
  await read(mine({ captured: '2026-12-24T11:00:00Z' }));
  same(texts(await read(mine({ ...taken, captured: '2026-12-24T12:00:00Z' }))), [], 'castelos: aviso desligado não aparece');
  war.stopCastles();
}

// ---------- Live search ----------
{
  let socket;
  let connections = 0;
  globalThis.WebSocket = class {
    constructor() {
      socket = this;
      connections++;
    }
    close() {}
  };
  const card = { rows: 0, warnings: 0, shown: 0, stopped: [] };
  const hex = (n) => String(n).padStart(32, '0');
  const INVITE = 'convite-do-vendedor';
  const listing = { item: { name: 'Grim Reach', typeLine: 'Warmonger Bow' }, listing: { price: { amount: 5, currency: 'divine' }, hideout_token: INVITE } };
  const reserves = [];
  const fetchListings = async (ids, _query, limits) => (reserves.push(limits?.reserve), ids.map((id) => ({ id, ...listing })));
  shared.trade = { liveBlockedUntil: () => 0, data: async () => ({ static: [] }), fetchListings };
  shared.config = { live: { card: true } };
  shared.gameMissing = false;
  const live = load('trade/trade-live-ipc.cjs', ['trade/trade.cjs', 'trade/rate-gate.cjs', 'trade/trade-live.cjs', 'trade/trade-site.cjs', 'trade/hideout-token.cjs', 'trade/request-item.cjs', 'app/security.cjs'], {
    'trade/trade-auth.cjs': { canSign: async () => true, authSession: () => ({ cookies: { get: async () => [] }, getUserAgent: () => 'x' }) },
    'windowing/live-window.cjs': {
      updateLive: ({ rows, warnings }, opts) => (screens.push(['card', { rows }]), Object.assign(card, { rows: rows.length, warnings: warnings.length, stopped: warnings.filter((w) => w.reason).map((w) => [w.name, w.reason]), shown: card.shown + (opts?.show ? 1 : 0) })),
    },
  });
  live.registerTradeLiveIpc();
  desk.front = 'browser';
  const { searches } = (await ask('live:add-link', `${SITE}/trade/search/poe2/Standard/abcd1234`, 'Arco novo')).data;
  socket.onopen();
  const push = async (...ids) => {
    await socket.onmessage({ data: JSON.stringify({ new: ids.map(hex) }) });
    await settle();
    return newNotices();
  };
  const one = await push(1);
  same(texts(one), [['Anúncio novo · Arco novo', 'Grim Reach Warmonger Bow · 5 divine']], 'busca ao vivo: fora do jogo o anúncio novo vira aviso');
  same(texts(await push(2, 3)).map(([title]) => title), ['2 anúncios novos · Arco novo'], 'busca ao vivo: vários de uma vez dão um aviso só');
  same(await opens(one[0]), ['app', '#/ferramentas?tab=live'], 'busca ao vivo: clicar no aviso abre a aba Busca ao vivo');
  ok(reserves.length > 0 && reserves.every((r) => r >= 1), `busca ao vivo: deixa vaga do site para o Ctrl+D (${reserves})`);
  desk.front = 'game';
  same([texts(await push(4)), card.rows, card.shown], [[], 4, 1], 'busca ao vivo: dentro do jogo aparece o card, sem aviso do Windows');

  screens.push(['reply', (await ask('live:state')).data]);
  const lists = screens.splice(0).map(([channel, { found, rows }]) => [channel, found ?? rows]).filter(([, list]) => list.length);
  same([[...new Set(lists.map(([channel]) => channel))].sort(), lists.every(([, list]) => list.every((r) => r.canTravel))], [['card', 'live:state', 'reply'], true], 'busca ao vivo: a aba e o card recebem o anúncio com o botão do hideout');
  ok(!JSON.stringify(lists).includes(INVITE), 'busca ao vivo: o convite do vendedor nunca sai do processo principal');

  desk.front = 'browser';
  await pass(RUN_MS - WARN_MS);
  const pausing = newNotices();
  same(texts(pausing), [['Busca ao vivo pausa em 2 min', 'Arco novo: renove na aba Busca ao vivo.']], 'busca ao vivo: avisa 2 minutos antes de pausar');
  same(await opens(pausing[0]), ['app', '#/ferramentas?tab=live'], 'busca ao vivo: clicar no aviso de pausa abre a aba para renovar');
  await ask('live:renew', searches[0].id);
  desk.front = 'game';
  await pass(RUN_MS - WARN_MS);
  same([texts(newNotices()), card.warnings, card.shown], [[], 1, 2], 'busca ao vivo: dentro do jogo a pausa avisa no card');

  const siteSearches = [];
  shared.trade.search = async (_league, { query }) => (siteSearches.push(query.type), { id: 'efgh5678' });
  const { id } = searches[0];
  const query = { query: { type: 'Silk Robe' } };
  const actions = {
    'live:add-link': [`${SITE}/trade/search/poe2/Standard/zzzz9999`, 'Outra'],
    'live:add-query': ['Standard', query, 'Silk Robe', { amount: 40, currency: 'exalted' }],
    'live:renew': [id],
    'live:start': [id],
    'live:start-all': [],
  };
  const tryAll = async () => {
    const out = [];
    for (const [channel, args] of Object.entries(actions)) {
      await ask('live:stop', id);
      const before = connections;
      const r = await ask(channel, ...args);
      await settle();
      out.push([r.ok || r.error, connections - before]);
    }
    return out;
  };
  shared.gameMissing = true;
  same([await tryAll(), siteSearches], [Array(5).fill(['Abra o jogo para usar a busca ao vivo.', 0]), []], 'busca ao vivo: com o jogo fechado nada liga nem vai ao site, e o motivo aparece');
  shared.gameMissing = false;
  same([await tryAll(), siteSearches], [Array(5).fill([true, 1]), ['Silk Robe']], 'busca ao vivo: com o jogo aberto, cada botão liga a busca');

  // Up to 1 divine: what the site is asked for, and which of the new listings warn the player.
  let perDivine = 347;
  shared.trade.ninja = async () => {
    if (!perDivine) throw new Error('poe.ninja fora do ar');
    return { lines: { exalted: { value: 1 / perDivine }, divine: { value: 1 } } };
  };
  const asked = [];
  // The site's own id for a search is the search itself, packed.
  shared.trade.search = async (_league, body) => (asked.push(body.query.filters.trade_filters.filters.price), { id: gzipSync(JSON.stringify(body)).toString('base64url') });
  const watched = (type) => ({ query: { type, filters: { trade_filters: { filters: { price: { option: 'divine', max: 1 } } } } } });
  const watch = async (type) => (await ask('live:add-query', 'Standard', watched(type), type, { amount: 1, currency: 'divine' })).data;
  let id2 = 100;
  const pushed = async (...prices) => {
    shared.trade.fetchListings = async (ids) => ids.map((id, i) => ({ id, item: listing.item, listing: { price: prices[i] } }));
    return texts(await push(...prices.map(() => id2++))).map(([title, body]) => [title.split(' · ')[0], body.split(' · ')[1]]);
  };
  const cost = (amount, currency) => ({ amount, currency });
  desk.front = 'browser';
  for (const s of (await ask('live:state')).data.searches) await ask('live:remove', s.id);
  const { searches: [belt], oneCurrency } = await watch('Heavy Belt');
  await settle();
  const [{ option, max }] = asked.splice(0);
  same([option, max > 347 && max < 400, !!oneCurrency], [undefined, true, false], `acompanhar até 1 divine: o site procura em qualquer moeda, com folga para a cotação dele (${max})`);
  same([await pushed(cost(100, 'exalted')), await pushed(cost(1, 'divine')), await pushed(cost(347, 'exalted'))], [[['Anúncio novo', '100 exalted']], [['Anúncio novo', '1 divine']], [['Anúncio novo', '347 exalted']]], 'acompanhar até 1 divine: avisa também do anúncio em exalted que vale isso ou menos');
  same([await pushed(cost(360, 'exalted')), await pushed(cost(1.05, 'divine'))], [[], []], 'acompanhar até 1 divine: o que passa do preço por causa da folga não avisa');
  same(await pushed(cost(360, 'exalted'), cost(90, 'exalted')), [['Anúncio novo', '90 exalted']], 'acompanhar até 1 divine: no mesmo aviso só conta o que cabe no preço');

  await ask('live:stop', belt.id);
  await ask('live:start', belt.id);
  same(asked, [], 'acompanhar: ligar de novo com a mesma cotação não pede outra busca ao site');
  await ask('live:stop', belt.id);
  perDivine = 700;
  await ask('live:start', belt.id);
  await settle();
  const again = (await ask('live:state')).data.searches;
  same([asked.length, asked[0]?.max > 700, again.length, again[0].id, again[0].status], [1, true, 1, belt.id, 'connecting'], 'acompanhar: dias depois, com o divine valendo o dobro, a busca guardada volta com o preço de agora');
  // The same item followed again, from its card, with another rate: still one search.
  perDivine = 350;
  asked.length = 0;
  const twice = await ask('live:add-query', 'Standard', watched('Heavy Belt'), 'Heavy Belt', { amount: 1, currency: 'divine' });
  await ask('live:stop', belt.id);
  const back = await watch('Heavy Belt');
  await settle();
  same([twice.error, asked.map((p) => p.max < 400), back.searches.map((s) => [s.id, s.status]), back.oneCurrency], ['Essa busca já está na lista.', [true], [[belt.id, 'connecting']], false], 'acompanhar o mesmo item outra vez, com a cotação já diferente: avisa que já está na lista, ou liga a que estava parada');
  const other = await ask('live:add-query', 'Standard', watched('Heavy Belt'), 'Heavy Belt', { amount: 2, currency: 'divine' });
  same(other.data.searches.length, 2, 'acompanhar o mesmo item com outro preço máximo: é outra busca');
  await ask('live:remove', other.data.searches.find((s) => s.id !== belt.id).id);
  asked.length = 0;

  // A pasted link is the player's own search: the app only shows its price.
  const own = { min: 3, max: 5, option: 'divine' };
  const body = watched('Sapphire Ring');
  body.query.filters.trade_filters.filters.price = own;
  const link = `${SITE}/trade/search/poe2/Standard/${gzipSync(JSON.stringify(body)).toString('base64url')}`;
  const pasted = (await ask('live:add-link', link, '')).data.searches.find((s) => s.name === 'Sapphire Ring');
  await settle();
  perDivine = 700;
  await ask('live:stop', pasted.id);
  await ask('live:start', pasted.id);
  await settle();
  const same2 = await ask('live:add-link', link, '');
  same([asked.map((p) => ({ ...p })), pasted.maxPrice.amount, same2.error], [[own, own], 5, 'Essa busca já está na lista.'], 'busca ao vivo: o link colado vai ao site como o jogador fez, com o mínimo e a moeda dele, e não entra duas vezes');
  await ask('live:remove', pasted.id);
  asked.length = 0;

  perDivine = 0;
  const alone = await watch('Silk Robe');
  same([asked, alone.oneCurrency], [[{ option: 'divine', max: 1 }], true], 'acompanhar sem a cotação das moedas: procura só na moeda escolhida, e a tela diz isso');

  // The site refuses the login of two searches at once.
  const refuse = async () => {
    const both = [];
    for (const { id: each } of (await ask('live:state')).data.searches) {
      await ask('live:stop', each);
      await ask('live:start', each);
      both.push(socket);
    }
    for (const s of both) s.onopen();
    newNotices();
    for (const s of both) s.onmessage({ data: '{"auth":false}' });
    await pass(5000);
    return newNotices();
  };
  const silentlyBefore = card.shown;
  desk.front = 'browser';
  const refused = await refuse();
  same(texts(refused), [['2 buscas ao vivo pararam', 'Entre de novo na sua conta do trade e ligue a busca.']], 'busca ao vivo: buscas que o site parou dão um aviso só, com o motivo');
  same(await opens(refused[0]), ['app', '#/ferramentas?tab=live'], 'busca ao vivo: clicar no aviso de que parou abre a aba');
  desk.front = 'game';
  same([texts(await refuse()), card.stopped, card.shown - silentlyBefore], [[], [['Heavy Belt', 'login'], ['Silk Robe', 'login']], 1], 'busca ao vivo: dentro do jogo o card diz que elas pararam');
  await pass(3 * 60 * 1000);
  same(card.stopped, [], 'busca ao vivo: a linha da busca parada sai do card sozinha');
  await refuse();
  for (const { id: each } of (await ask('live:state')).data.searches) {
    await ask('live:renew', each);
    await ask('live:stop', each);
  }
  same(card.stopped, [], 'busca ao vivo: desligada pelo jogador, a busca não aparece como parada');
  desk.front = 'browser';
  for (const { id: each } of (await ask('live:state')).data.searches) await ask('live:start', each);
  // Each notice again, with the sound of the live search on and off.
  const muted = async (sound) => {
    shared.config = { live: { sound } };
    for (const s of (await ask('live:state')).data.searches) await ask('live:remove', s.id);
    await ask('live:add-link', `${SITE}/trade/search/poe2/Standard/abcd1234`, 'Arco novo');
    socket.onopen();
    newNotices();
    socket.onmessage({ data: JSON.stringify({ new: [hex(id2++)] }) });
    await settle();
    await pass(RUN_MS - WARN_MS);
    socket.onmessage({ data: '{"auth":false}' });
    await pass(5000);
    return newNotices().map((n) => [n.title.split(' · ')[0], !!n.silent]);
  };
  const titles = ['Anúncio novo', 'Busca ao vivo pausa em 2 min', 'Busca ao vivo parou'];
  same([await muted(true), await muted(false)], [titles.map((x) => [x, false]), titles.map((x) => [x, true])], 'busca ao vivo: com o som desligado, os avisos do Windows também ficam mudos');
  await ask('live:start-all');
  socket.onopen();
  // An invite that by the PC clock ended a minute ago, or ends in a few seconds.
  desk.front = 'game';
  for (const left of [-60, 5]) {
    await ask('live:clear-found');
    const token = `x.${Buffer.from(JSON.stringify({ exp: Date.now() / 1000 + left })).toString('base64url')}.y`;
    shared.trade.fetchListings = async (ids) => ids.map((id) => ({ id, item: listing.item, listing: { hideout_token: token } }));
    await push(id2++);
    await pass(60 * 1000);
    same(card.rows, 1, `busca ao vivo: com o relógio do pc adiantado, o anúncio novo ainda aparece no card (${left} s)`);
    await pass(5 * 60 * 1000);
    same(card.rows, 0, `busca ao vivo: e sai dele depois de 5 minutos (${left} s)`);
  }
  desk.front = 'browser';
  live.pauseLiveForLogout();
  await pass(5000);
  same(texts(newNotices()), [], 'busca ao vivo: sair da conta do trade não avisa que as buscas pararam');

  // The site stops the searches: one notice, and the same item found by two searches is shown once.
  desk.front = 'browser';
  for (const s of (await ask('live:state')).data.searches) await ask('live:remove', s.id);
  shared.trade.fetchListings = async (ids) => ids.map((id) => ({ id, ...listing }));
  await ask('live:add-link', `${SITE}/trade/search/poe2/Standard/abcd1234`, 'Arco novo');
  socket.onopen();
  await push(4);
  await ask('live:add-link', `${SITE}/trade/search/poe2/Standard/efgh5678`, 'Arco velho');
  socket.onopen();
  same(texts(await push(4)), [], 'busca ao vivo: o anúncio que outra busca já mostrou não avisa de novo');
  const siteAnswers = (status) => (shared.trade.fetchListings = async () => Promise.reject(Object.assign(new Error('x'), { status })));
  siteAnswers(429);
  await push(9);
  await pass(2000);
  same(texts(newNotices()), [], 'busca ao vivo: um limite do site só faz esperar');
  for (const n of [10, 11]) {
    await pass(6000);
    await push(n);
  }
  await pass(2000);
  const stopped = newNotices();
  same(texts(stopped), [['Busca ao vivo parou · Arco velho', 'O limite do site de trade acabou. Espere um pouco e ligue de novo.']], 'busca ao vivo: avisa quando o limite do site para a busca');
  same(await opens(stopped[0]), ['app', '#/ferramentas?tab=live'], 'busca ao vivo: clicar no aviso abre a aba para ligar de novo');
  live.stopTradeLive();
}

// ---------- Trade requests ----------
{
  const real = ['trade/whisper-parse.cjs', 'trade/request-list.cjs', 'trade/request-item.cjs'];
  const logged = [];
  const requests = load('trade/trade-requests-ipc.cjs', real, { 'app/constants.cjs': { RENDERER_DIR: '' }, 'app/debug-log.cjs': { dlog: (...line) => logged.push(line) } });
  shared.config = { tradeRequests: {} };
  const whisper = (player) => {
    const text = 'Hi, I would like to buy your Tabula Rasa listed for 3 divine in Standard (stash tab "Q1"; position: left 1, top 2)';
    requests.onWhisper({ player, text });
    return newNotices();
  };
  desk.front = 'browser';
  const first = whisper('Lumen');
  same(texts(first), [['Pedido de compra', 'Lumen quer Tabula Rasa por 3 divine']], 'pedido: fora do jogo o pedido vira aviso');
  same(first[0].silent, false, 'pedido: o aviso toca som');
  await clickLater(first[0]);
  same(desk.front, 'game', 'pedido: clicar no aviso traz o jogo para a frente');
  same(texts(whisper('Brasa')), [], 'pedido: com o jogo na frente não há aviso do Windows');
  desk.front = 'browser';
  requests.onWhisper({ player: 'Amigo', text: 'oi, tudo bem?' });
  same(texts(newNotices()), [], 'pedido: conversa comum não avisa');
  logged.length = 0;
  requests.onWhisper({ player: 'Amigo', text: 'Olá, tudo bem? Quero comprar seu arco' });
  same(logged, [], 'pedido: conversa comum não vai para o registro');
  requests.onWhisper({ player: 'Beto', text: 'Olá, eu gostaria de comprar seus 40 Exalted Orb pelos meus 10 Orbe do Caos na Conquerors of Wraeclast, me chama no 9999-1234' });
  same([texts(newNotices()), logged.map(([, about]) => about)], [[], [{ forma: 'Olá, eu gostaria de comprar seus _ pelos meus _ na _, _ no _' }]], 'pedido: frase de compra que o app não conhece deixa só a forma dela no registro, sem nome, item nem conversa');
  shared.config = { tradeRequests: { sound: false } };
  same(whisper('Cinza')[0]?.silent, true, 'pedido: som desligado deixa o aviso mudo');
  shared.config = { tradeRequests: { notify: false } };
  same(texts(whisper('Dora')), [], 'pedido: aviso desligado não aparece');
}

done();
