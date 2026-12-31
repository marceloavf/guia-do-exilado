'use strict';
// Thread of the key shield (key-shield.cjs): Windows asks it about each key before the game sees it, and it only takes the hotkeys'.
// Windows waits for the answer, so it lives in its own thread: a busy main thread would hold every key of the PC.
// Nothing about the other keys is kept or sent anywhere.
const { parentPort, workerData } = require('node:worker_threads');

/** Shared with the main thread: header (Int32), then per key code the modifier sets to take, then the keys held now. */
const ACTIVE = 0;
const RENEW = 1;
const COMBOS = 2;
const HELD = COMBOS + 256;
const SHARED_BYTES = (HELD + 256) * 4;

const MOD = { ctrl: 1, alt: 2, shift: 4 };
/** Longest Windows repeat delay is 1 s: a held key silent for longer was let go where no hook can see (Ctrl+Alt+Del screen). */
const LOST_RELEASE_MS = 1500;

// The rule alone, without Windows. `mods()` = modifiers down now (MOD bits), -1 with the Windows key. `isDown(vk)` = state before this event.
function createShield({ shared, mods, isDown, onPress, now = Date.now }) {
  let lastAt = 0;
  const heldKeys = new Set();
  const letGo = (vk) => {
    heldKeys.delete(vk);
    Atomics.store(shared, HELD + vk, 0);
  };
  const reset = () => heldKeys.forEach(letGo);
  /** Any key still to be let go? Past LOST_RELEASE_MS nothing more is expected: it counts as let go. */
  const holding = () => {
    if (now() - lastAt > LOST_RELEASE_MS) reset();
    return heldKeys.size > 0;
  };
  return {
    /** True = the game must not see this event. */
    key(vk, up) {
      if (holding() && heldKeys.has(vk)) {
        lastAt = now();
        if (!up) return true;
        letGo(vk);
      }
      const combos = Atomics.load(shared, COMBOS + vk);
      // Every release goes to the game, as before: it stops a walk, and without the L of Alt+L the game would see a lone Alt (window menu).
      if (up || !combos || !Atomics.load(shared, ACTIVE)) return false;
      // Already walking with it: the game has the letter, so Windows' own hotkey runs and the app lifts it there.
      if (isDown(vk)) return false;
      const m = mods();
      if (m < 0 || !(combos & (1 << m))) return false;
      heldKeys.add(vk);
      lastAt = now();
      Atomics.store(shared, HELD + vk, 1);
      onPress(vk, m);
      return true;
    },
    holding,
    reset,
  };
}

function start(shared, ownKeyMark) {
  const koffi = require('koffi');
  const user32 = koffi.load('user32.dll');
  const kernel32 = koffi.load('kernel32.dll');
  koffi.struct('GdeKeyEvent', { vk: 'uint32_t', scan: 'uint32_t', flags: 'uint32_t', time: 'uint32_t', extra: 'uintptr_t' });
  koffi.struct('GdeMsg', { hwnd: 'void*', message: 'uint32_t', wParam: 'uintptr_t', lParam: 'intptr_t', time: 'uint32_t', x: 'int32_t', y: 'int32_t', extra: 'uint32_t' });
  const HookProc = koffi.proto('intptr_t __stdcall GdeKeyboardProc(int code, uintptr_t wParam, void* lParam)');
  const SetWindowsHookExW = user32.func('void* __stdcall SetWindowsHookExW(int id, GdeKeyboardProc* cb, void* mod, uint32_t thread)');
  const UnhookWindowsHookEx = user32.func('bool __stdcall UnhookWindowsHookEx(void* hook)');
  const CallNextHookEx = user32.func('intptr_t __stdcall CallNextHookEx(void* hook, int code, uintptr_t wParam, void* lParam)');
  const GetMessageW = user32.func('int __stdcall GetMessageW(void* msg, void* hWnd, uint32_t min, uint32_t max)');
  const SetTimer = user32.func('uintptr_t __stdcall SetTimer(void* hWnd, uintptr_t id, uint32_t ms, void* cb)');
  const KillTimer = user32.func('bool __stdcall KillTimer(void* hWnd, uintptr_t id)');
  const GetAsyncKeyState = user32.func('int16_t __stdcall GetAsyncKeyState(int vk)');
  const GetModuleHandleW = kernel32.func('void* __stdcall GetModuleHandleW(void* name)');
  const GetCurrentThread = kernel32.func('void* __stdcall GetCurrentThread()');
  const SetThreadPriority = kernel32.func('bool __stdcall SetThreadPriority(void* thread, int priority)');

  const WH_KEYBOARD_LL = 13;
  const LLKHF_UP = 0x80;
  const THREAD_PRIORITY_TIME_CRITICAL = 15;
  /** How often the wait wakes up to see whether the game is still in front. */
  const WAKE_MS = 100;
  const isDown = (vk) => (GetAsyncKeyState(vk) & 0x8000) !== 0;
  const mods = () => (isDown(0x5b) || isDown(0x5c) ? -1 : (isDown(0x11) ? MOD.ctrl : 0) | (isDown(0x12) ? MOD.alt : 0) | (isDown(0x10) ? MOD.shift : 0));
  const shield = createShield({ shared, mods, isDown, onPress: (vk, m) => parentPort.postMessage({ vk, mods: m }) });

  const proc = koffi.register((code, wParam, lParam) => {
    if (code === 0) {
      const e = koffi.decode(lParam, 'GdeKeyEvent');
      // The app's own Ctrl+C goes to the game, even while the player holds that same key.
      if (e.vk < 256 && Number(e.extra) !== ownKeyMark && shield.key(e.vk, (e.flags & LLKHF_UP) !== 0)) return 1;
    }
    return CallNextHookEx(null, code, wParam, lParam);
  }, koffi.pointer(HookProc));

  // Same as AutoHotkey's hook thread: with the game using the whole processor, a normal thread would delay the player's keys.
  SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_TIME_CRITICAL);
  const msg = koffi.alloc('GdeMsg', 1);
  const install = () => SetWindowsHookExW(WH_KEYBOARD_LL, proc, GetModuleHandleW(null), 0);

  // Runs only with the game in front; the hook is called inside GetMessage.
  function watch() {
    let hook = install();
    if (!hook) return parentPort.postMessage({ failed: true });
    parentPort.postMessage({ ready: true });
    const timer = SetTimer(null, 0, WAKE_MS, null);
    let renew = Atomics.load(shared, RENEW);
    while ((shield.holding() || Atomics.load(shared, ACTIVE)) && GetMessageW(msg, null, 0, 0) > 0) {
      const asked = Atomics.load(shared, RENEW);
      if (asked === renew) continue;
      renew = asked;
      // The new one first, so no key slips between the two.
      const next = install();
      if (!next) continue;
      UnhookWindowsHookEx(hook);
      hook = next;
    }
    KillTimer(null, timer);
    UnhookWindowsHookEx(hook);
    shield.reset();
  }
  parentPort.on('message', () => {
    if (Atomics.load(shared, ACTIVE)) watch();
  });
}

if (parentPort && workerData?.keyShield) start(new Int32Array(workerData.keyShield), workerData.ownKeyMark);

module.exports = { createShield, ACTIVE, RENEW, COMBOS, HELD, SHARED_BYTES, MOD, LOST_RELEASE_MS };
