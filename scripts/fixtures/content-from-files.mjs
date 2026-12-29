// The guides and builds that come inside the app (content/), in the shape the app sends them for approval.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const read = (...p) => JSON.parse(fs.readFileSync(path.join(ROOT, 'content', ...p), 'utf8'));
const dirs = (p) => fs.readdirSync(path.join(ROOT, 'content', p));
const byOrder = (a, b) => a.body.own.order - b.body.own.order;

// imageOf(file) → { hash, data } of the WebP that goes in its place.
export function contentDrafts(imageOf) {
  const creators = Object.fromEntries(dirs('creators').map((f) => read('creators', f)).map((c) => [c.id, c]));
  const guides = dirs('guides').map((id) => {
    const images = new Map();
    const image = (file) => {
      if (!file) return file;
      const i = imageOf(path.join(ROOT, 'content', 'guides', id, file));
      images.set(i.hash, i);
      return i.hash;
    };
    const block = (b) => (b.t === 'image' ? { ...b, src: image(b.src) } : b.t === 'video' && b.thumb ? { ...b, thumb: image(b.thumb) } : b);
    const text = (g) => ({ title: g.title, desc: g.desc, about: (g.about ?? []).map(block), chapters: g.chapters.map((c) => ({ ...c, blocks: c.blocks.map(block) })) });
    const pt = read('guides', id, 'pt.json');
    const own = { id, order: pt.order, readMin: pt.readMin, by: creators[pt.creator] };
    const body = { kind: 'guide', lang: 'pt-BR', category: pt.category, level: pt.level, cover: image(pt.cover), ...text(pt), other: text(read('guides', id, 'en.json')), own };
    return { id: null, body, images: [...images.values()], message: '' };
  });
  const builds = dirs('builds').map((id) => {
    const b = read('builds', id, 'build.json');
    const { league, playstyle, damage, difficulty } = b;
    const body = {
      kind: 'build',
      lang: 'pt-BR',
      ...Object.fromEntries(['name', 'class', 'ascendancy', 'skill', 'summary', 'purposes'].map((k) => [k, b[k]])),
      links: b.links.map((l) => ({ url: l.url, label: l.label, labelOther: l.labelEn })),
      other: { summary: b.summaryEn, difficulty: b.difficultyEn },
      own: { id, order: b.order, by: creators[b.creator], languages: b.languages, league, playstyle, damage, difficulty },
    };
    return { id: null, body, images: [], message: '' };
  });
  return [...guides.sort(byOrder), ...builds.sort(byOrder)];
}
