// Usage: npm run test:content-rules
// What a guide or build of a creator may hold, and that the Worker has the same rules as the app.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { build, guide, webp, webpFile } from './fixtures/content-samples.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const r = createRequire(import.meta.url)('../main/src/content/content-rules.cjs');

const block = (text) => /\/\/ --- content rules: start ---[\s\S]*\/\/ --- content rules: end ---/.exec(text)[0];
assert.equal(block(read('cloudflare/servicos/worker.js')), block(read('main/src/content/content-rules.cjs')), 'copy the rules to the Worker again');

const game = JSON.parse(read('renderer/public/data/classes.json')).classes;
assert.deepEqual([...r.CLASS_NAMES].sort(), game.map((c) => c.en).sort(), 'classes of the game');
assert.throws(() => r.contentOf(build({ ascendancy: ['Lich'] })), /bad_content/);
for (const c of game) for (const a of c.ascendancies) assert.equal(r.contentOf(build({ class: c.en, ascendancy: a.en })).ascendancy, a.en);

const whereOf = (body) => {
  try {
    r.contentOf(body);
    return '';
  } catch (err) {
    assert.equal(err.message, 'bad_content', String(err.stack));
    return err.where;
  }
};
const one = (b) => guide({ chapters: [{ title: 'Um', blocks: [b] }] });
const link = (url) => one({ t: 'links', items: [{ label: 'x', url }] });

for (const body of [guide(), build(), guide({ cover: webp(1).hash })]) {
  const clean = r.contentOf(body);
  assert.deepEqual(r.contentOf(clean), clean, 'checking again gives the same text, so the hash holds');
}

assert.equal(whereOf(guide({ title: 'x' })), 'title');
assert.equal(whereOf(guide({ category: 'toString' })), 'category');
assert.equal(whereOf(guide({ chapters: [] })), 'chapters');
assert.equal(whereOf(guide({ chapters: [{ title: 'Um', blocks: [] }] })), 'chapter:1');
assert.equal(whereOf(guide({ about: [{ t: 'p' }] })), 'about:1');
assert.equal(whereOf(one({ t: 'p', text: 'a'.repeat(2001) })), 'block:1:1');
assert.equal(whereOf(one({ t: 'table', head: ['a', 'b'], rows: [['1']] })), 'block:1:1');
assert.equal(whereOf(guide({ chapters: Array.from({ length: 5 }, () => ({ title: 'Um', blocks: Array.from({ length: 60 }, () => ({ t: 'p', text: 'a' })) })) })), 'size');
assert.equal(whereOf(one({ t: 'p', text: 'é'.repeat(2000) })), '');
assert.equal(whereOf(guide({ chapters: [{ title: 'Um', blocks: Array.from({ length: 9 }, (_, i) => ({ t: 'image', src: webp(i).hash })) }] })), 'images');
assert.equal(whereOf(build({ links: [{ url: 'https://youtu.be/abc' }] })), 'links');
assert.equal(whereOf(build({ links: [{ url: 'https://poe2db.tw/us/Deadeye' }] })), 'links');
assert.equal(whereOf(build({ purposes: ['outro'] })), 'purposes');
assert.equal(whereOf(build({ class: 'Templar' })), 'class');

for (const url of ['https://www.youtube.com/watch?v=abc', 'https://maxroll.gg/poe2/build-guides/x', 'https://www.poe-vault.com/poe2/ranger/deadeye/x', 'https://poe.ninja/poe2/pob/abc']) assert.equal(whereOf(link(url)), '', url);
for (const url of [
  'http://www.youtube.com/watch?v=abc',
  'https://youtube.com.evil.example/',
  'https://evil.example/youtube.com',
  'https://youtube.com:8443/',
  'https://user@youtube.com/',
  'https://www.youtube.com/redirect?q=https%3A%2F%2Fevil.example',
  'https://YouTube.com/attribution_link?u=/x',
  'https://youtube.com//redirect?q=x',
  'https://youtube.com/%72edirect?q=x',
  'https://youtube.com/%E0%A4%A',
  'javascript:alert(1)',
  'data:text/html,x',
  'file:///c:/x',
  '//youtube.com',
]) assert.equal(whereOf(link(url)), 'block:1:1', url);

// Sites and address only the author of the app may use.
const own = { id: 'guia-fixo', order: 1, readMin: 3, by: { id: 'zahduk', name: 'Zahduk' } };
const github = link('https://github.com/NeverSinkDev/NeverSink-Filter-for-PoE2');
assert.equal(whereOf(github), 'block:1:1');
assert.equal(whereOf({ ...github, own }), '');
for (const bad of [{ ...own, id: '../x' }, { ...own, order: '1' }, { ...own, by: null }, { ...own, by: { ...own.by, twitch: 'https://evil.example/' } }]) assert.equal(whereOf(guide({ own: bad })), 'own');
assert.equal(whereOf(one({ t: 'goto', label: 'Filtro', route: '/filtro' })), '');
for (const route of ['/configuracoes', '//evil.example', '/filtro?x=1']) assert.equal(whereOf(one({ t: 'goto', label: 'x', route })), 'block:1:1', route);
assert.equal(whereOf(guide({ other: { ...guide(), chapters: [{ title: 'One', blocks: [{ t: 'p', text: '' }] }] } })), 'other:block:1:1');
assert.equal(r.imagesOf(r.contentOf(guide({ other: { ...guide(), about: [{ t: 'image', src: webp(3).hash }] } }))).length, 1);

assert.equal(r.contentOf(build({ other: { summary: 'Ice Shot from Act 1 on.', difficulty: 'x' } })).other.difficulty, undefined, 'a field the approval screen does not show');

// Characters nobody sees could hide or turn the text around.
const hidden = r.contentOf(guide({ title: 'Guia\u202e de\u200b farm\n\u0000 ok' }));
assert.equal(hidden.title, 'Guia de farm ok');

// The image is a whole, still WebP and nothing else.
{
  const u = (n, size) => Array.from({ length: size }, (_, i) => Math.floor(n / 256 ** i) % 256);
  const vp8 = (w, h) => ['VP8 ', Buffer.from([0x10, 0, 0, 0x9d, 1, 0x2a, ...u(w, 2), ...u(h, 2), ...Buffer.alloc(9)])];
  const vp8l = (w, h) => ['VP8L', Buffer.from([0x2f, ...u(w - 1 + (h - 1) * 16384, 4), ...Buffer.alloc(9)])];
  const vp8x = (w, h) => ['VP8X', Buffer.from([0x20, 0, 0, 0, ...u(w - 1, 3), ...u(h - 1, 3)])];
  const good = webpFile([vp8x(1500, 900), ['ICCP', Buffer.alloc(33)], ['ALPH', Buffer.alloc(5)], vp8(1500, 900)]);
  const yes = [webp(1).bytes, good, webpFile([vp8l(1200, 675)])];
  const no = {
    'only the first letters': Buffer.concat([Buffer.from('RIFF'), Buffer.from([32, 0, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.alloc(24, 1)]),
    'something hidden after the picture': Buffer.concat([good, Buffer.from('MZ program here')]),
    'cut short': good.subarray(0, good.length - 4),
    'the place where it was taken': webpFile([vp8x(9, 9), vp8(9, 9), ['EXIF', Buffer.alloc(40)]]),
    'an unknown part': webpFile([vp8(9, 9), ['EVIL', Buffer.alloc(40)]]),
    'a small file that opens huge': webpFile([vp8(16383, 16383)]),
    'huge, the other kind': webpFile([vp8l(16384, 16384)]),
    'huge canvas': webpFile([vp8x(16777216, 20), vp8(20, 20)]),
    'moving': webpFile([vp8x(9, 9), ['ANIM', Buffer.alloc(20)]]),
    'no picture': webpFile([vp8x(9, 9), ['ICCP', Buffer.alloc(40)]]),
    'too big': webpFile([['VP8 ', Buffer.concat([vp8(9, 9)[1], Buffer.alloc(r.MAX_IMAGE)])]]),
    'data inside the canvas part': webpFile([['VP8X', Buffer.concat([vp8x(9, 9)[1], Buffer.alloc(9000)])], vp8(9, 9)]),
    'data inside the color part': webpFile([vp8x(9, 9), ['ICCP', Buffer.alloc(9000)], vp8(9, 9)]),
    'the same part many times': webpFile([vp8x(9, 9), ...Array.from({ length: 9000 }, () => ['ALPH', Buffer.alloc(0)]), vp8(9, 9)]),
    'transparency without a canvas': webpFile([['ALPH', Buffer.alloc(9000)], vp8(9, 9)]),
    'transparency after the picture': webpFile([vp8x(9, 9), vp8(9, 9), ['ALPH', Buffer.alloc(9000)]]),
    'transparency nobody reads': webpFile([vp8x(9, 9), ['ALPH', Buffer.alloc(9000)], vp8l(9, 9)]),
    'colors without a canvas': webpFile([['ICCP', Buffer.alloc(400)], vp8(9, 9)]),
    'two pictures': webpFile([vp8(9, 9), vp8l(9, 9)]),
    'svg': Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'),
    'empty': Buffer.alloc(0),
  };
  assert.deepEqual(yes.map(r.isWebp), [true, true, true]);
  for (const [why, file] of Object.entries(no)) assert.equal(r.isWebp(file), false, why);
}

console.log('content-rules: OK');
