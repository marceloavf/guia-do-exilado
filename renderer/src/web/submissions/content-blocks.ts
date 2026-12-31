import type { BuildContent, Content, ContentBlock, ContentChapter, ContentLanguage, GuideContent, GuideText, PublicBuild, PublicGuide } from '../background/bridge';
import type { BuildEntry } from '../builds/builds.service';
import { isEmptyStep, namesOf, raisedBlock, withoutBlock } from '../guides/guide-layout';
import type { Guide, GuideBlock } from '../guides/guide-types';

// Images by hash; one still loading has no address yet.
export type ImageMap = Readonly<Record<string, string>>;

export const blocksOf = (blocks: readonly ContentBlock[], images: ImageMap): GuideBlock[] =>
  blocks.map((b) => (b.t === 'image' ? { ...b, src: images[b.src] ?? '' } : b.t === 'video' && b.thumb ? { ...b, thumb: images[b.thumb] } : b));

export const BLOCK_ICON: Record<ContentBlock['t'], string> = {
  p: 'type',
  h: 'heading',
  callout: 'info',
  table: 'table',
  code: 'code',
  image: 'image',
  links: 'external',
  video: 'play',
  rarity: 'palette',
  cur: 'coins',
  flow: 'arrowRight',
  tree: 'branch',
  goto: 'pin',
};

const textsOf = (g: GuideContent): GuideText[] => (g.other ? [g, g.other] : [g]);

export const imagesOf = (body: Content): string[] =>
  body.kind === 'guide'
    ? [body.cover, ...textsOf(body).flatMap((g) => [...g.about, ...g.chapters.flatMap((c) => c.blocks)].map((b) => (b.t === 'image' ? b.src : b.t === 'video' ? b.thumb : '')))].filter((h): h is string => !!h)
    : [];

export const otherLang = (lang: ContentLanguage): ContentLanguage => (lang === 'en' ? 'pt-BR' : 'en');

// Languages it can be read in, Portuguese first.
export const langsOf = (b: { lang: ContentLanguage; other?: unknown; own?: object }): ContentLanguage[] =>
  b.own && 'languages' in b.own ? (b.own.languages as ContentLanguage[]) : b.other ? ['pt-BR', 'en'] : [b.lang];

// The guide as read in that language; one written in a single language stays as it is.
export const inLang = (g: GuideContent, lang: ContentLanguage): GuideContent => (g.other && g.lang !== lang ? { ...g, ...g.other, lang } : g);

const SAME_FROM = 40;

export const textOf = ({ title, desc, about, chapters }: GuideText): GuideText => structuredClone({ title, desc, about, chapters });

// Names of items are the same in every language.
const long = (b: ContentBlock): string[] => ((b.t === 'p' || b.t === 'callout') && b.text.trim().length >= SAME_FROM && !namesOf(b.text).length ? [b.text.trim()] : []);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

const isOne = (l: number[]): boolean => l.length === 1;

// The second language is a copy until somebody writes on it: what is still equal to the main text keeps following it.
export function followed(other: GuideText, main: GuideText, change: Partial<GuideText>): GuideText {
  return {
    title: follow(other.title, main.title, change.title),
    desc: follow(other.desc, main.desc, change.desc),
    about: follow(other.about, main.about, change.about),
    chapters: followedChapters(other.chapters, main.chapters, change.chapters),
  };
}

const follow = <T>(mine: T, was: T, now: T | undefined): T => (now !== undefined && same(mine, was) ? structuredClone(now) : mine);

// More items at the end, or one less. null = another kind of change.
function followedLength<T>(mine: T[], was: readonly T[], now: readonly T[], without = (l: T[], at: number): T[] => l.filter((_, i) => i !== at)): T[] | null {
  if (now.length > was.length && was.every((x, i) => now[i] === x)) return mine.length === was.length ? [...mine, ...structuredClone(now.slice(was.length))] : mine;
  if (now.length !== was.length - 1) return null;
  const gone = was.findIndex((x, i) => now[i] !== x);
  return mine.length === was.length && same(mine[gone], was[gone]) ? without(mine, gone) : mine;
}

function followedChapters(mine: ContentChapter[], was: ContentChapter[], now: ContentChapter[] | undefined): ContentChapter[] {
  if (!now) return mine;
  if (same(mine, was)) return structuredClone(now);
  const sized = followedLength(mine, was, now);
  if (sized) return sized;
  // More than one at once is a move: what is translated stays where it is.
  const edits = now.length === was.length ? was.flatMap((c, i) => (now[i] === c ? [] : [i])) : [];
  if (!isOne(edits)) return mine;
  const [i] = edits;
  // With more or fewer chapters, the same place is another chapter.
  const paired = mine.length === was.length;
  const from = was[i];
  const to = now[i];
  // Two chapters still blank are equal too, so without the place only a named one is looked for.
  const whole = paired ? (same(mine[i], from) ? i : -1) : from.title.trim() ? mine.findIndex((c) => same(c, from)) : -1;
  if (whole >= 0) return mine.map((c, k) => (k === whole ? structuredClone(to) : c));
  const parts = to.blocks.length === from.blocks.length ? from.blocks.flatMap((b, j) => (to.blocks[j] === b ? [] : [j])) : [];
  const j = isOne(parts) && from.blocks[parts[0]].t === to.blocks[parts[0]].t ? parts[0] : -1;
  // In the same place it follows at any length: a paragraph being rewritten passes through a single letter.
  const waits = (b: ContentBlock, here: boolean): boolean => j >= 0 && same(b, from.blocks[j]) && (here || long(b).length > 0);
  return mine.map((c, k) => ({
    ...c,
    ...(paired && k === i && { title: follow(c.title, from.title, to.title), intro: follow(c.intro, from.intro, to.intro) }),
    blocks: (paired && k === i && followedLength(c.blocks, from.blocks, to.blocks, withoutBlock)) || c.blocks.map((b, n) => (waits(b, paired && k === i && n === j) ? structuredClone(to.blocks[j]) : b)),
  }));
}

// Moves in both languages, so that each chapter stays beside its translation.
export function movedChapter(g: GuideContent, lang: ContentLanguage, from: number, to: number): Partial<GuideContent> {
  const swap = (l: ContentChapter[]): ContentChapter[] => l.map((c, i) => (i === from ? l[to] : i === to ? l[from] : c));
  if (!g.other) return { chapters: swap(g.chapters) };
  const paired = g.other.chapters.length === g.chapters.length;
  return {
    ...((paired || lang === g.lang) && { chapters: swap(g.chapters) }),
    ...((paired || lang !== g.lang) && { other: { ...g.other, chapters: swap(g.other.chapters) } }),
  };
}

// Raises a part of the chapter in both languages, for the same reason.
export function movedBlock(g: GuideContent, lang: ContentLanguage, chapter: number, at: number): Partial<GuideContent> {
  const raise = (l: ContentChapter[]): ContentChapter[] => l.map((c, i) => (i === chapter ? { ...c, blocks: raisedBlock(c.blocks, at) } : c));
  if (!g.other) return { chapters: raise(g.chapters) };
  const paired = g.other.chapters.length === g.chapters.length && sameShape(g.chapters[chapter], g.other.chapters[chapter]);
  return {
    ...((paired || lang === g.lang) && { chapters: raise(g.chapters) }),
    ...((paired || lang !== g.lang) && { other: { ...g.other, chapters: raise(g.other.chapters) } }),
  };
}

const sameShape = (a: ContentChapter, b: ContentChapter): boolean => a.blocks.length === b.blocks.length && a.blocks.every((x, i) => x.t === b.blocks[i].t);

// First chapter with more or fewer parts in one of the languages; 0 = none.
export function unevenChapter(body: Content): number {
  if (body.kind !== 'guide' || !body.other) return 0;
  const [a, b] = [body.chapters, body.other.chapters];
  const at = Array.from({ length: Math.max(a.length, b.length) }, (_, i) => i).find((i) => a[i]?.blocks.length !== b[i]?.blocks.length);
  return at === undefined ? 0 : at + 1;
}

const isBlank = (b: ContentBlock): boolean => isEmptyStep(b) || (b.t === 'table' && [b.head, ...b.rows].flat().every((x) => !x.trim()));

// A step with only its number, or a table with nothing in it ('' = none).
export function blankPart(body: Content): string {
  if (body.kind !== 'guide') return '';
  for (const [n, g] of textsOf(body).entries()) {
    for (const [i, c] of g.chapters.entries()) {
      const j = c.blocks.findIndex(isBlank);
      if (j >= 0) return `${n ? 'other:' : ''}block:${i + 1}:${j + 1}`;
    }
  }
  return '';
}

// What changes when this language leaves the guide: the other one stays as the only text.
export const withoutLang = (g: GuideContent, lang: ContentLanguage): Partial<GuideContent> =>
  g.other && lang === g.lang ? { ...textOf(g.other), lang: otherLang(g.lang), other: undefined } : { other: undefined };

export const sameInBoth = (g: GuideContent): boolean => !!g.other && same(textOf(g.other), textOf(g));

// Chapters of the second language that are not just the copy it started with, wherever they are now.
export const ownChapters = (other: GuideText, main: GuideText): ContentChapter[] => other.chapters.filter((c) => !main.chapters.some((m) => same({ ...c, id: '' }, { ...m, id: '' })));

// The second language starts as a copy: where a text still waits to be translated ('' = nowhere). Short ones may be the same in both.
export function untranslated(body: Content): string {
  if (body.kind === 'build') return body.other?.summary && body.other.summary.trim() === body.summary.trim() ? 'other:summary' : '';
  const o = body.other;
  if (!o) return '';
  if (o.desc.trim() && o.desc.trim() === body.desc.trim()) return 'other:desc';
  const main = new Set(body.chapters.flatMap((c) => c.blocks.flatMap(long)));
  for (const [i, c] of o.chapters.entries()) {
    const j = c.blocks.findIndex((b) => long(b).some((t) => main.has(t)));
    if (j >= 0) return `other:block:${i + 1}:${j + 1}`;
  }
  return '';
}

const hasLang = (g: GuideContent, lang: ContentLanguage): boolean => !!g.other || g.lang === lang;

// What is on the air, to compare with this text; null when this language is not there yet.
export function baseFor(g: GuideContent, live: GuideContent): GuideContent | null {
  if (hasLang(live, g.lang)) return inLang(live, g.lang);
  return g.other ? null : live;
}

export function guideOf(g: PublicGuide, body: GuideContent | undefined, images: ImageMap, lang: ContentLanguage, inside?: Guide): Guide {
  const card = g.other && g.lang !== lang ? g.other : g;
  const text = body && inLang(body, lang);
  return {
    id: g.id,
    title: card.title,
    category: g.category as Guide['category'],
    level: g.level as Guide['level'],
    desc: card.desc,
    creator: g.creator,
    readMin: g.readMin,
    cover: images[g.cover] || inside?.cover,
    // Until the text comes, the search uses the one inside the app; the reading screen waits for the new one.
    about: text ? blocksOf(text.about, images) : (inside?.about ?? []),
    chapters: card.chapters.map((title, i) => ({ id: `c${i + 1}`, title, intro: text ? text.chapters[i]?.intro : inside?.chapters[i]?.intro, blocks: text ? blocksOf(text.chapters[i]?.blocks ?? [], images) : (inside?.chapters[i]?.blocks ?? []) })),
    lang: g.other ? undefined : g.lang,
    hash: g.hash,
  };
}

export function buildOf(b: PublicBuild | (BuildContent & { id: string; creator: string }), lang: ContentLanguage, image: string): BuildEntry {
  const { id: _id, order: _order, by: _by, languages, ...details } = b.own ?? { id: '', order: 0, by: null, languages: langsOf(b) };
  const other = b.other && b.lang !== lang ? b.other : null;
  return {
    id: b.id,
    name: b.name,
    class: b.class,
    ascendancy: b.ascendancy,
    skill: b.skill,
    summary: other?.summary ?? b.summary,
    purposes: b.purposes as BuildEntry['purposes'],
    languages,
    creator: b.creator,
    image,
    ...details,
    ...(other?.difficulty && { difficulty: other.difficulty }),
    links: b.links.map((l) => ({ type: l.type as BuildEntry['links'][number]['type'], label: (other ? (l.labelOther ?? l.label) : l.label) ?? '', url: l.url })),
  };
}

export interface Sent<T> {
  item: T;
  order?: number;
  // Written only in another language.
  foreign: boolean;
}

// What was published takes the place of the copy inside the app. New ones go first; the ones in another language, last.
export function merged<T extends { id: string }>(inside: readonly T[], sent: readonly Sent<T>[], gone: readonly string[]): T[] {
  const byId = new Map(sent.map((s) => [s.item.id, s.item]));
  const known = new Set(inside.map((i) => i.id));
  const fresh = sent.filter((s) => !known.has(s.item.id)).sort((a, b) => (a.order ?? -1) - (b.order ?? -1));
  const items = (foreign: boolean): T[] => fresh.filter((s) => s.foreign === foreign).map((s) => s.item);
  return [...items(false), ...inside.flatMap((i) => byId.get(i.id) ?? (gone.includes(i.id) ? [] : i)), ...items(true)];
}
