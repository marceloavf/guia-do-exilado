// Usage: npm run test:ultrawide
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire, registerHooks } from 'node:module';

registerHooks({
  resolve: (spec, ctx, next) => (spec.startsWith('./') && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const require = createRequire(import.meta.url);
const uw = require('../main/src/windowing/ultrawide.cjs');
const { parseLine } = require('../main/src/host-files/log-watcher.cjs');
const { sanitizeConfig } = require('../main/src/app/security.cjs');
const { layoutTab } = await import('../renderer/src/web/stash-prices/stash-layout.ts');

const r = (x, y, width, height) => ({ x, y, width, height });

// Up to 21:9 the game fills the window; wider, it keeps 12:5 in the middle.
const whole = (w, h) => assert.deepEqual(uw.uiRect(r(0, 0, w, h), 'auto'), r(0, 0, w, h), `${w}x${h} sem barras`);
for (const [w, h] of [[1920, 1080], [1920, 1200], [2560, 1080], [3440, 1440], [3840, 1600], [5120, 2160]]) whole(w, h);
assert.deepEqual(uw.uiRect(r(0, 0, 5120, 1440), 'auto'), r(832, 0, 3456, 1440), '32:9 (5120x1440)');
assert.deepEqual(uw.uiRect(r(100, 50, 3840, 1080), 'auto'), r(724, 50, 2592, 1080), 'janela fora da origem (3840x1080)');
assert.deepEqual(uw.uiRect(r(0, 0, 5120, 1440), 'never'), r(0, 0, 5120, 1440), 'nunca');
assert.equal(uw.uiRect(null, 'auto'), null, 'sem janela do jogo');
// Work area: the screen decides, the taskbar only trims.
assert.deepEqual(uw.uiRectIn(r(0, 0, 3440, 1440), r(0, 0, 3440, 1400), 'auto'), r(0, 0, 3440, 1400), '21:9 com barra de tarefas não vira mais largo');
assert.deepEqual(uw.uiRectIn(r(0, 0, 5120, 1440), r(0, 0, 5120, 1400), 'auto'), r(832, 0, 3456, 1400), '32:9 com barra embaixo');
assert.deepEqual(uw.uiRectIn(r(0, 0, 5120, 1440), r(900, 0, 4220, 1440), 'auto'), r(900, 0, 3388, 1440), '32:9 com barra larga do lado');
assert.deepEqual(uw.uiRectIn(r(0, 0, 5120, 1440), r(0, 0, 5120, 1400), 'never'), r(0, 0, 5120, 1400), 'nunca: área útil inteira');

assert.deepEqual([[1920, 1080], [3440, 1440], [5120, 1440]].map(([w, h]) => uw.sideBand(w, h, 'auto')), [0, 0, 832], 'barra preta de cada lado');
// Middle of the space the inventory leaves free: (width - 0.616 of the height) / 2.
for (const [w, h] of [[1920, 1080], [1920, 1200], [2560, 1080], [3440, 1440], [5120, 1440]]) {
  assert.ok(Math.abs(0.581 * h + uw.middleShift(w, h) - (w - 0.616 * h) / 2) < 2, `janela do Ritual e do Well no meio do espaço livre (${w}x${h})`);
}

assert.equal(uw.ultrawideMode({ display: { ultrawide: 'never' } }), 'never', 'modo salvo');
for (const old of ['always', 'x']) assert.equal(uw.ultrawideMode({ display: { ultrawide: old } }), 'auto', `modo que não existe mais: ${old}`);
assert.equal(uw.ultrawideMode(null), 'auto', 'sem config');

// F7: the prices follow the stash, which starts at the edge or after the black bar.
const tab = { box: 20, gap: [1, 160], types: [], buttons: [], slots: [{ x: 49, y: 204, w: 1, h: 1, name: 'a', ninjaId: 'a' }] };
const slotAt = (w, h) => layoutTab(tab, h, { offsetX: uw.sideBand(w, h, 'auto') }).slots[0];
const plain = slotAt(2560, 1440);
assert.deepEqual(slotAt(3440, 1440), plain, 'F7 em 3440x1440: mesmo lugar que em 16:9');
assert.equal(slotAt(5120, 1440).x - plain.x, 832, 'F7 em 5120x1440: depois da barra preta');
assert.equal(slotAt(5120, 1440).y, plain.y, 'altura igual');

// Config from the page: only the two modes.
assert.equal(sanitizeConfig({ display: { ultrawide: 'never' } }, {}).display.ultrawide, 'never', 'modo válido passa');
assert.equal(sanitizeConfig({ display: { ultrawide: 'always' } }, {}).display.ultrawide, 'auto', 'o antigo "Sempre" vira automático');
assert.equal(sanitizeConfig({ display: { ultrawide: '<x>' } }, {}).display.ultrawide, 'auto', 'modo inválido volta ao automático');
assert.equal(sanitizeConfig({ display: 'x' }, {}).display.ultrawide, 'auto', 'bloco inválido');

// Client.txt: the area finished loading.
const L = (s) => `2026/04/26 09:39:04 1785888296 7fbd122e [INFO Client 443804] [SCENE] Set Source [${s}]`;
assert.deepEqual(parseLine(L('Clearfell')), { type: 'scene', name: 'Clearfell', time: '2026/04/26 09:39:04' }, 'área carregada');
assert.equal(parseLine(L('(null)')), null, '(null) ignorado');
assert.equal(parseLine(L('(unknown)')), null, '(unknown) ignorado');
assert.equal(parseLine('2026/04/26 09:39:04 1 a [INFO Client 1] : #Ze: [SCENE] Set Source [X]'), null, 'chat não conta');

console.log('ultrawide: ok');
