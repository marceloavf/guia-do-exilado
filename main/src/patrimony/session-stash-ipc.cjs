'use strict';
// Session gain: reads the public tabs when the game opens, every 30 min with it open and when it closes.
// Only the account name goes to the official trade site; the switch on the Maps and sessions screen turns it off.
const fs = require('node:fs');
const { app, ipcMain } = require('electron');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { JsonStore } = require('../host-files/store.cjs');
const storeProblem = require('../host-files/store-problem.cjs');
const overlays = require('../windowing/overlays.cjs');
const { readStash, buildPriceIndex, aggregate } = require('./patrimony.cjs');
const { SESSION_SEARCHES, SESSION_OTHERS, SESSION_REQUESTS, MAX_FILE_BYTES, VERSION, waitFor, toSkip, snapshotOf, emptyTabs, cleanStored } = require('./session-stash.cjs');
const { CURRENCY_PAGES, account, currentLeague, loadPrices, siteItems, stopReason, takeTurn, endTurn, turnTaken } = require('./stash-source.cjs');

const TICK_MS = 10_000;
// "Game not found" needs 8 s to be sure: before that the app does not know if the game is open.
const SETTLE_MS = 12_000;

let store = null;
let stored = cleanStored(null);
let reading = null;
// A reading that waits for the Stash Tracker's to end.
let waiting = '';
let triedAt = 0;
// The site asked to wait until then.
let heldUntil = 0;
let gameOpen = false;
let problem = null;
let noTabs = false;
// The last reading that made every search: { account, league, at, tracked, empty, totals }.
let full = null;

const auto = () => shared.config?.sessions?.stash !== false && !process.env.GDE_SNAPSHOT_DIR;

const waitOf = (trigger, acc) => Math.max(0, heldUntil - Date.now(), waitFor(trigger, { lastAt: stored.last?.account === acc ? stored.last.at : 0, triedAt, noTabs: noTabs === acc }));

function fail(acc, err) {
  const { code, retry } = stopReason(err);
  problem = { account: acc, code };
  if (retry) heldUntil = Date.now() + retry * 1000;
}

function state() {
  const acc = account();
  const mine = !!acc && stored.last?.account === acc;
  const wait = waitOf('click', acc);
  return {
    account: acc,
    // A click that waits for the Stash Tracker shows as reading too.
    reading: !!reading || waiting === 'click',
    last: mine ? stored.last : null,
    problem: acc && problem?.account === acc ? problem.code : '',
    noTabs: !!acc && noTabs === acc,
    readyAt: wait ? Date.now() + wait : 0,
  };
}

function push() {
  overlays.send(shared.mainWin, 'session-stash:update', state());
}

async function readTabs(job, acc) {
  const { signal } = job.controller;
  const league = await currentLeague();
  const prices = await loadPrices(league, signal, CURRENCY_PAGES);
  if (signal.aborted) return;
  if (!prices.ok) {
    problem = { account: acc, code: 'prices' };
    return;
  }
  const skip = toSkip(job.trigger, full, { account: acc, league });
  const r = await readStash({ skip, trade: shared.trade, league, account: acc, signal, budget: SESSION_REQUESTS, pages: prices.pages, names: await siteItems(), hasTracked: stored.last?.account === acc && stored.last.tracked, searches: SESSION_SEARCHES, others: SESSION_OTHERS });
  dlog('sessão: leitura do baú', { motivo: job.trigger, itens: r.listings.length, configurados: r.rows.length, trocaErro: r.skipped?.status ?? r.skipped?.code ?? r.skipped?.message, pedidos: r.requests, naoLidos: r.unread, parcial: r.partial });
  // Half a reading would look like a loss: the last whole one stays.
  if (r.partial) {
    fail(acc, r.error);
    return;
  }
  if (r.searchedAll) full = { account: acc, league, at: Date.now(), tracked: r.rows.length > 0, empty: r.empty, totals: r.totals };
  problem = null;
  noTabs = r.listings.length || r.rows.length ? false : acc;
  if (noTabs) return;
  const index = buildPriceIndex(prices.pages);
  // A stash read halfway would look like a loss: it stays out of this reading.
  const rows = [...r.rows, ...aggregate(r.listings, index)].filter((x) => !r.missing.includes(x.tab));
  const tracked = r.rows.length > 0;
  const empty = emptyTabs({ last: stored.last, league, account: acc, rows, missing: r.missing });
  const last = snapshotOf({ at: Date.now(), trigger: job.trigger, league, account: acc, exPerDiv: index.exPerDiv, tracked, empty, rows, unread: r.unread, capped: r.capped });
  stored = { v: VERSION, last };
  store.write(stored);
}

async function read(trigger) {
  const acc = account();
  if (!acc) {
    waiting = '';
    return 'account';
  }
  if (reading) {
    // The game closed in the middle of a reading: it counts as the last one of the session.
    if (trigger === 'close') reading.trigger = 'close';
    // The account changed: this one stops and the new one is read next.
    if (acc !== reading.acc) {
      reading.trigger = trigger;
      reading.controller.abort();
    }
    return 'busy';
  }
  const queued = !!waiting;
  waiting = '';
  if (waitOf(trigger, acc)) {
    if (queued) push();
    return 'cooldown';
  }
  const job = { trigger, acc, controller: new AbortController(), triedBefore: triedAt };
  if (!takeTurn(job.controller)) {
    waiting = trigger;
    push();
    return 'busy';
  }
  reading = job;
  triedAt = Date.now();
  if (trigger === 'click') shared.trade.forgetFailures();
  push();
  try {
    await readTabs(job, acc);
  } catch (err) {
    if (!job.controller.signal.aborted) fail(acc, err);
    dlog('sessão: leitura do baú parou', { code: err?.code, status: err?.status, retry: err?.retry });
  } finally {
    // Stopped by the Stash Tracker or by another account: goes again.
    if (job.controller.signal.aborted) {
      waiting = job.trigger;
      triedAt = job.triedBefore;
    }
    reading = null;
    endTurn(job.controller);
    push();
  }
  if (waiting) return 'busy';
  return problem?.code || (noTabs ? 'noTabs' : '');
}

function tick() {
  if (process.uptime() * 1000 < SETTLE_MS || !shared.trade) return;
  const open = !!shared.lastFg?.available && !shared.gameMissing;
  const opened = open && !gameOpen;
  gameOpen = open;
  if (waiting !== 'click' && (opened || !auto())) waiting = '';
  if (waiting) {
    if (!turnTaken()) void read(waiting);
  } else if (open && auto()) void read(opened ? 'open' : 'timer');
}

function onGameGone() {
  // Also called when the app starts without the game.
  const was = gameOpen;
  gameOpen = false;
  if (was && auto()) void read('close');
}

function load() {
  try {
    if (fs.statSync(store.file).size > MAX_FILE_BYTES) return cleanStored(null);
  } catch {
    return cleanStored(null); // first time
  }
  return cleanStored(store.read());
}

function registerSessionStashIpc() {
  store = new JsonStore(app.getPath('userData'), 'session-stash', storeProblem.report);
  stored = load();
  ipcMain.handle('session-stash:state', () => state());
  ipcMain.handle('session-stash:refresh', async () => ({ code: await read('click'), state: state() }));
  shared.onGameGone.push(onGameGone);
  setInterval(tick, TICK_MS).unref?.();
}

Object.assign(exports, { registerSessionStashIpc });
