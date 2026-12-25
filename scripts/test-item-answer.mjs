// "Use, sell or leave?" on the item card (item-check/item-worth.ts and item-answer.ts), with the app's own Craft tables.
// Usage: npm run test:item-answer
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fixtureText, loadFixtures, root, runner } from './item-fixtures.mjs';

const { parseItem, modifiersPage } = await import('../renderer/src/parser/item-parser.ts');
const { buildDicts, translateItemText } = await import('../renderer/src/parser/item-lang.ts');
const { hasAnswer, itemWorth } = await import('../renderer/src/web/item-check/item-worth.ts');
const { itemAnswer, unmetNeeds } = await import('../renderer/src/web/item-check/item-answer.ts');
const { buildIndex } = await import('../renderer/src/web/item-check/mod-tiers.ts');
const { test, done } = runner('usar, vender ou deixar');

const fixtures = loadFixtures();
const slugOf = (item) => modifiersPage(item).replace(/ /g, '_').replace(/^(Tower_Shields|Crest_Shields|Targes)_.*/, '$1');
const tables = new Map();
function table(slug) {
  if (!tables.has(slug)) {
    const d = JSON.parse(fs.readFileSync(path.join(root, 'renderer', 'public', 'data', 'craft', slug + '.json'), 'utf8'));
    tables.set(slug, buildIndex([[...d.mods, ...(d.desecrated ?? [])]]));
  }
  return tables.get(slug);
}

const HEAD = {
  Rings: ['Breach Ring', 'Requires: Level 60'],
  Amulets: ['Stellar Amulet', 'Requires: Level 60'],
  Boots: ['Rough Greaves', 'Requires: Level 60, 90 Str', 'Armour: 180'],
  Bows: ['Warmonger Bow', 'Requires: Level 77, 163 Dex'],
  Foci: ['Sacred Focus', 'Requires: Level 75, 120 Int', 'Energy Shield: 90'],
  Gloves: ['Sirenscale Gloves', 'Requires: Level 75, 90 Int', 'Energy Shield: 60'],
  Jewels: ['Sapphire', ''],
  Wands: ['Siphoning Wand', 'Requires: Level 60, 90 Int'],
  Sceptres: ['Shrine Sceptre', 'Requires: Level 60, 60 Str, 60 Int'],
};
// Mods as [tier, tags, line, kind].
function copied(itemClass, mods, { rarity = 'Rare', ilvl = 80, extra = [], sockets = '', quality = 0 } = {}) {
  const [base, requires, defence] = HEAD[itemClass];
  const lines = mods.flatMap(([tier, tags, line, kind = 'Prefix']) => [`{ ${kind} Modifier${kind === 'Implicit' ? '' : ' "X"'}${tier ? ` (Tier: ${tier})` : ''}${tags ? ` — ${tags}` : ''} }`, line]);
  const sections = [
    [`Item Class: ${itemClass}`, `Rarity: ${rarity}`, ...(rarity === 'Rare' ? ['Test Item'] : []), base],
    [...(quality ? [`Quality: +${quality}% (augmented)`] : []), ...(defence ? [defence] : [])],
    ...(requires ? [[requires]] : []),
    ...(sockets ? [[`Sockets: ${sockets}`]] : []),
    [`Item Level: ${ilvl}`],
    lines,
    ...extra.map((l) => [l]),
  ];
  return parseItem(sections.filter((s) => s.length).map((s) => s.join('\n')).join('\n--------\n'));
}
const worthOf = (...args) => {
  const item = copied(...args);
  return itemWorth(item, table(slugOf(item)));
};

const LIFE1 = [1, 'Life', '+119 to maximum Life'];
const SPEED1 = [1, 'Speed', '35% increased Movement Speed'];
const FIRE1 = [1, 'Elemental, Fire, Resistance', '+45% to Fire Resistance', 'Suffix'];
const FIRE4 = [4, 'Elemental, Fire, Resistance', '+28% to Fire Resistance', 'Suffix'];
const COLD8 = [8, 'Elemental, Cold, Resistance', '+7% to Cold Resistance', 'Suffix'];
const MANA9 = [9, 'Mana', '+40 to maximum Mana'];

test('só responde equipamento e joia já identificados', () => {
  const item = (over) => ({ ...copied('Rings', [LIFE1]), ...over });
  for (const rarity of ['Magic', 'Rare', 'Unique']) assert.ok(hasAnswer(item({ rarity })), rarity);
  for (const over of [{ rarity: 'Normal' }, { rarity: 'Currency' }, { unidentified: true }, { itemClass: 'Waystones' }, { itemClass: 'Life Flasks' }, { itemClass: 'Charms' }, { itemClass: 'Tablets' }]) {
    assert.equal(hasAnswer(item(over)), false, JSON.stringify(over));
    assert.equal(itemWorth(item(over), null), null);
  }
  assert.equal(itemWorth(item({ rarity: 'Unique' }), null), null, 'o preço do único vem do nome');
});

test('dois modificadores ótimos valem um preço; tiers baixos não', () => {
  const good = worthOf('Boots', [SPEED1, MANA9, FIRE1]);
  assert.equal(good.worth, 'yes');
  assert.deepEqual(good.mods, [0, 2], 'marca os que contam');
  assert.equal(worthOf('Boots', [[6, 'Speed', '10% increased Movement Speed'], MANA9, COLD8]).worth, 'no');
  assert.equal(worthOf('Boots', [SPEED1, MANA9, COLD8]).worth, 'no', 'um só não basta');
  assert.equal(worthOf('Boots', [SPEED1, MANA9, FIRE4]).worth, 'maybe', 'quase');
});

test('nível de habilidade e Spirit pesam mais', () => {
  const amulet = (...mods) => worthOf('Amulets', mods).worth;
  const levels = [1, 'Gem', '+3 to Level of all Spell Skills', 'Suffix'];
  assert.equal(amulet(levels, MANA9), 'maybe');
  assert.equal(amulet(levels, FIRE4), 'yes');
  assert.equal(amulet([1, '', '+50 to Spirit'], FIRE4), 'yes');
  assert.equal(worthOf('Bows', [[0, '', '+3 to Level of all Attack Skills', 'Suffix'], [1, 'Damage, Physical, Attack', '175% increased Physical Damage']]).worth, 'yes', 'sem tier no texto');
});

test('encaixe a mais, qualidade acima de 20 e fraturado bom já valem', () => {
  const poor = [MANA9, COLD8];
  assert.deepEqual(worthOf('Boots', poor, { sockets: 'S S' }).traits, ['sockets']);
  assert.equal(worthOf('Boots', poor, { sockets: 'S S' }).worth, 'yes');
  assert.equal(worthOf('Boots', poor, { sockets: 'S' }).worth, 'no', 'um encaixe é o normal da bota');
  assert.equal(worthOf('Boots', poor, { quality: 28 }).worth, 'yes');
  assert.equal(worthOf('Boots', poor, { quality: 20 }).worth, 'no');
  const fractured = [1, 'Speed', '35% increased Movement Speed', 'Fractured Prefix'];
  assert.deepEqual(worthOf('Boots', [fractured, COLD8]).traits, ['fractured']);
  assert.deepEqual(worthOf('Boots', [[8, 'Elemental, Cold, Resistance', '+7% to Cold Resistance', 'Fractured Suffix'], MANA9]).traits, []);
});

test('o que buscam em cada peça, mesmo onde a etiqueta do jogo não ajuda', () => {
  const worth = (itemClass, ...mods) => worthOf(itemClass, mods).worth;
  const es = [[1, 'Energy Shield', '+90 to maximum Energy Shield'], [1, 'Energy Shield', '100% increased Energy Shield']];
  assert.equal(worth('Foci', ...es, MANA9, COLD8), 'yes');
  assert.equal(worth('Gloves', [1, 'Energy Shield', '+60 to maximum Energy Shield'], es[1], COLD8), 'yes');
  assert.notEqual(worth('Amulets', [1, 'Caster, Speed', '24% increased Cast Speed', 'Suffix'], [1, 'Attribute', '+24 to all Attributes', 'Suffix'], MANA9), 'no');
  const jewel = (...lines) => worth('Jewels', ...lines.map((l) => [0, 'Energy Shield', l]));
  assert.equal(jewel('18% increased maximum Energy Shield', '15% faster start of Energy Shield Recharge'), 'yes');
  assert.equal(jewel('5% increased Mana Regeneration Rate', '5% increased Stun Threshold'), 'no');
});

test('nível de habilidade baixo não vale um preço sozinho', () => {
  const magic = (itemClass, ...mod) => worthOf(itemClass, [mod], { rarity: 'Magic', ilvl: 80 }).worth;
  assert.equal(magic('Wands', 3, 'Gem', '+2 to Level of all Cold Spell Skills', 'Suffix'), 'maybe');
  assert.equal(magic('Wands', 1, 'Gem', '+4 to Level of all Cold Spell Skills', 'Suffix'), 'yes');
  assert.notEqual(magic('Sceptres', 4, 'Mana', '24% increased Spirit\n+20 to maximum Mana'), 'yes', 'metade é mana');
});

test('nível de habilidade que só tem um tier também pesa mais', () => {
  assert.equal(worthOf('Amulets', [MANA9, [1, '', '+1 to Level of all Skills', 'Desecrated Suffix']]).worth, 'maybe');
  assert.equal(worthOf('Foci', [MANA9, [1, 'Gem', '+1 to Level of all Spell Skills', 'Suffix']]).worth, 'maybe');
});

test('o que vem em toda cópia da base não conta', () => {
  const amulet = (line) => worthOf('Amulets', [[0, '', line, 'Implicit'], MANA9, COLD8]).worth;
  assert.equal(amulet('-1 Prefix Modifier allowed'), 'no');
  assert.equal(amulet('+20% to Maximum Quality'), 'no');
  const boots = (line) => worthOf('Boots', [[0, '', line, 'Implicit'], MANA9, COLD8], { sockets: 'S S S' }).traits;
  assert.deepEqual([boots('Has 3 Sockets'), boots('Has 2 Sockets')], [[], ['sockets']]);
});

test('efeito raro sozinho já vale; o mesmo texto vindo de runa não', () => {
  const effect = '+1 Suffix Modifier allowed';
  const boots = (...mods) => worthOf('Boots', [MANA9, COLD8, ...mods]).worth;
  assert.equal(boots([0, '', effect, 'Desecrated Prefix']), 'yes');
  assert.equal(boots([0, '', 'Immune to Chill', 'Desecrated Suffix']), 'yes');
  const item = copied('Boots', [MANA9, COLD8]);
  item.mods.unshift({ kind: 'rune', lines: [[{ text: effect }]] });
  assert.equal(itemWorth(item, table(slugOf(item))).worth, 'no');
});

test('item mágico: só com nível para receber os melhores modificadores', () => {
  const magic = (ilvl, ...mods) => worthOf('Boots', mods, { rarity: 'Magic', ilvl }).worth;
  assert.equal(magic(82, SPEED1, FIRE1), 'yes');
  assert.equal(magic(82, SPEED1, COLD8), 'maybe');
  assert.equal(magic(60, SPEED1, COLD8), 'no');
});

test('na dúvida nunca diz que não vende', () => {
  const poor = [MANA9, COLD8];
  for (const change of [{ veiled: 1 }, { mirrored: true }, { twiceCorrupted: true }, { sanctified: true }, { advanced: false }]) {
    const item = { ...copied('Boots', poor), ...change };
    const view = itemWorth(item, table(slugOf(item)));
    assert.deepEqual([view.worth, view.unsure], ['maybe', true], JSON.stringify(change));
  }
  const item = copied('Boots', [SPEED1, LIFE1, FIRE1]);
  assert.equal(itemWorth(item, null).worth, 'yes', 'sem as tabelas do Craft usa o tier do jogo');
});

test('itens reais copiados do jogo', () => {
  const worth = (name) => {
    const item = parseItem(fixtureText(fixtures, name));
    return itemWorth(item, table(slugOf(item)));
  };
  assert.equal(worth('items/breach-ring.txt').worth, 'no', 'anel com tiers baixos');
  assert.equal(worth('items/trarthan-cannon.txt').worth, 'yes');
  assert.equal(worth('items/obliterator-bow.txt').worth, 'yes');
  assert.notEqual(worth('items/tiara-unrevealed-prefix.txt').worth, 'no', 'modificador ainda escondido');
});

const row = (key, percent) => ({ key, percent_delta: percent, absolute_delta: percent });
const moves = (damage, ehp) => [row('primary_offense', damage), row('ehp', ehp)];
const slot = (verdict, over = {}) => ({ label: 'Ring 1', presentation: { verdict, rows: [], compared_against: { name: 'Mine', base_type: 'Ring' }, item_name: 'New', base_type: 'Ring', ...over } });
const vs = (...slots) => ({ state: 'done', slots });
const judged = (verdict, over) => vs(slot(verdict, over));
const answer = (worth, comparison, over = {}) => itemAnswer({ worth, needs: [], ...over }, comparison);
const kind = (...args) => answer(...args).kind;

test('melhor que o equipado vem antes de tudo e ainda avisa se vende', () => {
  assert.equal(kind('no', judged('MEANINGFUL_UPGRADE')), 'wear');
  assert.equal(kind('yes', judged('MINOR_UPGRADE')), 'wearSlight');
  assert.equal(answer('yes', judged('MEANINGFUL_UPGRADE')).alsoSells, true);
  assert.equal(answer('maybe', judged('MEANINGFUL_UPGRADE')).alsoSells, false);
  assert.equal(answer('yes', judged('SIDEGRADE')).alsoSells, false, 'já é a resposta');
});

test('"não vale guardar" só depois de comparar e só se nada nele vende', () => {
  const answers = [];
  for (const worth of ['yes', 'maybe', 'no']) {
    assert.notEqual(kind(worth, { state: 'off' }), 'leave');
    assert.notEqual(kind(worth, { state: 'busy' }), 'leave');
    assert.notEqual(kind(worth, { state: 'failed' }), 'leave');
    for (const v of ['SIDEGRADE', 'UNCERTAIN', 'NOT_EVALUATED', 'MINOR_DOWNGRADE', 'MEANINGFUL_DOWNGRADE', 'NOT_VIABLE', 'whatever']) {
      if (kind(worth, judged(v)) === 'leave') answers.push(worth + ' ' + v);
    }
  }
  assert.deepEqual(answers, ['no MINOR_DOWNGRADE', 'no MEANINGFUL_DOWNGRADE', 'no NOT_VIABLE']);
  assert.equal(kind('no', { state: 'off' }), 'noSell');
  assert.equal(kind('no', { state: 'busy' }), 'busy');
  assert.equal(kind('yes', { state: 'busy' }), 'price', 'o que vende não espera o PoB');
  assert.equal(answer('no', judged('UNCERTAIN')).versus, 'unsure', 'o PoB respondeu, mas sem certeza');
  assert.equal(answer('no', { state: 'failed' }).versus, 'failed');
});

test('ganhar de um lado e perder do outro não é "não vale guardar"', () => {
  const tie = (damage, ehp) => kind('no', judged('SIDEGRADE', { conflict: true, rows: moves(damage, ehp) }));
  assert.equal(kind('no', judged('SIDEGRADE')), 'same');
  assert.equal(tie(-10, 16), 'mixed');
  assert.equal(tie(125, -26), 'mixed', 'dobra o dano');
  assert.equal(tie(-78, 16), 'leave', 'maça numa feiticeira');
  assert.equal(tie(20, -30), 'leave');
  assert.equal(kind('no', judged('MINOR_UPGRADE', { rows: moves(-40, 80) })), 'mixed');
  assert.equal(kind('yes', judged('SIDEGRADE', { conflict: true })), 'price');
});

test('melhora segurada por resistência, mana ou Spirit: ganha e perde', () => {
  assert.equal(kind('no', judged('MINOR_DOWNGRADE', { gain_score: 72, rows: moves(21, -2) })), 'mixed', 'resistência saiu do limite');
  assert.equal(kind('no', judged('NOT_VIABLE', { gain_score: 74, rows: moves(40, 0) })), 'mixed', 'gasta mais mana do que regenera');
  assert.equal(kind('no', judged('SIDEGRADE', { gain_score: 77, rows: moves(8, 4) })), 'mixed', 'falta Spirit');
  assert.equal(kind('no', judged('MINOR_DOWNGRADE', { gain_score: 44, conflict: true, rows: moves(3, -8) })), 'leave', 'pior mesmo');
  assert.equal(kind('no', judged('NOT_VIABLE', { gain_score: 55, rows: moves(-100, 40) })), 'leave', 'a habilidade para');
  const spirit = { warnings: [{ code: 'SPIRIT_SHORTAGE_UNVERIFIED', metric: 'spirit', values: { cand: 125 } }] };
  assert.equal(kind('no', judged('MEANINGFUL_UPGRADE', spirit)), 'mixed', 'o PoB deixa ligado o que o Spirit não paga');
});

test('com dois lugares possíveis, responde pelo melhor', () => {
  const a = answer('no', vs(slot('MEANINGFUL_DOWNGRADE', { score: 14 }), { ...slot('MINOR_UPGRADE', { score: 58 }), label: 'Ring 2' }));
  assert.deepEqual([a.kind, a.slot.label], ['wearSlight', 'Ring 2']);
  const lost = [{ code: 'ATTRIBUTE_REQUIREMENT_LOST', metric: 'strength' }];
  const later = slot('NOT_VIABLE', { once_worn: { verdict: 'MEANINGFUL_UPGRADE', score: 70, lost } });
  assert.equal(kind('no', vs(later, slot('MINOR_UPGRADE', { score: 54 }))), 'wearSlight', 'antes o que dá para usar já');
  assert.equal(kind('no', vs(later, slot('SIDEGRADE', { score: 50 }))), 'keep');
});

test('o item que já está equipado, e o slot vazio', () => {
  const same = { item_name: 'Mine', rows: moves(0, 0) };
  assert.equal(kind('no', vs(slot('MEANINGFUL_UPGRADE', { item_name: 'Mine', rows: moves(12, 9) }), slot('SIDEGRADE', same))), 'worn', 'o PoB testa uma segunda cópia no outro anel');
  assert.equal(kind('no', judged('MEANINGFUL_UPGRADE', { item_name: 'Mine', rows: moves(12, 9) })), 'wear', 'mesmo nome, outros valores');
  const empty = { compared_against: { name: '' } };
  assert.equal(kind('no', judged('MINOR_UPGRADE', empty)), 'fills');
  assert.equal(kind('no', judged('SIDEGRADE', empty)), 'fills');
  assert.deepEqual([kind('yes', judged('SIDEGRADE', empty)), answer('yes', judged('SIDEGRADE', empty)).versus], ['price', 'empty']);
});

test('falta nível ou atributo: guardar, com o que o jogo marca', () => {
  const later = judged('NOT_VIABLE', { once_worn: { verdict: 'MEANINGFUL_UPGRADE', score: 70, lost: [], behind: true } });
  const needs = [{ what: 'level', value: 65 }];
  assert.deepEqual([kind('no', later, { needs }), answer('no', later, { needs }).behind], ['keep', false]);
  assert.equal(kind('no', judged('MEANINGFUL_UPGRADE'), { needs }), 'keep', 'o PoB não viu, mas o jogo marcou');
  assert.deepEqual([kind('no', later), answer('no', later).behind], ['wear', true], 'o jogo não marca nada: o personagem salvo é antigo');
  assert.equal(kind('no', judged('NOT_VIABLE', { once_worn: { verdict: 'MINOR_DOWNGRADE', score: 44 } }), { needs }), 'leave');
});

test('modificador sem tradução: sem certeza de que é pior nem de que não vende', () => {
  const partial = { partial: true };
  assert.deepEqual([kind('no', judged('MINOR_DOWNGRADE'), partial), answer('no', judged('MINOR_DOWNGRADE'), partial).versus], ['maybe', 'unsure']);
  assert.equal(kind('no', judged('MINOR_UPGRADE'), partial), 'wearSlight', 'já é melhor sem contar tudo');
});

test('requisitos que o jogo marca como não atendidos', () => {
  const needs = (line) => unmetNeeds(line).map((n) => `${n.what} ${n.value}`);
  assert.deepEqual(needs('Requires: Level 90 (unmet), 125 (augmented) Int'), ['level 90']);
  assert.deepEqual(needs('Requires: Level 72 (unmet), 81 (unmet) Str, 81 Dex'), ['level 72', 'strength 81']);
  assert.deepEqual(needs('Requires: 78 (unmet) Intelligence'), ['intelligence 78']);
  assert.deepEqual(needs('Requirements:\nLevel: 70 (unmet)\nStr: 78 (unmet)\nDex: 40'), ['level 70', 'strength 78']);
  assert.deepEqual(needs('Requires: Level 60, 90 Str'), []);
  const pt = fixtures.find((f) => f.lang === 'pt' && /^Requer: .*unmet/m.test(f.text));
  assert.deepEqual(needs(translateItemText(pt.text, buildDicts({}, new Map()))), ['strength 93'], 'jogo em português');
});

done();
