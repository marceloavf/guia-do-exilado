import type { Content, ContentBlock, GuideContent } from '../background/bridge';
import { baseFor, inLang, otherLang } from './content-blocks';

const blocks = (g: GuideContent): ContentBlock[] => [...g.about, ...g.chapters.flatMap((c) => c.blocks)];
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

// Counted, not only looked up: a second copy of a paragraph is a change too.
export function blockDiff(body: GuideContent, base: GuideContent | null): { added: ReadonlySet<ContentBlock>; gone: ContentBlock[] } {
  if (!base) return { added: new Set(), gone: [] };
  const left = new Map<string, ContentBlock[]>();
  for (const b of blocks(base)) {
    const key = JSON.stringify(b);
    left.set(key, [...(left.get(key) ?? []), b]);
  }
  const added = new Set<ContentBlock>();
  for (const b of blocks(body)) if (!left.get(JSON.stringify(b))?.pop()) added.add(b);
  return { added, gone: [...left.values()].flat() };
}

// What differs from the version on the air, by field; the approval screen lists all of them before the text.
export function changesOf(body: Content, base: Content | null): string[] {
  if (!base) return [];
  if (body.kind === 'build') {
    const fields = ['name', 'class', 'ascendancy', 'skill', 'summary', 'purposes', 'lang', 'links'] as const;
    if (base.kind !== 'build') return [];
    return [...fields.filter((f) => !same(body[f], base[f])), ...(same([body.other, body.own], [base.other, base.own]) ? [] : ['details'])];
  }
  if (base.kind !== 'guide') return [];
  const langs = body.other || base.other ? [body.lang, otherLang(body.lang)] : [body.lang];
  const found = langs.flatMap((l) => {
    const text = inLang(body, l);
    const before = baseFor(text, base);
    return before && text.lang === l ? guideChanges(text, before) : [];
  });
  return [...new Set([...found, ...(!body.other === !base.other ? [] : ['lang']), ...(same(body.own, base.own) ? [] : ['details'])])];
}

function guideChanges(body: GuideContent, base: GuideContent): string[] {
  const { added, gone } = blockDiff(body, base);
  const outline = (g: GuideContent) => g.chapters.map((c) => [c.title, c.intro ?? '']);
  // Only what both versions have: a move shows even when some text changed too.
  const placed = (g: GuideContent, out: ReadonlySet<ContentBlock>) => [g.about, ...g.chapters.map((c) => c.blocks)].map((l) => l.filter((b) => !out.has(b)));
  return [
    ...(['title', 'desc', 'cover', 'category', 'level', 'lang'] as const).filter((f) => !same(body[f], base[f])),
    ...(same(outline(body), outline(base)) ? [] : ['chapters']),
    ...(added.size || gone.length ? ['text'] : []),
    ...(same(placed(body, added), placed(base, new Set(gone))) ? [] : ['order']),
  ];
}
