// Usage: node scripts/test-craft-import.mjs
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// The app imports without the .ts extension.
registerHooks({
  resolve: (spec, ctx, next) => (/^\.\.?\//.test(spec) && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const { parseItem } = await import('../renderer/src/parser/item-parser.ts');
const { canSimulate, importCandidates, importItem } = await import('../renderer/src/web/craft/craft-import.ts');
const { withoutHiddenStats } = await import('../renderer/src/web/craft/craft-import-runes.ts');
const { essenceMaterials, modText, tierMap, tierOf } = await import('../renderer/src/web/craft/craft-engine.ts');

const root = path.resolve(import.meta.dirname, '..');
const dataDir = path.join(root, 'renderer/public/data/craft');
const index = JSON.parse(fs.readFileSync(path.join(dataDir, 'index.json'), 'utf8'));

// As the app loads it.
function read(slug) {
  return withoutHiddenStats(JSON.parse(fs.readFileSync(path.join(dataDir, slug + '.json'), 'utf8')));
}

function load(file) {
  const p = parseItem(fs.readFileSync(path.join(root, 'scripts/fixtures/items', file), 'utf8'));
  for (const slug of importCandidates(p, index.classes)) {
    const r = importItem(p, read(slug));
    if (r) return { p, r };
  }
  return null;
}

const dagger = load('obsidian-dagger-ambush-bleed.txt');
assert.ok(dagger, 'dagger imports');
assert.equal(dagger.r.item.base.name, 'Obsidian Dagger');
assert.equal(dagger.r.item.ilvl, 47);
assert.equal(dagger.r.item.rarity, 'rare');
assert.equal(dagger.r.item.mods.length + dagger.r.missed, 4);
assert.ok(dagger.r.item.mods.length >= 3, 'most dagger mods match: ' + dagger.r.missed + ' missed');
const phys = dagger.r.item.mods.find((m) => m.row.en.includes('increased Physical Damage'));
assert.deepEqual(phys?.vals, [130]);

const bow = load('obliterator-bow.txt');
assert.ok(bow, 'bow imports');
assert.ok(bow.r.item.mods.some((m) => m.fractured), 'fractured mod kept');
assert.ok(bow.r.item.mods.some((m) => m.src === 'desecrated'), 'desecrated mod kept');
console.log('ok (item copiado no simulador)', dagger.r.missed, bow.r.missed);

// The tier shown is the one the game prints, on a modifier from an essence too.
{
  const { p, r } = load('behemoth-suit-rune-res.txt');
  const tm = tierMap(read(r.item.slug));
  const crafted = r.item.mods.find((m) => m.src === 'essence');
  assert.equal(modText(crafted, 'en'), '+32% to Lightning Resistance');
  assert.equal(tierOf(tm, crafted.row), p.mods.find((m) => m.origin === 'crafted').tier, 'tier do modificador de essência');
  // The rows of the 1.0 shields have no id. A line only the essence gives (Abyss) is a single tier.
  for (const slug of [r.item.slug, 'Tower_Shields']) {
    const data = read(slug);
    const shown = (name) => tierOf(tierMap(data), essenceMaterials(data).find((m) => m.name === name).row);
    assert.deepEqual(['Lesser Essence of Grounding', 'Essence of Grounding', 'Greater Essence of Grounding', 'Essence of the Abyss'].map(shown), [7, 5, 3, 1], slug);
  }
  console.log('ok (tier de essência igual ao do jogo)');
}

// A pasted item can't break the game's limits: one desecrated, a rare's count per side.
{
  const p = parseItem(fs.readFileSync(path.join(root, 'scripts/fixtures/items', 'obliterator-bow.txt'), 'utf8'));
  const data = JSON.parse(fs.readFileSync(path.join(dataDir, 'Bows.json'), 'utf8'));
  const allFrac = importItem({ ...p, mods: p.mods.map((m) => ({ ...m, origin: 'fractured' })) }, data);
  assert.ok(allFrac.item.mods.every((m) => m.fractured), 'reforged items have several fractured modifiers');
  const allDes = importItem({ ...p, mods: p.mods.map((m) => ({ ...m, origin: 'desecrated' })) }, data);
  assert.equal(allDes.item.mods.filter((m) => m.src === 'desecrated').length, 1);
  const pre = p.mods.filter((m) => m.kind === 'prefix');
  const many = importItem({ ...p, mods: [...p.mods, ...pre, ...pre] }, data);
  assert.ok([1, 2].every((g) => many.item.mods.filter((m) => m.row.gen === g).length <= many.item.cap));
  const magic = importItem({ ...p, rarity: 'Magic', mods: pre.slice(0, 2) }, data);
  assert.equal(magic.item.rarity, pre.length >= 2 ? 'rare' : 'magic', 'two prefixes do not fit a magic item');
  const ring = JSON.parse(fs.readFileSync(path.join(dataDir, 'Rings.json'), 'utf8'));
  const wide = ring.bases.find((b) => b.implicit.some((l) => /\+\d Prefix Modifiers? allowed/.test(l)));
  assert.ok(wide, 'anel com mais prefixos');
  const fams = new Map(ring.mods.filter((r) => r.gen === 1 && r.w > 0).map((r) => [r.fam, r]));
  const rows = [...fams.values()].slice(0, 6);
  const line = (r) => ({ kind: 'prefix', lines: r.en.split('\n').map((text) => [{ text: text.replace(/\(([+-]?\d+(?:\.\d+)?)[—–-][^)]*\)/g, '$1') }]) });
  const wideItem = importItem({ itemClass: 'Rings', rarity: 'Rare', name: 'x', base: wide.name, itemLevel: 82, mods: rows.map(line), properties: [], attrs: [] }, ring);
  assert.ok(wideItem.item.mods.length > 3, `${wide.name}: ${wideItem.item.mods.length} prefixos`);
  console.log('ok (limites do jogo na importação)');
}
{
  const can = (itemClass, base, rarity = 'Rare') => canSimulate({ itemClass, base, rarity }, index.classes);
  assert.deepEqual(['Tablet', 'Waystones', 'Relics', 'Life Flasks', 'Charms'].map((c) => can(c, 'x')), [false, false, false, false, false]);
  assert.deepEqual([can('Rings', 'Ruby Ring'), can('Jewels', 'Ruby'), can('Rings', 'Ruby Ring', 'Unique')], [true, true, false]);
  console.log('ok (quem abre no simulador)');
}
{
  // "Desecrated Prefix" is a modifier the player has not revealed yet: it takes a place on the item.
  const tiara = fs.readFileSync(path.join(root, 'scripts/fixtures/items/tiara-unrevealed-prefix.txt'), 'utf8');
  const suffix = tiara.replace(/\{ Crafted Suffix[^\n]*\n[^\n]*\n/, '').replace('{ Prefix Modifier "Veiled" }', '{ Suffix Modifier "Veiled" }').replace('Desecrated Prefix', 'Desecrated Suffix');
  for (const [text, gen, total] of [[tiara, 1, 6], [suffix, 2, 5]]) {
    const p = parseItem(text);
    const data = JSON.parse(fs.readFileSync(path.join(dataDir, 'Helmets_int.json'), 'utf8'));
    const r = importItem(p, data);
    assert.deepEqual(r.item.mods.filter((m) => m.unrevealed).map((m) => [m.row.gen, m.src]), [[gen, 'desecrated']]);
    assert.deepEqual([r.item.mods.length, r.missed], [total, 0]);
  }
  console.log('ok (modificador profanado ainda escondido)');
}
{
  // PoE2DB writes the three attributes in one line; the item has only its own.
  const data = JSON.parse(fs.readFileSync(path.join(dataDir, 'Amulets.json'), 'utf8'));
  for (const attr of ['Strength', 'Dexterity', 'Intelligence']) {
    const r = importItem(parseItem(`Item Class: Amulets\nRarity: Rare\nTest Thing\nJade Amulet\n--------\nItem Level: 82\n--------\n{ Suffix Modifier "of the Essence" — Attribute }\n9(7-10)% increased ${attr}`), data);
    assert.deepEqual([r.item.mods.map((m) => m.row.en), r.missed], [[`(7—10)% increased ${attr}`], 0]);
  }
  console.log('ok (essência perfeita de infinitude copiada do jogo)');
}

// What a rare item with these lines becomes in the simulator.
const paste = (slug, lines, { base = read(slug).bases[0].name, extra = '', end = '' } = {}) =>
  importItem(parseItem(`Item Class: ${read(slug).title.en}\nRarity: Rare\nTest Thing\n${base}\n${extra}--------\nItem Level: 82\n--------\n${lines}${end}`), read(slug));
{
  // Corruption enchantments: the basic one and the one the Orbs of Sacrifice raise differ only by the number.
  const enchants = (slug, line) => paste(slug, `{ Corruption Enhancement }\n${line}`, { end: '\n--------\nCorrupted' }).item.enchants?.map((m) => modText(m, 'en'));
  for (const [slug, ...lines] of [
    ['Bows', '7(6-8)% increased Attack Speed', 'Bow Attacks fire 1 additional Arrows', 'Bow Attacks fire 2 additional Arrows'],
    ['Staves', '+1 to Level of all Cold Spell Skills', '+2 to Level of all Cold Spell Skills'],
    ['Amulets', 'Leech 3% of Physical Attack Damage as Life', 'Leech 9% of Physical Attack Damage as Life'],
  ])
    assert.deepEqual(lines.map((l) => enchants(slug, l)), lines.map((l) => [l.replace(/\(.*?\)/, '')]), slug);
  console.log('ok (encantamento de corrupção com o valor dele)');
}
{
  // The game prints the tier and the range without the catalyst's bonus: that is what the simulator keeps, with the quality beside it.
  const life = '{ Prefix Modifier "Virile" (Tier: 3) — Life — 20% Increased }\n+116(100-119) to maximum Life';
  const quality = (kind) => paste('Amulets', life, { extra: `--------\nQuality (${kind} Modifiers): +20% (augmented)\n` }).item;
  const amulet = quality('Life');
  assert.deepEqual([amulet.mods.map((m) => modText(m, 'en')), amulet.mods.map((m) => tierOf(tierMap(read('Amulets')), m.row)), amulet.quality], [['+116 to maximum Life'], [3], { kind: 'life', value: 20 }]);
  assert.deepEqual([quality('Defence').quality.kind, quality('Attribute').quality.kind], ['defences', 'attribute']);
  assert.equal('quality' in paste('Amulets', life).item, false);
  console.log('ok (anel ou amuleto com qualidade de catalisador)');
}
{
  // What is socketed comes along: these boots have a fourth suffix and a modifier only their runes allow.
  const boots = (runes, sockets = 'S S') =>
    paste(
      'Boots_str_dex',
      [
        ...(runes.length ? [runes.map((r) => r + ' (rune)').join('\n') + '\n--------'] : []),
        '{ Suffix Modifier "of Archaeology" }\n16(15-18)% increased Rarity of Items found',
        '{ Suffix Modifier "of the Magma" }\n+38(36-40)% to Fire Resistance',
        '{ Suffix Modifier "of the Fox" }\n+20(17-20) to Dexterity',
        '{ Desecrated Suffix Modifier "of Chronomancy" }\n29(24-30)% increased Cooldown Recovery Rate',
      ].join('\n'),
      { extra: `--------\nSockets: ${sockets} \n` },
    );
  const seen = ({ item, missed }) => [item.sockets, item.socketed.map((s) => s.name.en), item.mods.length, missed];
  assert.deepEqual(seen(boots(['+1 Suffix Modifier allowed', 'Can roll Chronomancy modifiers'])), [2, ["Serle's Triumph", "Uhtred's Sidereus"], 4, 0]);
  assert.deepEqual(seen(boots([])), [2, [], 3, 1]);
  // Equal runes come in one line, and a line no rune of the class has leaves the socket empty.
  assert.deepEqual(seen(boots(['+36% to Cold Resistance', '1% to nothing'], 'S S S')), [3, ['Greater Glacial Rune', 'Greater Glacial Rune'], 3, 1]);
  console.log('ok (runas do item copiado)');
}
{
  // Modifiers no essence and no ordinary roll gives: from an alloy, a Liquid Emotion and the Altered Collarbone.
  const side = (r) => (r.gen === 1 ? 'Prefix' : 'Suffix');
  const lines = (r) => r.en.replace(/\(([+-]?[\d.]+)—([+-]?[\d.]+)\)/g, '$2($1-$2)');
  const sources = { Crafted: (d) => [...(d.alloys ?? []), ...(d.liquids ?? [])], Desecrated: (d) => d.sources.find((s) => s.id === 'otherworldly')?.rows ?? [] };
  for (const [slug, origin, src] of [['Gloves_str', 'Crafted', 'essence'], ['Ruby', 'Crafted', 'essence'], ['Rings', 'Desecrated', 'desecrated']]) {
    const rows = sources[origin](read(slug));
    const got = rows.map((r) => paste(slug, `{ ${origin} ${side(r)} Modifier "x" }\n${lines(r)}`)).map(({ item, missed }) => [item.mods.map((m) => [modText(m, 'en'), m.src]), missed]);
    assert.ok(rows.length > 6);
    assert.deepEqual(got, rows.map((r) => [[[lines(r).replace(/\([^)]*\)/g, ''), src]], 0]), slug);
  }
  // "+1 Suffix Modifier allowed" makes room for the third suffix, wherever it is on the list.
  const ruby = read('Ruby');
  const suffixes = [...new Map(ruby.mods.filter((r) => r.gen === 2 && r.w > 0).map((r) => [r.fam, r])).values()].slice(0, 3).map((r) => `{ Suffix Modifier "x" }\n${lines(r)}`);
  const room = '{ Crafted Prefix Modifier "x" }\n+1 Suffix Modifier allowed';
  assert.deepEqual([[room, ...suffixes], [...suffixes, room], suffixes].map((l) => paste('Ruby', l.join('\n'))).map((r) => [r.item.mods.length, r.missed]), [[4, 0], [4, 0], [2, 1]]);
  console.log('ok (ligas, emoções líquidas e Altered Collarbone na importação)');
}

// Alloys, liquid emotions, influence groups, runes and quality come from the copy too.
{
  const RANGES = /\(([+-]?\d+(?:\.\d+)?)[—–-]([+-]?\d+(?:\.\d+)?)\)/g;
  const copy = (data, base, mods, { quality = '', sockets = '', runes = [] } = {}) =>
    parseItem([`Item Class: ${data.group === 'jewel' ? 'Jewels' : data.title.en}`, 'Rarity: Rare', 'Test Thing', base, ...(quality ? ['--------', quality] : []), ...(sockets ? ['--------', 'Sockets: ' + sockets] : []), '--------', 'Item Level: 85', ...(runes.length ? ['--------', ...runes.map((r) => r + ' (rune)')] : []), '--------', ...mods].join('\n'));
  const line = (row, tag) => [`{ ${tag} ${row.gen === 1 ? 'Prefix' : 'Suffix'} Modifier "X" }`, row.en.replace(RANGES, (_, a, b) => `${a}(${a}-${b})`)];

  let rows = 0;
  for (const c of index.classes) {
    const data = read(c.slug);
    const groups = data.sources.filter((s) => s.id !== 'corrupted' && s.id !== 'sacrifice' && s.id !== 'bloodmark');
    for (const [tag, list] of [['Crafted', data.alloys ?? []], ['Crafted', data.liquids ?? []], ...groups.map((s) => ['Desecrated', s.rows.filter((r) => r.w > 0)])]) {
      // One of each family is enough: the tiers go through the same path.
      for (const row of new Map(list.map((r) => [r.fam + r.gen, r])).values()) {
        const r = importItem(copy(data, data.bases[0].name, line(row, tag)), data);
        assert.equal(r?.missed, 0, `${c.slug}: ${row.en}`);
        rows++;
      }
    }
  }
  assert.ok(rows > 300, 'linhas conferidas: ' + rows);

  const suit = load('behemoth-suit-rune-res.txt').r.item;
  assert.deepEqual([suit.quality, suit.socketed.map((s) => s.name.en)], [{ value: 20 }, ['Greater Glacial Rune', 'Greater Glacial Rune']], '"+36%" são duas runas de 18%');
  assert.deepEqual(bow.r.item.socketed.map((s) => s.name.en), ["Saqawal's Rune of the Sky"], 'uma runa com duas linhas');

  const boots = read('Boots_str_dex');
  const runes = (...names) => names.map((n) => boots.sockets.find((s) => s.name.en === n).en.split(', ')[0]);
  const four = [...new Map(boots.mods.filter((r) => r.gen === 2 && r.w > 0).map((r) => [r.fam, r])).values()].slice(0, 4).flatMap((r) => line(r, ''));
  const serle = importItem(copy(boots, boots.bases[0].name, four, { sockets: 'S S', runes: runes("Serle's Triumph", "Uhtred's Sidereus") }), boots);
  assert.deepEqual([serle.missed, serle.item.mods.length, serle.item.socketed.map((s) => s.name.en)], [0, 4, ["Serle's Triumph", "Uhtred's Sidereus"]], 'a runa que dá o quarto sufixo');
  assert.equal(importItem(copy(boots, boots.bases[0].name, four, { sockets: 'S S' }), boots).missed, 1, 'sem a runa o quarto não cabe');
  const inBoots = (sockets, ...lines) => importItem(copy(boots, boots.bases[0].name, [], { sockets, runes: lines }), boots).item.socketed.map((s) => s.name.en);
  // Lesser and Greater give the same +18, and Greater and Perfect the same +27 in one socket fewer.
  assert.deepEqual([inBoots('S S', '+18 to Strength'), inBoots('S S S', '+27 to Strength')], [Array(2).fill('Robust Rune'), Array(3).fill('Robust Rune')], 'runas iguais primeiro');
  assert.equal(inBoots('S S', '+27 to Strength').length, 2, 'e duas diferentes quando só elas cabem');
  const odd = importItem(copy(boots, boots.bases[0].name, [], { sockets: 'S S', runes: ['+7% to Cold Resistance', 'Linha que nenhuma runa tem'] }), boots);
  assert.deepEqual([odd.item.socketed, odd.item.sockets], [[], 2], 'linha sem runa conhecida deixa o soquete vazio');

  // A catalyst shows the value after its bonus; the simulator keeps the value of the modifier and the quality apart.
  const amulets = read('Amulets');
  const life = amulets.mods.find((r) => r.gen === 1 && /^\+\(\d+.\d+\) to maximum Life$/.test(r.en) && r.lvl > 40);
  const [, lo, hi] = /\((\d+).(\d+)\)/.exec(life.en);
  const necklace = importItem(copy(amulets, amulets.bases[0].name, ['{ Prefix Modifier "X" — Life — 20% Increased }', `+${hi}(${lo}-${hi}) to maximum Life`], { quality: 'Quality (Life Modifiers): +20% (augmented)' }), amulets);
  assert.deepEqual([necklace.item.quality, necklace.item.mods.map((m) => [m.row.lvl, m.vals])], [{ kind: 'life', value: 20 }, [[life.lvl, [Number(hi)]]]], 'catalisador');
  console.log('ok (ligas, líquidos, influências, runas e qualidade)', rows);
}
