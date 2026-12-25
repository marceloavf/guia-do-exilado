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
const { CHARACTERS, characterXml, worn } = await import('./fixtures/pob-characters.mjs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-answer-'));
const load = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'electron') return { app: { getPath: () => dir }, dialog: {}, ipcMain: { handle() {}, on() {} } };
  return load.call(this, request, ...rest);
};
const require = createRequire(import.meta.url);
const { PobWorker } = require('../main/src/pob/pob-worker.cjs');
const { LuaHost } = require('../main/src/pob/lua-host.cjs');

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
  ['headhunter', 'amuleto melhor, mas o atual dá a Força que outra peça pede', copied('Amulets', 'Bloodstone Amulet', 60, ['+150 to maximum Life', '+20% to Chaos Resistance']), ['better', 'slight'], ['answer.keep', 'compare.attr.strength']],
  ['headhunter', 'aljava pior, com flechas a mais', quiver(['Adds 2 to 4 Physical Damage to Attacks', '+20 to maximum Life', ARROWS]), ['unsure'], ['answer.vs.uncounted']],
  ['headhunter', 'a aljava equipada', quiver(MY_QUIVER, { name: 'Doom Barb' }), ['worn'], []],
  ['headhunter', 'aljava melhor em tudo', quiver(['Adds 12 to 22 Physical Damage to Attacks', '+60 to maximum Life', '35% increased Damage with Bow Skills']), ['better', 'slight'], []],
];

// ---------- What the bridge says about one item (bridge.lua), without the comparison ----------
const RUNE = 'Greater Iron Rune';
// The game writes quality and sockets before the item level.
const plain = (cls, base, ...sections) => {
  const early = sections.filter((s) => /^(Quality|Sockets)/.test(s));
  return [`Item Class: ${cls}\nRarity: Rare\nTest Thing\n${base}`, ...early, 'Item Level: 80', ...sections.filter((s) => !early.includes(s))].join('\n--------\n');
};
const HAMMER = ['Two Hand Maces', 'Massive Greathammer'];
const NONSENSE = 'Bow Attacks fly around the moon';
const life = '+40 to maximum Life';
const wearing = (gear, more) => characterXml({ cls: 'Warrior', skill: ['Boneshatter', 'BoneshatterPlayer'], mods: [], gear, ...more });
const hammer = (quality, runes) => worn('Doom Maul', 'Massive Greathammer', ['20% increased Attack Speed'], { quality, runes, level: 77 });
const spare = worn('Spare Mace', 'Marauding Mace', ['10% increased Attack Speed'], { level: 65 });
const ANOINTS = ['Paragon', 'Trample', 'Battle Dance', 'Behemoth'];
const STRUGGLESCREAM = 'Can have 3 additional Instilled Modifiers';
const BUILDS = {
  finished: wearing({
    'Weapon 1': hammer(28, [RUNE, RUNE]),
    'Weapon 2 Swap': spare,
    Amulet: worn('Brood Noose', 'Amber Amulet', [life, NONSENSE], { anoint: 'Paragon', catalyst: ['Flesh', 20] }),
    Belt: worn('Headhunter', 'Heavy Belt', [life, NONSENSE], { rarity: 'UNIQUE' }),
    'Ring 1': worn('Doom Loop', 'Breach Ring', [life], { catalyst: ['Flesh', 45] }),
    Helmet: worn('Grim Helm', 'Ancestral Tiara', [life], { runes: [RUNE] }),
  }),
  // What the game never gives to a plain drop: the third socket and the enchantment of a corruption.
  corrupted: wearing({
    'Weapon 1': worn('Doom Maul', 'Massive Greathammer', [life], { runes: [RUNE, RUNE, RUNE], corrupted: ['20% increased Physical Damage'] }),
    Amulet: worn('Brood Noose', 'Amber Amulet', [life], { corrupted: ['+1 to Level of all Skills'] }),
    'Body Armour': worn('Victory Shell', 'Soldier Cuirass', [life], { quality: 25, runes: [RUNE, RUNE, RUNE], level: 65 }),
    'Ring 1': worn('Doom Loop', 'Iron Ring', [life]),
    'Ring 2': worn('Doom Loop', 'Iron Ring', [life], { catalyst: ['Flesh'] }),
    Belt: worn('Headhunter', 'Heavy Belt', [life, NONSENSE], { rarity: 'RELIC' }),
  }),
  staff: wearing({
    'Weapon 1': worn('Grim Song', 'Ravenous Staff', [life], { quality: 20, runes: [RUNE, RUNE] }),
    Amulet: worn('Strugglescream', 'Stellar Amulet', [STRUGGLESCREAM], { rarity: 'UNIQUE', anoint: ANOINTS }),
  }),
  offHand: wearing({
    'Weapon 1': spare,
    'Weapon 2': worn('Test Relic', 'Vaal Tower Shield', [life, NONSENSE], { rarity: 'UNIQUE', level: 75 }),
    // From PoB's list, with the line of another version.
    Belt: worn('Waistgate', 'Heavy Belt', [life, `{variant:2}${NONSENSE}`], { rarity: 'UNIQUE' }).replace('Item Level: 80', 'Variant: Current\nVariant: Old\nSelected Variant: 1\nItem Level: 80'),
  }),
  secondSet: wearing({ 'Weapon 1': spare, 'Weapon 1 Swap': hammer(12, [RUNE]) }, { secondSet: true }),
  // Two uniques in the hands of the second set, one line PoB does not read in each.
  bothHands: wearing({ 'Weapon 2': worn('Plain Wall', 'Vaal Tower Shield', [life], { level: 75 }), 'Weapon 1 Swap': worn('Test Mace', 'Marauding Mace', [life, `${NONSENSE} 1`], { rarity: 'UNIQUE' }), 'Weapon 2 Swap': worn('Test Relic', 'Vaal Tower Shield', [life, `${NONSENSE} 2`], { rarity: 'UNIQUE', level: 75 }) }, { secondSet: true }),
};
// [build, slot, item, what is copied, what the item text gets or never gets]
const FULL = [`Quality: 20`, `Sockets: S S\nRune: ${RUNE}\nRune: ${RUNE}\nLevelReq`, '{enchant}{rune}'];
const MATCHES = [
  ['finished', 'Weapon 1', plain(...HAMMER, life), ['quality', 'runes'], FULL, []],
  ['finished', 'Weapon 1', plain(...HAMMER, 'Quality: +20%', life), ['runes'], FULL, []],
  ['finished', 'Weapon 1', plain(...HAMMER, 'Quality: +23%', life), ['runes'], ['Quality: 23'], []],
  ['finished', 'Weapon 1', plain(...HAMMER, 'Quality: +20%', 'Sockets: S', '20% increased Physical Damage (rune)', life), [], [], [`Rune: ${RUNE}\nRune: ${RUNE}`]],
  ...['Corrupted', 'Mirrored', 'Sanctified'].map((state) => ['finished', 'Weapon 1', plain(...HAMMER, life, state), [], null, []]),
  ['finished', 'Weapon 2', plain('Shields', 'Vaal Tower Shield', life), [], null, []],
  ['finished', 'Amulet', plain('Amulets', 'Jade Amulet', life), ['quality', 'anoint'], ['{enchant}Allocates Paragon', 'Catalyst: Flesh\nCatalystQuality: 20'], ['\nQuality:']],
  ['finished', 'Amulet', plain('Amulets', 'Jade Amulet', 'Quality (Mana Modifiers): +5% (augmented)', 'Allocates Trample (enchant)', life), [], ['Allocates Trample', 'Catalyst: Neural\nCatalystQuality: 5'], ['Paragon']],
  ['finished', 'Ring 1', plain('Rings', 'Iron Ring', life), ['quality'], ['Catalyst: Flesh\nCatalystQuality: 20'], ['\nQuality:', 'Sockets']],
  ['finished', 'Helmet', plain('Helmets', 'Ancestral Tiara', life), ['runes'], ['Sockets: S\n', `Rune: ${RUNE}`], ['Quality: 2']],
  ['corrupted', 'Weapon 1', plain(...HAMMER, life), ['runes'], FULL.slice(1), ['Sockets: S S S', '20% increased Physical Damage']],
  ['corrupted', 'Weapon 1', plain(...HAMMER, 'Sockets: S S S', life), ['runes'], [`Sockets: S S S\nRune: ${RUNE}\nRune: ${RUNE}\nRune: ${RUNE}\nLevelReq`], []],
  ['corrupted', 'Body Armour', plain('Body Armours', 'Soldier Cuirass', life), ['quality', 'runes'], FULL, []],
  ['corrupted', 'Amulet', plain('Amulets', 'Jade Amulet', life), [], [], ['Level of all Skills']],
  ['corrupted', 'Ring 1', plain('Rings', 'Iron Ring', life), [], [], ['Catalyst']],
  ['corrupted', 'Ring 2', plain('Rings', 'Iron Ring', life), ['quality'], ['Catalyst: Flesh\nCatalystQuality: 20'], []],
  ['staff', 'Weapon 1', plain('Wands', 'Withered Wand', life), ['quality', 'runes'], [`Sockets: S\nRune: ${RUNE}\nLevelReq`], []],
  ['staff', 'Weapon 1', plain('One Hand Swords', 'Runic Shortsword', 'Grants Skill: Parry (implicit)\n+1 to maximum Sockets (implicit)', life), ['quality', 'runes'], ['Sockets: S S\n'], []],
  ['staff', 'Amulet', plain('Amulets', 'Jade Amulet', life), ['anoint'], ['Allocates Paragon'], ANOINTS.slice(1)],
  ['staff', 'Amulet', plain('Amulets', 'Stellar Amulet', `Can have 1 additional Instilled Modifier\n${life}`), ['anoint'], ANOINTS.slice(0, 2), ANOINTS.slice(2)],
  ['staff', 'Amulet', plain('Amulets', 'Stellar Amulet', `Can have 2 additional Instilled Modifiers\n${life}`), ['anoint'], ANOINTS.slice(0, 3), ANOINTS.slice(3)],
  ['staff', 'Amulet', plain('Amulets', 'Stellar Amulet', `${STRUGGLESCREAM}\n${life}`).replace('Rare', 'Unique'), ['anoint'], ANOINTS, []],
  ['secondSet', 'Weapon 1', plain(...HAMMER, life), ['quality', 'runes'], ['Quality: 12', `Rune: ${RUNE}\n`], [`Rune: ${RUNE}\nRune: ${RUNE}`]],
];
// [build, item, lines PoB does not read, same type in the other weapon set]
const READS = [
  ['finished', plain(...HAMMER, life, '20% increased Physical Damage'), undefined, undefined],
  ['finished', plain('Two Hand Maces', 'Massive Greathammer', `${NONSENSE} 1 (enchant)`, `${NONSENSE} 2 (rune)`, `${NONSENSE} 3 (implicit)`, `${life}\n${NONSENSE} 4`), [1, 2, 3, 4].map((n) => `${NONSENSE} ${n}`), undefined],
  ['finished', plain('One Hand Maces', 'Marauding Mace', life), undefined, true],
  ['finished', plain('Spears', 'Hardwood Spear', life), undefined, undefined],
  ['secondSet', plain('One Hand Maces', 'Marauding Mace', life), undefined, true],
  ['secondSet', plain(...HAMMER, life), undefined, undefined],
];
// [build, slot, item, what PoB does not read on what goes out]
const GOES_OUT = [
  ['finished', 'Belt', plain('Belts', 'Heavy Belt', life), [NONSENSE]],
  ['finished', 'Amulet', plain('Amulets', 'Jade Amulet', life), undefined], // a rare
  ['corrupted', 'Belt', plain('Belts', 'Heavy Belt', life), [NONSENSE]], // a foil unique
  ['offHand', 'Weapon 1', plain(...HAMMER, life), [NONSENSE]], // the shield goes out too
  ['offHand', 'Weapon 1', plain('One Hand Maces', 'Marauding Mace', life), undefined],
  ['offHand', 'Weapon 2', plain('Shields', 'Vaal Tower Shield', life), [NONSENSE]],
  ['offHand', 'Belt', plain('Belts', 'Heavy Belt', life), undefined], // a line of another version
  ['bothHands', 'Weapon 1', plain(...HAMMER, life), [`${NONSENSE} 1`, `${NONSENSE} 2`]],
  ['bothHands', 'Weapon 1', plain('One Hand Maces', 'Marauding Mace', life), [`${NONSENSE} 1`]],
];
let direct = 0;
{
  const host = new LuaHost(pobPath);
  host.boot();
  for (const [who, xml] of Object.entries(BUILDS)) {
    const file = path.join(dir, who + '-bridge.xml');
    fs.writeFileSync(file, xml);
    const before = host.dispatchBridge('load_build', { path: file, context: 'MAP' }).metrics;
    for (const [owner, slot, text, copied, has, hasNot] of MATCHES) {
      if (owner !== who) continue;
      const reply = host.dispatchBridge('match_worn', { slot, item_raw: text });
      const about = `${who}, ${slot}, ${text.replaceAll('\n', ' / ')}: ${JSON.stringify(reply)}`;
      assert.deepEqual([...Object.values(reply.copied ?? {})], copied, about);
      assert.equal(reply.item_raw === undefined, has === null, about);
      for (const words of has ?? []) assert.ok(reply.item_raw.includes(words), `${about} — falta ${words}`);
      for (const words of hasNot) assert.ok(!reply.item_raw?.includes(words), `${about} — sobra ${words}`);
      direct++;
      // Nothing is left to copy, and the text already has the final numbers.
      if (!reply.item_raw) continue;
      const again = host.dispatchBridge('match_worn', { slot, item_raw: reply.item_raw });
      assert.deepEqual([again.item_raw, Object.keys(again.copied).length], [reply.item_raw, 0], about);
    }
    for (const [owner, text, unread, other] of READS) {
      if (owner !== who) continue;
      const { item } = host.dispatchBridge('parse_item', { item_raw: text });
      assert.deepEqual([item.unread, item.other_weapon_set], [unread, other], text);
      direct++;
    }
    for (const [owner, slot, text, unread] of GOES_OUT) {
      if (owner !== who) continue;
      const [measured] = Object.values(host.dispatchBridge('evaluate_item_slots', { slots: [slot], item_raw: text }).slots);
      assert.deepEqual(measured.slot_item.unread, unread, `${who}, ${slot}, ${text}`);
      direct++;
    }
    host.dispatchBridge('unload_build', {});
    assert.deepEqual(host.dispatchBridge('load_build', { path: file, context: 'MAP' }).metrics, before, `${who}: a ponte não mexe no personagem`);
  }
  host.close();
}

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
  // Each engine holds half a gigabyte.
  await worker.shutdown();
}
fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
console.log(failed.length ? `\n${failed.length} de ${ran} casos falharam.` : `usar, vender ou deixar no motor do PoB2: ${ran} casos e ${direct} leituras OK`);
process.exit(failed.length ? 1 : 0);
