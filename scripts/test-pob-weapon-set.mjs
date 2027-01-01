// Real PoB2 engine (skipped without it): a build that fights with weapon set 2 is compared and searched by the weapons of that set.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module, { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const pobPath = path.join(process.env.APPDATA || '', 'Path of Building Community (PoE2)');
if (!fs.existsSync(path.join(pobPath, 'Launch.lua'))) {
  console.log('conjunto de armas: PULADO (PoB2 não instalado)');
  process.exit(77);
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-weapon-set-'));
const load = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'electron') return { app: { getPath: () => dir }, dialog: {}, ipcMain: { handle() {}, on() {} } };
  return load.call(this, request, ...rest);
};
const { PobWorker } = createRequire(import.meta.url)('../main/src/pob/pob-worker.cjs');

const first = fs.readFileSync(path.join(root, 'scripts/fixtures/follow/pob-zahduk.xml'), 'utf8');
// The same character with its weapons, and the passives of each set, the other way round.
const second = first
  .replace(/name="Weapon ([12]) Swap"/g, 'name="Weapon $1 Old"')
  .replace(/name="Weapon ([12])"/g, 'name="Weapon $1 Swap"')
  .replace(/name="Weapon ([12]) Old"/g, 'name="Weapon $1"')
  .replace(/slot="Weapon ([12])"/g, 'slot="Weapon $1 Swap"')
  .replace(/<(\/?)WeaponSet([12])\b/g, (_, slash, n) => `<${slash}WeaponSet${3 - n}`)
  .replace(/useSecondWeaponSet="(?:false|nil)"/g, 'useSecondWeaponSet="true"');
assert.notEqual(second, first);
assert.match(second, /useSecondWeaponSet="true"/);

const bow = 'Item Class: Bows\nRarity: Rare\nTest Thing\nObliterator Bow\n--------\nItem Level: 82\n--------\nAdds 30 to 50 Physical Damage\n175% increased Physical Damage';
const mace = 'Item Class: One Hand Maces\nRarity: Rare\nTest Thing\nWooden Club\n--------\nItem Level: 82\n--------\n20% increased Physical Damage';

const worker = new PobWorker(dir, () => {});
const run = async (xml, name) => {
  const buildPath = path.join(dir, `${name}.xml`);
  fs.writeFileSync(buildPath, xml);
  const build = { pobPath, buildPath, context: 'MAP', itemSet: '', treeSet: '', loadout: '' };
  const meta = await worker.traderGetMeta(build);
  assert.ok(meta.ok, JSON.stringify(meta).slice(0, 300));
  const deltas = [];
  const lines = [];
  for (const itemRaw of [bow, mace]) {
    const r = await worker.evaluateItem({ ...build, itemRaw });
    assert.ok(r.ok, JSON.stringify(r).slice(0, 300));
    lines.push(r.data.slots.map((s) => [s.pob_slot, s.presentation.pob_lines]));
    deltas.push(r.data.slots.map((s) => [s.pob_slot, s.presentation.verdict, s.presentation.rows.find((x) => x.key === 'primary_offense')?.percent_delta?.toFixed(1)]));
  }
  return { weapons: meta.data.slots.filter((s) => /^Weapon/.test(s.slot_name)).map((s) => [s.slot_name, s.equipped?.name]), deltas, lines };
};

let failed = false;
try {
  const a = await run(first, 'set1');
  const b = await run(second, 'set2');
  assert.deepEqual(b.weapons, a.weapons.map(([slot, name]) => [`${slot} Swap`, name]));
  assert.deepEqual(b.deltas, a.deltas);
  assert.ok(a.lines.flat().some(([, l]) => l?.length), 'as linhas do PoB2 vêm');
  assert.deepEqual(b.lines, a.lines);
  assert.ok(a.deltas.flat().some(([, , delta]) => delta && Number(delta) !== 0), 'a troca de arma tem que mudar o dano');

  // The player asks for the other set: here, a second pair of the same weapons.
  const weaponsOf = (meta) => meta.data.slots.filter((x) => /^Weapon/.test(x.slot_name)).map((x) => x.slot_name);
  const ask = async (name, xml, weaponSet, skill = '') => {
    const buildPath = path.join(dir, `${name}.xml`);
    fs.writeFileSync(buildPath, xml);
    const opts = { pobPath, buildPath, context: 'MAP', itemSet: '', treeSet: '', loadout: '', skill, weaponSet };
    const loaded = await worker.loadBuild(opts);
    assert.ok(loaded.ok, JSON.stringify(loaded).slice(0, 300));
    const meta = await worker.traderGetMeta(opts);
    assert.ok(meta.ok, JSON.stringify(meta).slice(0, 300));
    const skills = await worker.damageSkills(opts);
    return { build: loaded.data.build, dps: loaded.data.build.normalized.offense.primary_dps, weapons: weaponsOf(meta), skills: skills.data };
  };
  const near = (x, y) => Math.abs(x - y) <= Math.abs(y) * 1e-6;
  const own = await ask('ask1', first, 0);
  const both = first.replace(/<Slot itemId="0"[^>]*name="Weapon [12] Swap"\/>/g, '').replace(/<Slot ([^>]*)name="Weapon ([12])"([^>]*)\/>/g, (all, pre, n, post) => `${all}\n<Slot ${pre}name="Weapon ${n} Swap"${post}/>`);
  const other = await ask('ask2', both, 2);
  assert.deepEqual(other.weapons.sort(), ['Weapon 1 Swap', 'Weapon 2 Swap']);
  assert.equal(other.build.weapon_set_unused, false);
  assert.ok(other.dps > 0 && other.skills.length, 'as armas do segundo conjunto têm dano');
  const back = await ask('ask2', both, 0);
  assert.deepEqual([back.weapons.sort(), near(back.dps, own.dps)], [['Weapon 1', 'Weapon 2'], true], 'voltar deixa a build como era');
  const picked = await ask('ask2', both, 2, other.skills.at(-1).id);
  assert.equal(picked.build.chosen_skill, other.skills.at(-1).id);
  const firstSetOnly = (xml, which) =>
    xml.replace(/<Skill [\s\S]*?<\/Skill>/g, (group) => (which(group) ? group.replace(/ set[23]="\w+"/g, '').replace('<Skill ', '<Skill set2="false" set3="false" ') : group));
  // Every group locked to the first set, and no weapon in the second one to bring a skill of its own.
  const locked = await ask('ask3', firstSetOnly(first, () => true), 2);
  assert.deepEqual([locked.build.weapon_set_unused, locked.build.chosen_skill, locked.weapons.sort(), near(locked.dps, own.dps)], [true, '', ['Weapon 1', 'Weapon 2'], true]);
  assert.deepEqual([locked.skills, own.build.own_skill_fits, other.build.own_skill_fits, locked.build.own_skill_fits], [[], true, true, false]);
  // The main skill only works with the first set: the strongest one of the other set takes its place.
  const strongest = await ask('ask4', firstSetOnly(both, (group) => group.includes('nameSpec="Arc"')), 2);
  assert.deepEqual([strongest.build.weapon_set_unused, strongest.build.own_skill_fits, strongest.skills[0].name, strongest.build.chosen_skill], [false, false, 'Firestorm', strongest.skills[0].id]);
  // An item is measured against the weapon of the set asked for.
  const swapped = await worker.evaluateItem({ pobPath, buildPath: path.join(dir, 'ask2.xml'), context: 'MAP', itemRaw: mace, weaponSet: 2 });
  const now = swapped.data.slots[0].presentation.rows.find((x) => x.key === 'primary_offense');
  assert.ok(near(now.cur, other.dps) && now.cand !== now.cur, JSON.stringify(now));
  console.log('conjunto de armas (motor real): OK', JSON.stringify(b.deltas));
} catch (err) {
  failed = true;
  console.error('ERRO: conjunto de armas\n', err.message);
} finally {
  await worker.shutdown();
  fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
