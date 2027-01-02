// Usage: npm run test:copy-keys
// The price check and compare keys on a fake desktop, with the real windows, clipboard watch and clipboard restore:
// one press asks the game for one copy, only with the game in front, and only the item asked for opens the card.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fakeDesktop, rect } from './fixtures/fake-desktop.mjs';
import { ROOT, collector, requireMain } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('teclas de cópia');
const require = createRequire(import.meta.url);
for (const name of ['ELECTRON_DEV_URL', 'GDE_SNAPSHOT_DIR']) delete process.env[name];
const itemFile = (name) => fs.readFileSync(path.join(ROOT, 'scripts/fixtures/items', name), 'utf8');
const TIARA = itemFile('tiara-unrevealed-prefix.txt');
const RING = itemFile('breach-ring.txt');
const PLAYER_TEXT = 'texto do jogador';
const COPY_WAIT_MS = 1500;
const VK = { ctrl: 0x11, alt: 0x12, shift: 0x10, d: 0x44, c: 0x43 };

const desk = fakeDesktop({ monitors: [rect(0, 0, 2560, 1440)] });
const board = { seq: 1, text: '' };
const put = (text) => void Object.assign(board, { text, seq: board.seq + 1 });
desk.electron.clipboard = { readText: async () => board.text };

// What the game answers to a Ctrl+C: the item under the mouse, or nothing.
const game = { answer: TIARA, delay: 30, copies: 0, letters: 0 };
const ctrlC = () => {
  game.copies++;
  const { answer } = game;
  if (answer !== null) setTimeout(() => put(answer), game.delay);
};
let release = null;
let releaseId = 0;
const keysOf = (accel) => accel.toLowerCase().split('+');
const win32 = {
  ...desk.win32,
  COPY_WAIT_MS,
  clipboardSequence: () => board.seq,
  clipboardHasFiles: () => false,
  modifiersOf: (accel) => keysOf(String(accel ?? '')).filter((k) => ['ctrl', 'alt', 'shift'].includes(k)),
  copyDeadline: (p, accel) => (keysOf(accel).some((k) => desk.keysDown.has(VK[k])) ? Math.max(p.until, Date.now() + COPY_WAIT_MS) : p.until),
  copyItemForPrice(_accel, _keepMods, report, canSend) {
    if (!canSend()) return report({ cancelled: true });
    ctrlC();
    report({});
  },
  // One wait for both windows, as in the real one: a new wait takes the place of the one before.
  copyItemAfterRelease(_accel, onSent, canSend) {
    release = () => {
      release = null;
      if (!canSend()) return;
      ctrlC();
      onSent();
    };
    return ++releaseId;
  },
  cancelCopyAfterRelease(id) {
    if (id === undefined || id === releaseId) release = null;
  },
};
const logged = [];
let build = null;
const windowing = (name) => `windowing/${name}.cjs`;
const real = ['price-window', 'compare-window', 'game-place', 'ultrawide', 'zoom', 'overlays', 'overlay-resize', 'click-outside', 'overlay-show'].map(windowing);
requireMain('shortcuts/clipboard-watch.cjs', {
  electron: desk.electron,
  real: ['app/shared.cjs', 'app/constants.cjs', 'app/item-text.cjs', 'shortcuts/clip-restore.cjs', ...real],
  stubs: {
    'app/win32.cjs': win32,
    'app/debug-log.cjs': { dlog: (text) => void logged.push(text) },
    'app/item-route.cjs': { routeItem: () => ({}) },
    'character/character-profile.cjs': { characterProfile: () => build },
    'shortcuts/clip-content.cjs': { readContents: async () => ({ contents: { text: board.text }, skipped: false }), writeContents: async (c) => put(c.text ?? ''), isEmpty: (c) => !c.text },
    'app/lang.cjs': { tr: (pt) => pt },
  },
});
const shared = require('../main/src/app/shared.cjs');
const watch = require('../main/src/shortcuts/clipboard-watch.cjs');
const price = require('../main/src/windowing/price-window.cjs');
const compare = require('../main/src/windowing/compare-window.cjs');
price.registerPriceIpc();
compare.registerCompareIpc();
Object.assign(shared, { suppressClipUntil: 0, forceShowUntil: 0, hotkeysActive: true, gameMissing: false, configStore: { write: () => undefined } });

const config = (hotkeys = {}, restoreClipboard = true) => {
  shared.config = { ui: { lang: 'pt-BR', gameNames: 'en' }, price: { restoreClipboard }, pob: { enabled: true }, itemInfo: { enabled: false }, hotkeys: { priceCheck: 'Ctrl+D', priceLocked: 'Ctrl+Alt+D', pobCompare: 'Ctrl+Shift+C', ...hotkeys } };
};
const pages = {
  price: { win: () => shared.priceWin, start: (locked = false) => price.startPriceCheck(locked), pending: price.hasPendingPrice, visible: price.isPriceVisible, hide: price.hidePrice, asked: () => shared.priceWin?.webContents.heardOn('price:show').map((p) => p.text) ?? [] },
  compare: { win: () => shared.compareWin, start: () => compare.startCompareCheck(), pending: compare.hasPendingCompare, visible: compare.isCompareVisible, hide: compare.hideCompare },
};
// Everything closed, the game in front, the player's own text on the clipboard.
async function reset() {
  desk.keysDown.clear();
  desk.front = 'game';
  // What the case before asked for arrives first.
  await desk.wait(3000);
  price.hidePrice();
  compare.hideCompare();
  game.answer = TIARA;
  put(PLAYER_TEXT);
  await desk.wait(300);
  game.copies = 0;
}
config();
watch.startClipboardWatch();
await reset();

// ---------- One press, one copy, one card ----------
for (const [name, key] of [['price', 'Ctrl+D'], ['compare', 'Ctrl+Shift+C']]) {
  const p = pages[name];
  const press = async () => {
    p.start();
    await desk.wait(20);
    release?.();
  };
  await reset();
  await press();
  same([game.copies, p.pending()], [1, true], `${key}: um aperto pede uma cópia e espera o item`);
  await desk.wait(600);
  same([p.visible(), p.pending(), game.copies], [true, false, 1], `${key}: o item chega e o cartão abre, sem outra cópia`);
  same(board.text, PLAYER_TEXT, `${key}: o texto que o jogador tinha copiado volta`);

  // Windows repeats a key held down.
  await reset();
  await press();
  for (let i = 0; i < 5; i++) {
    await desk.wait(20);
    p.start();
    release?.();
  }
  await desk.wait(20);
  same(game.copies, 1, `${key}: a tecla segurada repete e não pede outra cópia`);

  await reset();
  desk.front = 'navegador';
  await press();
  await desk.wait(600);
  same([game.copies, p.pending(), p.visible()], [0, false, false], `${key}: com outro programa na frente nada acontece`);

  // The mouse was not on an item: the wait ends by itself.
  await reset();
  game.answer = null;
  await press();
  await desk.wait(COPY_WAIT_MS + 200);
  same([game.copies, p.pending(), p.visible()], [1, false, false], `${key}: sem item embaixo do mouse a espera acaba sozinha`);
  put(RING);
  await desk.wait(600);
  same(p.visible(), false, `${key}: um item copiado depois disso não abre o cartão`);
  game.answer = TIARA;
  await press();
  await desk.wait(600);
  same([game.copies, p.visible()], [2, true], `${key}: e o próximo aperto funciona`);

  // Missed once, pressed again while the first still waits.
  await reset();
  game.answer = null;
  await press();
  await desk.wait(500);
  game.answer = RING;
  await press();
  await desk.wait(600);
  same([game.copies, p.visible(), p.pending()], [2, true, false], `${key}: apertar de novo durante a espera copia de novo`);
  same(board.text, PLAYER_TEXT, `${key}: e o texto do jogador também volta`);

  // Text without an item: a chat line copied by mistake.
  await reset();
  game.answer = 'oi, compro';
  await press();
  await desk.wait(600);
  same([p.visible(), p.pending()], [false, false], `${key}: cópia que não é item cancela o pedido`);

  // Keys still held: the game may only copy once they are let go.
  await reset();
  game.answer = null;
  desk.keysDown.add(VK.ctrl);
  await press();
  await desk.wait(COPY_WAIT_MS + 1000);
  same(p.pending(), true, `${key}: com a tecla ainda apertada a espera continua`);
  desk.keysDown.clear();
  await desk.wait(COPY_WAIT_MS + 200);
  same(p.pending(), false, `${key}: solta a tecla, a espera acaba no tempo normal`);

  await reset();
  config({}, false);
  await press();
  await desk.wait(600);
  same([p.visible(), board.text === TIARA], [true, true], `${key}: com a devolução desligada o cartão abre igual e o item fica copiado`);
  config();
}

// ---------- The game loses the front between the press and the copy ----------
{
  await reset();
  pages.price.start();
  desk.front = 'navegador';
  await desk.wait(200);
  same(game.copies, 0, 'preço: o jogo saiu da frente antes da cópia, então nenhuma tecla vai para o outro programa');
  await reset();
  pages.compare.start();
  await desk.wait(20);
  desk.front = 'navegador';
  release?.();
  await desk.wait(200);
  same(game.copies, 0, 'comparador: o mesmo');
}

// ---------- The locked price check ----------
{
  const p = pages.price;
  const press = async (locked) => {
    p.start(locked);
    await desk.wait(20);
    release?.();
    await desk.wait(600);
  };
  await reset();
  await press(true);
  same(p.visible(), true, 'preço travado: abre');
  await press(true);
  same([p.visible(), game.copies], [true, 1], 'preço travado: outro aperto logo depois de abrir não fecha nem copia');
  await desk.wait(1200);
  await press(true);
  same([p.visible(), game.copies], [false, 1], 'preço travado: apertar de novo fecha, sem copiar');
  await press(true);
  await desk.wait(1200);
  game.answer = RING;
  await press(false);
  same([p.visible(), game.copies, p.asked().at(-1) === RING], [true, 3, true], 'preço travado aberto: a outra tecla mostra o item novo');

  // A number field of the card has the keyboard: the copy keys would go to our own window.
  await desk.wait(1300);
  desk.say(p.win(), 'price:focus');
  same(p.win().isFocused(), true, 'campo do cartão: fica com o teclado');
  const before = game.copies;
  await press(false);
  same([game.copies, p.pending()], [before, false], 'com o teclado no cartão a tecla não copia nada');

  await reset();
  config({ priceCheck: 'Ctrl+Shift+D' });
  p.start(false);
  await desk.wait(300);
  same(game.copies, 0, 'atalho com Shift: só copia quando a tecla é solta');
  release?.();
  await desk.wait(600);
  same([game.copies, p.visible()], [1, true], 'atalho com Shift: solta, copia e abre');
  config();
}

// ---------- One key right after the other ----------
{
  await reset();
  game.answer = null;
  pages.compare.start();
  await desk.wait(20);
  pages.price.start();
  await desk.wait(20);
  game.answer = TIARA;
  release?.();
  await desk.wait(COPY_WAIT_MS + 600);
  same([pages.price.pending(), pages.compare.pending()], [false, false], 'as duas teclas juntas: nenhuma fica esperando para sempre');
  ok(game.copies >= 1 && game.copies <= 2, `as duas teclas juntas: no máximo uma cópia por tecla (${game.copies})`);
  same([pages.price.visible(), pages.compare.visible()].filter(Boolean).length, 1, 'as duas teclas juntas: abre um cartão só');
  same(board.text, PLAYER_TEXT, 'as duas teclas juntas: o texto do jogador volta');
}
// ---------- Comparing with the game in Portuguese: the card translates the item for PoB2 ----------
{
  const PT_RING = 'Classe do Item: Anéis\r\nRaridade: Raro\r\nFaixa Qualquer\r\nAnel de Rubi\r\n';
  const measured = [];
  shared.pobWorker = { evaluateItem: async (q) => (measured.push(q.itemRaw), { ok: true, data: { x: 1 } }) };
  build = { xmlPath: 'build.xml' };
  const card = () => shared.compareWin.webContents.heardOn('compare:state').at(-1);
  const ask = async (text) => {
    await reset();
    measured.length = 0;
    game.answer = text;
    pages.compare.start();
    await desk.wait(20);
    release?.();
    await desk.wait(600);
    return card();
  };
  same([(await ask(RING)).status, measured], ['ready', [RING]], 'comparador, item em inglês: mede direto');

  const asked = await ask(PT_RING);
  same([asked.status, asked.translate, measured], ['loading', true, []], 'comparador, item em português: pede a tradução antes de medir');
  desk.say(shared.compareWin, 'compare:translated', asked.seq - 1, 'de outro item');
  desk.say(shared.priceWin, 'compare:translated', asked.seq, 'de outra janela');
  await desk.wait(40);
  same(measured, [], 'comparador: tradução de outro item ou de outra janela não vale');
  desk.say(shared.compareWin, 'compare:translated', asked.seq, RING);
  await desk.wait(40);
  same([card().status, measured], ['ready', [RING]], 'comparador: chegou a tradução, mede com ela');

  desk.say(shared.compareWin, 'compare:translated', (await ask(PT_RING)).seq, '');
  await desk.wait(40);
  same([card().status, card().code, measured], ['error', 'TRANSLATION_FAILED', []], 'comparador: não deu para traduzir, o cartão diz');

  await ask(PT_RING);
  compare.showCompare(PT_RING);
  await desk.wait(21000);
  same([card().status, card().code], ['error', 'TRANSLATION_FAILED'], 'comparador: a tradução nunca chega, o cartão não fica carregando para sempre');
}
ok(!logged.some((l) => /^erro/.test(l)), `erros no registro: ${logged.filter((l) => /^erro/.test(l)).join(' | ')}`);
watch.stopClipboardWatch();
done();
