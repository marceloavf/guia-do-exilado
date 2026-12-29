'use strict';
// What a guide or build sent by a creator may hold. The block between the markers is also in cloudflare/servicos/worker.js, word for word
// (scripts/test-content-rules.mjs compares them): the Worker checks what is sent, the app checks what it is about to show.

// --- content rules: start ---
const CONTENT_LANGS = ['pt-BR', 'en'];
const GUIDE_CATS = ['campanha', 'endgame', 'farm', 'crafting', 'economia'];
const GUIDE_LVLS = ['iniciante', 'intermediario', 'avancado'];
const CALLOUTS = ['good', 'bad', 'info', 'warn'];
const PURPOSES = ['league-start', 'endgame'];
const RARITIES = ['normal', 'magic', 'rare', 'unique'];
// Screens of the app a guide may open.
const GUIDE_ROUTES = ['/filtro', '/ferramentas?tab=craft', '/regex?type=maps', '/regex?type=tablet'];
const CLASS_NAMES = ['Druid', 'Duelist', 'Huntress', 'Mercenary', 'Monk', 'Ranger', 'Shadow', 'Sorceress', 'Warrior', 'Witch'];
const CONTENT_MAX = { chapters: 15, blocks: 60, allBlocks: 250, about: 20, images: 8, rows: 40, cols: 4, links: 6, buildLinks: 4, bytes: 96 * 1024 };
// Link sites, without "www.", and what each one is in a build.
const LINK_SITES = {
  'youtube.com': 'video',
  'm.youtube.com': 'video',
  'youtu.be': 'video',
  'twitch.tv': 'video',
  'clips.twitch.tv': 'video',
  'mobalytics.gg': 'mobalytics',
  'maxroll.gg': 'maxroll',
  'poe-vault.com': 'vault',
  'poe.ninja': 'pob',
  'pobb.in': 'pob',
  'pob.codes': 'pob',
  'poe2db.tw': 'site',
  'pathofexile.com': 'site',
  'filterblade.xyz': 'site',
  'craftofexile.com': 'site',
  'poe2.re': 'site',
};
// Only in what the author of the app sends: anyone can put a file to download on some of these.
const OWN_SITES = { 'github.com': 'site', 'boostmatch.gg': 'site', 'vulkk.com': 'site' };
const HASH_RE = /^[0-9a-f]{64}$/;
const PUBLIC_ID_RE = /^[a-z0-9][a-z0-9-]{2,59}$/;
const CREATOR_RE = /^[a-z0-9_-]{2,30}$/;
// Hidden and direction marks too: they can make a text read differently from what it is.
const HIDDEN_RE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\u115f\u1160\u3164\uffa0]/gu;

// `where` tells the editor which field to point at: "title", "block:2:5" (chapter 2, block 5)...
function badContent(where) {
  throw Object.assign(new Error('bad_content'), { where });
}

function proseOf(value, min, max, where) {
  if (value == null) value = '';
  if (typeof value !== 'string' || value.length > max * 4 + 200) badContent(where);
  const s = value.normalize('NFC').replace(HIDDEN_RE, ' ').replace(/\s+/g, ' ').trim();
  if (s.length < min || s.length > max) badContent(where);
  return s;
}

function pickOf(value, allowed, where) {
  if (!allowed.includes(value)) badContent(where);
  return value;
}

// Left out when it was not sent: an empty text and no text are not the same thing.
const maybe = (key, value, max, where) => (value == null ? {} : { [key]: proseOf(value, 0, max, where) });

function matchOf(value, re, where) {
  if (typeof value !== 'string' || !re.test(value)) badContent(where);
  return value;
}

function countOf(value, min, max, where) {
  if (!Number.isInteger(value) || value < min || value > max) badContent(where);
  return value;
}

function listOf(value, min, max, where) {
  if (!Array.isArray(value) || value.length < min || value.length > max) badContent(where);
  return value;
}

// → { url, type } of a link to one of the known sites.
function linkOf(value, where, own) {
  const sites = own ? { ...LINK_SITES, ...OWN_SITES } : LINK_SITES;
  let u;
  try {
    u = new URL(typeof value === 'string' && value.length <= 400 ? value.trim() : '');
  } catch {
    badContent(where);
  }
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  if (u.protocol !== 'https:' || u.username || u.password || u.port || !Object.hasOwn(sites, host)) badContent(where);
  // These YouTube addresses send the reader on to any other site, also when written as "//redirect" or "/%72edirect".
  let path = '';
  try {
    path = decodeURIComponent(u.pathname);
  } catch {
    badContent(where);
  }
  if (/^[\\/]+(?:redirect|attribution_link)/i.test(path)) badContent(where);
  if (u.href.length > 400) badContent(where);
  return { url: u.href, type: sites[host] };
}

const hashOf = (value, where) => matchOf(value, HASH_RE, where);

const cardOf = (c, w) => ({
  name: proseOf(c && c.name, 1, 80, w),
  rarity: pickOf(c.rarity, RARITIES, w),
  mods: listOf(c.mods, 0, 8, w).map((m) => proseOf(m, 1, 160, w)),
  ...maybe('empty', c.empty, 80, w),
});

const BLOCK_RULES = {
  p: (b, w) => ({ t: 'p', text: proseOf(b.text, 1, 2000, w) }),
  h: (b, w) => ({ t: 'h', text: proseOf(b.text, 1, 100, w) }),
  callout: (b, w) => ({ t: 'callout', kind: pickOf(b.kind, CALLOUTS, w), text: proseOf(b.text, 1, 1000, w) }),
  table: (b, w) => {
    const head = listOf(b.head, 2, CONTENT_MAX.cols, w).map((c) => proseOf(c, 0, 120, w));
    const rows = listOf(b.rows, 1, CONTENT_MAX.rows, w).map((r) => listOf(r, head.length, head.length, w).map((c) => proseOf(c, 0, 400, w)));
    return { t: 'table', head, rows };
  },
  code: (b, w) => ({ t: 'code', label: proseOf(b.label, 1, 80, w), pattern: proseOf(b.pattern, 1, 250, w), ...maybe('patternPt', b.patternPt, 250, w), note: proseOf(b.note, 0, 240, w) }),
  image: (b, w) => ({ t: 'image', src: hashOf(b.src, w), alt: proseOf(b.alt, 0, 160, w), caption: proseOf(b.caption, 0, 200, w) }),
  links: (b, w, own) => ({ t: 'links', items: listOf(b.items, 1, CONTENT_MAX.links, w).map((l) => ({ label: proseOf(l && l.label, 1, 80, w), url: linkOf(l && l.url, w, own).url })) }),
  video: (b, w) => {
    const { url, type } = linkOf(b.url, w);
    if (type !== 'video') badContent(w);
    const thumb = b.thumb ? { thumb: hashOf(b.thumb, w) } : {};
    return { t: 'video', url, title: proseOf(b.title, 1, 120, w), ...thumb, ...maybe('meta', b.meta, 160, w), ...maybe('label', b.label, 80, w) };
  },
  rarity: (b, w) => ({
    t: 'rarity',
    items: listOf(b.items, 1, 4, w).map((i) => ({ cls: pickOf(i && i.cls, RARITIES, w), name: proseOf(i.name, 1, 60, w), desc: proseOf(i.desc, 1, 240, w) })),
  }),
  cur: (b, w) => ({
    t: 'cur',
    items: listOf(b.items, 1, 12, w).map((i) => ({ cur: proseOf(i && i.cur, 1, 80, w), name: proseOf(i.name, 1, 80, w), desc: proseOf(i.desc, 0, 400, w) })),
  }),
  flow: (b, w) => ({ t: 'flow', before: cardOf(b.before, w), cur: proseOf(b.cur, 1, 80, w), curName: proseOf(b.curName, 1, 60, w), after: cardOf(b.after, w), note: proseOf(b.note, 0, 400, w) }),
  tree: () => ({ t: 'tree' }),
  goto: (b, w) => ({ t: 'goto', label: proseOf(b.label, 1, 80, w), route: pickOf(b.route, GUIDE_ROUTES, w) }),
};

function blockOf(b, where, own) {
  if (!b || typeof b !== 'object' || !Object.hasOwn(BLOCK_RULES, b.t)) badContent(where);
  return BLOCK_RULES[b.t](b, where, own);
}

// The part of a guide that is written once per language. `at` goes before the field in what is wrong.
function guideText(g, at, own) {
  const out = {
    title: proseOf(g.title, 4, 80, `${at}title`),
    desc: proseOf(g.desc, 10, 180, `${at}desc`),
    about: listOf(g.about ?? [], 0, CONTENT_MAX.about, `${at}about`).map((b, i) => blockOf(b, `${at}about:${i + 1}`, own)),
    chapters: listOf(g.chapters, 1, CONTENT_MAX.chapters, `${at}chapters`).map((c, i) => {
      const n = i + 1;
      const here = `${at}chapter:${n}`;
      if (!c || typeof c !== 'object') badContent(here);
      return {
        id: `c${n}`,
        title: proseOf(c.title, 2, 80, here),
        intro: proseOf(c.intro, 0, 240, here),
        blocks: listOf(c.blocks, 1, CONTENT_MAX.blocks, here).map((b, j) => blockOf(b, `${at}block:${n}:${j + 1}`, own)),
      };
    }),
  };
  if (out.chapters.reduce((n, c) => n + c.blocks.length, out.about.length) > CONTENT_MAX.allBlocks) badContent('size');
  return out;
}

// Only the author of the app may send this part (the Worker checks who it is): a fixed address, the place in the list and another person's credit.
function ownOf(o, more) {
  const by = o && o.by;
  if (!by || typeof by !== 'object') badContent('own');
  const site = (k) => [k, by[k] ? linkOf(by[k], 'own').url : ''];
  return {
    id: matchOf(o.id, PUBLIC_ID_RE, 'own'),
    order: countOf(o.order, 0, 99999, 'own'),
    by: { id: matchOf(by.id, CREATOR_RE, 'own'), name: proseOf(by.name, 1, 40, 'own'), ...Object.fromEntries(['twitch', 'youtube', 'mobalytics', 'maxroll'].map(site)) },
    ...more(o),
  };
}

function guideOf(g) {
  const { title, desc, about, chapters } = guideText(g, '', !!g.own);
  return {
    v: 1,
    kind: 'guide',
    lang: pickOf(g.lang, CONTENT_LANGS, 'lang'),
    title,
    category: pickOf(g.category, GUIDE_CATS, 'category'),
    level: pickOf(g.level, GUIDE_LVLS, 'level'),
    desc,
    cover: g.cover ? hashOf(g.cover, 'cover') : '',
    about,
    chapters,
    // The same guide in the other language.
    ...(g.other && { other: guideText(g.other, 'other:', !!g.own) }),
    ...(g.own && { own: ownOf(g.own, (o) => ({ readMin: countOf(o.readMin, 1, 60, 'own') })) }),
  };
}

const BUILD_DETAILS = ['league', 'playstyle', 'damage', 'difficulty'];

function buildOf(b) {
  const links = listOf(b.links, 1, CONTENT_MAX.buildLinks, 'links').map((l) => ({
    ...linkOf(l && l.url, 'links'),
    ...maybe('label', l.label, 60, 'links'),
    ...maybe('labelOther', l.labelOther, 60, 'links'),
  }));
  // The app follows a build by its page: a video alone is not one.
  if (!links.some((l) => l.type !== 'video' && l.type !== 'site') || links.some((l) => l.type === 'site')) badContent('links');
  const details = (o) => ({
    languages: CONTENT_LANGS.filter((l) => listOf(o.languages, 1, CONTENT_LANGS.length, 'own').includes(l)),
    ...Object.assign({}, ...BUILD_DETAILS.map((k) => maybe(k, o[k], 60, 'own'))),
  });
  return {
    v: 1,
    kind: 'build',
    lang: pickOf(b.lang, CONTENT_LANGS, 'lang'),
    name: proseOf(b.name, 2, 60, 'name'),
    class: pickOf(b.class, CLASS_NAMES, 'class'),
    ascendancy: typeof (b.ascendancy ?? '') === 'string' && /^[A-Za-z' ]{0,40}$/.test(b.ascendancy ?? '') ? (b.ascendancy ?? '').trim() : badContent('ascendancy'),
    skill: proseOf(b.skill, 2, 60, 'skill'),
    summary: proseOf(b.summary, 10, 200, 'summary'),
    purposes: PURPOSES.filter((p) => listOf(b.purposes, 1, PURPOSES.length, 'purposes').includes(p)),
    links,
    ...(b.other && { other: { summary: proseOf(b.other.summary, 10, 200, 'other:summary'), ...(b.own && maybe('difficulty', b.other.difficulty, 60, 'own')) } }),
    ...(b.own && { own: ownOf(b.own, details) }),
  };
}

// → the content with only the known fields, always in the same order: its text is what gets hashed and approved.
function contentOf(raw) {
  if (!raw || typeof raw !== 'object') badContent('kind');
  const out = raw.kind === 'guide' ? guideOf(raw) : raw.kind === 'build' ? buildOf(raw) : badContent('kind');
  if (out.kind === 'build' && !out.purposes.length) badContent('purposes');
  if (new TextEncoder().encode(JSON.stringify(out)).length > CONTENT_MAX.bytes) badContent('size');
  if (imagesOf(out).length > CONTENT_MAX.images) badContent('images');
  return out;
}

const blocksOf = (body) => [...(body.about ?? []), ...(body.chapters ?? []).flatMap((c) => c.blocks), ...(body.other ? blocksOf(body.other) : [])];
const imagesOf = (body) => [...new Set([body.cover, ...blocksOf(body).map((b) => (b.t === 'image' ? b.src : b.thumb))].filter(Boolean))];

function readMinutes(body) {
  const words = (v) => (typeof v === 'string' ? v.split(/\s+/).length : Array.isArray(v) ? v.reduce((n, x) => n + words(x), 0) : v && typeof v === 'object' ? words(Object.values(v)) : 0);
  return Math.min(60, Math.max(1, Math.round(words([body.about, body.chapters]) / 200)));
}
const MAX_SIDE = 4096;
const MAX_PROFILE = 4096;

// A whole still WebP and nothing else: the parts add up to the size of the file, none carries other data, and it opens without taking the memory of the computer.
function isPicture(b) {
  const tag = (at) => String.fromCharCode(...b.subarray(at, at + 4));
  const num = (at, n) => Array.from(b.subarray(at, at + n)).reduce((sum, x, i) => sum + x * 256 ** i, 0);
  if (b.length < 30 || tag(0) !== 'RIFF' || tag(8) !== 'WEBP' || num(4, 4) !== b.length - 8) return false;
  const seen = new Set();
  let at = 12;
  while (at + 18 <= b.length) {
    const type = tag(at);
    const size = num(at + 4, 4);
    const d = at + 8;
    // Each part once and with its own size: a loose one could carry anything.
    if (seen.has(type)) return false;
    seen.add(type);
    let sides = [1];
    if (type === 'VP8X' && at === 12 && size === 10) sides = [num(d + 4, 3) + 1, num(d + 7, 3) + 1];
    else if (type === 'VP8 ' && num(d + 3, 3) === 0x2a019d) sides = [num(d + 6, 2) % 16384, num(d + 8, 2) % 16384];
    else if (type === 'VP8L' && b[d] === 0x2f) sides = [(num(d + 1, 4) % 16384) + 1, (Math.floor(num(d + 1, 4) / 16384) % 16384) + 1];
    else if (!seen.has('VP8X') || !((type === 'ALPH' && !seen.has('VP8 ')) || (type === 'ICCP' && size <= MAX_PROFILE))) return false;
    if (sides.some((s) => s < 1 || s > MAX_SIDE)) return false;
    at = d + size + (size % 2);
  }
  return at === b.length && seen.has('VP8 ') !== seen.has('VP8L') && !(seen.has('ALPH') && seen.has('VP8L'));
}
// --- content rules: end ---

const MAX_IMAGE = 240 * 1024;
const isWebp = (buf) => buf.length <= MAX_IMAGE && isPicture(buf);

module.exports = { CONTENT_LANGS, GUIDE_CATS, GUIDE_LVLS, CONTENT_MAX, CLASS_NAMES, LINK_SITES, HASH_RE, PUBLIC_ID_RE, CREATOR_RE, GUIDE_ROUTES, MAX_IMAGE, badContent, proseOf, pickOf, linkOf, countOf, contentOf, imagesOf, readMinutes, isWebp };
