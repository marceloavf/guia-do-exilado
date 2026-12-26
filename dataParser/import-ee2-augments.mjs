// Usage: node dataParser/import-ee2-augments.mjs "<source folder>"
import fs from 'node:fs';
import path from 'node:path';

const src = process.argv[2];
if (!src) throw new Error('Informe a pasta do Exiled-Exchange-2');
const file = path.join(src, 'renderer', 'public', 'data', 'en', 'items.ndjson');
const out = [];

// The source repeats the numbers of all the lines of a mod on each line: each line keeps its own (one without "#" still has one number).
function ownValues(effects) {
  let at = 0;
  return effects.map((e, i) => {
    const prev = effects[i - 1];
    if (!prev || at >= prev.values.length || e.values.length !== prev.values.length || String(e.categories) !== String(prev.categories)) at = 0;
    const n = Math.max(1, (e.string.match(/#/g) ?? []).length);
    return { ...e, values: e.values.slice(at, (at += n)) };
  });
}

for (const line of fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
  const o = JSON.parse(line);
  if (!o.augment?.length) continue;
  const tags = o.tags ?? [];
  const kind = tags.includes('rune') ? 'rune' : tags.includes('soul_core') ? 'soulcore' : tags.includes('idol') ? 'idol' : 'other';
  const tier = (tags.find((t) => /^(rune|soul_core)_/.test(t)) ?? '').replace(/^(rune|soul_core)_/, '');
  out.push({
    name: o.name,
    kind,
    tier,
    icon: typeof o.icon === 'string' && o.icon.startsWith('https://web.poecdn.com/') ? o.icon : '',
    effects: ownValues(o.augment)
      .filter((a) => a.tradeId?.length)
      .map((a) => ({ cats: a.categories, text: a.string, values: a.values, id: a.tradeId[0] })),
  });
}
out.sort((a, b) => a.name.localeCompare(b.name));
const dest = path.join('renderer', 'public', 'data', 'augments.json');
fs.writeFileSync(dest, JSON.stringify(out));
console.log(out.length, 'itens ->', dest, (fs.statSync(dest).size / 1024).toFixed(0) + ' KB');
