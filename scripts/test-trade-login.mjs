// Usage: npm run test:trade-login
// Signing in to the trade site and out of it: what the price check shows right after, with the real trade client against a fake site.
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { collector, requireMain } from './fixtures/test-harness.mjs';

const { same, done } = collector('conta do trade');
const require = createRequire(import.meta.url);
const shared = require('../main/src/app/shared.cjs');
const { SITE } = require('../main/src/trade/trade-site.cjs');

// The site only sends the hideout invite to who is signed in.
const site = { signedIn: false, searches: 0 };
const answer = (signed) => async (url) => {
  const isSearch = url.includes('/search/');
  if (isSearch) site.searches++;
  const listing = { price: { amount: 1, currency: 'divine' }, ...(signed ? { hideout_token: 'convite-do-vendedor-1' } : {}) };
  const reply = isSearch ? { id: 'q1', total: 1, result: ['aa'] } : { result: [{ id: 'aa', item: { name: 'Astramentis' }, listing }] };
  return new Response(JSON.stringify(reply));
};
const browser = (signed) => ({ fetch: answer(signed), getUserAgent: () => 'x', cookies: { get: async () => [] } });

const handlers = {};
const electron = {
  app: { getPath: () => path.join(os.tmpdir(), 'gde-trade-login') },
  net: {},
  ipcMain: { handle: (channel, fn) => (handlers[channel] = fn), on() {} },
};
const trade = ['trade-ipc', 'trade', 'trade-site', 'trade-live', 'request-item'].map((name) => `trade/${name}.cjs`);
const real = ['app/shared.cjs', 'app/lang.cjs', 'app/security.cjs', ...trade];
const stubs = {
  'trade/trade-auth.cjs': {
    canSign: async () => site.signedIn,
    authSession: () => browser(true),
    login: async () => ({ loggedIn: (site.signedIn = true) }),
    logout: async () => ({ loggedIn: (site.signedIn = false) }),
  },
  'trade/trade-check-window.cjs': { siteSession: () => browser(false), siteUserAgent: () => 'x' },
};
const live = requireMain('trade/trade-live-ipc.cjs', { electron, real, stubs });
const { registerTradeIpc } = require('../main/src/trade/trade-ipc.cjs');
const { TradeClient } = require('../main/src/trade/trade.cjs');
registerTradeIpc();
live.registerTradeLiveIpc();
shared.trade = new TradeClient();

const ask = async (channel, ...args) => {
  const r = await handlers[channel]({}, ...args);
  if (!r.ok) throw new Error(`${channel}: ${r.error}`);
  return r.data;
};
// The same price check again: is there a button to travel to the seller?
const canTravel = async () => {
  const found = await ask('price:search', 'Standard', { query: { name: 'Astramentis' } });
  const [row] = await ask('price:fetch', found.result, found.id);
  return !!row.listing.hideout_token;
};

same(await canTravel(), false, 'sem conta: o anúncio não tem viagem ao esconderijo');
same([await canTravel(), site.searches], [false, 1], 'sem conta: a mesma pesquisa de novo não pergunta ao site outra vez');
await ask('trade:auth-login');
same(await canTravel(), true, 'depois de entrar: a mesma pesquisa já mostra a viagem ao esconderijo');
same([await canTravel(), site.searches], [true, 2], 'com a conta: a mesma pesquisa de novo não pergunta ao site outra vez');

globalThis.WebSocket = class {
  close() {}
};
await ask('live:add-link', `${SITE}/trade/search/poe2/Standard/abcd1234`, 'Arco');
await ask('trade:auth-logout');
same(await canTravel(), false, 'depois de sair: some a viagem ao esconderijo que a conta permitia');
same((await ask('live:state')).searches.map((s) => [s.status, s.reason]), [['paused', 'login']], 'depois de sair: a busca ao vivo pausa');

live.stopTradeLive();
done();
