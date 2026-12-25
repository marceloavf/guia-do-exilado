// Usage: npm run test:pob-checkup
// Real PoB2 engine (skipped without it): what the check-up reads from a character, and that reading it changes nothing.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module, { createRequire, registerHooks } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const pobPath = path.join(process.env.APPDATA || '', 'Path of Building Community (PoE2)');
if (!fs.existsSync(path.join(pobPath, 'Launch.lua'))) {
  console.log('conferência com o PoB2: PULADO (PoB2 não instalado)');
  process.exit(77);
}
registerHooks({
  resolve: (spec, ctx, next) => (/^\.\.?\//.test(spec) && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const { checkup, improved } = await import('../renderer/src/web/my-character/checkup.ts');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-checkup-'));
const load = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'electron') return { app: { getPath: () => dir }, dialog: {}, ipcMain: { handle() {}, on() {} } };
  return load.call(this, request, ...rest);
};
const { PobWorker } = createRequire(import.meta.url)('../main/src/pob/pob-worker.cjs');
const worker = new PobWorker(dir, () => {});
const xml = fs.readFileSync(path.join(root, 'scripts/fixtures/follow/pob-zahduk.xml'), 'utf8');

const must = (reply) => {
  assert.ok(reply.ok, JSON.stringify(reply).slice(0, 300));
  return reply.data;
};
let files = 0;
const buildOf = (text) => {
  const buildPath = path.join(dir, `build-${++files}.xml`);
  fs.writeFileSync(buildPath, text);
  return { pobPath, buildPath, context: 'MAP', itemSet: '', treeSet: '', loadout: '' };
};
const factsOf = async (text) => must(await worker.characterFacts(buildOf(text)));
const change = (text, from, to) => {
  const out = text.replace(from, to);
  assert.notEqual(out, text, `a amostra não tem ${from}`);
  return out;
};
const kinds = (facts) => checkup(facts).lines.map((l) => l.kind);
const slotOf = (facts, name) => facts.slots.find((s) => s.slot === name);
const nodesOf = (text) => /<Spec [^>]*? nodes="([^"]*)"/.exec(text)[1].split(',');

let failed = false;
try {
  const own = buildOf(xml);
  const before = must(await worker.loadBuild(own)).build.metrics;
  const facts = must(await worker.characterFacts(own));

  // A finished character: nothing to fix, and every number is the one of the sheet or of the file.
  assert.deepEqual([facts.level, facts.level_known, facts.quests, facts.points_lost, facts.damage], [100, true, 'lent', 0, true]);
  assert.equal(facts.slots.length, 10);
  assert.ok(facts.slots.every((s) => s.equipped && s.from_game));
  assert.deepEqual(slotOf(facts, 'Boots').resists, { fire: 38, cold: 43, lightning: 37 });
  assert.deepEqual([facts.gem.name, facts.gem.level, facts.gem.allowed], ['Arc', 20, 20]);
  assert.ok(facts.passives.includes('Mind Over Matter'));
  // Campaign rewards the file does not list: 10% of the act and 5% of Vorana's Boon on each element; chaos has none.
  for (const [element, key] of [['fire', 'FireResist'], ['cold', 'ColdResist'], ['lightning', 'LightningResist']]) assert.equal(facts.resists[element].total, before[key] + 15, element);
  assert.equal(facts.resists.chaos.total, before.ChaosResist);
  // This build gives 40% up on purpose while it has charges.
  assert.deepEqual([facts.resists.fire.chosen, facts.resists.chaos.chosen, facts.resists.fire.cap], [-40, 0, 75]);
  assert.deepEqual(checkup(facts), { notice: null, lines: [], checked: ['empty', 'resist', 'attribute', 'points', 'gem'], unsure: [], unread: [], rest: [], hidden: 0 });

  // What each attribute is asked for, and by what.
  const asked = Object.fromEntries(Object.entries(facts.attributes).map(([k, a]) => [k, [a.have, a.need, a.source]]));
  assert.deepEqual(asked, { str: [96, 80, 'Gem'], dex: [79, 59, 'Item'], int: [198, 157, 'Gem'] });
  assert.deepEqual([facts.points, facts.open_attributes, facts.unread, facts.chaos_immune, facts.gem.corrupted], [125, 0, [], false, true]);
  assert.deepEqual(facts.spirit, { total: 334, free: 51, sure: true });

  // Reading it did not leave the lent rewards in the build.
  assert.deepEqual(must(await worker.loadBuild(own)).build.metrics, before);
  assert.deepEqual(must(await worker.characterFacts(own)), facts);

  // Belt taken off.
  const bare = await factsOf(change(xml, /itemId="10"([^>]*name="Belt")/, 'itemId="0"$1'));
  assert.deepEqual(slotOf(bare, 'Belt'), { slot: 'Belt', equipped: false });
  assert.deepEqual(checkup(bare).lines[0].slots, ['Belt']);

  // Boots with "all Elemental Resistances" count for the three; without resistance the line shows and points at them.
  const boots = (text, to) => change(text, /(Blood Span[\s\S]*?)<\/Item>/, (all) => to(all));
  const spread = await factsOf(boots(xml, (t) => t.replace(/\+?\d+% to Fire Resistance/, '+20% to all Elemental Resistances')));
  assert.deepEqual(slotOf(spread, 'Boots').resists, { fire: 20, cold: 63, lightning: 57 });
  const worn = await factsOf(boots(xml, (t) => t.replace(/[^\n]*% to (?:Fire|Cold|Lightning) Resistance[^\n]*\n/g, '')));
  const low = checkup(worn).lines[0];
  assert.deepEqual([low.kind, low.gaps.map((g) => g.element), low.go.to], ['resist', ['fire', 'cold', 'lightning'], 'upgrader']);
  assert.equal(low.gaps[0].total, facts.resists.fire.total - 38 + 40);
  // The boots put back are what the panel says that got better, and the same reading twice says nothing.
  assert.deepEqual(improved(worn, facts), low.gaps.map((g) => ({ kind: 'resist', element: g.element, from: g.total, to: Math.min(facts.resists[g.element].cap, facts.resists[g.element].total - facts.resists[g.element].chosen) })));
  assert.deepEqual([improved(facts, worn), improved(worn, worn)], [[], []]);
  const weakest = slotOf(worn, low.weakSlot);
  assert.ok(weakest.rarity !== 'UNIQUE' && !weakest.resists.fire && !weakest.resists.cold && !weakest.resists.lightning, low.weakSlot);

  // Points with no path to the start: PoB2 drops them, and what is left is not the character's tree.
  const nodes = nodesOf(xml);
  const half = await factsOf(change(xml, nodes.join(','), nodes.slice(0, 50).join(',')));
  assert.ok(half.points_lost > 30, String(half.points_lost));
  assert.equal(checkup(half).notice.kind, 'no-tree');

  // A plan written by hand: PoB2 only gives an id to items that came from the game.
  assert.equal(checkup(await factsOf(xml.replace(/Unique ID: [^\n]*\n/g, ''))).notice.kind, 'plan');

  // Tree imported during the campaign: PoB2 wrote the penalty of that act in the file, and in maps there is only the last one.
  const penalty = /<Input[^>]*name="resistancePenalty"[^>]*\/>/g;
  const penalized = (n) => change(xml.replace(penalty, ''), /(<Config[^>]*>\s*(?:<ConfigSet[^>]*>)?)/, `$1<Input name="resistancePenalty" number="${n}"/>`);
  assert.deepEqual((await factsOf(penalized(-40))).resists, facts.resists);
  // At level 65 the last act can still be on, and PoB2 writes its -50%.
  const at65 = async (n) => (await factsOf(change(penalized(n), 'level="100"', 'level="65"'))).resists.cold.total;
  assert.deepEqual([(await at65(-50)) - (await at65(-60)), (await at65(-40)) - (await at65(-60))], [10, 0]);

  // Only the items imported in a new build: PoB2 goes back to level 1.
  const first = await factsOf(change(change(xml, nodes.join(','), ''), 'characterLevelAutoMode="false"', 'characterLevelAutoMode="true"'));
  assert.deepEqual([first.level, first.level_known, checkup(first).notice.kind], [1, false, 'no-tree']);

  // PoB2's current tree lists the rewards: with nearly all of them there, the list is trusted and nothing is lent.
  const TAKEN = { 46213: 'Gembloom Skull', 34570: 'Head of the Winter Wolf', 49123: 'The Flame Core', 49308: 'Sisters of Garukhan', 14354: 'Gemrot Skull', 9654: 'Eye of Hinekora' };
  const onTree = (ids) => change(xml, /treeVersion="[^"]*"/, 'treeVersion="1_0"').replace(nodes.join(','), [...nodes, ...ids].join(','));
  const listed = await factsOf(onTree(Object.keys(TAKEN)));
  assert.equal(listed.quests, 'listed');
  assert.deepEqual([...listed.quests_taken].sort(), Object.values(TAKEN).sort());
  // Three ticked by hand in PoB2 say nothing about the others: the same resistance as with none.
  const [few, zero] = [await factsOf(onTree(Object.keys(TAKEN).slice(0, 3))), await factsOf(onTree([]))];
  assert.deepEqual([few.quests, few.resists], ['lent', zero.resists]);

  // A notable that comes from an anoint, and not from the tree, counts for the lines PoB2 cannot read.
  const anointed = await factsOf(change(onTree([]), 'Allocates Paragon', 'Allocates Invigorating Archon'));
  assert.deepEqual([zero.unread, anointed.unread], [[], ['Archon Buffs also grant +20% to all Elemental Resistances']]);

  // PoB2 calls "main" the group that was open: a helper left at level 3 is not the skill of the build.
  const helper = await factsOf(change(xml, 'mainSocketGroup="8"', 'mainSocketGroup="6"'));
  assert.ok(helper.gem.level < 10 && helper.gem.top >= 20, JSON.stringify(helper.gem));
  assert.deepEqual(kinds(helper), []);

  assert.equal(helper.damage, true);
  const aura = await factsOf(change(xml, 'mainSocketGroup="8"', 'mainSocketGroup="7"'));
  assert.equal(aura.damage, false);

  // What makes a rule stay quiet: lines PoB2 cannot read, a resistance that is fixed, attributes without a choice, and Spirit that
  // it cannot count.
  const archon = 'Archon Buffs also grant +20% to all Elemental Resistances';
  assert.deepEqual((await factsOf(boots(xml, (t) => t.replace(/\+?38% to Fire Resistance/, archon)))).unread, [archon]);
  assert.equal((await factsOf(boots(xml, (t) => t.replace(/\+?38% to Fire Resistance/, 'Fire Resistance is 75%')))).resists.fire.fixed, true);
  assert.equal((await factsOf(change(xml, /<AttributeOverride[^>]*\/>/, ''))).open_attributes, 40);
  const group = (gem, from, to) => change(xml, new RegExp(`<Skill (?:(?!<Skill )[\\s\\S])*?nameSpec="${gem}"`), (all) => change(all, from, to));
  const second = await factsOf(group('Siphon Elements', '<Skill ', '<Skill set1="false" set2="true" '));
  assert.deepEqual([second.spirit.sure, second.attributes.int.source], [false, 'Other Set']);
  assert.equal((await factsOf(group('Siphon Elements', /enabled="true"/, 'enabled="false"'))).spirit.sure, false);

  // A base that this PoB2 does not have: the piece is worn, and nobody is told to fill the slot.
  const future = await factsOf(boots(xml, (t) => t.replace(/(Blood Span\n)[^\n]+/, '$1Boots of Another Patch')));
  assert.deepEqual(slotOf(future, 'Boots'), { slot: 'Boots', equipped: false, unread: true });
  assert.deepEqual([kinds(future), checkup(future).unsure], [[], ['resist', 'attribute']]);

  // The set and the tree picked in the app, not the ones active in the file.
  const setOne = /<ItemSet id="1"[\s\S]*?<\/ItemSet>/.exec(xml)[0];
  const specOne = /<Spec [\s\S]*?<\/Spec>/.exec(xml)[0];
  const two = change(change(xml, setOne, () => setOne + setOne.replace('id="1"', 'id="2"').replace('itemId="10"', 'itemId="0"')), specOne, () => specOne.replace(nodes.join(','), nodes.slice(0, 50).join(',')) + specOne);
  const pickedOf = async (picked) => must(await worker.characterFacts({ ...buildOf(two), ...picked }));
  const [first1, picked2] = [await pickedOf({ itemSet: '1', treeSet: '1' }), await pickedOf({ itemSet: '2', treeSet: '2' })];
  assert.deepEqual([slotOf(first1, 'Belt').equipped, first1.points_lost > 30], [true, true]);
  assert.deepEqual([slotOf(picked2, 'Belt').equipped, picked2.points_lost], [false, 0]);

  // PoB2 refuses a build of another game version and keeps the one before: its numbers are not this character's.
  assert.equal((await worker.characterFacts(buildOf(change(xml, / targetVersion="[^"]*"/, ' targetVersion="3_0"')))).ok, false);

  // "Can't use other Rings" and "Can't use Body Armour": the empty slot is the item's own rule.
  const swap = (slot, id, text) => change(change(xml, new RegExp(`itemId="${id}"([^>]*name="${slot}")`), 'itemId="0"$1'), text[0], text[1]);
  const ring = await factsOf(swap('Ring 1', 8, [/(Kalandra(?:'|&apos;)s Touch[\s\S]*?Implicits: \d+\n)/, "$1Can't use other Rings\n"]));
  assert.deepEqual([slotOf(ring, 'Ring 1').closed, kinds(ring).includes('empty')], [true, false]);
  const armour = await factsOf(swap('Body Armour', 3, [/(Grim Corona[\s\S]*?Implicits: \d+\n)/, "$1Can't use Body Armour\n"]));
  assert.deepEqual([slotOf(armour, 'Body Armour').closed, kinds(armour).includes('empty')], [true, false]);

  // Fire that hits as physical (The Rat Cage): fire resistance does nothing.
  const rat = await factsOf(boots(xml, (t) => t.replace(/\+?38% to Fire Resistance/, '100% of Fire Damage from Hits taken as Physical Damage')));
  assert.deepEqual([rat.resists.fire.fixed, rat.resists.cold.fixed], [true, false]);

  // Same class at a low level: nothing is lent before the first act ends.
  const young = await factsOf(change(xml, 'level="100"', 'level="8"'));
  assert.deepEqual([young.level, young.quests, kinds(young)], [8, 'none', []]);
  console.log('conferência com o PoB2: OK');
} catch (err) {
  failed = true;
  console.error('ERRO: conferência com o PoB2\n', err.message, '\n', err.stack?.split('\n').find((l) => l.includes('test-pob-checkup')));
} finally {
  await worker.shutdown();
  fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
