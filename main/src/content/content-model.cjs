'use strict';
// What comes from the content repository, checked before the app uses it.
const crypto = require('node:crypto');
const rules = require('./content-rules.cjs');

// Same text in cloudflare/servicos/worker.js (SIGN_PREFIX).
const SIGN_PREFIX = 'guia-do-exilado content v1\n';
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// A bad entry is left out; the others still show.
function kept(list, clean) {
  return (Array.isArray(list) ? list : []).flatMap((raw) => {
    try {
      return isObj(raw) ? [clean(raw)] : [];
    } catch {
      return [];
    }
  });
}

const idOf = (v, re) => (typeof v === 'string' && re.test(v) ? v : rules.badContent('id'));
const siteOf = (v) => (v ? rules.linkOf(v, 'links').url : '');

const creatorOf = (c) => ({ id: idOf(c.id, rules.CREATOR_RE), name: rules.proseOf(c.name, 1, 40, 'name'), twitch: siteOf(c.twitch), youtube: siteOf(c.youtube), mobalytics: siteOf(c.mobalytics), maxroll: siteOf(c.maxroll), partner: c.partner === true });

const baseOf = (e) => ({ id: idOf(e.id, rules.PUBLIC_ID_RE), creator: idOf(e.creator, rules.CREATOR_RE), lang: rules.pickOf(e.lang, rules.CONTENT_LANGS, 'lang'), at: Number(e.at) || 0 });

const titlesOf = (list) => (Array.isArray(list) && list.length ? list : rules.badContent('chapters')).slice(0, rules.CONTENT_MAX.chapters).map((t) => rules.proseOf(t, 1, 80, 'chapters'));

const guideOf = (g) => ({
  ...baseOf(g),
  title: rules.proseOf(g.title, 1, 80, 'title'),
  category: rules.pickOf(g.category, rules.GUIDE_CATS, 'category'),
  level: rules.pickOf(g.level, rules.GUIDE_LVLS, 'level'),
  desc: rules.proseOf(g.desc, 1, 180, 'desc'),
  cover: g.cover ? idOf(g.cover, rules.HASH_RE) : '',
  readMin: Math.min(60, Math.max(1, Math.round(Number(g.readMin)) || 1)),
  chapters: titlesOf(g.chapters),
  hash: idOf(g.hash, rules.HASH_RE),
  ...(isObj(g.other) && { other: { title: rules.proseOf(g.other.title, 1, 80, 'title'), desc: rules.proseOf(g.other.desc, 1, 180, 'desc'), chapters: titlesOf(g.other.chapters) } }),
  ...(g.order != null && { order: rules.countOf(g.order, 0, 99999, 'order') }),
});

function buildOf(b) {
  const { v: _v, kind: _kind, lang: _lang, ...fields } = rules.contentOf({ ...b, kind: 'build' });
  return { ...baseOf(b), ...fields };
}

// → { seq, creators, gone, guides, builds } of a signed index file, or null when it is not from the author's server.
function readIndex(text, publicKey) {
  if (!publicKey) return null;
  try {
    const file = JSON.parse(text);
    if (typeof file.payload !== 'string' || typeof file.sig !== 'string') return null;
    if (!crypto.verify(null, Buffer.from(SIGN_PREFIX + file.payload), publicKey, Buffer.from(file.sig, 'base64'))) return null;
    const p = JSON.parse(file.payload);
    if (p.v !== 1 || !Number.isSafeInteger(p.seq)) return null;
    const creators = kept(p.creators, creatorOf);
    const known = new Set(creators.map((c) => c.id));
    const own = (e) => known.has(e.creator);
    const gone = (Array.isArray(p.gone) ? p.gone : []).filter((id) => typeof id === 'string' && rules.PUBLIC_ID_RE.test(id));
    return { seq: p.seq, creators, gone, guides: kept(p.guides, guideOf).filter(own), builds: kept(p.builds, buildOf).filter(own) };
  } catch {
    return null;
  }
}

// → the guide when the file is the one the signed index names, else null.
function readGuide(buf, hash) {
  if (sha256(buf) !== hash) return null;
  try {
    const body = rules.contentOf(JSON.parse(buf.toString('utf8')));
    return body.kind === 'guide' ? body : null;
  } catch {
    return null;
  }
}

const isImage = (buf, hash) => rules.isWebp(buf) && sha256(buf) === hash;

module.exports = { SIGN_PREFIX, readIndex, readGuide, isImage, sha256 };
