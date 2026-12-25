// "Use, sell or leave?" on the real PoB2 engine (skipped without it): from the copied text to the answer, with small characters (fixtures/pob-characters.mjs).
// Usage: npm run test:item-answer-engine
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module, { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const pobPath = path.join(process.env.APPDATA || '', 'Path of Building Community (PoE2)');
if (!fs.existsSync(path.join(pobPath, 'Launch.lua'))) {
  console.log('usar, vender ou deixar no motor do PoB2: PULADO (PoB2 não instalado)');
  process.exit(77);
}
const { cardConfig, openCard } = await import('./item-answer-harness.mjs');
const { CHARACTERS } = await import('./fixtures/pob-characters.mjs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-answer-'));
const load = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'electron') return { app: { getPath: () => dir }, dialog: {}, ipcMain: { handle() {}, on() {} } };
  return load.call(this, request, ...rest);
};
const { PobWorker } = createRequire(import.meta.url)('../main/src/pob/pob-worker.cjs');

// As the game copies it, with modifiers of no value to buyers: what is left is the comparison.
const copied = (cls, base, level, mods, { props = [], implicit = [], corrupted = false, name = 'Test Thing', rarity = 'Rare' } = {}) =>
  [
    [`Item Class: ${cls}`, `Rarity: ${rarity}`, name, base],
    props,
    [`Requires: Level ${level}`],
    ['Item Level: 80'],
    implicit.flatMap((l) => ['{ Implicit Modifier }', l + ' (implicit)']),
    mods.flatMap((l) => ['{ Prefix Modifier "X" (Tier: 9) }', l]),
    corrupted ? ['Corrupted'] : [],
  ]
    .filter((part) => part.length)
    .map((part) => part.join('\n'))
    .join('\n--------\n');
const physical = (p, a, b, s) => [`${p}% increased Physical Damage`, `Adds ${a} to ${b} Physical Damage`, `${s}% increased Attack Speed`];
const maul = (numbers, more) => copied('Two Hand Maces', 'Massive Greathammer', 77, physical(...numbers), more);
const mace = (numbers) => copied('One Hand Maces', 'Marauding Mace', 65, physical(...numbers));
const amulet = (life, strength) => copied('Amulets', 'Amber Amulet', 60, [`+${life} to maximum Life`, `+${strength} to Strength`, '30% increased Armour'], { implicit: ['+15 to Strength'] });
const quiver = (mods, more) => copied('Quivers', 'Primed Quiver', 51, mods, { implicit: ['8% increased Attack Speed'], ...more });
const MY_QUIVER = ['Adds 6 to 12 Physical Damage to Attacks', '+40 to maximum Life', '20% increased Damage with Bow Skills'];
const ARROWS = 'Bow Attacks have +60% Surpassing chance to fire an additional Projectile';

// [character, what the item is, its text, answers against the worn one, words the card needs]
const CASES = [
  ['maul', 'martelo 30% melhor, sem qualidade nem runas', maul([156, 26, 49, 19]), ['better', 'slight'], ['answer.copied.quality', 'answer.copied.runes']],
  ['maul', 'os mesmos modificadores, sem qualidade nem runas', maul([120, 20, 38, 15]), ['same'], ['answer.copied.quality']],
  ['maul', 'martelo pior', maul([60, 8, 15, 8]), ['worse'], []],
  ['maul', 'corrompido: qualidade e runas não entram mais', maul([156, 26, 49, 19], { corrupted: true }), ['worse'], []],
  ['maul', 'maça de uma mão boa, com outra no segundo conjunto', mace([150, 20, 35, 15]), ['worse'], ['answer.vs.otherSet']],
  ['maul', 'escudo, com arma de duas mãos', copied('Tower Shields', 'Vaal Tower Shield', 75, ['+40 to maximum Life']), ['noSlot'], ['answer.vs.noSlot']],
  ['maul', 'amuleto um pouco melhor, sem unção', amulet(75, 36), ['better', 'slight'], ['answer.copied.anoint']],
  ['twoMaces', 'maça melhor que as duas', mace([150, 20, 35, 18]), ['better'], ['compare.slot.weapon2']],
  ['headhunter', 'cinto comum no lugar do Headhunter', copied('Belts', 'Heavy Belt', 50, ['+70 to maximum Life', '+18% to Fire Resistance', '+15% to Lightning Resistance'], { implicit: ['25% increased Stun Threshold'] }), ['mixed'], ['answer.uncounted.mine']],
  ['headhunter', 'aljava pior, com flechas a mais', quiver(['Adds 2 to 4 Physical Damage to Attacks', '+20 to maximum Life', ARROWS]), ['unsure'], ['answer.vs.uncounted']],
  ['headhunter', 'a aljava equipada', quiver(MY_QUIVER, { name: 'Doom Barb' }), ['worn'], []],
  ['headhunter', 'aljava melhor em tudo', quiver(['Adds 12 to 22 Physical Damage to Attacks', '+60 to maximum Life', '35% increased Damage with Bow Skills']), ['better', 'slight'], []],
];

const failed = [];
let ran = 0;
for (const [who, xml] of Object.entries(CHARACTERS)) {
  const xmlPath = path.join(dir, who + '.xml');
  fs.writeFileSync(xmlPath, xml);
  const worker = new PobWorker(dir, () => {});
  const build = { pobPath, buildPath: xmlPath, context: 'MAP', itemSet: '', treeSet: '', loadout: '', skill: '' };
  const metrics = async () => {
    const reply = await worker.loadBuild(build);
    assert.ok(reply.ok, JSON.stringify(reply).slice(0, 300));
    return reply.data.build.metrics;
  };
  const before = await metrics();
  const config = cardConfig({ character: { profileId: 'me' }, pob: { enabled: true, pobPath, profiles: [{ id: 'me', name: 'Eu', sourceKind: 'xml', xmlPath, context: 'MAP' }] } });
  for (const [owner, what, text, versus, says] of CASES) {
    if (owner !== who) continue;
    ran++;
    try {
      // The window of Ctrl+Shift+C first: it has to say the same with or without the card.
      const window = await worker.evaluateItem({ ...build, itemRaw: text });
      const card = openCard({ config });
      await card.press(text);
      card.calls[0].reply(await worker.evaluateQuietly(card.calls[0].opts));
      await card.settle();
      const answer = card.state().answer();
      const about = `${who}, ${what}: ${JSON.stringify(card.read())}`;
      assert.ok(versus.includes(answer.versus), about + ` ${answer.versus}`);
      if (answer.versus !== 'worse' || says.length) assert.notEqual(card.kind(), 'leave', about);
      const words = card.read().text.toLowerCase();
      for (const key of says) assert.ok(words.includes(card.i18n.t(key).toLowerCase()), `${about} — falta ${key}`);
      assert.equal(!!answer.copied.length, says.some((k) => k.startsWith('answer.copied.')), about);
      const again = await worker.evaluateItem({ ...build, itemRaw: text });
      const verdicts = (reply) => (reply.ok ? reply.data.slots.map((s) => [s.pob_slot, s.presentation.verdict, s.presentation.score, s.is_recommended]) : reply.code);
      assert.deepEqual(verdicts(again), verdicts(window), about);
      console.log(`  ok ${who}: ${what} (${card.kind()}/${answer.versus})`);
    } catch (err) {
      failed.push(what);
      console.error(`FALHOU ${what}: ${err.message}`);
    }
  }
  assert.deepEqual(await metrics(), before, `${who}: o personagem ficou como estava`);
}
console.log(failed.length ? `\n${failed.length} de ${ran} casos falharam.` : `usar, vender ou deixar no motor do PoB2: ${ran} casos OK`);
process.exit(failed.length ? 1 : 0);
