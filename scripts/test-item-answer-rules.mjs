// Rules of "Use, sell or leave?" that must hold for any item (item-check/item-worth.ts and item-answer.ts).
// The numbers are checked with small made-up ladders, so new Craft data does not break them; the Craft tables themselves
// are checked for what players look for on each piece. Texts, key presses and PoB: test-item-answer-card.mjs.
// Usage: npm run test:item-answer-rules
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fixtureText, loadFixtures, root, runner } from './item-fixtures.mjs';
import { SLUGS, classOf, craftItem, extraMod, craftTable, droppedItem, findMod, modLines, randomFrom, randomMods } from './fixtures/craft-items.mjs';

const { parseItem } = await import('../renderer/src/parser/item-parser.ts');
const { hasAnswer, itemWorth } = await import('../renderer/src/web/item-check/item-worth.ts');
const { itemAnswer, unmetNeeds } = await import('../renderer/src/web/item-check/item-answer.ts');
const { buildIndex, lineKey } = await import('../renderer/src/web/item-check/mod-tiers.ts');
// A class with only these modifiers.
const tableOfRows = (lists) => ({ index: buildIndex(lists), league: new Set(), sacrifice: buildIndex([]), dps: 0, bestDps: 0 });
const { worthTable } = await import('../renderer/src/web/item-check/item-worth-table.ts');
const { craftSlug } = await import('../renderer/src/web/item-check/mod-tiers-data.ts');
const { modifiersPage } = await import('../renderer/src/parser/item-parser.ts');
const { test, done } = runner('regras de usar, vender ou deixar');

const RANK = { no: 0, maybe: 1, yes: 2 };
const CORRUPTED = { lines: ['Corrupted'] };

// ---------- how much one modifier weighs ----------

// A ladder of `n` tiers of ten points each: T1 is the last one.
const ladder = (text, n, gen = 1) => Array.from({ length: n }, (_, i) => ({ fam: text, gen, lvl: i + 1, tags: [], en: text.replace('#', `(${i * 10 + 10}—${i * 10 + 19})`) }));
const LIFE = '+# to maximum Life';
const FIRE = '+#% to Fire Resistance';
const COLD = '+#% to Cold Resistance';
const LEVELS = '+# to Level of all Spell Skills';
const SPIRIT = '+# to Spirit';
// value of tier t in a ladder of n, at this roll (0..1 inside the tier)
const valueAt = (n, t, roll = 0.5) => (n - t) * 10 + 10 + Math.round(9 * roll);
const line = (text, value) => [[{ text: text.replace('#', String(value)) }]];
const mod = (text, n, tier, over = {}) => ({ kind: 'prefix', tier, tags: over.tags, lines: line(text, valueAt(n, tier, over.roll)), roll: over.roll, ...over });

const PADS = [
  [],
  // T4 of 8, T1 of 8 and a skill level T1: 1, 2 and 3 points, on any piece.
  [mod(COLD, 8, 4)],
  [mod(COLD, 8, 1)],
  [mod('+# to Level of all Trap Skills', 8, 1)],
];
const PAD_ROWS = [...ladder(COLD, 8, 2), ...ladder('+# to Level of all Trap Skills', 8)];
const itemOf = (itemClass, mods, over = {}) => ({ itemClass, rarity: 'Rare', name: 'Test Item', base: 'Thing', itemLevel: 80, attrs: [], properties: [], mods, corrupted: false, twiceCorrupted: false, sanctified: false, mirrored: false, unidentified: false, advanced: true, ...over });

// Points of a modifier, seen from outside: how much help it needs to reach "worth pricing" (sure) and "maybe" (at best).
function weight(itemClass, one, rows = []) {
  const index = rows === null ? null : tableOfRows([[...PAD_ROWS, ...rows]]);
  const worth = (pad) => itemWorth(itemOf(itemClass, [...PADS[pad], one]), index).worth;
  const sure = [0, 1, 2, 3].find((pad) => worth(pad) === 'yes');
  const best = [0, 1, 2].find((pad) => worth(pad) !== 'no');
  return { sure: sure === undefined ? 0 : 4 - sure, best: best === undefined ? 0 : 3 - best };
}
const sureOf = (...args) => weight(...args).sure;

test('os três pesos de apoio valem 1, 2 e 3', () => {
  const index = tableOfRows([PAD_ROWS]);
  const worth = (...pads) => itemWorth(itemOf('Rings', pads.flatMap((p) => PADS[p])), index).worth;
  assert.deepEqual([worth(1), worth(2), worth(3)], ['no', 'no', 'maybe']);
  assert.deepEqual([worth(1, 1), worth(1, 1, 1), worth(1, 1, 1, 1)], ['no', 'maybe', 'yes']);
  assert.deepEqual([worth(1, 2), worth(2, 2), worth(3, 1)], ['maybe', 'yes', 'yes']);
});

test('tier: do melhor até três quartos vale 2, até a metade vale 1, abaixo nada', () => {
  const points = (n) => Array.from({ length: n }, (_, i) => sureOf('Helmets', mod(FIRE, n, i + 1), ladder(FIRE, n))).join('');
  assert.equal(points(13), '2222111000000');
  assert.equal(points(10), '2221100000');
  assert.equal(points(8), '22110000');
  assert.equal(points(5), '22100', 'T2 de 5 está bem nos três quartos');
  assert.equal(points(3), '220', 'o segundo de três ainda é ótimo');
  assert.equal(points(2), '20', 'o último de dois é o pior');
});

test('modificador de um tier só: quem decide é a rolagem', () => {
  const one = (roll) => sureOf('Helmets', mod(FIRE, 1, 1, { roll }), ladder(FIRE, 1));
  assert.deepEqual([one(0), one(0.74), one(0.75), one(1)], [1, 1, 2, 2]);
  // A value that never changes is always at its best.
  const fixed = [{ fam: FIRE, gen: 1, lvl: 1, tags: [], en: '+10% to Fire Resistance' }];
  assert.equal(sureOf('Helmets', { kind: 'prefix', tier: 1, lines: line(FIRE, 10) }, fixed), 2);
});

test('nível de habilidade: metade de cima vale 3, o resto ainda vale', () => {
  const points = (text, n) => Array.from({ length: n }, (_, i) => sureOf('Wands', mod(text, n, i + 1), ladder(text, n))).join('');
  assert.equal(points(LEVELS, 5), '33321');
  assert.equal(points(LEVELS, 1), '3', 'um tier só');
  assert.equal(points(SPIRIT, 5), '33310');
  assert.equal(points(SPIRIT, 1), '3');
  assert.equal(points('#% increased Spirit', 5), '33310', 'cetro');
});

test('Spirit que divide o modificador com outra coisa vale menos', () => {
  const both = { ...mod('#% increased Spirit', 5, 1), lines: [...line('#% increased Spirit', valueAt(5, 1)), ...line('+# to maximum Mana', 30)] };
  assert.equal(sureOf('Sceptres', both, ladder('#% increased Spirit', 5)), 2);
  const levels = { ...mod(LEVELS, 5, 1), lines: [...line(LEVELS, valueAt(5, 1)), ...line('+# to maximum Mana', 30)] };
  assert.equal(sureOf('Wands', levels, ladder(LEVELS, 5)), 3, 'só com o Spirit');
});

test('precisão e todos os atributos ocupam espaço: no máximo 1', () => {
  const ACCURACY = '+# to Accuracy Rating';
  const accuracy = (tier) => sureOf('Bows', mod(ACCURACY, 8, tier, { tags: 'Attack' }), ladder(ACCURACY, 8));
  assert.deepEqual([1, 2, 3, 8].map(accuracy), [1, 1, 0, 0]);
  const ALL = '+# to all Attributes';
  const all = (tier) => sureOf('Rings', mod(ALL, 8, tier, { tags: 'Attribute' }), ladder(ALL, 8));
  assert.deepEqual([1, 2, 3, 8].map(all), [1, 1, 0, 0]);
  assert.equal(sureOf('Bows', mod('+# to Accuracy Rating per 10 Strength', 8, 1, { tags: 'Attack, Damage, Physical' }), ladder('+# to Accuracy Rating per 10 Strength', 8)), 2, 'só a linha inteira');
});

test('o que a peça não costuma querer: tier ótimo ainda deixa em dúvida, tier baixo não', () => {
  const STUN = '+# to Stun Threshold';
  const stun = (tier, over) => weight('Helmets', mod(STUN, 8, tier, over), ladder(STUN, 8));
  assert.deepEqual([1, 3, 6].map((t) => stun(t)), [{ sure: 0, best: 1 }, { sure: 0, best: 0 }, { sure: 0, best: 0 }]);
  // From the Abyss: too rare to tell who wants it.
  assert.deepEqual([1, 3, 6].map((t) => stun(t, { origin: 'desecrated' }).best), [2, 1, 0]);
  assert.deepEqual([1, 3, 6].map((t) => stun(t, { kind: 'desecrated' }).best), [2, 1, 0]);
});

test('duas linhas somadas numa só passam do melhor tier e valem mais do que ele', () => {
  const over = (text, value, n = 8) => weight('Helmets', { kind: 'prefix', lines: line(text, value) }, ladder(text, n));
  assert.deepEqual([over(FIRE, 89).sure, over(FIRE, 90).sure, over(FIRE, 160).sure], [2, 3, 3], 'T1 vai até 89');
  assert.deepEqual(over('+# to Stun Threshold', 120), { sure: 2, best: 3 }, 'mesmo sem ser o que a peça costuma querer');
  assert.equal(over('+# to Thing nobody knows', 500, 0).sure, 0, 'fora das tabelas não há o que comparar');
  assert.equal(over('#% to Curse Effect', -120).sure, 2, 'números negativos');
  // Two numbers: both have to be over.
  const HIT = 'Adds # to # Fire Damage';
  const rows = [{ fam: HIT, gen: 1, lvl: 1, tags: [], en: 'Adds (10—19) to (30—39) Fire Damage' }];
  const hit = (a, b) => weight('Bows', { kind: 'prefix', tags: 'Damage, Elemental, Fire, Attack', lines: [[{ text: `Adds ${a} to ${b} Fire Damage` }]] }, rows).sure;
  assert.deepEqual([hit(40, 80), hit(40, 35), hit(5, 80)], [3, 0, 0]);
  // Two ladders with the same text: over both of them.
  const two = [...ladder(FIRE, 8), ...ladder(FIRE, 12).map((r) => ({ ...r, fam: 'other' }))];
  const twice = (value) => weight('Helmets', { kind: 'prefix', lines: line(FIRE, value) }, two).sure;
  assert.deepEqual([twice(125), twice(140)], [2, 3]);
});

test('sem tier no texto: o tier sai do valor, pelas tabelas', () => {
  const copied = (value) => weight('Helmets', { kind: 'explicit', lines: line(FIRE, value) }, ladder(FIRE, 8)).sure;
  assert.deepEqual([85, 72, 65, 55, 20].map(copied), [2, 2, 1, 1, 0]);
  const single = (value) => weight('Helmets', { kind: 'explicit', lines: line(FIRE, value) }, ladder(FIRE, 1)).sure;
  assert.deepEqual([single(19), single(10)], [2, 1], 'a rolagem também sai das tabelas');
});

test('nível de habilidade sem tier no texto: +3 já é muito, +2 é pouco', () => {
  const levels = (n) => sureOf('Bows', { kind: 'suffix', lines: line('+# to Level of all Attack Skills', n) });
  assert.deepEqual([1, 2, 3, 5].map(levels), [1, 1, 3, 3]);
});

test('linha que as tabelas não conhecem deixa em dúvida só se a peça quer aquilo', () => {
  const unknown = (itemClass, text, over) => weight(itemClass, { kind: 'prefix', lines: line(text, 20), ...over });
  assert.deepEqual(unknown('Rings', '+#% to Shadow Resistance'), { sure: 0, best: 2 }, 'resistência é sempre procurada');
  assert.deepEqual(unknown('Rings', '#% increased Something Odd'), { sure: 0, best: 0 });
  assert.deepEqual(unknown('Rings', '#% increased Something Odd', { origin: 'desecrated' }), { sure: 0, best: 2 });
  const odd = { kind: 'prefix', lines: line('+#% to Shadow Resistance', 20) };
  const worth = (mods, index = tableOfRows([PAD_ROWS])) => itemWorth(itemOf('Rings', mods), index);
  assert.equal(worth([odd, ...PADS[2], ...PADS[2]]).worth, 'yes', 'não apaga o que os outros já valem');
  assert.equal(worth([odd], null).worth, 'no', 'e sem as tabelas também não quebra');
});

test('tabelas do Craft fora do ar: vale o tier do jogo, contando com uma escada de 8', () => {
  const points = (tier) => weight('Helmets', mod(FIRE, 8, tier), null).sure;
  assert.deepEqual([1, 2, 3, 4, 5, 8, 10].map(points), [2, 2, 1, 1, 0, 0, 0]);
});

test('tabela de outra base sem o modificador: conta menos, sem descartar', () => {
  const lone = (tier) => weight('Helmets', mod(LIFE, 8, tier, { tags: 'Life' }), []);
  assert.deepEqual([lone(1), lone(4), lone(7)], [{ sure: 1, best: 2 }, { sure: 1, best: 1 }, { sure: 0, best: 0 }]);
});

test('de um modificador com duas linhas conta a melhor, uma vez só', () => {
  const rows = [...ladder(FIRE, 8), ...ladder(LIFE, 8)];
  const both = (a, b) => ({ kind: 'suffix', tier: 1, tags: 'Life', lines: [...line(...a), ...line(...b)] });
  assert.equal(sureOf('Helmets', both([FIRE, 85], [LIFE, 85]), rows), 2);
  assert.equal(sureOf('Helmets', both(['+# to Stun Threshold', 5], [FIRE, 85]), rows), 2, 'em qualquer ordem');
  assert.equal(sureOf('Helmets', both([FIRE, 85], ['+# to Stun Threshold', 5]), rows), 2);
});

test('runa, implícito, encantamento e único não contam como modificador da peça', () => {
  for (const kind of ['rune', 'implicit', 'enchant', 'unique']) assert.deepEqual(weight('Helmets', { ...mod(FIRE, 8, 1), kind }, ladder(FIRE, 8)), { sure: 0, best: 0 }, kind);
  for (const kind of ['prefix', 'suffix', 'explicit', 'desecrated']) assert.equal(sureOf('Helmets', { ...mod(FIRE, 8, 1), kind }, ladder(FIRE, 8)), 2, kind);
});

test('runa ou implícito junto não tira a dúvida de quem tem dúvida', () => {
  const doubt = [{ ...mod('+# to Stun Threshold', 8, 1), kind: 'desecrated' }, ...PADS[1]];
  const index = tableOfRows([[...PAD_ROWS, ...ladder('+# to Stun Threshold', 8)]]);
  const view = (...more) => itemWorth(itemOf('Helmets', [...doubt, ...more]), index);
  for (const kind of ['rune', 'implicit']) assert.deepEqual([view({ ...mod(FIRE, 8, 8), kind }).worth, view({ ...mod(FIRE, 8, 8), kind }).unsure], ['maybe', true], kind);
  assert.equal(view().worth, 'maybe');
});

test('mágico copiado sem os detalhes: o melhor tier de qualquer coisa ainda deixa em dúvida', () => {
  const index = tableOfRows([[...PAD_ROWS, ...ladder('+# to Stun Threshold', 8)]]);
  const magic = (advanced) => itemWorth(itemOf('Helmets', [{ kind: 'explicit', lines: line('+# to Stun Threshold', 85) }], { rarity: 'Magic', advanced }), index).worth;
  assert.deepEqual([magic(false), magic(true)], ['maybe', 'no'], 'sem as etiquetas do jogo não dá para saber quem quer');
});

test('efeito raro vale sozinho, só escrito inteiro e só como modificador', () => {
  const effect = (text, kind = 'prefix') => sureOf('Helmets', { kind, lines: [[{ text }]] });
  for (const text of ['Immune to Chill', 'Cannot be Frozen', '+1 Prefix Modifier allowed', '+2 Suffix Modifiers allowed', '+30% to Maximum Quality']) {
    assert.equal(effect(text), 4, text);
    assert.deepEqual([effect(text, 'rune'), effect(text, 'implicit')], [0, 0], text);
  }
  for (const text of ['Allies are Immune to Chill', 'Cannot be Frozen while on Full Life', 'You Cannot be Frozen', 'Immune to Chill while on Low Life', '+10% to Maximum Quality of Flasks']) assert.equal(effect(text), 0, text);
});

// ---------- what else makes an item worth it ----------

const POOR = [mod('+# to maximum Mana', 8, 7, { tags: 'Mana' })];
const plainWorth = (over, mods = POOR) => itemWorth(itemOf('Helmets', mods, over), tableOfRows([[...PAD_ROWS, ...ladder('+# to maximum Mana', 8)]]));

test('encaixe a mais: conta pela classe ou pelo implícito da base', () => {
  const has = (itemClass, sockets, implicit) => itemWorth(itemOf(itemClass, implicit ? [{ kind: 'implicit', lines: [[{ text: implicit }]] }] : [], { sockets }), null).traits.includes('sockets');
  const most = { Boots: 1, Gloves: 1, Helmets: 1, Bucklers: 1, 'Body Armours': 2, Bows: 2, 'Two Hand Maces': 2 };
  for (const [itemClass, n] of Object.entries(most)) {
    assert.equal(has(itemClass, Array(n).fill('S').join(' ')), false, `${itemClass} com ${n}`);
    assert.equal(has(itemClass, Array(n + 1).fill('S').join(' ')), true, `${itemClass} com ${n + 1}`);
  }
  assert.equal(has('Rings', 'S'), false, 'anel não tem encaixe de runa');
  assert.equal(has('Boots', 'S S', 'Has 2 Sockets'), false);
  assert.equal(has('Boots', 'S', 'Has 1 Socket'), false);
  assert.equal(has('Boots', 'S S', 'Grants Skill: Has 2 Sockets of Time'), true, 'só a linha inteira');
  assert.equal(has('Boots', undefined), false);
  const rune = { kind: 'rune', lines: [[{ text: 'Has 3 Sockets' }]] };
  assert.deepEqual(itemWorth(itemOf('Helmets', [rune], { sockets: 'S S' }), null).traits, ['sockets'], 'texto de runa não muda a base');
});

const FIXED = [{ corrupted: true }, { mirrored: true }, { sanctified: true }];

test('qualidade: só acima de 20, e só em item que ainda dá para melhorar', () => {
  const traits = (over) => plainWorth(over).traits;
  assert.deepEqual([traits({ quality: 20 }), traits({ quality: 21 }), traits({})], [[], ['quality'], []]);
  for (const state of FIXED) assert.deepEqual(traits({ quality: 21, ...state }), [], JSON.stringify(state));
  assert.equal(plainWorth({ quality: 21 }).worth, 'yes');
});

test('fraturado: só o que vale 2 ou mais, em qualquer lugar da lista', () => {
  const fractured = (tier) => plainWorth({}, [...POOR, { ...mod(COLD, 8, tier), origin: 'fractured' }]);
  assert.deepEqual([fractured(1).traits, fractured(1).worth], [['fractured'], 'yes']);
  assert.deepEqual([fractured(4).traits, fractured(4).worth], [[], 'no'], 'mediano não');
  assert.deepEqual(plainWorth({}, [...POOR, mod(COLD, 8, 1)]).traits, [], 'ótimo sem fratura também não');
  // What a buyer wants from it is the rest of the craft.
  const over = (state) => plainWorth(state, [...POOR, { ...mod(COLD, 8, 1), origin: 'fractured' }]);
  for (const state of FIXED) assert.deepEqual([over(state).traits, over(state).mods, over(state).worth === 'yes'], [[], [1], false], JSON.stringify(state));
});

test('mágico: com nível 75 ou mais basta 3; abaixo disso, 4 como nos raros', () => {
  const index = tableOfRows([PAD_ROWS]);
  const magic = (itemLevel, ...pads) => itemWorth(itemOf('Helmets', pads.flatMap((p) => PADS[p]), { rarity: 'Magic', itemLevel }), index).worth;
  assert.deepEqual([magic(75, 3), magic(74, 3), magic(undefined, 3)], ['yes', 'maybe', 'maybe']);
  assert.deepEqual([magic(75, 2), magic(74, 2), magic(75, 1)], ['maybe', 'no', 'no']);
  assert.equal(magic(20, 3, 1), 'yes');
  assert.equal(itemWorth(itemOf('Helmets', PADS[3], { itemLevel: 82 }), index).worth, 'maybe', 'raro não ganha o desconto');
});

test('o que não dá para ver nunca vira "não vende"', () => {
  const why = (over, mods) => {
    const v = plainWorth(over, mods);
    return [v.worth, v.unsure];
  };
  assert.deepEqual(why({}), ['no', false]);
  for (const over of [{ veiled: 1 }, { mirrored: true }, { twiceCorrupted: true }, { sanctified: true }, { advanced: false }]) {
    assert.deepEqual(why(over), ['maybe', true], JSON.stringify(over));
    assert.deepEqual(why({ ...over, rarity: 'Magic' })[0], over.advanced === false ? 'no' : 'maybe', 'mágico ' + JSON.stringify(over));
    assert.deepEqual(why(over, PADS[3]), ['maybe', false], 'quase bom é "quase", não "em dúvida"');
    assert.deepEqual(why(over, [...PADS[3], ...PADS[1]]), ['yes', false]);
  }
  assert.deepEqual(why({ corrupted: true }), ['no', false], 'corrompido uma vez mostra tudo');
});

test('marca só os modificadores que contam, do melhor para o pior', () => {
  const index = tableOfRows([[...PAD_ROWS, ...ladder(FIRE, 8, 2), ...ladder('+# to maximum Mana', 8)]]);
  const view = itemWorth(itemOf('Helmets', [...POOR, ...PADS[1], ...PADS[3], mod(FIRE, 8, 1)]), index);
  assert.deepEqual([view.mods, view.worth], [[2, 3, 1], 'yes']);
  const close = itemWorth(itemOf('Helmets', [...PADS[1], ...PADS[2]]), index);
  assert.deepEqual([close.mods, close.worth, close.unsure], [[1, 0], 'maybe', false]);
  const poor = itemWorth(itemOf('Helmets', [...POOR, ...PADS[1]]), index);
  assert.deepEqual([poor.mods, poor.worth, poor.unsure, poor.traits], [[1], 'no', false, []]);
});

test('só equipamento e joia identificados, com a raridade escrita inteira', () => {
  const answers = (over) => hasAnswer(itemOf('Rings', [], over));
  assert.deepEqual(['Magic', 'Rare', 'Unique'].map((rarity) => answers({ rarity })), [true, true, true]);
  assert.deepEqual(['Normal', 'Currency', 'Gem', '', 'Unique Item', 'Not Rare'].map((rarity) => answers({ rarity })), Array(6).fill(false));
  assert.equal(answers({ unidentified: true }), false);
  // Same names the game writes; "Shields" is what an old copy still has.
  assert.ok(hasAnswer(itemOf('Shields', [])));
  for (const c of ['Waystones', 'Maps', 'Tablet', 'Relics', 'Charms', 'Life Flasks', 'Mana Flasks', 'Skill Gems', 'Map Fragments', 'Stackable Currency', '']) assert.equal(hasAnswer(itemOf(c, [])), false, c);
});

// ---------- the Craft tables of the app ----------

const worthOf = (slug, mods, over = {}) => {
  const item = parseItem(craftItem(slug, mods, over));
  return itemWorth(item, over.tables === false ? null : craftTable(slug).worth);
};

test('toda classe do Craft responde e acha a própria tabela', () => {
  assert.ok(SLUGS.length >= 60, String(SLUGS.length));
  for (const slug of SLUGS) {
    const { ladders } = craftTable(slug);
    const item = parseItem(craftItem(slug, [{ ladder: ladders[0], tier: 1, roll: 1 }]));
    assert.ok(hasAnswer(item), slug);
    if (!/_str_dex_int$/.test(slug)) assert.equal(craftSlug(modifiersPage(item)), slug);
  }
});

test('em toda classe, quatro modificadores do melhor tier que servem na peça valem um preço', () => {
  for (const slug of SLUGS) {
    const good = craftTable(slug).ladders.map((ladder) => ({ ladder, tier: 1, roll: 1 })).filter((m) => worthOf(slug, [m]).mods.length);
    const families = new Map(good.map((m) => [m.ladder[0].fam, m]));
    assert.ok(families.size >= 6, `${slug}: só ${families.size} contam`);
    const isSpeed = (m) => /increased Movement Speed/.test(m.ladder[0].en);
    assert.equal(worthOf(slug, [...families.values()].sort((a, b) => isSpeed(b) - isSpeed(a)).slice(0, 4)).worth, 'yes', slug);
  }
});

// What players look for on each piece, in its best tier, whatever tags the game gives it.
const WANTED = {
  Amulets: [/Level of all Spell Skills/, /Level of all Melee Skills/, /Level of all Skills/, /to Spirit/, /Critical Damage Bonus/, /increased maximum Energy Shield/, /Rarity of Items/, /Skill Speed/, /to maximum Life/, /Cast Speed/, /all Elemental Resistances/, /all Attributes/],
  Rings: [/Fire Resistance/, /Chaos Resistance/, /to maximum Life/, /Rarity of Items/, /Lightning damage to Attacks/, /Cast Speed/, /Skill Speed/, /all Attributes/],
  Belts: [/Fire Resistance/, /to maximum Life/, /to Armour/],
  Boots_dex: [/Movement Speed/, /Cold Resistance/, /to maximum Life/, /Rarity of Items/, /Evasion Rating/],
  Boots_int: [/Movement Speed/, /maximum Energy Shield/, /^\(.*increased Energy Shield$/],
  Gloves_str: [/^\(.*increased Armour$/, /to Armour/, /Attack Speed/, /Physical Damage to Attacks/, /Level of all Melee Skills/],
  Gloves_dex: [/^\(.*increased Evasion Rating$/, /^\+.*to Evasion Rating/, /Critical Hit Chance/],
  Gloves_int: [/^\(.*increased Energy Shield$/, /maximum Energy Shield/, /Cast Speed|Critical Damage/],
  Gloves_str_dex: [/increased Armour and Evasion$/],
  Gloves_str_int: [/increased Armour and Energy Shield$/],
  Gloves_dex_int: [/increased Evasion and Energy Shield$/],
  Helmets_int: [/Level of all Minion Skills/, /Critical Hit Chance/, /Rarity of Items/, /maximum Energy Shield/, /Spirit Reservation Efficiency/],
  Helmets_str: [/Critical Hit Chance/, /to maximum Life/],
  Helmets_dex_int: [/Critical Damage Bonus/],
  Body_Armours_int: [/to Spirit/, /to maximum Life/, /increased Energy Shield$/, /Spirit Reservation Efficiency/],
  Tower_Shields: [/Block chance/i, /to Maximum Fire Resistance/, /all Maximum Elemental Resistances/, /to maximum Life/],
  Crest_Shields: [/Block chance/i, /maximum Energy Shield/],
  Targes: [/Block chance/i],
  Bucklers: [/Block chance/i, /Evasion Rating/],
  Foci: [/more Spell Damage/, /Level of all Spell Skills/, /maximum Energy Shield/, /increased Energy Shield$/, /Cast Speed/, /Critical Hit Chance for Spells/],
  Wands: [/more Spell Damage/, /Level of all Fire Spell Skills/, /Cast Speed/, /as Extra Cold Damage/],
  Staves: [/more Spell Damage/, /Level of all Spell Skills/, /Cast Speed/],
  Sceptres: [/increased Spirit$/, /Presence deal .*increased Damage/, /Presence deal .*added Attack Fire Damage/, /Presence have .*Attack Speed/, /Presence have .*Critical Hit Chance/, /Level of all Minion Skills/],
  Bows: [/increased Physical Damage$/, /Adds .* Lightning Damage/, /Level of all Projectile Skills/, /Attack Speed/, /Critical Damage Bonus/, /additional Projectile/],
  Crossbows: [/increased Physical Damage$/, /Attack Speed/],
  Quarterstaves: [/increased Physical Damage$/, /Level of all Melee Skills/],
  Quivers: [/Attack Speed/, /Critical Hit Chance for Attacks/, /Level of all Projectile Skills/, /Damage with Bow Skills/],
  Sapphire: [/increased maximum Energy Shield$/, /faster start of Energy Shield Recharge/, /Critical Damage Bonus/, /increased Attack and Cast Speed/, /Cast Speed/],
  Emerald: [/increased Attack Speed$/, /Critical Damage Bonus/],
  Ruby: [/Maximum Fire Resistance/, /Attack Damage$/],
  'Time-Lost_Sapphire': [/^Small .*increased maximum Energy Shield/, /^Notable .*faster start of Energy Shield/, /^Notable .*Cast Speed$/],
  'Time-Lost_Emerald': [/^Notable .*grant .*increased Attack Speed$/],
};
// What nobody pays for, even in the best tier. A few are only "in doubt", never "worth pricing".
const FILLERS = {
  Rings: [/to maximum Mana/, /Mana Regeneration Rate$/, /Life Regeneration per second/, /Mana per enemy killed/, /to Accuracy Rating/],
  Boots_str: [/Attribute Requirements/, /Freeze Duration/, /to Stun Threshold$/, /Life Regeneration/],
  Body_Armours_str: [/Thorns/, /Attribute Requirements/, /Stun Threshold$/, /Bleeding/],
  Belts: [/Thorns/, /Charm Charges/, /Flask Charges/, /Stun Threshold$/],
  Wands: [/Life per enemy killed/, /Mana Regeneration Rate/, /to maximum Mana$/, /Attribute Requirements/],
  Bows: [/Mana per enemy killed/, /Attribute Requirements/, /as Mana$/],
  Tower_Shields: [/^\+.*to Stun Threshold$/, /Attribute Requirements/, /Thorns/, /to Strength$/],
  Bucklers: [/^\+.*to Stun Threshold$/, /Attribute Requirements/, /Parried Debuff Duration/],
  Foci: [/Energy Shield Recharge Rate/, /to maximum Mana$/, /Mana Regeneration Rate/],
  Ruby: [/Bleeding Duration/, /Knockback/, /Stun Threshold/, /increased Block chance/],
};

test('em cada peça conta o que os jogadores procuram', () => {
  for (const [slug, list] of Object.entries(WANTED)) {
    for (const pattern of list) assert.deepEqual(worthOf(slug, [findMod(slug, pattern, 1, 1)]).mods, [0], `${slug}: ${pattern}`);
  }
});

test('o que ninguém procura não conta nem no melhor tier', () => {
  for (const [slug, list] of Object.entries(FILLERS)) {
    for (const pattern of list) assert.deepEqual(worthOf(slug, [findMod(slug, pattern, 1, 1)]).mods, [], `${slug}: ${pattern}`);
    const all = list.map((pattern) => findMod(slug, pattern, 1, 1));
    assert.notEqual(worthOf(slug, all).worth, 'yes', `${slug} só com enchimento`);
    assert.equal(worthOf(slug, list.map((pattern) => ({ ...findMod(slug, pattern, 1, 0), tier: findMod(slug, pattern).ladder.length }))).worth === 'yes', false, slug);
  }
});

test('corrupção forte no que ninguém procura não conta', () => {
  const FILL = { Amulets: [/to Strength$/, /Charms gain/, /as Mana$/], Body_Armours_str: [/Thorns/, /Attribute Requirements/], Boots_dex: [/Slowing Potency/, /Stun Threshold/], Belts: [/to Dexterity$/] };
  for (const [slug, list] of Object.entries(FILL)) {
    const rows = list.map((pattern) => extraMod(craftTable(slug).extra.find((r) => r.source === 'sacrifice' && pattern.test(r.en))));
    const v = worthOf(slug, rows, CORRUPTED);
    assert.deepEqual([v.worth, v.mods], ['no', []], slug);
  }
});

// Every modifier of the game that counts, with its points at the best tier and roll, and where: a weight moved in the rules or in the
// price check shows here as the list of what changed. Modifiers that new Craft data adds or takes away don't fail it.
const LIST = path.join(root, 'scripts', 'fixtures', 'mods-que-contam.txt');
function whatCounts() {
  const found = new Map();
  const known = new Set();
  const classes = Map.groupBy(SLUGS, classOf);
  for (const slug of SLUGS) {
    const { ladders, extra } = craftTable(slug);
    const judge = (name, mod, over) => {
      const place = `${slug} ${name}`;
      if (known.has(place)) return;
      known.add(place);
      // Boots sell only with movement speed.
      const good = (v) => v.worth === 'yes' || v.note === 'slow';
      const [one, two] = [1, 2].map((n) => worthOf(slug, Array(n).fill(mod), over));
      if (!one.mods.length) return;
      const row = `${good(one) ? 4 : one.worth === 'maybe' && !one.unsure ? 3 : good(two) ? 2 : 1} | ${name}`;
      (found.get(row) ?? found.set(row, new Set()).get(row)).add(slug);
    };
    const nameOf = (text) => text.split('\n').map(lineKey).join(' / ');
    for (const l of ladders) judge((l[0].desecrated ? 'abyss: ' : '') + nameOf(l[0].en), { ladder: l, tier: 1, roll: 1 });
    for (const row of extra) judge(`${row.source}: ${nameOf(row.en)}`, extraMod(row), row.corrupts ? CORRUPTED : {});
  }
  // The class alone when all its lists agree.
  const places = (slugs) => [...classes].flatMap(([name, all]) => (all.every((s) => slugs.has(s)) ? [name] : all.filter((s) => slugs.has(s))));
  return { known, classes, rows: [...found].map(([row, slugs]) => `${row} | ${places(slugs).join(', ')}`).sort() };
}

test('quanto conta cada modificador do jogo, em cada peça, é o que está na lista conferida', () => {
  const { known, classes, rows } = whatCounts();
  if (process.argv.includes('--atualizar')) fs.writeFileSync(LIST, rows.join('\n') + '\n');
  const each = (list) => new Map(list.flatMap((row) => ((parts) => parts[2].split(', ').flatMap((c) => classes.get(c) ?? [c]).map((slug) => [`${slug} ${parts[1]}`, parts[0]]))(row.split(' | '))));
  const [now, before] = [each(rows), each(fs.readFileSync(LIST, 'utf8').trim().split(/\r?\n/))];
  const changed = [...before].filter(([place, points]) => known.has(place) && now.get(place) !== points).map(([place, points]) => `${place}: ${points} -> ${now.get(place) ?? 0}`);
  assert.ok(before.size > 1500, String(before.size));
  assert.deepEqual(changed, [], 'se a mudança é de propósito: npm run test:item-answer-rules -- --atualizar');
});

// Many different items, always the same ones.
const random = randomFrom(20261225);
const sample = SLUGS.flatMap((slug) => Array.from({ length: 10 }, () => ({ slug, mods: randomMods(slug, random) })));
const shown = ({ slug, mods }, plain) => slug + '\n    ' + mods.map((m) => modLines(m, plain).replace(/\n/g, ' ')).join('\n    ');

test('a ordem dos modificadores não muda a resposta', () => {
  for (const it of sample) {
    const [a, b] = [worthOf(it.slug, it.mods), worthOf(it.slug, [...it.mods].reverse())];
    const n = it.mods.length - 1;
    assert.deepEqual([b.worth, b.unsure, b.traits, b.mods.map((at) => n - at).sort()], [a.worth, a.unsure, a.traits, [...a.mods].sort()], shown(it));
  }
});

test('tier melhor, rolagem melhor ou um modificador a mais nunca pioram a resposta', () => {
  for (const it of sample) {
    const before = worthOf(it.slug, it.mods);
    const notWorse = (mods, what) => {
      const after = worthOf(it.slug, mods);
      // "Can't tell" may become "no" once it can.
      assert.ok(RANK[after.worth] >= RANK[before.worth] || (before.unsure && after.worth === 'no'), `${what}: ${before.worth} virou ${after.worth}\n    ${shown(it)}`);
    };
    it.mods.forEach((m, i) => {
      const change = (over) => it.mods.map((x, k) => (k === i ? { ...m, ...over } : x));
      if (m.tier > 1) notWorse(change({ tier: m.tier - 1 }), `tier ${m.tier} → ${m.tier - 1} na linha ${i}`);
      notWorse(change({ roll: 1 }), `rolagem no máximo na linha ${i}`);
      if (it.mods.length > 1) assert.ok(RANK[worthOf(it.slug, it.mods.filter((_, k) => k !== i)).worth] <= RANK[before.worth], `sem a linha ${i} vale mais: ${shown(it)}`);
    });
  }
});

test('raro copiado sem os detalhes nunca é "não vende"', () => {
  for (const it of sample) assert.notEqual(worthOf(it.slug, it.mods, { plain: true }).worth, 'no', shown(it, true));
});

test('sem as tabelas, um item só com os melhores tiers tem a mesma resposta', () => {
  let checked = 0;
  for (const it of sample) {
    const mods = it.mods.filter((m) => m.ladder.length > 1).map((m) => ({ ...m, tier: 1 }));
    if (!mods.length) continue;
    checked++;
    assert.equal(worthOf(it.slug, mods, { tables: false }).worth, worthOf(it.slug, mods).worth, shown({ ...it, mods }));
  }
  assert.ok(checked > 400, String(checked));
});

test('o que vale um preço é minoria: nem tudo o que cai pode ser "vale ver o preço"', () => {
  const share = (tierOf) => {
    const list = sample.map((it) => worthOf(it.slug, it.mods.map((m) => ({ ...m, tier: tierOf(m.ladder.length) }))));
    return ['yes', 'maybe', 'no'].map((w) => list.filter((v) => v.worth === w).length / list.length);
  };
  const low = share((n) => n);
  assert.ok(low[0] < 0.1, `piores tiers: ${low}`);
  const top = share(() => 1);
  assert.ok(top[0] > 0.5 && top[2] < 0.2, `melhores tiers: ${top}`);
});

// ---------- real items ----------

const fixtures = loadFixtures();
const tableOf = (item) => {
  const slug = craftSlug(modifiersPage(item));
  return SLUGS.includes(slug) ? craftTable(slug).worth : null;
};
const REAL = [
  ['items/breach-ring.txt', 'no', [], [], 'o melhor tier dele é Força e regeneração de mana'],
  ['items/snare-trap-cannot-use.txt', 'no', [], [], 'tiers do meio para baixo numa arma de nível 53'],
  ['items/obsidian-dagger-ambush-bleed.txt', 'no', [2], [], 'dano físico mediano e mais nada'],
  ['items/warmonger-bow-reduced-attr.txt', 'maybe', [0], [], 'mágico de nível alto com um só modificador ótimo'],
  ['items/trarthan-cannon.txt', 'yes', [3, 5], [], 'dano físico bom com +3 de nível'],
  ['items/oracular-focus-more-spell-damage.txt', 'yes', [4, 0, 2, 3], [], 'dano de feitiço, crítico, velocidade e resistência'],
  ['items/behemoth-suit-rune-res.txt', 'yes', [2, 3, 4, 7], [], 'defesa ótima três vezes; a runa de resistência não conta'],
  ['items/obliterator-bow.txt', 'yes', [3, 4, 5, 7, 6, 8], ['dps', 'fractured'], 'arco de topo com o melhor dano físico fraturado'],
  ['items/tiara-unrevealed-prefix.txt', 'yes', [0, 2, 4], ['sockets', 'quality'], 'um encaixe a mais e qualidade acima de 20'],
];

test('itens reais: a resposta e o que a explica', () => {
  for (const [name, worth, mods, traits, why] of REAL) {
    const item = parseItem(fixtureText(fixtures, name));
    const view = itemWorth(item, tableOf(item));
    assert.deepEqual([view.worth, view.mods, view.traits], [worth, mods, traits], `${name}: ${why}`);
  }
});

// ---------- what the tiers alone don't tell ----------

const JUNK = ['{ Prefix Modifier "X" (Tier: 9) — Mana }\n+40(35-44) to maximum Mana', '{ Suffix Modifier "X" (Tier: 7) — Attribute }\n+10(9-12) to Intelligence'];
const corruption = (line, tags = '') => `{ Corruption Enhancement${tags && ' — ' + tags} }\n${line}`;
// "no", "maybe" or "yes", with "?" when it is a doubt and the note after a colon.
const saidOf = (slug, mods, over) => {
  const v = worthOf(slug, mods, over);
  return v.worth + (v.unsure ? '?' : '') + (v.note ? ':' + v.note : '');
};

test('o que uma corrupção dá conta: níveis, cargas e flechas em qualquer valor; o resto só no valor da Orb of Sacrifice', () => {
  const life = (slug) => findMod(slug, /to maximum Life$/, 1);
  const both = (slug, line, tags) => [saidOf(slug, [corruption(line, tags), ...JUNK], CORRUPTED), saidOf(slug, [corruption(line, tags), life(slug), JUNK[1]], CORRUPTED)];
  assert.deepEqual(both('Amulets', '+2 to Level of all Skills', 'Gem'), ['maybe', 'yes']);
  assert.deepEqual(both('Amulets', '+1 to Level of all Skills', 'Gem'), ['no', 'yes']);
  assert.deepEqual(both('Helmets_int', '+2 to Level of all Minion Skills', 'Minion, Gem'), ['maybe', 'yes']);
  assert.deepEqual(both('Helmets_int', '+1 to Maximum Power Charges'), ['no', 'yes']);
  assert.deepEqual([both('Helmets_int', '+45(40-50) to Spirit')[1], both('Helmets_int', '+25(20-30) to Spirit')[1]], ['yes', 'maybe']);
  assert.deepEqual([both('Rings', '30(25-35)% increased Rarity of Items found')[1], both('Rings', '12(10-15)% increased Rarity of Items found')[1]], ['yes', 'no']);
  assert.deepEqual([both('Body_Armours_int', '+2% to all Maximum Elemental Resistances')[1], both('Body_Armours_int', '+1% to all Maximum Elemental Resistances')[1]], ['yes', 'maybe']);
  const bow = (line) => saidOf('Bows', [corruption(line, 'Attack'), findMod('Bows', /increased Physical Damage$/, 2), JUNK[1]], CORRUPTED);
  assert.deepEqual([bow('Bow Attacks fire 1 additional Arrows'), bow('Bow Attacks fire 2 additional Arrows')], ['yes', 'yes']);
  assert.equal(saidOf('Crossbows', [corruption('Loads an additional bolt'), findMod('Crossbows', /increased Physical Damage$/, 2)], CORRUPTED), 'yes');
  // What an ordinary corruption gives every day changes nothing, and neither do runes and anointments.
  for (const line of ['+22(20-25) to maximum Mana', '+12(10-15) to Strength', '+22(20-25)% to Fire Resistance', '+35(30-40) to maximum Life']) assert.equal(saidOf('Belts', [corruption(line, 'Life'), ...JUNK], CORRUPTED), 'no', line);
  assert.equal(saidOf('Amulets', ['{ Enhancement }\nAllocates Paragon', life('Amulets'), JUNK[1]]), 'no');
  const blind = (line) => saidOf('Helmets_int', [corruption(line), life('Helmets_int')], { ...CORRUPTED, tables: false });
  assert.deepEqual([blind('+45(40-50) to Spirit'), blind('+12(10-15) to Strength')], ['maybe?', 'no'], 'sem as tabelas não dá para saber de qual corrupção veio');
});

test('toda linha de corrupção do Craft: a da Orb of Sacrifice nunca vale menos que a comum', () => {
  let better = 0;
  for (const slug of SLUGS) {
    const { extra } = craftTable(slug);
    const best = (r) => corruption(r.en.replace(/\(([\d.-]+)—([\d.-]+)\)/g, '$2($1-$2)'));
    const good = craftTable(slug).ladders.map((ladder) => ({ ladder, tier: 1, roll: 1 })).find((m) => worthOf(slug, [m]).mods.length);
    const points = (r) => ['no', 'maybe', 'yes'].indexOf(worthOf(slug, [best(r), good], CORRUPTED).worth);
    for (const big of extra.filter((r) => r.source === 'sacrifice')) {
      const small = extra.find((r) => r.source === 'corrupted' && lineKey(r.en) === lineKey(big.en));
      if (!small) continue;
      assert.ok(points(big) >= points(small), `${slug}: ${big.en}`);
      better += points(big) > points(small);
    }
  }
  assert.ok(better > 20, String(better));
});

test('bota sem velocidade de movimento não passa de "talvez", e o card diz por quê', () => {
  const boots = (...mods) => saidOf('Boots_dex', mods.map(([re, tier]) => findMod('Boots_dex', re, tier)));
  const [LIFE1, COLD2, FIRE2] = [[/to maximum Life$/, 1], [/Cold Resistance/, 2], [/Fire Resistance/, 2]];
  const speed = (tier) => [/increased Movement Speed/, tier];
  assert.deepEqual([boots(LIFE1, COLD2), boots(LIFE1, COLD2, FIRE2), boots(speed(6), COLD2, FIRE2), boots(speed(4), COLD2, FIRE2)], Array(4).fill('maybe:slow'));
  assert.deepEqual([boots(speed(2), COLD2), boots(speed(3), LIFE1, COLD2)], ['yes', 'yes']);
  const plain = ['Boots', { lines: ['Sockets: S S'] }];
  assert.equal(worthOf('Boots_dex', JUNK, plain[1]).worth, 'yes', 'encaixe a mais é base para criar');
  assert.equal(saidOf('Boots_dex', ['{ Suffix Modifier "X" (Tier: 1) }\nImmune to Chill']), 'yes', 'efeito raro vale sozinho');
  assert.equal(saidOf('Boots_dex', [findMod('Boots_dex', /to maximum Life$/, 1), corruption('12(10-15)% increased Movement Speed', 'Speed')], CORRUPTED), 'yes', 'a da corrupção também conta');
  assert.equal(saidOf('Gloves_dex', [findMod('Gloves_dex', /to maximum Life$/, 1), findMod('Gloves_dex', /Cold Resistance/, 2)]), 'yes', 'só nas botas');
});

test('encaixe a mais em item que não muda mais só ajuda o que já é bom', () => {
  for (const state of ['Mirrored', 'Sanctified']) assert.deepEqual(worthOf('Gloves_int', JUNK, { lines: ['Sockets: S S', state] }).traits, [], state);
  const over = { lines: ['Sockets: S S', 'Corrupted'] };
  assert.deepEqual([saidOf('Gloves_int', JUNK, over), worthOf('Gloves_int', JUNK, over).traits], ['no', []]);
  const three = [findMod('Gloves_int', /to maximum Life$/, 1), findMod('Gloves_int', /Cold Resistance/, 4)];
  assert.deepEqual([saidOf('Gloves_int', three, { lines: ['Corrupted'] }), saidOf('Gloves_int', three, over)], ['maybe', 'yes']);
  assert.deepEqual(worthOf('Gloves_int', JUNK, { lines: ['Sockets: S S'] }).traits, ['sockets']);
  // Two short swords come with one more.
  const sword = (sockets) => itemWorth(itemOf('One Hand Swords', [{ kind: 'implicit', lines: [[{ text: '+1 to maximum Sockets' }]] }], { sockets }), null).traits;
  assert.deepEqual([sword('S S'), sword('S S S')], [[], ['sockets']]);
});

test('modificador que só existe pelas mecânicas da liga nunca é "não vende"', () => {
  let seen = 0;
  for (const slug of SLUGS) {
    const { worth, extra, ladders } = craftTable(slug);
    // The two worst things that this piece can roll.
    const filler = ladders.map((ladder) => ({ ladder, tier: ladder.length, roll: 0 })).filter((m) => !worthOf(slug, [m]).mods.length && worthOf(slug, [m]).worth === 'no').sort((a, b) => b.ladder.length - a.ladder.length).slice(0, 2);
    for (const r of extra.filter((x) => !['corrupted', 'sacrifice'].includes(x.source))) {
      const text = `{ ${r.gen === 1 ? 'Prefix' : 'Suffix'} Modifier "X" }\n${r.en.replace(/\(([\d.-]+)—([\d.-]+)\)/g, '$1($1-$2)')}`;
      const rare = parseItem(craftItem(slug, [text])).mods.some((m) => m.lines.some((l) => worth.league.has(lineKey(l.map((p) => p.text ?? p.shown).join('')))));
      if (['alloy', 'essence'].includes(r.source)) assert.ok(!rare, `${slug}: ${r.en} também vem de ${r.source}, que todos conhecem`);
      if (!rare) continue;
      seen++;
      assert.notEqual(worthOf(slug, [text, ...filler]).worth, 'no', `${slug}: ${r.en}`);
    }
    assert.equal(worthOf(slug, filler).worth, 'no', slug);
  }
  assert.ok(seen > 250, String(seen));
});

test('anel e cinto de lacaios da Genesis Tree: os melhores tiers valem um preço', () => {
  const ring = (...lines) => saidOf('Rings', lines.map(([kind, tags, line]) => `{ ${kind} Modifier "X" (Tier: 1) — ${tags} }\n${line}`));
  assert.equal(ring(['Prefix', 'Damage, Minion', 'Minions deal 31(28-31)% increased Damage'], ['Suffix', 'Attack, Caster, Speed, Minion', 'Minions have 10(9-10)% increased Attack and Cast Speed']), 'yes');
  assert.equal(saidOf('Belts', ['{ Suffix Modifier "X" (Tier: 1) — Minion, Gem }\n+2 to Level of all Minion Skills', findMod('Belts', /to maximum Life$/, 1)]), 'yes');
});

test('joia Time-Lost: raio grande e efeito dos notáveis são o que ela vende', () => {
  const jewel = (radius, effect) => saidOf('Time-Lost_Diamond', [`{ Prefix Modifier "X" (Tier: 1) }\nUpgrades Radius to ${radius}`, `{ Suffix Modifier "X" (Tier: 1) }\n${effect}(16-24)% increased Effect of Notable Passive Skills in Radius`]);
  assert.deepEqual([jewel('Large', 24), jewel('Large', 16), jewel('Medium', 24), jewel('Medium', 16)], ['yes', 'maybe', 'maybe', 'no']);
});

test('escada de poucos tiers: o último ainda conta quando todos o querem', () => {
  const pair = (slug, prized, tier, other, otherTier) => saidOf(slug, [findMod(slug, prized, tier), findMod(slug, other, otherTier)]);
  assert.equal(pair('Tower_Shields', /all Maximum Elemental Resistances/, 2, /to maximum Life$/, 2), 'maybe');
  assert.equal(pair('Wands', /Spell Skills to fire 2 additional/, 2, /more Spell Damage/, 2), 'maybe');
  assert.equal(pair('Tower_Shields', /Maximum Fire Resistance/, 3, /to maximum Life$/, 2), 'maybe');
  // The same wherever the game has them, and not for a modifier like any other.
  const last = (re) => SLUGS.flatMap((slug) => craftTable(slug).ladders.filter((l) => l.length > 1 && re.test(l[0].en)).map((ladder) => [slug, worthOf(slug, [{ ladder, tier: ladder.length }]).mods.length]));
  for (const re of [/to Maximum (Fire|Cold|Lightning) Resistance$/, /to Maximum Chaos Resistance$/, /Surpassing chance to fire an additional Projectile$/, /^\+.* to maximum number of Elemental Infusions$/, /Spell Skills to fire 2 additional Projectiles$/]) {
    const all = last(re);
    assert.ok(all.length && all.every(([, counts]) => counts === 1), `${re}: ${all}`);
  }
  assert.ok(last(/to (Fire|Cold|Lightning) Resistance$/).every(([, counts]) => counts === 0));
});

test('o que poucos procuram não faz preço nem somado', () => {
  const only = (slug, ...list) => saidOf(slug, list.map(([re, tier]) => findMod(slug, re, tier)));
  assert.equal(only('Belts', [/to Armour/, 3], [/Flask Life Recovery rate/, 3], [/Fire Resistance/, 4]), 'no');
  assert.equal(only('Belts', [/to Armour/, 1], [/Flask Life Recovery rate/, 1]), 'no');
  assert.equal(only('Belts', [/to maximum Life$/, 1], [/Fire Resistance/, 1]), 'yes');
  assert.equal(only('Bows', [/to Accuracy Rating$/, 2], [/Physical Damage as Life/, 2]), 'no');
  assert.equal(saidOf('Ruby', ['{ Prefix Modifier "X" (Tier: 1) — Damage, Fire }\n10(5-15)% increased Fire Damage', '{ Suffix Modifier "X" (Tier: 1) — Attack }\nGain 1 Rage on Melee Hit']), 'no', 'valor fixo não é rolagem boa');
});

test('escudo grande e amuleto: a defesa que os personagens fortes usam', () => {
  assert.equal(saidOf('Tower_Shields', [findMod('Tower_Shields', /additional Physical Damage Reduction/, 1), findMod('Tower_Shields', /to maximum Life$/, 1)]), 'yes');
  assert.deepEqual(worthOf('Amulets', [findMod('Amulets', /increased Global Armour, Evasion and Energy Shield/, 1, 1)]).mods, [0]);
});

test('base que vende sozinha: talvez, com o motivo; nunca corrompida', () => {
  const names = new Set(SLUGS.flatMap((slug) => craftTable(slug).bases.map((b) => b.name)));
  const list = ['Dusk Ring', 'Gloam Ring', 'Penumbra Ring', 'Tenebrous Ring', 'Dusk Amulet', 'Gloam Amulet', 'Penumbra Amulet', 'Tenebrous Amulet', 'Twisted Amulet', 'Distorted Amulet', 'Absent Amulet', 'Portent Amulet', 'Lament Amulet', 'Corona Amulet', 'Refined Breach Ring', 'Grasping Ring', 'Vitalic Ring', 'Mnemonic Ring', 'Kinetic Ring', 'Biostatic Ring', 'Oneiric Ring', 'Grasping Mail', 'Stalking Belt', 'Invoking Belt', 'Sinew Belt', 'Forking Belt'];
  for (const base of list) {
    assert.ok(names.has(base), `${base} não existe mais nas tabelas`);
    const itemClass = /Mail/.test(base) ? 'Body Armours' : base.split(' ').at(-1) + 's';
    const said = (over) => itemWorth(itemOf(itemClass, POOR, { base, ...over }), null);
    assert.deepEqual([said().worth, said().note, said().unsure, said({ corrupted: true }).worth], ['maybe', 'base', false, 'no'], base);
  }
  for (const base of ['Breach Ring', 'Stellar Amulet', 'Heavy Belt', 'Dusk Ring of Life']) assert.equal(itemWorth(itemOf('Rings', POOR, { base }), null).worth, 'no', base);
});

// ---------- the damage of a weapon ----------

const weapon = (itemClass, { physical, elemental, element = 'Elemental', speed = 1.2, quality = 0, mods = [], over = {} }, best = 100) => {
  const properties = [['Physical Damage', physical], [element + ' Damage', elemental], ['Attacks per Second', speed]].flatMap(([label, value]) => (value ? [{ label, value: String(value) }] : []));
  return itemWorth(itemOf(itemClass, mods, { properties, quality, ...over }), { ...tableOfRows([]), dps: best, bestDps: best * 1.5 });
};

test('arma: três vezes o dano da melhor base da classe já vale um preço, com qualquer tier', () => {
  // 100 a hit at 0% quality is 120 at 20%, 2.5 times a second: 300.
  const said = (over) => [weapon('Bows', over).worth, weapon('Bows', over).traits.join()].join(' ').trim();
  assert.deepEqual([said({ physical: '80-120', speed: 2.5 }), said({ physical: '80-119', speed: 2.5 })], ['yes dps', 'maybe']);
  assert.deepEqual([said({ physical: '80-120', speed: 2.09 }), said({ physical: '80-120', speed: 2.08 })], ['maybe', 'no']);
  assert.equal(said({ physical: '96-144', speed: 2.5, quality: 20 }), 'yes dps', 'qualidade que já veio não conta duas vezes');
  assert.equal(said({ physical: '96-143', speed: 2.5, quality: 20 }), 'maybe');
  assert.deepEqual([said({ physical: '96-144', speed: 2.5, quality: 28 }), said({ physical: '96-143', speed: 2.5, quality: 28 })], ['yes quality,dps', 'yes quality'], 'a que passa de 20 fica');
  // Nobody adds quality to it any more: the same numbers are worth what they say.
  for (const state of FIXED) assert.deepEqual([said({ physical: '80-120', speed: 2.5, over: state }), said({ physical: '96-144', speed: 2.5, over: state })].map((x) => / dps$/.test(x)), [false, true], JSON.stringify(state));
  // The game writes a separator in the thousands: a point in Portuguese.
  for (const physical of ['500-1,500', '500-1.500', '1,000-1,000']) assert.equal(weapon('Bows', { physical, speed: 1 }, 400).traits.join(), 'dps', physical);
  assert.equal(said({ elemental: '120-120', speed: 2.5 }), 'yes dps', 'elemental não ganha com a qualidade');
  for (const element of ['Fire', 'Cold', 'Lightning', 'Chaos']) assert.equal(said({ elemental: '120-120', element, speed: 2.5 }), 'yes dps', element);
  assert.deepEqual([said({ elemental: '100-100', speed: 2.5 }), weapon('Bows', { elemental: '100-100', speed: 2.5 }).unsure], ['maybe', false], 'duas vezes e meia: perto');
  assert.equal(said({ physical: '40-60', elemental: '60-60', speed: 2.5 }), 'yes dps', 'soma os dois');
  assert.deepEqual([said({ elemental: '180-180', speed: 2.5, over: { base: 'Runemastered Thing' } }), said({ elemental: '179-179', speed: 2.5, over: { base: 'Runemastered Thing' } })], ['yes dps', 'maybe'], 'base com runas: a régua é a melhor base');
  assert.equal(said({ physical: '800-1200', speed: '' }), 'no', 'sem ataques por segundo não há conta');
  assert.equal(itemWorth(itemOf('Bows', [], { properties: [{ label: 'Physical Damage', value: '800-1200' }, { label: 'Attacks per Second', value: '2' }] }), null).worth, 'no', 'sem as tabelas não há com o que comparar');
});

test('arma: o dano que as runas dão fica de fora', () => {
  const rune = (text) => ({ kind: 'rune', lines: [[{ text }]] });
  const own = { kind: 'prefix', lines: [[{ text: '100% increased Physical Damage' }]] };
  const said = (physical, elemental, mods) => weapon('Bows', { physical, elemental, speed: 2.5, mods }).traits.join();
  // 120 with 100% of its own and 40% of runes is 100 without them.
  assert.deepEqual([said('120-120', '', [own, rune('40% increased Physical Damage')]), said('119-119', '', [own, rune('40% increased Physical Damage')])], ['dps', '']);
  assert.deepEqual([said('50-50', '80-80', [rune('Adds 15 to 25 Fire Damage')]), said('50-50', '79-79', [rune('Adds 15 to 25 Fire Damage')])], ['dps', '']);
  for (const element of ['Cold', 'Lightning', 'Chaos']) assert.equal(said('50-50', '79-79', [rune(`Adds 15 to 25 ${element} Damage`)]), '', element);
  assert.equal(said('50-50', '60-60', [rune('Adds 15 to 25 Fire Damage to Attacks'), rune('+30 to maximum Life')]), 'dps', 'runa que não entra no dano da arma');
  // 140 = (50 + 20 of the runes) with 100% of its own.
  assert.deepEqual([said('140-140', '', [own, rune('Adds 18 to 22 Physical Damage')]), said('139-139', '', [own, rune('Adds 18 to 22 Physical Damage')])], ['dps', '']);
  assert.deepEqual([said('100-100', '', [own]), said('100-100', '', [own, { ...rune('Adds 18 to 22 Physical Damage'), kind: 'prefix' }])], ['dps', 'dps'], 'o que é da arma fica');
});

test('a régua de dano de cada classe vem das bases que os jogadores usam, não de uma exceção', () => {
  const table = (...bases) => worthTable({ mods: [], bases: bases.map(([name, physical, more = []]) => ({ name, props: [`Physical Damage: ${physical}-${physical}`, ...more, 'Attacks per Second: 1'] })) });
  const list = (...bases) => table(...bases).dps;
  assert.deepEqual([table(['A', 100], ['B', 300], ['Runemastered A', 500]).bestDps, table().bestDps], [360, 0]);
  assert.equal(list(['A', 100], ['B', 300], ['C', 200], ['D', 50]), 120, 'a terceira melhor, com a qualidade de sempre');
  assert.equal(list(['A', 100], ['B', 90], ['C', 80], ['Runeforged A', 400], ['Runemastered A', 500]), 96);
  assert.equal(list(['A', 100, ['Fire Damage: 50-50', 'Chaos Damage: 10-10']]), 180, 'o elemental da base não ganha com a qualidade');
  assert.deepEqual([list(['A', 100], ['B', 50]), worthTable({ mods: [], bases: [] }).dps], [60, 0]);
  // In every weapon class of the game, the ordinary top bases are close to it.
  for (const slug of SLUGS) {
    const { bases, worth } = craftTable(slug);
    if (!worth.dps) continue;
    const near = bases.filter((b) => !/^Rune(forged|mastered) /.test(b.name)).map((b) => worthTable({ mods: [], bases: [b] }).dps).filter((dps) => dps >= worth.dps * 0.8 && dps <= worth.dps * 1.1);
    assert.ok(near.length >= 3, `${slug}: ${near}`);
  }
});

test('arma lida do jogo: o arco com muito dano e tiers do meio vale um preço', () => {
  const mods = [findMod('Bows', /increased Physical Damage$/, 3, 1), findMod('Bows', /Physical Damage\n.*Accuracy/, 2, 1), findMod('Bows', /^Adds .* Physical Damage$/, 3, 1), findMod('Bows', /increased Attack Speed$/, 3, 1)];
  const bow = (props) => worthOf('Bows', mods, { base: { name: 'Warmonger Bow', props, req: 'Requires: Level 77, 163 Dex' } });
  assert.ok(bow(['Physical Damage: 250-400', 'Critical Hit Chance: 5%', 'Attacks per Second: 1.36']).traits.includes('dps'));
  assert.ok(!bow(['Physical Damage: 56-84', 'Critical Hit Chance: 5%', 'Attacks per Second: 1.36']).traits.includes('dps'));
});

// ---------- the rules as a whole ----------

// What a player would see picking up everything: the same items every time, with the odds of the game.
const drops = (itemLevel, each) =>
  SLUGS.map((slug) => {
    const random = randomFrom(itemLevel);
    return { slug, list: Array.from({ length: each }, () => droppedItem(slug, random, { itemLevel })).map((d) => ({ ...d, item: parseItem(craftItem(slug, d.mods, { itemLevel, base: d.base })) })).map((d) => ({ ...d, view: itemWorth(d.item, craftTable(slug).worth) })) };
  });
const share = (list, worth) => list.filter((d) => d.view.worth === worth).length / list.length;
const high = drops(82, 150);
const mean = (rows, worth) => rows.reduce((n, r) => n + share(r.list, worth), 0) / rows.length;

test('do que cai no nível mais alto, uma parte pequena vale um preço em toda classe', () => {
  for (const { slug, list } of high) {
    const yes = share(list, 'yes');
    assert.ok(yes <= 0.6, `${slug}: ${yes}`);
    assert.ok(share(list, 'no') >= 0.15, `${slug}: quase nada é "não vende"`);
  }
  // By chance a class or two may have none.
  const none = high.filter(({ list }) => share(list, 'yes') < 0.01).map((x) => x.slug);
  assert.ok(none.length <= 4, `nunca vale um preço: ${none}`);
  const yes = mean(high, 'yes');
  assert.ok(yes > 0.1 && yes < 0.27, String(yes));
});

test('do que cai na campanha, quase nada vale um preço', () => {
  const low = drops(35, 60);
  assert.ok(mean(low, 'yes') < 0.05, String(mean(low, 'yes')));
  assert.ok(mean(low, 'no') > 0.75, String(mean(low, 'no')));
});

test('do que cai: nenhuma bota lenta é "vale ver o preço" e as armas mais fortes não são "não vende"', () => {
  const best = [];
  for (const { slug, list } of high) {
    if (slug.startsWith('Boots')) for (const d of list.filter((x) => x.view.worth === 'yes')) assert.ok(d.mods.some((m) => /Movement Speed/.test(m.ladder[0].en) && m.tier <= 3) || d.view.traits.length, shown(d));
    const dps = (d) => {
      const value = (label) => d.item.properties.find((p) => p.label === label)?.value.split('-').map(Number)[0] ?? 0;
      return (value('Physical Damage') * 1.2 + value('Elemental Damage')) * value('Attacks per Second');
    };
    if (dps(list[0])) best.push(...[...list].sort((a, b) => dps(b) - dps(a)).slice(0, 2));
    for (const d of list) for (const at of d.view.mods) assert.ok(d.item.mods[at], shown(d));
  }
  const missed = best.filter((d) => d.view.worth === 'no');
  assert.ok(best.length > 20 && missed.length <= best.length / 6, missed.map((d) => shown(d)).join('\n'));
});

// ---------- the answer ----------

const row = (key, percent) => ({ key, percent_delta: percent, absolute_delta: percent });
const seen = (over = {}) => ({ item_name: 'New', base_type: 'Ring', compared_against: { name: 'Mine', base_type: 'Ring' }, rows: [], ...over });
const slotOf = (label, presentation) => ({ label, presentation });
const compared = (...slots) => ({ state: 'done', slots });
const NEEDS = [{ what: 'level', value: 65 }];
const LOST = [{ code: 'ATTRIBUTE_REQUIREMENT_LOST', metric: 'strength', values: { cand: 60, cap: 80 } }];
const UP = new Set(['MEANINGFUL_UPGRADE', 'MINOR_UPGRADE']);
const DOWN = new Set(['MINOR_DOWNGRADE', 'MEANINGFUL_DOWNGRADE', 'NOT_VIABLE']);

// Every kind of reply PoB can give, crossed: some of them never happen together, and the rules must hold anyway.
const replies = [];
for (const verdict of ['MEANINGFUL_UPGRADE', 'MINOR_UPGRADE', 'SIDEGRADE', 'UNCERTAIN', 'MINOR_DOWNGRADE', 'MEANINGFUL_DOWNGRADE', 'NOT_VIABLE', 'NOT_EVALUATED'])
  for (const [damage, life] of [[0, 0], [10, -5], [30, -10], [60, -30], [-30, 60], [30, -30], [-60, 10], [-8, -8], [-100, 40]])
    for (const conflict of [false, true])
      for (const gain_score of [undefined, 40, 52.9, 53, 80])
        for (const once_worn of [undefined, { verdict: 'MEANINGFUL_UPGRADE', score: 80, lost: [], behind: true }, { verdict: 'MINOR_UPGRADE', score: 55, lost: LOST, behind: false }, { verdict: 'MINOR_DOWNGRADE', score: 44, lost: LOST }])
          for (const mine of ['Mine', ''])
            for (const warnings of [[], [{ code: 'SPIRIT_SHORTAGE_UNVERIFIED' }]])
              replies.push(seen({ verdict, conflict, gain_score, once_worn, warnings, score: 50, compared_against: { name: mine, base_type: 'Ring' }, rows: [row('primary_offense', damage), row('ehp', life)] }));
const judge = (worth, presentation, over = {}) => itemAnswer({ worth, needs: [], ...over }, compared(slotOf('Ring 1', presentation)));
const settled = (p) => p.once_worn?.verdict ?? p.verdict;
const said = (p) => JSON.stringify({ ...p, rows: p.rows.map((r) => r.percent_delta) });

test('"não vale guardar" só com o PoB dizendo que é pior, tudo traduzido e nada para vender', () => {
  let leaves = 0;
  for (const p of replies) {
    for (const over of [{}, { needs: NEEDS }]) {
      const a = judge('no', p, over);
      if (a.kind !== 'leave') continue;
      leaves++;
      const [damage, life] = p.rows.map((r) => r.percent_delta);
      const [bigLoss, pays] = [Math.min(damage, life) <= -25, (1 + damage / 100) * (1 + life / 100) >= 1];
      assert.ok(DOWN.has(settled(p)) || (settled(p) === 'SIDEGRADE' && bigLoss && !pays), said(p));
      assert.ok(!((p.gain_score ?? 0) >= 53) || (bigLoss && !pays), 'o PoB via um ganho: ' + said(p));
      assert.equal(judge('no', p, { ...over, partial: true }).kind, 'maybe', 'com parte sem tradução: ' + said(p));
    }
    for (const worth of ['maybe', 'yes']) assert.notEqual(judge(worth, p).kind, 'leave', worth + said(p));
  }
  assert.ok(leaves > 200, String(leaves));
});

test('"melhor que o seu" só com o PoB vendo melhora, e sempre com o que falta à vista', () => {
  for (const p of replies) {
    for (const worth of ['no', 'maybe', 'yes']) {
      const a = judge(worth, p);
      if (!['wear', 'wearSlight', 'keep'].includes(a.kind) && !(a.kind === 'fills' && a.versus !== 'empty')) continue;
      assert.ok(UP.has(settled(p)), said(p));
      assert.ok(!p.warnings.length, 'sem Spirit para manter tudo ligado: ' + said(p));
      assert.equal(a.kind === 'keep', a.lost.length > 0, said(p));
      assert.equal(a.kind === 'fills', a.kind !== 'keep' && !p.compared_against.name, said(p));
      assert.equal(judge(worth, p, { needs: NEEDS }).kind, 'keep', 'o jogo diz que falta nível: ' + said(p));
      assert.equal(a.alsoSells, worth === 'yes');
    }
  }
});

test('o que vende nunca some: ou é a resposta, ou vem junto', () => {
  for (const p of replies) {
    for (const over of [{}, { needs: NEEDS }, { partial: true }]) {
      const a = judge('yes', p, over);
      assert.ok(a.kind === 'price' || a.alsoSells, said(p));
      assert.ok(!(a.kind === 'price' && a.alsoSells));
      assert.equal(judge('maybe', p, over).alsoSells, false);
      // Selling more never takes away "better than yours".
      const plain = judge('no', p, over).kind;
      if (['wear', 'wearSlight', 'fills', 'keep'].includes(plain) && a.versus !== 'empty') assert.equal(a.kind, plain, said(p));
    }
  }
});

test('sem comparação pronta: nunca "melhor", nunca "não vale guardar"', () => {
  const kinds = { busy: { no: 'busy', maybe: 'busy', yes: 'price' }, failed: { no: 'noSell', maybe: 'maybe', yes: 'price' }, off: { no: 'noSell', maybe: 'maybe', yes: 'price' } };
  for (const [state, byWorth] of Object.entries(kinds)) {
    for (const [worth, want] of Object.entries(byWorth)) {
      const a = itemAnswer({ worth, needs: NEEDS }, { state });
      assert.deepEqual([a.kind, a.versus, a.slot, a.lost, a.behind], [want, state, null, [], false], `${state} ${worth}`);
    }
  }
  const none = itemAnswer({ worth: 'no', needs: [] }, compared());
  assert.deepEqual([none.kind, none.versus], ['noSell', 'failed'], 'o PoB não achou lugar para o item');
});

const at = (label, verdict, over = {}) => slotOf(label, seen({ verdict, score: 50, ...over }));

test('com a mesma qualidade e runas: só responde quando muda a resposta para melhor', () => {
  const said = (verdict, matched) => {
    const a = itemAnswer({ worth: 'no', needs: [] }, compared({ ...slotOf('Ring 1', seen({ verdict })), matched: { ...seen({ verdict: matched }), copied: ['quality'] } }));
    return [a.kind, a.slot.presentation.verdict === matched ? 'matched' : 'as it is', a.copied.join()].join(' ').trim();
  };
  assert.equal(said('MINOR_DOWNGRADE', 'MINOR_UPGRADE'), 'keep matched quality');
  assert.equal(said('MINOR_DOWNGRADE', 'SIDEGRADE'), 'same matched quality');
  assert.equal(said('MEANINGFUL_DOWNGRADE', 'MINOR_DOWNGRADE'), 'leave as it is', 'pior dos dois jeitos: nada a dizer da qualidade');
  assert.equal(said('SIDEGRADE', 'MINOR_DOWNGRADE'), 'same as it is');
  assert.equal(said('MINOR_UPGRADE', 'MEANINGFUL_UPGRADE'), 'wearSlight as it is', 'já dá para usar agora');
});

test('dois lugares: primeiro o ganho sem condição, depois a nota do PoB, depois o tamanho da mudança', () => {
  const place = (label, verdict, score, damage = 0, life = 0, over = {}) => slotOf(label, seen({ verdict, score, rows: [row('primary_offense', damage), row('ehp', life)], ...over }));
  const first = (...slots) => {
    const [a, b] = [slots, [...slots].reverse()].map((list) => itemAnswer({ worth: 'no', needs: [] }, compared(...list)).slot.label);
    assert.equal(a, b, 'a ordem dos lugares não decide');
    return a;
  };
  const lost = { once_worn: { verdict: 'MEANINGFUL_UPGRADE', score: 90, lost: LOST } };
  assert.equal(first(place('clean', 'MINOR_UPGRADE', 54), place('lost', 'NOT_VIABLE', 5, 0, 0, lost)), 'clean');
  assert.equal(first(place('lost', 'NOT_VIABLE', 5, 0, 0, lost), place('mixed', 'SIDEGRADE', 50, 30, -10, { conflict: true })), 'lost');
  assert.equal(first(place('a', 'MEANINGFUL_UPGRADE', 70, 10), place('b', 'MEANINGFUL_UPGRADE', 71, 5)), 'b');
  // 3.0 against 2.5 × 1.4 = 3.5, and against 2.5 × 1.1 = 2.75.
  assert.equal(first(place('damage', 'MEANINGFUL_UPGRADE', 95, 200), place('both', 'MEANINGFUL_UPGRADE', 95, 150, 40)), 'both');
  assert.equal(first(place('damage', 'MEANINGFUL_UPGRADE', 95, 200), place('both', 'MEANINGFUL_UPGRADE', 95, 150, 10)), 'damage');
  // Damage and life weigh the same.
  for (const flip of [(...x) => x, (a, b) => [b, a]]) {
    const pair = (one, two) => first(place('one', 'MEANINGFUL_UPGRADE', 95, ...flip(...one)), place('two', 'MEANINGFUL_UPGRADE', 95, ...flip(...two)));
    assert.deepEqual([pair([50, 0], [0, 45]), pair([0, 50], [10, 20]), pair([50, -6], [20, 20])], ['one', 'one', 'two']);
  }
});

test('perda grande: 25% ou mais, contando se o ganho paga', () => {
  const kind = (verdict, damage, life, over) => judge('no', seen({ verdict, rows: [row('primary_offense', damage), row('ehp', life)], ...over })).kind;
  assert.deepEqual([kind('MINOR_UPGRADE', 80, -24), kind('MINOR_UPGRADE', 80, -25), kind('MINOR_UPGRADE', -25, 80)], ['wearSlight', 'mixed', 'mixed']);
  assert.equal(kind('MEANINGFUL_UPGRADE', 80, -30), 'wear', 'o PoB já pesou os dois lados');
  // PoB holds any gain with a real loss down to "minor": a big one is still better, unless the worst hit gets much worse.
  const held = (damage, hit) => kind('MINOR_UPGRADE', damage, -6, { conflict: true, rows: [row('primary_offense', damage), row('ehp', -6), row('worst_max_hit', hit)] });
  assert.deepEqual([held(25, 0), held(24, 0), held(60, -24), held(60, -25)], ['wear', 'wearSlight', 'wear', 'wearSlight']);
  // 1.25 × 0.8 = 1: pays exactly. 1.6 × 0.6 = 0.96: does not.
  assert.deepEqual([kind('SIDEGRADE', -25, 40), kind('SIDEGRADE', 60, -40), kind('SIDEGRADE', -24, 0)], ['mixed', 'leave', 'same']);
  assert.deepEqual([kind('MINOR_DOWNGRADE', 25, -20), kind('MINOR_DOWNGRADE', 24, 0), kind('MINOR_DOWNGRADE', 30, -24)], ['mixed', 'leave', 'leave'], 'o ganho grande que paga a perda');
  assert.deepEqual([kind('NOT_VIABLE', 0, 0, { gain_score: 53 }), kind('NOT_VIABLE', 0, 0, { gain_score: 52.9 })], ['mixed', 'leave']);
  assert.deepEqual([kind('SIDEGRADE', 1, 1, { gain_score: 53 }), kind('SIDEGRADE', 1, 1, { gain_score: 52.9 })], ['mixed', 'same']);
  assert.equal(judge('no', seen({ verdict: 'MINOR_DOWNGRADE', rows: [{ key: 'primary_offense', percent_delta: null, absolute_delta: 5 }] })).kind, 'leave', 'dano que começa do zero não tem porcentagem');
  // Without a main skill there is no damage row: life alone still counts.
  const lifeOnly = (life) => judge('no', seen({ verdict: 'MINOR_DOWNGRADE', rows: [row('ehp', life)] })).kind;
  assert.deepEqual([lifeOnly(30), lifeOnly(20)], ['mixed', 'leave']);
  assert.equal(judge('no', seen({ verdict: 'MINOR_UPGRADE', rows: [row('primary_offense', -30)] })).kind, 'mixed');
});

test('dois lugares: responde o melhor, em qualquer ordem', () => {
  const slots = {
    better: at('better', 'MEANINGFUL_UPGRADE', { score: 70 }),
    slight: at('slight', 'MINOR_UPGRADE', { score: 55 }),
    later: at('later', 'NOT_VIABLE', { score: 25, once_worn: { verdict: 'MEANINGFUL_UPGRADE', score: 90, lost: LOST } }),
    mixed: at('mixed', 'SIDEGRADE', { conflict: true }),
    empty: at('empty', 'SIDEGRADE', { compared_against: { name: '' } }),
    same: at('same', 'SIDEGRADE'),
    unsure: at('unsure', 'UNCERTAIN'),
    worse: at('worse', 'MINOR_DOWNGRADE', { score: 44 }),
  };
  const order = Object.keys(slots);
  const first = (...names) => itemAnswer({ worth: 'no', needs: [] }, compared(...names.map((n) => slots[n]))).slot.label;
  for (const [i, good] of order.entries())
    for (const bad of order.slice(i + 1)) assert.deepEqual([first(good, bad), first(bad, good)], [good, good], `${good} antes de ${bad}`);
  assert.equal(first('worse', 'later', 'same', 'slight', 'better', 'mixed'), 'better');
});

test('dois lugares: o ganho que tira a Força de outro item perde para o ganho limpo, não para o resto', () => {
  const label = (...slots) => itemAnswer({ worth: 'no', needs: [] }, compared(...slots)).slot.label;
  const costly = (verdict, score) => at('costly', 'NOT_VIABLE', { score: 25, once_worn: { verdict, score, lost: LOST } });
  const [slight, mixed, worse] = [at('slight', 'MINOR_UPGRADE', { score: 54 }), at('mixed', 'SIDEGRADE', { conflict: true }), costly('MINOR_DOWNGRADE', 44)];
  for (const verdict of ['MINOR_UPGRADE', 'MEANINGFUL_UPGRADE']) {
    assert.deepEqual([label(costly(verdict, 90), slight), label(slight, costly(verdict, 90))], ['slight', 'slight'], verdict);
    assert.deepEqual([label(costly(verdict, 55), mixed), label(mixed, costly(verdict, 55))], ['costly', 'costly'], verdict);
  }
  assert.deepEqual([label(worse, mixed), label(mixed, worse)], ['mixed', 'mixed'], 'pior continua pior');
});

test('dois lugares com a mesma resposta: o de maior nota, contando a de quando der para usar', () => {
  const label = (...slots) => itemAnswer({ worth: 'no', needs: [] }, compared(...slots)).slot.label;
  const [low, high] = [at('low', 'MEANINGFUL_UPGRADE', { score: 61 }), at('high', 'MEANINGFUL_UPGRADE', { score: 80 })];
  assert.deepEqual([label(low, high), label(high, low)], ['high', 'high']);
  const once = (name, score) => at(name, 'NOT_VIABLE', { score: 25, once_worn: { verdict: 'MEANINGFUL_UPGRADE', score, lost: [] } });
  assert.deepEqual([label(once('low', 61), once('high', 80)), label(once('high', 80), once('low', 61))], ['high', 'high']);
  assert.equal(label(at('none', 'UNCERTAIN', { score: undefined }), at('some', 'UNCERTAIN', { score: 10 })), 'some', 'sem nota conta como zero');
  assert.equal(label(low, { ...low, label: 'second' }), 'low', 'empate: o primeiro');
});

test('já equipado: mesmo nome, mesma base e nenhum número diferente, em qualquer dos lugares', () => {
  const twin = (over = {}) => at('worn', 'SIDEGRADE', { item_name: 'Mine', rows: [row('ehp', 0.04), row('life', -0.04)], ...over });
  const other = at('other', 'MEANINGFUL_UPGRADE', { item_name: 'Mine', score: 90, rows: [row('ehp', 9)] });
  const kinds = (...slots) => ['no', 'maybe', 'yes'].map((worth) => itemAnswer({ worth, needs: [] }, compared(...slots)).kind).join();
  assert.equal(kinds(twin(), other), 'worn,maybe,price');
  assert.equal(kinds(other, twin()), 'worn,maybe,price');
  for (const [why, over] of Object.entries({ 'outro nome': { item_name: 'New' }, 'outra base': { base_type: 'Amulet' }, 'um número mudou': { rows: [row('ehp', 0), row('life', 0.05)] }, 'sem números': { rows: [] }, 'sem nome': { item_name: '', compared_against: { name: '', base_type: 'Ring' } } }))
    assert.notEqual(itemAnswer({ worth: 'no', needs: [] }, compared(twin(over))).kind, 'worn', why);
  // From zero there is no percentage: the number itself decides.
  assert.equal(itemAnswer({ worth: 'no', needs: [] }, compared(twin({ rows: [{ key: 'ehp', percent_delta: 0.01, absolute_delta: 3 }] }))).kind, 'worn', 'três pontos em trinta mil é arredondamento');
  assert.notEqual(judge('no', seen({ verdict: 'SIDEGRADE', item_name: 'Mine', rows: [{ key: 'spirit', percent_delta: null, absolute_delta: 30 }] })).kind, 'worn');
});

test('sem saber se o Spirit dá: tira a certeza de quem é melhor, não de quem é pior', () => {
  const kind = (verdict, over) => judge('no', seen({ verdict, warnings: [{ code: 'SPIRIT_SHORTAGE_UNVERIFIED' }], ...over })).kind;
  assert.deepEqual(['MEANINGFUL_UPGRADE', 'MINOR_UPGRADE', 'SIDEGRADE', 'MINOR_DOWNGRADE', 'UNCERTAIN'].map((v) => kind(v)), ['mixed', 'mixed', 'same', 'leave', 'noSell']);
  assert.equal(judge('no', seen({ verdict: 'MEANINGFUL_UPGRADE', warnings: [{ code: 'SOMETHING_ELSE' }] })).kind, 'wear');
});

test('personagem salvo antigo: só avisa quando o jogo não marca nada em falta', () => {
  const old = seen({ verdict: 'NOT_VIABLE', once_worn: { verdict: 'MEANINGFUL_UPGRADE', score: 70, lost: [], behind: true } });
  assert.deepEqual([judge('no', old).behind, judge('no', old, { needs: NEEDS }).behind], [true, false]);
  assert.equal(judge('no', seen({ verdict: 'MINOR_UPGRADE' })).behind, false);
});

test('sem tradução completa, "pior", "igual" e "vazio" viram dúvida; "melhor" e "ganha e perde" continuam', () => {
  const versus = (verdict, over) => judge('no', seen({ verdict, ...over }), { partial: true }).versus;
  assert.deepEqual(['MINOR_DOWNGRADE', 'SIDEGRADE', 'UNCERTAIN', 'MINOR_UPGRADE', 'MEANINGFUL_UPGRADE'].map((v) => versus(v)), ['unsure', 'unsure', 'unsure', 'slight', 'better']);
  assert.equal(versus('SIDEGRADE', { compared_against: { name: '' } }), 'unsure');
  assert.equal(versus('SIDEGRADE', { conflict: true }), 'mixed');
  assert.equal(itemAnswer({ worth: 'no', needs: [], partial: true }, { state: 'off' }).kind, 'maybe');
  assert.equal(itemAnswer({ worth: 'yes', needs: [], partial: true }, { state: 'off' }).kind, 'price');
});

// ---------- what the game marks as missing ----------

test('requisitos em falta: os formatos do jogo, e só nas linhas de requisito', () => {
  const needs = (text) => unmetNeeds(text).map((n) => `${n.what} ${n.value}`);
  assert.deepEqual(needs('Requires: Level 78 (unmet), 120 (unmet) Str, 60 (unmet) Dex, 40 (unmet) Int'), ['level 78', 'strength 120', 'dexterity 60', 'intelligence 40']);
  assert.deepEqual(needs('Requires: Level 5, 12 Str, 13 (unmet) Int'), ['intelligence 13']);
  assert.deepEqual(needs('Level: 70 (unmet)\nStr: 78 (unmet)\nDex: 40 (unmet)\nInt: 9 (unmet)'), ['level 70', 'strength 78', 'dexterity 40', 'intelligence 9']);
  assert.deepEqual(needs('Dexterity: 78 (unmet)'), ['dexterity 78']);
  assert.deepEqual(needs('Requires: Level 78, 120 Str'), []);
  assert.deepEqual(needs('Item Level: 78 (unmet)\nGrants 20 (unmet) Str\nNote: Level 60 (unmet)'), []);
  assert.deepEqual(needs(''), []);
});

done();
