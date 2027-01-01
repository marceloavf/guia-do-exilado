import type { GuideBlock, GuideChapter } from './guide-types';

type Of<T extends GuideBlock['t']> = Extract<GuideBlock, { t: T }>;

// What the reader sees: the same blocks, with the ones that belong together already joined.
export type GuidePart =
  | Exclude<GuideBlock, Of<'code'>>
  | { t: 'steps'; from: number; items: string[] }
  | { t: 'list'; items: string[] }
  | { t: 'tips'; items: { name: string; text: string }[] }
  | { t: 'names'; items: string[] }
  | { t: 'search'; code: Of<'code'>; route: string };

export interface GuideSection {
  title: string;
  parts: GuidePart[];
}

export interface GuidePage {
  // Strategy its chapters belong to; '' = a chapter on its own.
  title: string;
  items: { at: number; title: string }[];
}

const STEP_RE = /^(?:\*\*(\d{1,2})[.)]\*\*|(\d{1,2})[.)])\s+(.+)$/s;
const BULLET_RE = /^•\s+(.+)$/s;
const TIP_RE = /^\*\*([^*]{2,40}?)(?::\*\*|\*\*:)\s+(.+)$/s;
const BOLD_RE = /\*\*(.+?)\*\*/g;
// "Or" is left out: as a row of names it would read as all of them.
const BETWEEN_NAMES_RE = /^(?:[,.\s]|\be\b|\band\b)*$/;
const MIN_STEPS = 2;
const MIN_NAMES = 3;

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export const boldNames = (text: string): string[] => [...text.matchAll(BOLD_RE)].map((m) => m[1]);

export function stepOf(text: string): { n: number; text: string } | null {
  const m = STEP_RE.exec(text);
  return m && { n: Number(m[1] ?? m[2]), text: m[3] };
}

// Values of the paragraphs that follow one another from `at` on and all match.
function run<T>(blocks: readonly GuideBlock[], at: number, read: (text: string) => T | null): T[] {
  const out: T[] = [];
  for (const b of blocks.slice(at)) {
    const value = b.t === 'p' ? read(b.text) : null;
    if (value === null) break;
    out.push(value);
  }
  return out;
}

function stepsAt(blocks: readonly GuideBlock[], at: number): { n: number; text: string }[] {
  const all = run(blocks, at, stepOf);
  // Out of sequence it is another list: the number on the screen is always the written one.
  const again = all.findIndex((s, i) => i > 0 && s.n !== all[0].n + i);
  return again < 0 ? all : all.slice(0, again);
}

// A step alone is still a step when an image or a notice only parted it from the one before or after.
const goesOn = (blocks: readonly GuideBlock[], n: number): boolean => blocks.some((b) => b.t === 'p' && Math.abs((stepOf(b.text)?.n ?? n) - n) === 1);

export function namesOf(text: string): string[] {
  const names = boldNames(text);
  return names.length >= MIN_NAMES && BETWEEN_NAMES_RE.test(text.replace(BOLD_RE, '')) ? names : [];
}

function textPartAt(blocks: readonly GuideBlock[], at: number, minSteps: number): { part: GuidePart; used: number } | null {
  const steps = stepsAt(blocks, at);
  if (steps.length >= minSteps || (steps.length && goesOn(blocks, steps[0].n))) return { part: { t: 'steps', from: steps[0].n, items: steps.map((s) => s.text) }, used: steps.length };
  const list = run(blocks, at, (text) => BULLET_RE.exec(text)?.[1] ?? null);
  if (list.length) return { part: { t: 'list', items: list }, used: list.length };
  const tips = run(blocks, at, (text) => {
    const m = TIP_RE.exec(text);
    return m && { name: m[1], text: capital(m[2]) };
  });
  if (tips.length) return { part: { t: 'tips', items: tips }, used: tips.length };
  const b = blocks[at];
  const names = b.t === 'p' ? namesOf(b.text) : [];
  return names.length ? { part: { t: 'names', items: names }, used: 1 } : null;
}

function searchesAt(blocks: readonly GuideBlock[], at: number): { parts: GuidePart[]; used: number } {
  const end = blocks.findIndex((b, i) => i > at && b.t !== 'code');
  const codes = blocks.slice(at, end < 0 ? undefined : end).filter((b) => b.t === 'code');
  const next = end < 0 ? null : blocks[end];
  // The button to the Regex screen goes inside the searches before it.
  const route = next?.t === 'goto' && next.route.startsWith('/regex') ? next.route : '';
  return { parts: codes.map((code) => ({ t: 'search', code, route })), used: codes.length + (route ? 1 : 0) };
}

// minSteps: 1 when the list comes in pieces, as in the approval marks.
export function partsOf(blocks: readonly GuideBlock[], minSteps = MIN_STEPS): GuidePart[] {
  const out: GuidePart[] = [];
  let at = 0;
  while (at < blocks.length) {
    const b = blocks[at];
    if (b.t === 'code') {
      const { parts, used } = searchesAt(blocks, at);
      out.push(...parts);
      at += used;
      continue;
    }
    const text = textPartAt(blocks, at, minSteps);
    out.push(text?.part ?? b);
    at += text?.used ?? 1;
  }
  return out;
}

// A subtitle opens a section; what comes before the first one has no title.
export function sectionsOf(blocks: readonly GuideBlock[]): GuideSection[] {
  const cuts = blocks.flatMap((b, i) => (b.t === 'h' ? [i] : []));
  const open = blocks.slice(0, cuts[0] ?? blocks.length);
  const titled = cuts.map((from, i) => {
    const head = blocks[from] as Of<'h'>;
    return { title: head.text.replaceAll('**', ''), parts: partsOf(blocks.slice(from + 1, cuts[i + 1])) };
  });
  return [...(open.length ? [{ title: '', parts: partsOf(open) }] : []), ...titled];
}

function strategyOf(title: string): [string, string] {
  const cut = title.indexOf(': ');
  return cut < 1 ? ['', title] : [title.slice(0, cut).trim(), capital(title.slice(cut + 2).trim())];
}

// "Low cost: Tablets" and "Low cost: How to" are one page called "Low cost". A name used only once is just a title.
export function pagesOf(chapters: readonly Pick<GuideChapter, 'title'>[]): GuidePage[] {
  const split = chapters.map((c) => strategyOf(c.title));
  const shared = (name: string): boolean => !!name && split.filter(([n]) => n === name).length > 1;
  const out: GuidePage[] = [];
  for (const [at, [name, title]] of split.entries()) {
    const last = out.at(-1);
    if (!shared(name)) out.push({ title: '', items: [{ at, title: chapters[at].title }] });
    else if (last?.title === name) last.items.push({ at, title });
    else out.push({ title: name, items: [{ at, title }] });
  }
  return out;
}

// The same search in two chapters appears once, with the button if any of them has it.
export function searchesOf(chapters: readonly Pick<GuideChapter, 'blocks'>[]): Extract<GuidePart, { t: 'search' }>[] {
  const byText = new Map<string, Extract<GuidePart, { t: 'search' }>>();
  for (const s of chapters.flatMap((c) => partsOf(c.blocks)).filter((p) => p.t === 'search')) {
    const key = JSON.stringify([s.code.pattern, s.code.patternPt, s.code.label, s.code.note]);
    byText.set(key, { ...s, route: byText.get(key)?.route || s.route });
  }
  return [...byText.values()];
}

interface Editable {
  t: string;
  text?: string;
}

const NUMBER_RE = /^(\*\*)?(\d{1,2})(?=[.)](?:\*\*)?(?:\s|$))/;

// Number of a step, also of one still without text; 0 = not a step.
export const stepNumber = (b: Editable | undefined): number => (b?.t === 'p' ? Number(NUMBER_RE.exec(b.text ?? '')?.[2] ?? 0) : 0);

const ALONE_RE = /^(?:\*\*)?\d{1,2}[.)](?:\*\*)?$/;

export const isEmptyStep = (b: Editable): boolean => b.t === 'p' && ALONE_RE.test((b.text ?? '').trim());

export const isTip = (text: string): boolean => TIP_RE.test(text);

// Text and subtitles end a list; an image or a notice in the middle does not.
const endsList = (b: Editable): boolean => (b.t === 'p' || b.t === 'h') && !stepNumber(b);

export function nextStep(blocks: readonly Editable[]): number {
  return stepNumber(blocks.filter((b) => stepNumber(b) || endsList(b)).at(-1)) + 1;
}

const withNumber = <T extends Editable>(b: T, n: number): T => ({ ...b, text: (b.text ?? '').replace(NUMBER_RE, (_, bold = '') => bold + n) });

// Only the list the step was in changes: the others may be continued on purpose.
export function withoutBlock<T extends Editable>(blocks: readonly T[], at: number): T[] {
  const gone = stepNumber(blocks[at]);
  const rest = blocks.filter((_, i) => i !== at);
  if (!gone) return rest;
  let next = gone;
  let ended = false;
  return rest.map((b, i) => {
    if (i < at || ended) return b;
    if (stepNumber(b) === next + 1) return withNumber(b, next++);
    ended = b.t === 'p' || b.t === 'h';
    return b;
  });
}

// Numbers in a row from `start` on, until the list ends or does something else on purpose.
function renumbered<T extends Editable>(blocks: readonly T[], start: number): T[] {
  let next = start;
  let was = 0;
  let ended = false;
  return blocks.map((b, i) => {
    const n = stepNumber(b);
    // The list right below may have started again at 1.
    if (!ended && n && (i === 0 || n === was + 1 || (n === 1 && next === start + 1))) {
      was = n;
      return withNumber(b, next++);
    }
    ended ||= !!n || endsList(b);
    return b;
  });
}

// What goes up over a step parts its list: a subtitle always, a text only when the list below had already started again.
function partsList(blocks: readonly Editable[], at: number): boolean {
  if (!stepNumber(blocks[at - 1]) || !endsList(blocks[at])) return false;
  const next = blocks.slice(at + 1).find((b) => stepNumber(b) || endsList(b));
  return blocks[at].t === 'h' || stepNumber(next) === 1;
}

export function raisedBlock<T extends Editable>(blocks: readonly T[], at: number): T[] {
  const [above, moved] = [blocks[at - 1], blocks[at]];
  // A picture after the last step is still part of its list.
  const end = nextStep(blocks.slice(0, Math.max(0, at - 1))) - 1;
  // The first step of a list, taken over a text to the end of the list before it, or out of its subtitle.
  if ((end || above.t === 'h') && !stepNumber(above) && stepNumber(moved) === 1) {
    const rest = withoutBlock(blocks, at);
    return [...rest.slice(0, at - 1), withNumber(moved, end + 1), ...rest.slice(at - 1)];
  }
  if (partsList(blocks, at)) {
    const before = blocks.slice(0, at - 1);
    const n = stepNumber(above);
    return [...before, moved, ...renumbered([above, ...blocks.slice(at + 1)], nextStep(before) === n ? 1 : n)];
  }
  const [n, m] = [stepNumber(above), stepNumber(moved)];
  const pair = n && m ? [withNumber(moved, n), withNumber(above, m)] : [moved, above];
  return [...blocks.slice(0, at - 1), ...pair, ...blocks.slice(at + 1)];
}

// The empty text a new chapter opens with gives its place to the step.
export function withStep<T extends Editable>(blocks: readonly T[]): (T | { t: 'p'; text: string })[] {
  const last = blocks.at(-1);
  const kept = last?.t === 'p' && !(last as { text: string }).text.trim() ? blocks.slice(0, -1) : blocks;
  return [...kept, { t: 'p', text: `${nextStep(kept)}. ` }];
}
