// Text written elsewhere → chapters of a guide: titles are found and no text is lost.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { installTsHarness } from './fixtures/test-harness.mjs';

installTsHarness();
const { chaptersOf } = await import('../renderer/src/web/submissions/paste-text.ts');
const { contentOf } = createRequire(import.meta.url)('../main/src/content/content-rules.cjs');
const words = (v) => (typeof v === 'string' ? v.match(/[\p{L}\p{N}]+/gu) ?? [] : v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => (k === 't' ? [] : words(x))) : []);
const keepsAll = (text) => {
  const have = new Set(words(chaptersOf(text)));
  assert.deepEqual(words(text).filter((w) => !have.has(w)), []);
};

const md = `# Farm de Breach

Texto de abertura.

## Preparando
Use mapas **azuis**.
Segunda linha.

- um item
- outro item

### Tábuas

| Tábua | Para quê |
|---|---|
| Breach | Fendas |

## No mapa

https://www.youtube.com/watch?v=abc

https://poe2db.tw/us/Tablet
`;
{
  const g = chaptersOf(md);
  assert.equal(g.title, 'Farm de Breach');
  assert.deepEqual(g.chapters.map((c) => c.title), ['Preparando', 'No mapa']);
  assert.deepEqual(g.chapters[0].blocks.map((b) => b.t), ['p', 'p', 'p', 'p', 'h', 'table']);
  assert.equal(g.chapters[0].blocks[1].text, 'Use mapas **azuis**. Segunda linha.');
  assert.deepEqual(g.chapters[1].blocks.map((b) => b.t), ['video', 'links']);
  keepsAll(md);
}

const plain = `Farm de Breach

Preparando os mapas

Use mapas azuis com dois modificadores.

Dentro do mapa

Limpe o caminho e abra a fenda.
`;
{
  const g = chaptersOf(plain.replaceAll('\n', '\r\n'));
  assert.equal(g.title, 'Farm de Breach');
  assert.deepEqual(g.chapters.map((c) => c.title), ['Preparando os mapas', 'Dentro do mapa']);
  keepsAll(plain);
  contentOf({ kind: 'guide', lang: 'pt-BR', title: g.title, category: 'farm', level: 'iniciante', desc: 'Um resumo de teste.', cover: '', about: [], chapters: g.chapters });
}

{
  const code = 'eNrtXVtz'.repeat(500);
  const blocks = chaptersOf('Título\n\n' + code).chapters.flatMap((c) => c.blocks);
  assert.ok(blocks.length <= 4, 'código sem espaço não vira um pedaço por letra');
  assert.equal(blocks.map((b) => b.text).join(''), code);
  assert.deepEqual(chaptersOf('Texto.\n\n| Orb | Preço |\n|---|---|\n| - | - |\n| Divine | 5 |').chapters[0].blocks[1].rows, [['-', '-'], ['Divine', '5']], 'linha só com "-" continua na tabela');
}
assert.deepEqual(chaptersOf('Texto.\n\n- Lista de tábuas (https://poe2db.tw/us/Tablet)').chapters[0].blocks[1], { t: 'links', items: [{ label: 'Lista de tábuas', url: 'https://poe2db.tw/us/Tablet' }] }, 'link sozinho numa lista não leva o marcador no nome');
assert.deepEqual(chaptersOf('Texto.\n\nLista de tábuas (https://poe2db.tw/us/Tablet)').chapters[0].blocks[1], { t: 'links', items: [{ label: 'Lista de tábuas', url: 'https://poe2db.tw/us/Tablet' }] });
// Without titles: one chapter with everything.
assert.equal(chaptersOf('Uma frase só.\n\nOutra frase.').chapters.length, 1);
assert.deepEqual(chaptersOf('  \n\n ').chapters, []);
// Long text is split under the limit of a paragraph.
const long = Array.from({ length: 900 }, (_, i) => `palavra${i}`).join(' ') + '.';
assert.ok(chaptersOf(long).chapters[0].blocks.every((b) => b.text.length <= 2000));
keepsAll(long);
// Wide and long tables, titles over the limit, a title at the end with nothing under it.
keepsAll('# Tabela\n\n| a1 | b1 | c1 | d1 | e1 |\n| a2 | b2 | c2 | d2 | e2 |');
keepsAll('# Tabela\n\n| nome | valor |\n' + Array.from({ length: 95 }, (_, i) => `| linha${i} | valor${i} |`).join('\n'));
keepsAll(`# ${Array.from({ length: 30 }, (_, i) => `titulo${i}`).join(' ')}\n\ntexto\n\n## ${Array.from({ length: 30 }, (_, i) => `sub${i}`).join(' ')}\n\nfim`);
keepsAll('## Um\n\ntexto\n\n# Final\n\nmais texto\n\n## Dois');
keepsAll(' ## Titulo\nprimeira linha\nsegunda linha\n\nfim.');
keepsAll('Um título\n\nTexto normal.\n\nFim sem ponto');

console.log('content-paste: OK');

// What the approval screen marks in an update.
const { blockDiff, changesOf } = await import('../renderer/src/web/submissions/content-diff.ts');
const p = (text) => ({ t: 'p', text });
const base = { kind: 'guide', lang: 'pt-BR', title: 'A', category: 'farm', level: 'iniciante', desc: 'd', cover: '1', about: [], chapters: [{ title: 'Um', intro: '', blocks: [p('x'), p('y')] }] };
const next = (over) => ({ ...structuredClone(base), ...over });
const one = (blocks, over = {}) => next({ chapters: [{ title: 'Um', intro: '', blocks, ...over }] });
assert.deepEqual(changesOf(next({}), base), []);
assert.deepEqual(changesOf(next({ title: 'B', cover: '2' }), base), ['title', 'cover']);
assert.deepEqual(changesOf(one([p('x'), p('y')], { intro: 'nova' }), base), ['chapters']);
assert.deepEqual(changesOf(one([p('x')]), base), ['text']);
assert.deepEqual(blockDiff(one([p('x')]), base).gone, [p('y')]);
assert.equal(blockDiff(one([p('x'), p('x'), p('y')]), base).added.size, 1);
assert.deepEqual(changesOf(one([p('y'), p('x')]), base), ['order']);
const two = (first, second) => next({ chapters: [{ title: 'Um', intro: '', blocks: first }, { title: 'Dois', intro: '', blocks: second }] });
assert.deepEqual(changesOf(two([p('x!')], [p('y'), p('z')]), two([p('x'), p('y')], [p('z')])), ['text', 'order']);
{
  const steps = one([p('1. a'), p('2. b'), p('3. c')]);
  const less = one([p('1. b'), p('2. c')]);
  assert.deepEqual([blockDiff(less, steps).added.size, blockDiff(less, steps).gone, changesOf(less, steps)], [0, [p('1. a')], ['text']], 'renumbered steps did not change');
  assert.deepEqual(changesOf(one([p('2. b'), p('3. c'), p('4. d')]), one([p('1. b'), p('2. c'), p('3. d')])), ['text'], 'only the numbers changed: still shown');
  assert.deepEqual(changesOf(one([p('1. b'), p('2. a'), p('3. c')]), steps), ['order']);
  assert.deepEqual(changesOf(one([p('a'), p('b')]), one([p('1. a'), p('b')])), ['text'], 'no longer a step');
  const chaps = (...l) => next({ chapters: l.map((t) => ({ title: t, intro: '', blocks: [p(t)] })) });
  assert.deepEqual(changesOf(two([p('x')], [p('y')]), two([p('x')], [p('x'), p('y')])), ['text'], 'the second of two equal parts left: the first stays in place');
  const text = [p('texto'), p('texto!')];
  const swap = [one([p('2. a'), p('1. b'), text[1]]), one([p('1. a'), p('2. b'), text[0]])];
  assert.deepEqual([...blockDiff(...swap).added].map((x) => x.text), ['2. a', '1. b', 'texto!'], 'numbers changed by hand are marked next to another change');
  assert.deepEqual(blockDiff(one([p('1. b'), text[1]]), one([p('1. a'), p('2. b'), text[0]])).added.size, 1, 'a renumbering explained by a step that left is not');
  const parts = (l) => next({ chapters: Object.entries(l).map(([title, blocks]) => ({ title, intro: '', blocks: blocks.map(p) })) });
  assert.deepEqual(changesOf(parts({ A: ['novo'], B: ['x'], C: ['y'] }), parts({ A: ['x'], B: ['y'] })), ['chapters', 'text', 'order'], 'a part in another chapter, with a chapter more');
  assert.deepEqual(changesOf(chaps('A', 'C'), chaps('A', 'B', 'C')), ['chapters', 'text'], 'a chapter less is not another order');
}
const b = { kind: 'build', lang: 'en', name: 'n', class: 'c', ascendancy: '', skill: 's', summary: 'm', purposes: ['endgame'], links: [{ url: 'u' }] };
assert.deepEqual(changesOf({ ...b, summary: 'z', links: [{ url: 'v' }] }, b), ['summary', 'links']);
{
  const { buildOf, followed, movedChapter, ownChapters, sameInBoth, textOf, untranslated, withoutLang } = await import('../renderer/src/web/submissions/content-blocks.ts');
  const { contentDrafts } = await import('./fixtures/content-from-files.mjs');
  const bodies = contentDrafts((f) => ({ hash: createHash('sha256').update(f).digest('hex'), data: '' })).map((d) => d.body);
  assert.deepEqual(bodies.map(untranslated).filter(Boolean), [], 'the guides of today are translated');
  const g = bodies.find((b) => b.kind === 'guide' && b.chapters.length > 1);
  const { other: en, own: _own, ...single } = g;
  assert.equal(untranslated(single), '');
  const copied = { ...single, other: textOf(single) };
  assert.equal(untranslated(copied), 'other:desc');
  assert.match(untranslated({ ...copied, other: { ...copied.other, desc: en.desc } }), /^other:block:/);
  assert.equal(untranslated({ ...single, other: en }), '');
  // A correction in the main text reaches the copy, and never a translation.
  const [i, j] = single.chapters.flatMap((c, x) => c.blocks.map((k, y) => [x, y, k])).find(([, , k]) => k.t === 'p' && k.text.length >= 40);
  const chapters = single.chapters.map((c, x) => (x === i ? { ...c, blocks: c.blocks.map((k, y) => (y === j ? { ...k, text: k.text + ' Mais.' } : k)) } : c));
  assert.deepEqual(followed(copied.other, single, { chapters }), { ...copied.other, chapters });
  assert.deepEqual(followed(en, single, { chapters, desc: 'Outro resumo.' }), en);
  assert.equal(followed(copied.other, single, { desc: 'Outro resumo.' }).desc, 'Outro resumo.');
  assert.deepEqual([ownChapters(copied.other, single).length, ownChapters(en, single).length], [0, en.chapters.length]);
  // Rewritten from the first letter, the copy keeps following; moved around, nothing is mixed.
  const typed = ['U', '', 'Um texto novo que passa de quarenta letras no total.'].reduce(([o, m], text) => {
    const next = m.chapters.map((c, x) => (x === i ? { ...c, blocks: c.blocks.map((k, y) => (y === j ? { ...k, text } : k)) } : c));
    return [followed(o, m, { chapters: next }), { ...m, chapters: next }];
  }, [copied.other, single]);
  assert.deepEqual(typed[0].chapters, typed[1].chapters);
  const para = (text) => ({ t: 'p', text: `${text} com mais de quarenta letras para contar como texto.` });
  const two = { title: 'T', desc: 'D', about: [], chapters: [{ id: 'c1', title: 'A', intro: '', blocks: [para('Um')] }, { id: 'c2', title: 'B', intro: '', blocks: [para('Dois')] }] };
  const swapped = [two.chapters[1], two.chapters[0]];
  assert.deepEqual(followed(textOf(two), two, { chapters: swapped }), { ...textOf(two), chapters: swapped }, 'an untouched copy follows everything');
  // Half translated: chapter A is in English, B is still the copy.
  const half = { ...textOf(two), chapters: [{ ...two.chapters[0], title: 'A in English', blocks: [para('One')] }, structuredClone(two.chapters[1])] };
  const go = (chapters) => followed(half, two, { chapters }).chapters;
  assert.deepEqual(go(swapped), half.chapters, 'a move does not mix them');
  const [ca, cb] = two.chapters;
  assert.deepEqual(go([ca, { ...cb, title: 'B2', blocks: [...cb.blocks, para('Novo')] }]), [half.chapters[0], { ...cb, title: 'B2', blocks: [...cb.blocks, para('Novo')] }]);
  assert.deepEqual(go([{ ...ca, blocks: [...ca.blocks, para('Novo')] }, cb]), [{ ...half.chapters[0], blocks: [para('One'), para('Novo')] }, cb], 'a new part goes along, the translation stays');
  assert.deepEqual(go([ca, cb, { id: '', title: 'C', intro: '', blocks: [] }]).map((c) => c.title), ['A in English', 'B', 'C']);
  assert.deepEqual(go([ca]).map((c) => c.title), ['A in English']);
  assert.deepEqual(go([cb]).map((c) => c.title), ['A in English', 'B'], 'what was translated is never taken out');
  const both = { kind: 'guide', lang: 'pt-BR', category: 'farm', ...two, other: half };
  const blank = () => ({ id: '', title: '', intro: '', blocks: [para('')] });
  const fresh = { ...two, chapters: [blank(), blank()] };
  const started = { ...textOf(fresh), chapters: [{ ...blank(), title: 'Start' }, blank()] };
  assert.deepEqual(followed(started, fresh, { chapters: [{ ...fresh.chapters[0], title: 'Começo' }, fresh.chapters[1]] }).chapters.map((c) => c.title), ['Start', ''], 'the other blank chapter is not this one');
  assert.deepEqual(go([ca, cb, { ...blank(), title: 'C' }, { ...blank(), title: 'D' }]).map((c) => c.title), ['A in English', 'B', 'C', 'D']);
  const moved = movedChapter(both, 'pt-BR', 0, 1);
  assert.deepEqual([moved.chapters.map((c) => c.title), moved.other.chapters.map((c) => c.title)], [['B', 'A'], ['B', 'A in English']]);
  assert.deepEqual(movedChapter(both, 'en', 0, 1), moved, 'from either language');
  // One chapter more in the translation: the same place is not the same chapter.
  const longer = { ...half, chapters: [{ id: '', title: 'Intro', intro: '', blocks: [] }, ...half.chapters] };
  assert.deepEqual(followed(longer, two, { chapters: [{ ...ca, blocks: [...ca.blocks, para('Novo')] }, cb] }).chapters, longer.chapters);
  assert.equal(movedChapter({ ...both, other: longer }, 'pt-BR', 0, 1).other, undefined);
  assert.deepEqual([sameInBoth(both), sameInBoth({ ...both, other: textOf(two) })], [false, true]);
  assert.deepEqual(withoutLang(both, 'en'), { other: undefined });
  assert.deepEqual(withoutLang(both, 'pt-BR'), { ...half, lang: 'en', other: undefined });
  assert.equal(ownChapters(textOf(two), { ...two, chapters: [{ id: '', title: 'Novo', intro: '', blocks: [para('Zero')] }, ...swapped] }).length, 0);
  const b = { ...bodies.find((x) => x.kind === 'build'), own: undefined };
  assert.equal(untranslated({ ...b, other: { summary: b.summary } }), 'other:summary');
  const shown = (x) => buildOf({ ...x, id: 'b', creator: 'c' }, 'en', '');
  assert.deepEqual(shown({ ...b, other: undefined }).languages, [b.lang]);
  assert.deepEqual([shown({ ...b, other: { summary: 'In English.' } }).languages, shown({ ...b, other: { summary: 'In English.' } }).summary], [['pt-BR', 'en'], 'In English.']);
  // From anybody, not only from the author.
  assert.ok(contentOf({ ...b, other: { summary: 'A summary in English.' } }).other);
}
console.log('content-diff: OK');
