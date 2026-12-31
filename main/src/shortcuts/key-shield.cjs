'use strict';
// Keeps a hotkey's letter away from the game. Windows only hides the exact combination: with Ctrl+D held, the D repeats, and once
// Ctrl goes up those repeats reach the game as a plain D, which walks in WASD and closes the shop. Here every press is taken
// until the player lets the letter go. The hotkeys stay registered too: without this thread they work as before.
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const { vkOf, setShieldedKeys, OWN_KEY_MARK } = require('../app/win32.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { ACTIVE, RENEW, COMBOS, HELD, SHARED_BYTES, MOD } = require('./key-shield-worker.cjs');

// Unpacked from the app archive (package.json asarUnpack) so the worker thread can load it.
const WORKER_FILE = path.join(__dirname, 'key-shield-worker.cjs').replace(/app\.asar([\\/])/i, 'app.asar.unpacked$1');
/** A thread that keeps failing is not started again until the app restarts. */
const MAX_FAILURES = 3;

let deps = { Worker, supported: () => process.platform === 'win32' };
let shared = null;
let worker = null;
let failures = 0;
let told = false;
let actions = new Map();

// 'Ctrl+D' -> { vk, mods }. Only combinations: a key alone (Esc, Caps Lock, F5) always reaches Windows as the same hotkey.
function comboOf(accel) {
  const parts = String(accel || '').split('+').map((p) => p.trim().toLowerCase()).filter(Boolean);
  const key = parts.pop();
  const bits = parts.map((p) => MOD[p === 'control' ? 'ctrl' : p]);
  if (!key || !parts.length || bits.some((b) => !b)) return null;
  // Electron's "Plus" also asks for Shift.
  const vk = key === 'plus' || MOD[key] ? 0 : vkOf(key);
  return vk ? { vk, mods: bits.reduce((a, b) => a | b, 0) } : null;
}

function drop(w, reason) {
  if (worker !== w) return;
  worker = null;
  failures++;
  shared.fill(0);
  dlog('atalhos: a letra pode chegar ao jogo (proteção parou)', { motivo: reason });
}

function ensureWorker() {
  if (worker || failures >= MAX_FAILURES) return worker;
  shared ??= new Int32Array(new SharedArrayBuffer(SHARED_BYTES));
  let w;
  try {
    w = new deps.Worker(WORKER_FILE, { workerData: { keyShield: shared.buffer, ownKeyMark: OWN_KEY_MARK } });
  } catch (err) {
    failures++;
    dlog('atalhos: proteção não abriu', { msg: String(err?.message || err) });
    return null;
  }
  w.unref();
  w.on('message', (m) => {
    if (m.failed) return void dlog('atalhos: o Windows recusou a proteção');
    if (m.ready) {
      // Once: it starts again each time the game comes to the front.
      if (!told) dlog('atalhos: a letra não chega ao jogo');
      told = true;
      return;
    }
    actions.get(`${m.vk}:${m.mods}`)?.();
  });
  w.on('error', (err) => drop(w, String(err?.message || err)));
  w.on('exit', (code) => drop(w, `saiu ${code}`));
  worker = w;
  return w;
}

// `list`: [accel, action] of the hotkeys Windows accepted, with the game in front.
function shieldKeys(list) {
  if (!deps.supported()) return;
  const combos = list.map(([accel, action]) => ({ ...comboOf(accel), action })).filter((c) => c.vk);
  actions = new Map(combos.map((c) => [`${c.vk}:${c.mods}`, c.action]));
  if (!combos.length) return unshieldKeys();
  const w = ensureWorker();
  if (!w) return;
  const masks = new Int32Array(256);
  for (const { vk, mods } of combos) masks[vk] |= 1 << mods;
  masks.forEach((mask, vk) => Atomics.store(shared, COMBOS + vk, mask));
  Atomics.store(shared, ACTIVE, 1);
  w.postMessage('watch');
}

// The game is no longer in front. A key still held stays taken until it goes up.
function unshieldKeys() {
  if (shared) Atomics.store(shared, ACTIVE, 0);
}

// The hotkey came from Windows: the letter was already down, or the hook is gone (Windows drops one that answers too late).
// A new hook is cheap.
function shieldMissed(accel) {
  if (worker && comboOf(accel)) Atomics.add(shared, RENEW, 1);
}

const isShielded = (vk) => !!shared && Atomics.load(shared, HELD + vk) === 1;
setShieldedKeys(isShielded);

// Tests only.
function useFakes(fakes) {
  deps = { ...deps, ...fakes };
}

Object.assign(exports, { shieldKeys, unshieldKeys, shieldMissed, isShielded, comboOf, useFakes });
