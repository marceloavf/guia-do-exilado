// Usage: npm run test:price-add-mod
// "Add modifier" in the price check: the modifiers an item class can have, the ones left out and the filter each one becomes.
// The part that matches mods needs the trade lists the app saved; without them (CI) a small list made here is used.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { checkQuery, fixtureText, loadFixtures, loadTradeData, makePriceData, root, runner } from './item-fixtures.mjs';

const { parseItem } = await import('../renderer/src/parser/item-parser.ts');
const { buildPlan } = await import('../renderer/src/web/price-check/filters/create-plan.ts');
const { applyRange } = await import('../renderer/src/web/price-check/filters/adjust-filters.ts');
const { buildSearchQuery } = await import('../renderer/src/web/price-check/trade/pathofexile-trade.ts');
const { addableMods, canAddMods, toFilter, atTier, atValue, withAdded, groupMods } = await import('../renderer/src/web/price-check/filters/addable-mods.ts');

const { test, note, done } = runner('adicionar modificador no price check');
const range = (lo, hi) => `(${lo}—${hi})`;
const row = (fam, gen, lvl, en, pt, extra = {}) => ({ id: fam + lvl, fam, gen, lvl, w: 1, tags: [], en, pt, ...extra });
const life = (lvl, lo, hi) => row('Life', 1, lvl, `+${range(lo, hi)} to maximum Life`, `+${range(lo, hi)} de vida máxima`);
const rarity = (gen, lvl, lo, hi) => row('Rarity' + gen, gen, lvl, `${range(lo, hi)}% increased Rarity of Items found`, `Raridade de itens encontrados aumentada em ${range(lo, hi)}%`);
const ROWS = [
  life(1, 10, 19), life(20, 60, 79), life(40, 80, 99), life(60, 100, 119),
  row('LifeEs', 1, 50, `${range(30, 42)}% increased Energy Shield\n+${range(40, 49)} to maximum Life`, `Escudo de energia aumentado em ${range(30, 42)}%\n+${range(40, 49)} de vida máxima`),
  row('Fire', 2, 10, `+${range(6, 10)}% to Fire Resistance`, `+${range(6, 10)}% à resistência a dano de fogo`),
  row('Req', 2, 30, `${range(30, 35)}% reduced Attribute Requirements`, `Requisitos de atributo reduzidos em ${range(30, 35)}%`),
  row('AddFire', 1, 30, `Adds ${range(10, 14)} to ${range(20, 24)} Fire damage to Attacks`, `Adiciona ${range(10, 14)} a ${range(20, 24)} de dano de fogo a ataques`),
  row('Minion', 2, 41, '+2 to Level of all Minion Skills', '+2 ao nível de todas as habilidades de lacaio'),
  row('Minion', 2, 20, '+1 to Level of all Minion Skills', '+1 ao nível de todas as habilidades de lacaio'),
  row('ChaosFire', 2, 65, `+${range(13, 17)}% to Fire and Chaos Resistances`, `+${range(13, 17)}% de resistência a dano de caos e fogo`, { own: true }),
  row('Life', 1, 65, `+${range(80, 99)} to maximum Life`, `+${range(80, 99)} de vida máxima`, { own: true }),
  rarity(1, 40, 15, 19), rarity(2, 40, 11, 14),
  row('Odd', 1, 1, 'Something the site does not know', 'Algo que o site não conhece'),
];
const entry = (id, text) => ({ id, text });
const LISTS = {
  items: [], static: [],
  stats: [
    { id: 'explicit', entries: [
      entry('explicit.stat_3299347043', '# to maximum Life'), entry('explicit.stat_4015621042', '#% increased Energy Shield'), entry('explicit.stat_3372524247', '#% to Fire Resistance'),
      entry('explicit.stat_3639275092', '#% increased Attribute Requirements'), entry('explicit.stat_1573130764', 'Adds # to # Fire damage to Attacks'), entry('explicit.stat_2162097452', '# to Level of all Minion Skills'),
      entry('explicit.stat_3917489142', '#% increased Rarity of Items found'),
    ] },
    { id: 'desecrated', entries: [entry('desecrated.stat_378817135', '#% to Fire and Chaos Resistances'), entry('desecrated.stat_3299347043', '# to maximum Life')] },
  ],
};
const data = await makePriceData(LISTS);
const ITEM = parseItem('Item Class: Helmets\nRarity: Rare\nDusk Crown\nAncestral Tiara\n--------\nEnergy Shield: 100\n--------\nItem Level: 81\n--------\n+36% to Fire Resistance\n');
const plan = buildPlan(ITEM, data, 10);
const all = addableMods(ROWS, ITEM, data, []);
const find = (list, re, gen) => list.find((m) => re.test(m.best.en) && (!gen || m.gen === gen));

test('one line per search, best roll written, with every tier from the best to the worst', () => {
  const m = find(all, /maximum Life/);
  assert.equal(all.filter((x) => /maximum Life/.test(x.best.en)).length, 1);
  assert.deepEqual([m.best.en, m.best.pt, m.gen, m.steps.map((s) => s.at)], ['+119 to maximum Life', '+119 de vida máxima', 1, [100, 80, 60, 10]]);
});
test('a line of a two-line mod shows only when no simple mod has it', () => {
  assert.equal(find(all, /increased Energy Shield/).steps.length, 1);
  assert.equal(find(all, /\n/), undefined);
});
test('the mod the site does not know stays out', () => assert.equal(find(all, /Something/), undefined));
test('the same mod as prefix and suffix is in both groups', () => assert.deepEqual([find(all, /Rarity/, 1).steps[0].at, find(all, /Rarity/, 2).steps[0].at], [15, 11]));
test('a desecrated mod shows only when there is no normal version, with one id', () => {
  const s = toFilter(find(all, /Fire and Chaos/));
  assert.deepEqual([s.tradeId, s.alt, s.origin], ['desecrated.stat_378817135', undefined, 'desecrated']);
  assert.equal(all.filter((m) => m.stat.tradeId.startsWith('desecrated.')).length, 1);
});
test('mods the item already has are left out', () => {
  assert.ok(find(all, /to Fire Resistance/));
  assert.equal(find(addableMods(ROWS, ITEM, data, plan.stats), /to Fire Resistance/), undefined);
  const added = toFilter(find(all, /Rarity/, 1));
  assert.equal(find(addableMods(ROWS, ITEM, data, [...plan.stats, added]), /Rarity/), undefined);
});
test('comes in at tier 3, or the last one', () => {
  const s = toFilter(find(all, /maximum Life/));
  assert.deepEqual([s.tier, s.min, s.max, s.text, s.textPt, s.enabled], [3, 60, null, '+60 to maximum Life', '+60 de vida máxima', true]);
  assert.deepEqual([toFilter(find(all, /Minion/)).tier, toFilter(find(all, /Minion/)).min], [2, 1]);
});
test('another tier, any value and a typed number', () => {
  const s = toFilter(find(all, /maximum Life/));
  const pick = (x) => [x.tier, x.min, x.text];
  assert.deepEqual(pick(atTier(s, 1)), [1, 100, '+100 to maximum Life']);
  assert.deepEqual(pick(atTier(s, null)), [undefined, null, '+# to maximum Life']);
  assert.deepEqual(pick(atValue(s, 85)), [2, 85, '+85 to maximum Life']);
  assert.deepEqual(pick(atValue(s, 5)), [undefined, 5, '+5 to maximum Life']);
  assert.deepEqual(pick(atValue(s, null)), [undefined, null, '+# to maximum Life']);
  assert.deepEqual(pick(atValue(s, -20)), [undefined, -20, '-20 to maximum Life'], 'o texto diz o número que vai na busca');
  assert.equal(s.min, 60, 'o filtro de antes não muda');
});
test('"Adds # to #" is searched by the average', () => {
  const s = toFilter(find(all, /^Adds/));
  assert.deepEqual([s.min, s.text], [15, 'Adds 10 to 20 Fire damage to Attacks']);
  assert.equal(atValue(s, 16).text, 'Adds # to # Fire damage to Attacks');
});
test('fewer requirements: the site takes the number turned around, as a maximum', () => {
  const s = toFilter(find(all, /Attribute Requirements/));
  assert.deepEqual([s.min, s.max, s.text], [null, -30, '30% reduced Attribute Requirements']);
  assert.deepEqual([atTier(s, null).min, atTier(s, null).max], [null, null]);
});
test('a number typed on a "reduced" mod stays reduced', () => {
  const s = atValue(toFilter(find(all, /Attribute Requirements/)), 20);
  assert.deepEqual([s.max, s.min, s.text], [-20, null, '20% reduced Attribute Requirements']);
});
test('exact or broad leaves the added mod alone', () => {
  const s = toFilter(find(all, /maximum Life/));
  for (const pct of [0, 10]) assert.equal(applyRange(withAdded(plan, [s]), pct).stats.at(-1).min, 60);
});
test('goes in the search as one plain filter, and the item keeps its own', () => {
  const p = withAdded(plan, [toFilter(find(all, /maximum Life/))]);
  const q = buildSearchQuery(p, 'securable');
  checkQuery('adicionado', q, false, p);
  assert.deepEqual(q.query.stats[0].filters.at(-1), { id: 'explicit.stat_3299347043', value: { min: 60 }, disabled: false });
  assert.equal(p.stats.length, plan.stats.length + 1);
  assert.equal(p.filters.rarity.value, 'rare');
});
test('a normal or magic item stops asking for its own rarity', () => {
  const added = [toFilter(find(all, /maximum Life/))];
  for (const value of ['normal', 'magic']) {
    const p = { ...plan, filters: { ...plan.filters, rarity: { enabled: true, value } } };
    assert.equal(withAdded(p, added).filters.rarity.value, 'nonunique');
    assert.equal(withAdded(p, []).filters.rarity.value, value);
  }
});
test('only for equipment that can have more mods', () => {
  assert.ok(canAddMods(plan, ITEM));
  assert.equal(canAddMods({ ...plan, unique: { name: 'x', type: 'y' } }, ITEM), false);
  assert.equal(canAddMods({ ...plan, gem: 'x' }, ITEM), false);
  assert.equal(canAddMods({ ...plan, mode: 'bulk' }, ITEM), false);
  assert.equal(canAddMods(plan, { ...ITEM, rarity: 'Unique' }), false);
  assert.equal(canAddMods(plan, { ...ITEM, unidentified: true }), false);
});
test('prefixes first, then suffixes, each in alphabetical order without the numbers', () => {
  const names = (q, lang) => groupMods(all, (m) => m.best[lang], q).map((g) => [g.gen, g.mods.map((m) => m.best[lang])]);
  assert.deepEqual(names('', 'pt'), [
    [1, ['Adiciona 14 a 24 de dano de fogo a ataques', 'Escudo de energia aumentado em 42%', 'Raridade de itens encontrados aumentada em 19%', '+119 de vida máxima']],
    [2, ['+2 ao nível de todas as habilidades de lacaio', 'Raridade de itens encontrados aumentada em 14%', 'Requisitos de atributo reduzidos em 35%', '+17% de resistência a dano de caos e fogo', '+10% à resistência a dano de fogo']],
  ]);
  assert.deepEqual(names('MAXIMA', 'pt'), [[1, ['+119 de vida máxima']]]);
  assert.deepEqual(names('fogo caos', 'pt'), [[2, ['+17% de resistência a dano de caos e fogo']]]);
  assert.deepEqual(names('life', 'pt'), [[1, ['+119 de vida máxima']]], 'o nome em inglês também acha');
  assert.deepEqual(names('vida maxima', 'en'), [[1, ['+119 to maximum Life']]], 'e o português, com o jogo em inglês');
  assert.deepEqual(names('nada disso', 'en'), []);
});

// ---------- Real lists: every class of the Craft tables ----------
const trade = loadTradeData();
if (!trade) note('pulado: todas as classes (abra um preço no app uma vez para baixar as listas)');
else {
  const real = await makePriceData(trade.en);
  const dir = path.join(root, 'renderer', 'public', 'data', 'craft');
  const load = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const CLASS = { Diamond: 'Jewels' };
  let mods = 0;
  let slowest = 0;
  for (const c of load('index.json').classes) {
    test(`classe ${c.slug}`, () => {
      const d = load(c.slug + '.json');
      const rows = [...d.mods, ...(d.desecrated ?? []).map((r) => ({ ...r, own: true }))];
      const item = { ...ITEM, mods: [], itemClass: CLASS[c.slug] ?? d.title.en.replace(/ \(.*$/, '') };
      const from = performance.now();
      const list = addableMods(rows, item, real, []);
      slowest = Math.max(slowest, performance.now() - from);
      mods += list.length;
      assert.ok(list.length > 4, `só ${list.length}`);
      const seen = new Set();
      for (const m of list) {
        const id = m.gen + m.stat.tradeId;
        assert.ok(!seen.has(id), `repetido: ${m.best.en}`);
        seen.add(id);
        assert.ok(!/[()—]/.test(m.best.en.replace(/\([A-Za-z ]+\)/g, '')), `faixa no texto: ${m.best.en}`);
        assert.ok(m.best.pt, `sem português: ${m.best.en}`);
        const s = toFilter(m);
        assert.ok(!(s.min < 0), `mínimo negativo aceita item pior: ${m.best.en} ${s.min}`);
        if (m.steps.length) assert.ok(Number.isFinite(s.min ?? s.max), `sem número: ${m.best.en}`);
        for (let i = 1; i < m.steps.length; i++) assert.ok(s.lowerBetter ? m.steps[i].at > m.steps[i - 1].at : m.steps[i].at < m.steps[i - 1].at, `tiers fora de ordem: ${m.best.en}`);
      }
      const p = withAdded({ ...plan, stats: [] }, list.slice(0, 6).map((m) => toFilter(m)));
      checkQuery(c.slug, buildSearchQuery(p, 'securable'), false, p);
    });
  }
  test('rápido em qualquer classe', () => assert.ok(slowest < 400, `${Math.round(slowest)} ms`));
  test('real item: what it has is out of the list', () => {
    const item = parseItem(fixtureText(loadFixtures(), 'items/obliterator-bow.txt'));
    const p = buildPlan(item, real, 10);
    const own = new Set(p.stats.map((s) => s.tradeId));
    const list = addableMods(load('Bows.json').mods, item, real, p.stats);
    assert.ok(list.length > 5 && list.every((m) => !own.has(m.stat.tradeId)));
  });
  note(`${mods} modificadores nas classes, a mais lenta em ${Math.round(slowest)} ms`);
}
done();
