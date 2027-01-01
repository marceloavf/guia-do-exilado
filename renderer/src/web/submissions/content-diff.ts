import type { Content, ContentBlock, GuideContent } from '../background/bridge';
import { stepNumber, stepOf } from '../guides/guide-layout';
import { baseFor, inLang, otherLang } from './content-blocks';

const blocks = (g: GuideContent): ContentBlock[] => [...g.about, ...g.chapters.flatMap((c) => c.blocks)];
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

const exact = (b: ContentBlock): string => JSON.stringify(b);
// A step only renumbered by another one coming or going did not change.
const loose = (b: ContentBlock): string => exact(b.t === 'p' ? { ...b, text: stepOf(b.text)?.text ?? b.text, step: !!stepOf(b.text) } as ContentBlock : b);

interface BlockDiff {
  added: ReadonlySet<ContentBlock>;
  gone: ContentBlock[];
}

// Steps whose number is the one after the step before them, or a new start.
const inSequence = (g: GuideContent): ReadonlySet<ContentBlock> => {
  const out = new Set<ContentBlock>();
  for (const list of [g.about, ...g.chapters.map((c) => c.blocks)]) {
    let before = 0;
    let start = true;
    for (const b of list) {
      const n = stepNumber(b);
      if (n) {
        if (n === before + 1 || (n === 1 && start)) out.add(b);
        before = n;
      }
      start = !n;
    }
  }
  return out;
};

// Takes from `left` the first block equal to each one. Counted: a second copy of a paragraph is a change too.
function unmatched(found: readonly ContentBlock[], left: Set<ContentBlock>, key: (b: ContentBlock) => string): ContentBlock[] {
  const byKey = new Map<string, ContentBlock[]>();
  for (const b of left) byKey.set(key(b), [...(byKey.get(key(b)) ?? []), b]);
  return found.filter((b) => {
    const twin = byKey.get(key(b))?.shift();
    if (twin) left.delete(twin);
    return !twin;
  });
}

export function blockDiff(body: GuideContent, base: GuideContent | null): BlockDiff {
  if (!base) return { added: new Set(), gone: [] };
  const left = new Set(blocks(base));
  const rest = unmatched(blocks(body), left, exact);
  const onlyNumbers = { added: new Set(rest), gone: [...left] };
  const ordered = inSequence(body);
  const added = [...rest.filter((b) => !ordered.has(b)), ...unmatched(rest.filter((b) => ordered.has(b)), left, loose)];
  if (!added.length && !left.size && same(blocks(body).map(loose), blocks(base).map(loose))) return onlyNumbers;
  return { added: new Set(blocks(body).filter((b) => added.includes(b))), gone: [...left] };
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
  const placed = (g: GuideContent, out: ReadonlySet<ContentBlock>) => [g.about, ...g.chapters.map((c) => c.blocks)].map((l) => l.filter((b) => !out.has(b)).map(loose));
  const [now, was] = [placed(body, added), placed(base, new Set(gone))];
  // With a chapter more or less, the place of the others is found by their title.
  const paired = body.chapters.flatMap((c, i) => {
    const at = base.chapters.findIndex((o) => o.title === c.title);
    return at < 0 ? [] : [[i + 1, at + 1]];
  });
  const inPlace = now.length === was.length ? same(now, was) : [[0, 0], ...paired].every(([a, b]) => same(now[a], was[b]));
  return [
    ...(['title', 'desc', 'cover', 'category', 'level', 'lang'] as const).filter((f) => !same(body[f], base[f])),
    ...(same(outline(body), outline(base)) ? [] : ['chapters']),
    ...(added.size || gone.length ? ['text'] : []),
    ...(inPlace ? [] : ['order']),
  ];
}
