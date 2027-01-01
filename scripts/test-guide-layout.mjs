// Usage: npm run test:guide-layout
// How the text of a guide becomes the reading screen: strategies, sections, steps, tips and searches, without losing a word.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { useAngularSignals } from './fixtures/angular-signals.mjs';
import { ROOT, installTsHarness, provide } from './fixtures/test-harness.mjs';

class DataService {}
class BuildsService {}
class I18n {}
class ContentFeedService {}
class IconsService {}
const bridge = { content: {}, files: {}, price: { leagues: async () => ({ ok: false }) } };
installTsHarness({
  virtual: {
    '../background/bridge': { bridge },
    '../background/data.service': { DataService },
    '../background/icons.service': { IconsService },
    '../builds/builds.service': { BuildsService },
    '../i18n/i18n': { I18n, TPipe: null },
    '@angular/router': { ActivatedRoute: class {}, RouterLink: null, Router: class {} },
    '../ui/modal.component': { ModalComponent: null },
    './block-editor.component': { BlockEditorComponent: null },
    './build-editor.component': { BuildEditorComponent: null },
    './content-card.component': { ContentCardComponent: null },
    './guide-view.component': { GuideViewComponent: null },
    './lang-bar.component': { LangBarComponent: null },
    './review-queue.component': { ReviewQueueComponent: null },
    './submissions-mine.component': { SubmissionsMineComponent: null },
    '../ui/page-head.component': { PageHeadComponent: null },
    '../submissions/content-feed.service': { ContentFeedService },
    './content-feed.service': { ContentFeedService },
    './guides-index': { guidesFor: () => [GUIDE_INSIDE] },
  },
});
const GUIDE_INSIDE = { id: 'g', title: 'De dentro', category: 'farm', level: 'iniciante', desc: '', creator: 'z', readMin: 1, about: [], chapters: [1, 2, 3].map((n) => ({ id: 'c' + n, title: 'C' + n, blocks: [{ t: 'p', text: 'de dentro' }] })) };
const { signal, flush } = useAngularSignals();
Object.assign(globalThis.__harnessModules['@angular/core'], { OnInit: null });
globalThis.localStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
const { isEmptyStep, nextStep, pagesOf, partsOf, raisedBlock, searchesOf, sectionsOf, stepNumber, withStep, withoutBlock } = await import('../renderer/src/web/guides/guide-layout.ts');
const { blankPart, followed, movedBlock, unevenChapter, untranslated } = await import('../renderer/src/web/submissions/content-blocks.ts');
const { chaptersOf } = await import('../renderer/src/web/submissions/paste-text.ts');
const p = (text) => ({ t: 'p', text });
const pic = () => ({ t: 'image', src: 'a' });
const code = (pattern) => ({ t: 'code', label: 'x', pattern });
const kinds = (blocks) => partsOf(blocks).map((x) => x.t);

// Strategies.
assert.deepEqual(pagesOf([{ title: 'Baixo: Tablets' }, { title: 'Baixo: como fazer' }, { title: 'Alto: Tablets' }, { title: 'Alto: como fazer' }]), [
  { title: 'Baixo', items: [{ at: 0, title: 'Tablets' }, { at: 1, title: 'Como fazer' }] },
  { title: 'Alto', items: [{ at: 2, title: 'Tablets' }, { at: 3, title: 'Como fazer' }] },
]);
assert.deepEqual(pagesOf([{ title: 'Filtro: o que é' }, { title: 'Como usar' }]).map((x) => [x.title, x.items[0].title]), [['', 'Filtro: o que é'], ['', 'Como usar']], 'nome usado uma vez só é título');
assert.deepEqual(pagesOf([]), []);

// Steps: as the author writes, as typed by hand and as pasted.
for (const [a, b] of [['**1.** um', '**2.** dois'], ['1. um', '2. dois'], ['1) um', '2) dois']]) assert.deepEqual(partsOf([p(a), p(b)]), [{ t: 'steps', from: 1, items: ['um', 'dois'] }]);
assert.deepEqual(kinds([p('1. um'), p('2. dois'), p('1. outro'), p('2. mais')]), ['steps', 'steps'], 'outro "1." começa outra lista');
assert.deepEqual(kinds([p('1. um'), p('3. tres'), p('3. tres')]), ['p', 'p', 'p'], 'o número escrito não muda');
assert.deepEqual(kinds([p('1. sozinho')]), ['p']);
assert.deepEqual(kinds([p('1.500 de Tribute'), p('2.000 de Tribute')]), ['p', 'p'], 'número não é passo');

// Tips, names and lists.
assert.deepEqual(partsOf([p('**Mais barato:** duas quaisquer.'), p('**Mais fácil**: só duas.')]), [{ t: 'tips', items: [{ name: 'Mais barato', text: 'Duas quaisquer.' }, { name: 'Mais fácil', text: 'Só duas.' }] }]);
assert.deepEqual(partsOf([p('**A**, **B** e **C**.')]), [{ t: 'names', items: ['A', 'B', 'C'] }]);
assert.deepEqual(kinds([p('**A**, **B** e **C** valem muito.')]), ['p'], 'frase continua frase');
assert.deepEqual(kinds([p('**A** ou **B** ou **C**.')]), ['p'], 'escolher um não é a lista inteira');
assert.deepEqual(kinds([p('• um'), p('• dois'), p('fim')]), ['list', 'p']);

// Searches and the button to the Regex screen.
const regex = { t: 'goto', label: 'g', route: '/regex?type=tablet' };
assert.deepEqual(partsOf([code('a'), code('b'), regex, p('x')]).map((x) => [x.t, x.route]), [['search', '/regex?type=tablet'], ['search', '/regex?type=tablet'], ['p', undefined]]);
assert.deepEqual(kinds([code('a'), { ...regex, route: '/filtro' }]), ['search', 'goto']);
assert.deepEqual(kinds([code('a')]), ['search']);
assert.equal(searchesOf([{ blocks: [code('a'), code('b')] }, { blocks: [code('a')] }]).length, 2, 'a mesma busca aparece uma vez');

assert.deepEqual(sectionsOf([p('x'), { t: 'h', text: 'T' }, p('y')]).map((s) => [s.title, s.parts.length]), [['', 1], ['T', 1]]);
assert.deepEqual(sectionsOf([{ t: 'h', text: 'T' }]), [{ title: 'T', parts: [] }]);

assert.equal(searchesOf([{ blocks: [code('a')] }, { blocks: [{ ...code('a'), note: 'outra' }] }]).length, 2, 'nota diferente é outra busca');
assert.deepEqual(searchesOf([{ blocks: [code('a')] }, { blocks: [code('a'), regex] }]).map((s) => s.route), ['/regex?type=tablet'], 'o botão não se perde');

// Editor: moved and deleted steps.
const texts = (l) => l.map((b) => b.text);
const four = [p('1. a'), p('2. b'), p('meio'), p('**3.** c'), p('4. d')];
assert.deepEqual(texts(withoutBlock(four, 0)), ['1. b', 'meio', '**3.** c', '4. d']);
assert.deepEqual(texts(withoutBlock(four, 2)), ['1. a', '2. b', '**3.** c', '4. d'], 'lista continuada não muda');
assert.deepEqual(texts(withoutBlock(four, 3)), ['1. a', '2. b', 'meio', '3. d']);
assert.deepEqual(texts(raisedBlock(four, 1)), ['1. b', '2. a', 'meio', '**3.** c', '4. d']);
assert.deepEqual(texts(raisedBlock(four, 2)), ['1. a', 'meio', '2. b', '**3.** c', '4. d']);
assert.deepEqual(
  raisedBlock([p('1. a'), p('2. b'), p('meio'), { t: 'img' }, p('1. c')], 2).map((b) => b.text ?? b.t),
  ['1. a', 'meio', '1. b', 'img', '2. c'],
  'uma imagem no meio não separa a lista de baixo',
);
assert.deepEqual([p('3. '), p('**2.**'), p('1.500 de x'), undefined].map(stepNumber), [3, 2, 0, 0], 'passo ainda vazio');

assert.deepEqual(texts(raisedBlock([p('1. a'), p('2. b'), p('meio'), p('1. c'), p('2. d')], 3)), ['1. a', '2. b', '3. c', 'meio', '1. d'], 'o começo de uma lista entra na de cima');

// A subtitle in the middle of a list, or a text over the list that already started again, opens a new list.
const h = { t: 'h', text: 'H' };
for (const [blocks, at, want] of [
  [[p('1. a'), p('2. b'), h, p('1. c'), p('2. d')], 2, ['1. a', 'H', '1. b', '2. c', '3. d']],
  [[p('1. a'), p('**2.** b'), p('meio'), p('**1.** c'), pic(), p('**2.** d'), p('fim'), p('1. e')], 2, ['1. a', 'meio', '**1.** b', '**2.** c', undefined, '**3.** d', 'fim', '1. e']],
  [[p('1. a'), p('2. b'), p('3. c'), h], 3, ['1. a', '2. b', 'H', '1. c']],
  [[p('1. a'), p('2. b'), h, p('3. c'), p('4. d')], 2, ['1. a', 'H', '1. b', '2. c', '3. d']],
  [[p('1. a'), h, p('1. b'), p('2. c')], 1, ['H', '1. a', '2. b', '3. c']],
  [[p('1. a'), h, p('2. b'), { ...h, text: 'I' }, p('3. c')], 3, ['1. a', 'H', 'I', '2. b', '3. c']],
  [[p('1. a'), p('2. b'), h, p('x'), p('1. c')], 2, ['1. a', 'H', '1. b', 'x', '1. c']],
  [[h, p('1. a'), p('2. b'), p('3. c')], 1, ['1. a', 'H', '1. b', '2. c']],
  [[p('x'), h, p('1. a'), pic(), p('2. b')], 2, ['x', '1. a', 'H', undefined, '1. b']],
  [[pic(), p('1. a'), p('2. b')], 1, ['1. a', undefined, '2. b']],
  [[p('1. a'), p('2. b'), pic(), h, p('1. c'), p('2. d')], 4, ['1. a', '2. b', undefined, '3. c', 'H', '1. d']],
  [[p('1. a'), p('2. b'), pic(), p('3. c')], 2, ['1. a', undefined, '2. b', '3. c']],
]) assert.deepEqual(texts(raisedBlock(blocks, at)), want);

assert.deepEqual(texts(withStep([p('1. a'), p('2. b'), p('')])), ['1. a', '2. b', '3. '], 'o texto vazio dá lugar ao passo sem recomeçar a conta');
assert.deepEqual(texts(withStep([p('')])), ['1. ']);

// The translated language loses the same step and is numbered again.
const chap = (blocks) => ({ title: '', desc: '', about: [], chapters: [{ title: 'x', intro: '', blocks }] });
const [um, dois, tres] = [p('1. um'), p('2. dois'), p('3. tres')];
const other = followed(chap([p('1. um'), p('2. two'), p('3. three')]), chap([um, dois, tres]), chap(withoutBlock([um, dois, tres], 0)));
assert.deepEqual(texts(other.chapters[0].blocks), ['1. two', '2. three']);

// An image or a notice in the middle does not end a list; a text or a subtitle does.
assert.deepEqual([[p('1. a'), p('2. b'), pic()], [p('1. a'), p('x')], [p('1. a'), { t: 'h', text: 'T' }], [pic()], []].map(nextStep), [3, 1, 1, 1, 1]);
assert.deepEqual(partsOf([p('1. a'), pic(), p('2. b')]).map((x) => [x.t, x.from]), [['steps', 1], ['image', undefined], ['steps', 2]]);
assert.deepEqual(withoutBlock([p('1. a'), p('2. b'), pic(), p('3. c')], 0).map((b) => b.text ?? b.t), ['1. b', 'image', '2. c']);

// Moved in both languages, translated or not.
const both = { kind: 'guide', lang: 'pt-BR', ...chap([um, dois, tres]), other: chap([p('1. one'), p('2. dois'), p('3. three')]) };
for (const lang of ['pt-BR', 'en']) {
  const now = movedBlock(both, lang, 0, 2);
  assert.deepEqual([texts(now.chapters[0].blocks), texts(now.other.chapters[0].blocks)], [['1. um', '2. tres', '3. dois'], ['1. one', '2. three', '3. dois']]);
}
const uneven = { ...both, other: chap([p('1. one'), p('2. two')]) };
assert.deepEqual(Object.keys(movedBlock(uneven, 'pt-BR', 0, 1)), ['chapters'], 'sem par, só o idioma da tela');
assert.deepEqual([unevenChapter(both), unevenChapter(uneven), unevenChapter({ ...both, other: undefined })], [0, 1, 0]);

// Left empty, and names that are the same in both languages.
assert.deepEqual(['2. ', '**2.**', '2. a', '1.500'].map((x) => isEmptyStep(p(x))), [true, true, false, false]);
assert.equal(blankPart({ ...both, other: chap([um, p('2. '), tres]) }), 'other:block:1:2');
assert.equal(blankPart({ ...both, other: undefined, ...chap([um, { t: 'table', head: ['', ''], rows: [['', ' ']] }]) }), 'block:1:2');
assert.equal(blankPart(both), '');
const items = p('**Abyss Tablet**, **Breach Tablet**, **Ritual Tablet**');
assert.equal(untranslated({ ...both, ...chap([items]), desc: 'a', other: { ...chap([items]), desc: 'b' } }), '');

// Nothing is lost in the guides that exist.
const words = (v) => (typeof v === 'string' ? v.toLowerCase().match(/[\p{L}\p{N}%#]+/gu) ?? [] : v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => (['t', 'route'].includes(k) ? [] : words(x))) : []);
// Only the number of a step and the word joining names leave the text.
const shownText = (b) => (b.t !== 'p' ? b : { ...b, text: b.text.replace(/^(\*\*)?\d{1,2}\.\s*/, '$1').replace(/(\*\*,?) (?:e|and) (?=\*\*[^*]+\*\*\.?$)/, partsOf([b])[0]?.t === 'names' ? '$1 ' : '$&') });
const dir = path.join(ROOT, 'content', 'guides');
for (const id of fs.readdirSync(dir)) {
  for (const lang of ['pt', 'en']) {
    const g = JSON.parse(fs.readFileSync(path.join(dir, id, `${lang}.json`), 'utf8'));
    assert.deepEqual(pagesOf(g.chapters).flatMap((x) => x.items.map((i) => i.at)), g.chapters.map((_, i) => i), id);
    for (const c of g.chapters) {
      const had = c.blocks.filter((b, i) => !(b.t === 'goto' && b.route.startsWith('/regex') && c.blocks[i - 1]?.t === 'code')).map(shownText).flatMap(words);
      assert.deepEqual(sectionsOf(c.blocks).flatMap(words).sort(), had.sort(), `${id}/${lang}: ${c.title}`);
    }
  }
}

// A guide written elsewhere and pasted in the editor comes out in the same shape.
const pasted = chaptersOf(`# Farm de Teste

## Barato: Tablets

### Tablets

| Tablet | O que procurar |
|---|---|
| **Ritual Tablet** | Omens |

## Barato: como fazer

1. Entre no mapa.
2. Mate o chefe.
3. Pegue o loot.

**Dica:** leve um portal.

## Caro: Tablets

- Uma
- Duas

## Caro: como fazer

1) Entre.
2) Saia.
`);
assert.deepEqual(pagesOf(pasted.chapters).map((x) => [x.title, x.items.map((i) => i.title)]), [['Barato', ['Tablets', 'Como fazer']], ['Caro', ['Tablets', 'Como fazer']]]);
assert.deepEqual(pasted.chapters.map((c) => sectionsOf(c.blocks).flatMap((s) => s.parts.map((x) => x.t))), [['table'], ['steps', 'tips'], ['list'], ['steps']]);
assert.deepEqual(chaptersOf('# A\n\n**Mais barato:** duas\nquaisquer.\n**Mais rápido:** três.').chapters[0].blocks.map((b) => b.text), ['**Mais barato:** duas quaisquer.', '**Mais rápido:** três.']);
// The published list arrives with the guide open: the text on the screen stays until the new one is here, and the page does not move.
const feed = { guides: signal([]), bodies: signal({}), images: signal({}), bodyErrors: signal({}), gone: signal([]), asked: [], loadBody: async (hash) => void feed.asked.push(hash) };
provide(DataService, {});
provide(BuildsService, { creator: () => undefined });
provide(I18n, { lang: () => 'pt-BR', t: (k) => k });
provide(ContentFeedService, feed);
const { GuidesState } = await import('../renderer/src/web/guides/guides.state.ts');
const state = new GuidesState();
const sent = (hash) => ({ id: 'g', title: 'Publicado ' + hash, category: 'farm', level: 'iniciante', desc: '', creator: 'z', readMin: 1, cover: '', lang: 'pt-BR', order: 1, chapters: ['C1', 'C2', 'C3'], hash });
const body = (text) => ({ kind: 'guide', lang: 'pt-BR', title: '', desc: '', about: [], chapters: [1, 2, 3].map(() => ({ title: '', intro: '', blocks: [p(text)] })) });
const seen = () => (flush(), [state.bodyState(), state.guide()?.chapters[state.chapter()]?.blocks[0]?.text]);
state.open(state.all()[0]);
state.go(2);
assert.deepEqual(seen(), ['', 'de dentro']);
feed.guides.set([sent('h1')]);
assert.deepEqual(seen(), ['', 'de dentro'], 'o guia aberto voltou para "Carregando…"');
assert.deepEqual(feed.asked, ['h1'], 'o texto novo é pedido');
feed.bodies.set({ h1: body('novo') });
assert.deepEqual([...seen(), state.chapter()], ['', 'novo', 2]);
feed.guides.set([sent('h2')]);
assert.deepEqual(seen(), ['', 'novo'], 'versão mais nova de um guia já publicado');
feed.bodies.update((b) => ({ ...b, h2: body('mais novo') }));
assert.deepEqual(seen(), ['', 'mais novo']);
// Opened before its text is here: nothing to keep.
feed.guides.set([sent('h3')]);
state.openId.set(null);
flush();
state.open(state.all()[0]);
assert.equal(seen()[0], 'loading');
feed.bodyErrors.set({ h3: 'sem internet' });
seen();
assert.equal(state.guide().chapters[0].blocks[0].text, 'de dentro', 'sem internet vale o guia de dentro do app');

// A word in bold that is also the name of something every object has.
globalThis.fetch = async () => ({ ok: true, json: async () => ({ names: { headhunter: 'hh.png' } }) });
const ICONS = { 'orb of chance': 'chance.png', 'omen of light': 'light.png' };
provide(IconsService, { get: (n) => ICONS[n.toLowerCase()] ?? '', load: async () => undefined });
const { GuideIconsService } = await import('../renderer/src/web/guides/guide-icons.service.ts');
const icons = new GuideIconsService();
icons.load();
await new Promise((r) => setTimeout(r, 20));
assert.deepEqual(['Orb of Chance', 'Light', 'Headhunter', 'nada', 'constructor', '__proto__', 'toString', 'valueOf'].map((n) => icons.item(n)), ['chance.png', 'light.png', 'hh.png', '', '', '', '', '']);
assert.equal(icons.icon('constructor'), '');

// The prices did not come: the next visit asks again, and what was found stays.
const orb = { ok: true, data: { lines: { a: { name: 'Mirror of Kalandra', value: 1, image: 'https://web.poecdn.com/m.png' } } } };
const visit = async (leagues, ninja) => {
  let asked = 0;
  bridge.price = { leagues: async () => (asked++, leagues), ninja };
  icons.load();
  await new Promise((r) => setTimeout(r, 20));
  return [asked, icons.icon('Mirror of Kalandra') !== ''];
};
const LEAGUE = { ok: true, data: { suggested: 'x' } };
assert.deepEqual(await visit(LEAGUE, async (_l, kind) => (kind === 'Currency' ? orb : { ok: false })), [1, true], 'imagens dos preços: falhou antes, tenta de novo');
assert.deepEqual(await visit(LEAGUE, async (_l, kind) => (kind === 'Currency' ? { ok: false } : { ok: true, data: { lines: {} } })), [1, true], 'imagens dos preços: faltou uma parte, tenta de novo sem perder o que tinha');
assert.deepEqual(await visit(LEAGUE, async () => orb), [1, true]);
assert.deepEqual(await visit(LEAGUE, async () => orb), [0, true], 'imagens dos preços: carregou, não pergunta mais');

// Two clicks on "Send": one send.
provide(ContentFeedService, { ...feed, newest: () => 0, load: async () => true });
const answers = [];
bridge.content = { home: async () => ({ ok: true, data: { role: 'partner', items: [] } }), send: () => new Promise((r) => answers.push(r)) };
const { SubmissionsStore } = await import('../renderer/src/web/submissions/submissions.store.ts');
const store = new SubmissionsStore();
const draft = { key: 'guide', id: null, body: { kind: 'guide', lang: 'pt-BR', ...body('x'), cover: '' }, images: {}, message: '', savedAt: 1 };
store.draft.set(draft);
const first = store.send();
// Another action in the middle takes the place of the one running.
void store.act('open:1', Promise.resolve({ ok: true, data: 1 }));
await new Promise((r) => setTimeout(r, 5));
const second = store.send();
assert.equal(answers.length, 1, 'enviou duas vezes');
answers[0]({ ok: true, data: { id: 7 } });
await Promise.all([first, second]);
store.draft.set({ ...draft, key: 'guide:7', id: 7 });
const third = store.send();
assert.equal(answers.length, 2, 'depois de terminar dá para enviar de novo');
answers[1]({ ok: false, code: 'offline', error: 'x' });
await third;
void store.send();
assert.equal(answers.length, 3, 'depois de uma falha também');

// Sending with a part left empty: the send box holds it, "Show" goes to that part, and refreshing takes an old warning off.
const { SendBoxComponent } = await import('../renderer/src/web/submissions/send-box.component.ts');
const { GuideEditorComponent } = await import('../renderer/src/web/submissions/guide-editor.component.ts');
const { ContentShellComponent } = await import('../renderer/src/web/submissions/content-shell.component.ts');
provide(SubmissionsStore, store);
provide(I18n, { t: (k, v) => [k, ...Object.values(v ?? {})].join(' '), lang: () => 'pt-BR' });
bridge.content.check = async () => '';
const box = new SendBoxComponent();
const checkOf = async (blocks) => {
  store.draft.set({ ...draft, body: { ...draft.body, chapters: [{ title: 'x', intro: '', blocks }] } });
  flush();
  const waiting = box.checked();
  await new Promise((r) => setTimeout(r, 350));
  return [waiting, box.checked(), box.where(), box.problem()];
};
const table = (cell) => ({ t: 'table', head: [cell], rows: [[cell]] });
assert.deepEqual(await checkOf([p('texto'), table('')]), [false, true, 'block:1:2', 'content.fix.block 1 2'], 'tabela vazia: o envio fica preso e diz qual parte é');
assert.deepEqual(await checkOf([p('1. ')]), [false, true, 'block:1:1', 'content.fix.block 1 1'], 'passo vazio: o envio fica preso');
assert.deepEqual(await checkOf([p('texto'), table('b')]), [false, true, '', ''], 'tudo preenchido: pode enviar');
assert.match(fs.readFileSync(path.join(ROOT, 'renderer/src/web/submissions/send-box.component.ts'), 'utf8'), /\[disabled\]="!checked\(\) \|\| !!where\(\)/);

const page = [['chip', 'bad'], ['blk'], ['blk', 'bad']].map((names) => ({ names, scrollIntoView: () => went.push(names.join(' ')) }));
const went = [];
globalThis.document = { querySelector: (sel) => page.find((el) => sel.split(' ').at(-1).split('.').filter(Boolean).every((n) => el.names.includes(n))) ?? null };
GuideEditorComponent.prototype.goFix.call({ whole: () => ({ lang: 'pt-BR' }), writing: signal(''), badBlock: signal(''), store }, 'block:1:3');
await new Promise((r) => setTimeout(r, 5));
assert.deepEqual(went, ['blk bad'], 'Mostrar vai até a parte com problema, e não até o botão Evite de um Aviso');

for (const [view, load] of [['queue', 'loadQueue'], ['mine', 'load']]) {
  const note = signal({ text: 'o envio mudou', bad: true });
  const shell = { view: () => view, store: { note, [load]: async () => undefined }, now: signal(0), resting: signal(false) };
  await ContentShellComponent.prototype.refresh.call(shell);
  clearTimeout(shell.rest);
  assert.equal(note(), null, `atualizar (${view}): o aviso antigo sai`);
}

// A word longer than the preview goes to the next line, as in the guide itself.
for (const f of ['guides/guide-chapter.component.scss', 'submissions/guide-view.component.ts']) assert.match(fs.readFileSync(path.join(ROOT, 'renderer/src/web', f), 'utf8'), /:host \{[^}]*overflow-wrap: anywhere;/, f);
console.log('guide-layout: OK');
process.exit(0);
