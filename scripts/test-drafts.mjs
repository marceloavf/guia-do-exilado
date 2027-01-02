// Usage: npm run test:drafts
// The draft of a guide or build a partner writes in the app: nothing typed is lost when it is saved late, the disk refuses
// it, another one is opened or it is sent, and a late answer of the server does not bring back what is gone.
import { mock } from 'node:test';
import { collector, installTsHarness, provide } from './fixtures/test-harness.mjs';

const { same, done } = collector('rascunhos');
class I18n {}
class ContentFeedService {}
const bridge = { content: {}, services: {} };
installTsHarness({ virtual: { '../background/bridge': { bridge }, '../i18n/i18n': { I18n }, './content-feed.service': { ContentFeedService } } });
const memory = new Map();
globalThis.localStorage = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => void memory.set(k, v), removeItem: (k) => void memory.delete(k) };
mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.UTC(2026, 0, 1) });
const wait = async (ms) => {
  mock.timers.tick(ms);
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
};

// ---------- A disk that answers in order, as the real one, and may refuse ----------
const { drafts } = await import('../renderer/src/web/submissions/draft-storage.ts');
const disk = { rows: new Map(), full: false, slow: null, saves: 0 };
let line = Promise.resolve();
const inLine = (work) => {
  const mine = line.then(() => disk.slow).then(work);
  line = mine.catch(() => undefined);
  return mine;
};
drafts.all = () => inLine(() => [...disk.rows.values()]);
drafts.save = (d) =>
  inLine(() => {
    disk.saves++;
    if (disk.full) throw new Error('QuotaExceededError');
    disk.rows.set(d.key, structuredClone(d));
  });
drafts.remove = (key) => inLine(() => void disk.rows.delete(key));

const feed = { newest: () => 0, load: async () => true };
provide(I18n, { t: (k) => k, lang: () => 'pt-BR' });
provide(ContentFeedService, feed);
const { SubmissionsStore } = await import('../renderer/src/web/submissions/submissions.store.ts');

const good = (data) => ({ ok: true, data });
const bad = (code = 'offline') => ({ ok: false, code, error: `erro ${code}` });
const server = { home: { role: 'partner', items: [], waiting: 0 }, open: null, sent: [] };
bridge.content = {
  home: async () => good(server.home),
  open: async () => server.open ?? bad(),
  withdraw: async () => good(true),
  send: async (x) => (server.sent.push(x), good({ id: 7 })),
  queue: async () => good({ items: [], live: [] }),
};
// The app closed and open again: only the disk stays.
async function openApp() {
  const store = new SubmissionsStore();
  await store.load();
  await wait(0);
  return store;
}
function clean() {
  disk.rows.clear();
  Object.assign(disk, { full: false, slow: null, saves: 0 });
  Object.assign(server, { home: { role: 'partner', items: [], waiting: 0 }, open: null, sent: [] });
}
const guideText = (title, src) => ({ title, chapters: [{ title: '', intro: '', blocks: src ? [{ t: 'image', src }] : [{ t: 'p', text: title }] }] });
const item = { id: 12, kind: 'guide', state: 'clear', live: true, title: 'Meu guia' };
const titles = (store) => store.drafts().map((d) => d.body.title ?? d.body.name);

// ---------- Typing, closing the app and going on ----------
{
  clean();
  const store = await openApp();
  await store.startNew('guide');
  for (const title of ['F', 'Fa', 'Far', 'Farm']) {
    store.patch(guideText(title));
    await wait(100);
  }
  same([store.draftSaved(), disk.saves], ['saving', 0], 'digitando: ainda não gravou');
  await wait(600);
  same([store.draftSaved(), disk.saves, disk.rows.get('guide')?.body.title], ['saved', 1, 'Farm'], 'parou de digitar: grava uma vez, com o texto todo');

  const again = await openApp();
  same(titles(again), ['Farm'], 'fechou e abriu o app: o rascunho está na lista');
  await again.startNew('guide');
  same([again.draft().body.title, again.views().guide], ['Farm', 'edit'], 'criar um novo continua o rascunho que já existia');
  await again.startNew('build');
  same([again.draft().body.kind, again.views().build, disk.rows.get('guide').body.title], ['build', 'edit', 'Farm'], 'abrir uma build não mexe no rascunho do guia');
}

// ---------- Opening another draft before the save ----------
{
  clean();
  const store = await openApp();
  await store.startNew('guide');
  store.patch(guideText('recém digitado'));
  await store.startNew('build');
  await wait(0);
  same(disk.rows.get('guide')?.body.title, 'recém digitado', 'abriu outro antes de gravar: o texto do primeiro é gravado');
  same([store.draftSaved(), store.draft().body.kind], ['saved', 'build'], 'e o segundo não aparece como "gravando"');
  store.resume(store.drafts().find((d) => d.key === 'guide'));
  same(store.draft().body.title, 'recém digitado', 'voltar ao primeiro mostra o texto dele');
}

// ---------- The disk refuses ----------
{
  clean();
  const store = await openApp();
  await store.startNew('guide');
  store.patch(guideText('gravado'));
  await wait(700);
  disk.full = true;
  store.patch(guideText('sem espaço'));
  await wait(700);
  same([store.draftSaved(), titles(store)], ['failed', ['sem espaço']], 'disco cheio: avisa e o texto continua no app');
  await store.startNew('build');
  await store.load();
  await wait(0);
  await store.startNew('guide');
  same(store.draft().body.title, 'sem espaço', 'disco cheio: sair, atualizar a lista e voltar não traz a versão antiga do disco');
  disk.full = false;
  store.patch(guideText('com espaço'));
  await wait(700);
  same([store.draftSaved(), disk.rows.get('guide').body.title], ['saved', 'com espaço'], 'liberou espaço: volta a gravar');

  // Typing while the save before is still on its way to the disk.
  let goOn;
  disk.slow = new Promise((r) => (goOn = r));
  store.patch(guideText('uma'));
  await wait(700);
  store.patch(guideText('outra'));
  goOn();
  disk.slow = null;
  await wait(0);
  same(store.draftSaved(), 'saving', 'terminou de gravar a versão anterior: ainda não diz "salvo"');
  await wait(700);
  same([store.draftSaved(), disk.rows.get('guide').body.title], ['saved', 'outra'], 'e só diz quando a última está no disco');

  // Slow and refused, while the typing goes on.
  let release;
  disk.slow = new Promise((r) => (release = r));
  disk.full = true;
  store.patch(guideText('primeira'));
  await wait(700);
  store.patch(guideText('segunda'));
  await wait(700);
  release();
  disk.slow = null;
  await wait(0);
  same([titles(store), store.draft().body.title], [['segunda'], 'segunda'], 'gravação lenta que falha: fica a última versão, não a anterior');
  await store.removeDraft('guide');
  await wait(0);
  same([titles(store), store.draft()], [[], null], 'apagar um rascunho que o disco recusou: some do app');
}

// ---------- Deleting ----------
{
  clean();
  const store = await openApp();
  await store.startNew('guide');
  store.patch(guideText('para apagar'));
  await store.removeDraft('guide');
  await wait(700);
  same([store.draft(), titles(store), disk.rows.size], [null, [], 0], 'apagou logo depois de digitar: a gravação atrasada não traz de volta');

  let release;
  await store.startNew('guide');
  disk.slow = new Promise((r) => (release = r));
  store.patch(guideText('gravando'));
  await wait(700);
  const removed = store.removeDraft('guide');
  release();
  disk.slow = null;
  await removed;
  await wait(0);
  same([store.draft(), titles(store), disk.rows.size], [null, [], 0], 'apagou no meio da gravação: não volta');
}

// ---------- Changing what is already published ----------
{
  clean();
  server.home.items = [item];
  server.open = good({ item, live: null, body: { kind: 'guide', lang: 'pt-BR', cover: '', about: [], ...guideText('do servidor', 'aa') }, images: [{ hash: 'aa', data: 'AAAA' }] });
  const store = await openApp();
  await store.edit(item);
  same([store.draft().key, store.draft().body.title, store.draft().images], ['guide:12', 'do servidor', { aa: 'AAAA' }], 'editar um publicado abre o texto e as imagens do servidor');
  same([titles(store), disk.rows.size], [[], 0], 'só abrir não cria rascunho');
  store.patch(guideText('mudei', 'bb'));
  store.addImage({ hash: 'bb', data: 'BBBB' });
  await wait(700);
  same(disk.rows.get('guide:12').images, { bb: 'BBBB' }, 'imagem tirada do texto não fica no disco');

  const again = await openApp();
  server.open = bad();
  await again.edit(item);
  same([again.draft()?.body.title, again.draft()?.images], ['mudei', { bb: 'BBBB' }], 'editar de novo, mesmo sem internet: abre a mudança que não foi enviada');
  await again.withdraw(item);
  same([titles(again), disk.rows.size, again.draft()], [[], 0, null], 'desistir da mudança apaga o rascunho dela');

  await again.edit(item);
  same([again.draft(), again.note()?.bad], [null, true], 'sem internet e sem rascunho: avisa e não abre o editor vazio');

  // The server answers after another text was opened.
  let late;
  const { open } = bridge.content;
  bridge.content.open = () => new Promise((r) => (late = r));
  const asked = again.edit(item);
  await again.startNew('guide');
  again.patch(guideText('novo, já digitando'));
  late(good({ item, live: null, body: { kind: 'guide', lang: 'pt-BR', cover: '', about: [], ...guideText('do servidor') }, images: [] }));
  await asked;
  same([again.draft()?.key, again.draft()?.body.title], ['guide', 'novo, já digitando'], 'abriu um guia novo enquanto o publicado carregava: ele não toma o lugar do novo');
  await again.removeDraft('guide');
  const slow = again.edit(item);
  again.leave();
  late(good({ item, live: null, body: { kind: 'guide', lang: 'pt-BR', cover: '', about: [], ...guideText('do servidor') }, images: [] }));
  await slow;
  same(again.draft(), null, 'foi para outra aba enquanto o publicado carregava: o editor não abre sozinho');
  bridge.content.open = open;

  // Deleted from another computer.
  disk.rows.set('guide:12', { key: 'guide:12', id: 12, body: { kind: 'guide', lang: 'pt-BR', cover: '', about: [], ...guideText('órfão') }, images: {}, message: '', savedAt: 5 });
  server.home = { role: 'partner', items: [], waiting: 0 };
  const other = await openApp();
  other.resume(other.drafts()[0]);
  same([other.draft().id, other.draft().body.title], [null, 'órfão'], 'o publicado foi apagado em outro lugar: o rascunho vai como um novo');
  await other.send();
  same([server.sent.at(-1).id, disk.rows.size, titles(other)], [null, 0, []], 'e some da lista depois de enviado');
}

// ---------- Sending ----------
{
  clean();
  const store = await openApp();
  await store.startNew('guide');
  store.patch(guideText('com imagem', 'aa'));
  store.addImage({ hash: 'aa', data: 'AAAA' });
  store.addImage({ hash: 'velha', data: 'ZZZZ' });
  store.setMessage('oi');
  await store.send();
  await wait(0);
  same([server.sent[0].images, server.sent[0].message, server.sent[0].id], [[{ hash: 'aa', data: 'AAAA' }], 'oi', null], 'envia só as imagens que estão no texto');
  same([store.draft(), store.views().guide, titles(store), disk.rows.size], [null, 'mine', [], 0], 'enviado: o rascunho sai e a tela vai para os seus envios');

  bridge.content.send = async () => bad('limit');
  await store.startNew('guide');
  store.patch(guideText('recusado'));
  await store.send();
  await wait(700);
  same([store.draft()?.body.title, store.views().guide, store.note()?.text, disk.rows.get('guide')?.body.title], ['recusado', 'edit', 'erro limit', 'recusado'], 'o servidor recusou: o texto continua aberto e gravado, com o motivo');

  // Typing while it goes.
  let answer;
  bridge.content.send = () => new Promise((r) => (answer = r));
  const sending = store.send();
  await wait(0);
  store.patch(guideText('mudei durante o envio'));
  answer(good({ id: 7 }));
  await wait(0);
  await sending;
  await wait(700);
  same([store.draft()?.id, store.draft()?.body.title, [...disk.rows.keys()]], [7, 'mudei durante o envio', ['guide:7']], 'mudou o texto durante o envio: a mudança fica como rascunho do que foi enviado');
}

// ---------- The approval line ----------
{
  clean();
  const answers = [];
  bridge.content.queue = () => new Promise((r) => answers.push(r));
  bridge.content.giveBack = async () => good(true);
  bridge.content.open = async () => good({ item: { id: 1, hash: 'h1' }, body: {}, images: [], live: null });
  const store = await openApp();
  const row = (id) => ({ id, kind: 'guide', title: 'g' + id, hash: 'h' + id, by: { name: 'x' }, askedUntil: 0, live: false });
  const slow = store.loadQueue();
  await store.review(1);
  // Given back while the first list is still on the way.
  const back = store.giveBack('falta a capa');
  await wait(0);
  same(answers.length, 2, 'devolver pede a fila de novo');
  answers[1](good({ items: [row(2)], live: [] }));
  await wait(0);
  same([store.queue().map((q) => q.id), store.loadingQueue()], [[2], false], 'a fila nova aparece e o carregando sai');
  answers[0](good({ items: [row(1), row(2)], live: [] }));
  await Promise.all([slow, back]);
  same(store.queue().map((q) => q.id), [2], 'a resposta antiga que chega depois não traz de volta o que foi devolvido');

  // Approving sends what was on the screen, and the line says it was asked.
  const approved = [];
  bridge.content.approve = async (...a) => (approved.push(a), approved.length > 1 ? bad('changed') : good({ until: 99 }));
  await store.approve(row(2));
  same([approved[0], store.queue()[0].askedUntil, store.note()?.bad], [[2, 'h2'], 99, false], 'aprovar manda a versão que estava na tela, e a linha mostra que foi pedido');
  store.queue.set([row(2)]);
  await store.approve(row(2));
  same([store.queue()[0].askedUntil, store.note()], [0, { text: 'erro changed', bad: true }], 'o parceiro mudou o texto enquanto isso: não aprova e diz o motivo');

  const older = store.loadQueue();
  const newer = store.loadQueue();
  answers[2](bad());
  await wait(0);
  same([store.loadingQueue(), store.queueError()], [true, ''], 'a resposta antiga falhou: a tela continua esperando a nova, sem erro');
  answers[3](good({ items: [row(3)], live: [] }));
  await Promise.all([older, newer]);
  same([store.queue().map((q) => q.id), store.loadingQueue(), store.queueError()], [[3], false, ''], 'e mostra a nova');

  // Confirmed, but the public list takes a while, or fails, before it has the guide.
  store.queue.set([{ ...row(3), askedUntil: 99 }]);
  const said = [];
  for (const sync of ['busy', 'failed', 'done', 'done']) {
    const turn = store.loadQueue();
    answers.at(-1)(good({ items: [], live: [{ id: 3, liveAt: 50 }], sync }));
    await turn;
    said.push(store.note() && [store.note().text, store.note().bad]);
    store.note.set(null);
  }
  same(said, [['content.publishing', false], ['content.publish.failed', true], ['content.published', false], null], 'confirmado: diz que está publicando, que falhou ou que publicou, e só até chegar na lista');
}
done();
