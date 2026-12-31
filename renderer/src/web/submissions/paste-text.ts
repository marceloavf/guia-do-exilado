import type { ContentBlock, ContentChapter } from '../background/bridge';
import { isTip } from '../guides/guide-layout';

// Text written elsewhere (Google Docs, Word, Discord, Markdown) → chapters.
export interface PastedGuide {
  title: string;
  chapters: ContentChapter[];
}

const MAX_PARAGRAPH = 1900;
const MAX_TITLE = 80;
const MAX_SUBTITLE = 100;
const MAX_COLS = 4;
const MAX_ROWS = 40;
const VIDEO_RE = /^https:\/\/(?:(?:www\.|m\.)?youtube\.com|youtu\.be|(?:www\.|clips\.)?twitch\.tv)\/\S+$/;
const URL_RE = /^https:\/\/\S+$/;
// One link alone in its paragraph, as markdownOf() writes it.
const LINK_RE = /^([^()]{1,80}) \((https:\/\/\S+)\)$/;
const ITEM_RE = /^(?:[-*•‣◦]|\d{1,2}[.)])\s+/;

// The clipboard's HTML as Markdown. DOMParser builds an inert page: nothing in it runs or loads.
export function markdownOf(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const inline = (n: Node): string => {
    if (n.nodeType === Node.TEXT_NODE) return (n.textContent ?? '').replace(/\s+/g, ' ');
    if (!(n instanceof HTMLElement) || /^(SCRIPT|STYLE|META|TITLE)$/.test(n.tagName)) return '';
    if (n.tagName === 'BR') return '\n';
    const text = [...n.childNodes].map(inline).join('');
    const href = n.getAttribute('href') ?? '';
    if (/^(P|DIV|LI|UL|OL)$/.test(n.tagName)) return `\n${text}\n`;
    if (n.tagName === 'A' && URL_RE.test(href) && text.trim() && text.trim() !== href) return `${text} (${href})`;
    // Google Docs wraps the whole text in <b style="font-weight:normal">.
    const weight = n.style.fontWeight;
    const bold = weight ? weight === 'bold' || Number(weight) >= 600 : /^(B|STRONG)$/.test(n.tagName);
    return bold && text.trim() && !text.includes('**') && !text.includes('\n') ? text.replace(/^(\s*)(.*?)(\s*)$/s, '$1**$2**$3') : text;
  };
  const out: string[] = [];
  const walk = (el: Element): void => {
    for (const child of el.childNodes) {
      if (!(child instanceof HTMLElement)) {
        const text = inline(child).trim();
        if (text) out.push(text);
        continue;
      }
      const tag = child.tagName;
      const heading = /^H([1-6])$/.exec(tag);
      if (heading) out.push('#'.repeat(Number(heading[1])) + ' ' + inline(child).replaceAll('**', '').trim());
      else if (tag === 'TABLE') out.push([...child.querySelectorAll('tr')].flatMap((r, i) => (i === 1 ? [null, r] : [r])).map((r) => !r ? '|---|' : `| ${[...r.children].map((c) => inline(c).replaceAll('|', '/').replace(/\s+/g, ' ').trim()).join(' | ')} |`).join('\n'));
      else if (tag === 'LI') {
        // A list inside this one gives items of its own.
        const inner = [...child.querySelectorAll('ul, ol')].filter((l) => l.parentElement?.closest('li') === child);
        for (const l of inner) l.remove();
        const text = inline(child).trim();
        const list = child.parentElement;
        const mark = list instanceof HTMLOListElement ? `${list.start + [...list.children].filter((c) => c.tagName === 'LI').indexOf(child)}. ` : '- ';
        if (text) out.push(mark + text.replace(/\n{2,}/g, '\n'));
        inner.forEach(walk);
      }
      else if (child.querySelector('p, li, h1, h2, h3, h4, h5, h6, table, div')) walk(child);
      else {
        const text = inline(child).trim();
        if (text) out.push(text);
      }
    }
  };
  walk(doc.body);
  return out.filter(Boolean).join('\n\n');
}

function paragraphs(text: string): ContentBlock[] {
  const out: ContentBlock[] = [];
  let rest = text;
  while (rest.length > MAX_PARAGRAPH) {
    const space = Math.max(rest.lastIndexOf('. ', MAX_PARAGRAPH) + 1, rest.lastIndexOf(' ', MAX_PARAGRAPH));
    const cut = space > 0 ? space : MAX_PARAGRAPH;
    out.push({ t: 'p', text: rest.slice(0, cut).trim() });
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push({ t: 'p', text: rest });
  return out;
}

// null = not a table, or one wider than a guide holds: it stays as text.
function tablesOf(lines: string[]): ContentBlock[] | null {
  // The line under the header; a row of "-" further down is content.
  const rows = lines.filter((l, i) => i !== 1 || !/^\|?[\s:|-]+\|?$/.test(l)).map((l) => l.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim()));
  const cols = Math.max(...rows.map((r) => r.length));
  if (rows.length < 2 || cols < 2 || cols > MAX_COLS) return null;
  const full = rows.map((r) => Array.from({ length: cols }, (_, i) => r[i] ?? ''));
  const [head, ...body] = full;
  return Array.from({ length: Math.ceil(body.length / MAX_ROWS) }, (_, i) => ({ t: 'table', head, rows: body.slice(i * MAX_ROWS, (i + 1) * MAX_ROWS) }));
}

// "**Label:** text" on lines one after another are different tips.
const tipsApart = (lines: string[]): string[] => lines.reduce<string[]>((out, l) => (out.length && !isTip(l) ? [...out.slice(0, -1), `${out.at(-1)} ${l}`] : [...out, l]), []);

const bare = (line: string): string => line.replaceAll('**', '').replace(/:$/, '').trim();
// Without "#", a title is a short line on its own that does not end like a sentence.
const looksLikeTitle = (lines: string[]): boolean => lines.length === 1 && lines[0].length <= MAX_TITLE && !/[.!?;,]$/.test(lines[0]) && !ITEM_RE.test(lines[0]) && !URL_RE.test(lines[0]) && !LINK_RE.test(lines[0]) && !lines[0].startsWith('|');

export function chaptersOf(text: string): PastedGuide {
  const parts = text
    .replace(/\r\n?/g, '\n')
    .replace(/^[ \t]*(#{1,6} .*)$/gm, '\n$1\n')
    .split(/\n\s*\n/)
    .map((p) => p.split('\n').map((l) => l.trim()).filter(Boolean))
    .filter((p) => p.length);
  const marked = parts.some((p) => /^#{1,6} /.test(p[0]));
  const levels = parts.flatMap((p) => /^(#{1,6}) /.exec(p[0])?.[1].length ?? []);
  // The top level is one chapter each; a single one at the top is the name of the guide.
  const top = Math.min(...levels);
  const nameOnTop = levels.filter((l) => l === top).length === 1 && levels.length > 1 && !!parts[0]?.[0].startsWith('#'.repeat(top) + ' ');
  const chapterLevel = nameOnTop ? Math.min(...levels.filter((l) => l !== top)) : top;

  const out: PastedGuide = { title: '', chapters: [] };
  // Text before the first title.
  const opening: ContentBlock[] = [];
  let into = opening;
  const chapter = (title: string): void => {
    const text = bare(title);
    // Too long for a title: whole in the text too, so nothing is lost.
    into = text.length > MAX_TITLE ? paragraphs(text) : [];
    out.chapters.push({ title: text.slice(0, MAX_TITLE), intro: '', blocks: into });
  };
  parts.forEach((lines, i) => {
    const mark = /^(#{1,6}) (.*)$/.exec(lines[0]);
    if (mark) {
      const level = mark[1].length;
      if (nameOnTop && level === top) {
        const name = bare(mark[2]);
        out.title = name.slice(0, MAX_TITLE);
        if (name.length > MAX_TITLE) into.push(...paragraphs(name));
      }
      else if (level <= chapterLevel) chapter(mark[2]);
      else {
        const text = bare(mark[2]);
        into.push(...(text.length > MAX_SUBTITLE ? paragraphs(text) : [{ t: 'h' as const, text }]));
      }
      return;
    }
    if (!marked && looksLikeTitle(lines) && parts[i + 1]) {
      // Two titles in a row at the start: the first is the name of the guide.
      if (i === 0 && looksLikeTitle(parts[1]) && parts[2]) out.title = bare(lines[0]);
      else chapter(lines[0]);
      return;
    }
    const link = lines.length === 1 ? LINK_RE.exec(lines[0].replace(ITEM_RE, '')) : null;
    const tables = lines.every((l) => l.startsWith('|')) ? tablesOf(lines) : null;
    if (tables) into.push(...tables);
    else if (lines.length === 1 && VIDEO_RE.test(lines[0])) into.push({ t: 'video', url: lines[0], title: '' });
    else if (link) into.push({ t: 'links', items: [{ label: bare(link[1]), url: link[2] }] });
    else if (lines.length === 1 && URL_RE.test(lines[0])) into.push({ t: 'links', items: [{ label: '', url: lines[0] }] });
    else if (lines.some((l) => ITEM_RE.test(l))) for (const l of lines) into.push(...paragraphs(ITEM_RE.test(l) && !/^\d/.test(l) ? '• ' + l.replace(ITEM_RE, '') : l));
    else into.push(...tipsApart(lines).flatMap(paragraphs));
  });
  if (opening.length) {
    if (out.chapters.length) out.chapters[0].blocks.unshift(...opening);
    else out.chapters.push({ title: '', intro: '', blocks: opening });
  }
  return out;
}
