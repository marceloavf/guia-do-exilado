// Usage: npm run test:regex-items            (items of scripts/fixtures and docs/EXEMPLOS_ITENS.md)
//        node scripts/test-regex-items.mjs "%APPDATA%\guia-do-exilado\debug-itens.log"   (also the player's own items)
// Regex tab against real items copied in game: one search per modifier must light an item up only if it has that line.
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';

registerHooks({
  resolve: (spec, ctx, next) => (/^\.\.?\//.test(spec) && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const { hasMin, modTokens, statLines } = await import('../renderer/src/web/stash-search/mod-regex.ts');
const { selectionSearch } = await import('../renderer/src/web/stash-search/mod-search.ts');
const { emptySelection } = await import('../renderer/src/web/stash-search/mod-selection.ts');
const { BASE_CLASSES } = await import('../renderer/src/web/stash-search/base-classes.ts');
const { optPattern } = await import('../renderer/src/web/stash-search/vendor-regex.ts');

const root = path.resolve(import.meta.dirname, '..');
const fixtures = path.join(root, 'scripts', 'fixtures');
const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r/g, '');

const files = [fixtures, path.join(fixtures, 'items')].flatMap((dir) => fs.readdirSync(dir).filter((f) => f.endsWith('.txt')).map((f) => path.join(dir, f)));
const examples = path.join(root, 'docs', 'EXEMPLOS_ITENS.md');
const blocks = [
  ...[...files, ...(process.argv[2] ? [process.argv[2]] : [])].flatMap((f) => read(f).split(/^=====.*$/m)),
  ...(fs.existsSync(examples) ? (read(examples).match(/```[\s\S]*?```/g) ?? []).map((b) => b.replace(/```/g, '')) : []),
];

// The advanced copy also has headers and ranges, which the stash search does not see.
const shown = (text) =>
  text
    .split('\n')
    .map((l) => l.replace(/([\d.]+)\([^()]*\d\)/g, '$1').replace(/ \((rune|implicit|enchant)\)$| — .*$/i, '').trim())
    .filter((l) => !/^\{.*\}$/.test(l))
    .join('\n');
const items = [...new Set(blocks.map((b) => b.trim()).filter((b) => /^(Item Class|Classe do Item): /.test(b)).map(shown))].map((text) => {
  const lines = text.split('\n');
  return { text, lines, lang: lines[0].startsWith('Classe') ? 'pt' : 'en', unique: /: (Unique|Único)$/.test(lines[1] ?? '') };
});

// Category and data file of an item; null for what the tab has no list for (gems, currency, waystones).
function listOf(item) {
  if (/: (Tablet|Tábua)$/.test(item.lines[0])) return { kind: 'tablet', id: 'tablet' };
  if (/: (Relics|Relíquias)$/.test(item.lines[0])) return { kind: 'relic', id: 'relic' };
  const cls = BASE_CLASSES.find((c) => new RegExp(optPattern(c, item.lang), 'i').test(item.lines[0]));
  return cls ? { kind: 'base', id: cls.id } : null;
}

const lists = new Map();
function dataOf(id, lang) {
  const key = `${id} ${lang}`;
  if (!lists.has(key)) {
    const data = JSON.parse(read(path.join(root, 'renderer', 'public', 'data', 'regex', `${id}.json`)));
    const rx = (text) => new RegExp('^' + text.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/#/g, '([\\d.]+)') + '$', 'i');
    const lines = statLines(data).map((l) => ({ ...l, whole: [l, ...l.alt].map((t) => rx(t[lang])) }));
    lists.set(key, { data, lines, tokens: modTokens(data, lang) });
  }
  return lists.get(key);
}

// Highest value of the line on the item; -1 = not there.
const valueOn = (item, line) =>
  Math.max(-1, ...item.lines.flatMap((l) => line.whole.map((rx) => rx.exec(l)).filter(Boolean).map((m) => (m[1] === undefined ? 1 : Number(m[1])))));
// Game search: quoted terms joined by AND; "!" negates the whole term.
const lights = (search, item) =>
  [...search.matchAll(/"([^"]*)"/g)].every(([, t]) => (t.startsWith('!') ? !new RegExp(t.slice(1), 'im').test(item.text) : new RegExp(t, 'im').test(item.text)));

let checked = 0;
const seen = {};
const errors = new Set();
const searchOf = ({ kind, id }, lang, mods) => {
  const { data, tokens } = dataOf(id, lang);
  return selectionSearch({ kind, sel: { ...emptySelection(id), mods }, data, tokens, lang }).text;
};
const check = (item, search, want, what) => {
  checked++;
  if (lights(search, item) !== want) errors.add(`${want ? 'não acendeu' : 'acendeu sem ter'} "${what}": ${search}\n    ${item.lines.slice(0, 4).join(' / ')}`);
};

for (const item of items) {
  const list = listOf(item);
  if (!list) continue;
  seen[list.kind] = (seen[list.kind] ?? 0) + 1;
  for (const line of dataOf(list.id, item.lang).lines) {
    const value = valueOn(item, line);
    // The list of bases has no unique modifiers, so uniques stay out.
    const has = value >= 0 && !(list.kind === 'base' && item.unique);
    check(item, searchOf(list, item.lang, { [line.key]: 0 }), has, line[item.lang]);
    if (!hasMin(line) || value <= 1) continue;
    const min = Math.floor(value);
    check(item, searchOf(list, item.lang, { [line.key]: min }), has, `${line[item.lang]} ≥ ${min}`);
    check(item, searchOf(list, item.lang, { [line.key]: min + 1 }), false, `${line[item.lang]} ≥ ${min + 1}`);
  }
}
// Tablets and relics sit next to everything else in the stash.
for (const id of ['tablet', 'relic'])
  for (const lang of ['en', 'pt']) {
    const others = items.filter((i) => i.lang === lang && listOf(i)?.id !== id);
    for (const line of dataOf(id, lang).lines) {
      const search = searchOf({ kind: id, id }, lang, { [line.key]: 0 });
      for (const item of others) check(item, search, false, line[lang]);
    }
  }

for (const kind of ['tablet', 'relic', 'base']) if (!seen[kind]) errors.add(`nenhum item real de ${kind}`);
for (const e of [...errors].slice(0, 20)) console.log('ERRO: ' + e);
console.log(errors.size ? `${errors.size} erro(s) em ${checked} buscas` : `regex em itens reais: ${checked} buscas certas (${Object.entries(seen).map(([k, n]) => `${k} ${n}`).join(', ')})`);
process.exitCode = errors.size ? 1 : 0;
