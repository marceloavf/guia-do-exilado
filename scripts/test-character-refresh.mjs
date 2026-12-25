// Usage: npm run test:character-refresh
// The Update button of My character: which file is read again, when it refuses, what changed, and what the page is told.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, collector, installTsHarness, provide, requireMain } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('atualizar personagem');
const require = createRequire(import.meta.url);
const fixtures = path.join(ROOT, 'scripts', 'fixtures', 'follow');
const code = fs.readFileSync(path.join(fixtures, 'pob-zahduk.txt'), 'utf8').trim();
const xml = fs.readFileSync(path.join(fixtures, 'pob-zahduk.xml'), 'utf8');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'exilado-refresh-'));
const dir = path.join(root, 'pob-builds');
const handlers = {};
let picked = { canceled: true, filePaths: [] };
const asked = [];
const page = { isDestroyed: () => false, webContents: { mainFrame: {} } };
const electron = {
  app: { getPath: () => root },
  ipcMain: { handle: (name, fn) => (handlers[name] = fn) },
  dialog: { showOpenDialog: async (_win, opts) => (asked.push(opts), picked) },
};
// The harness copies the stub, so this one object is changed in place.
const config = {};
const logged = [];
const ipc = requireMain('character/character-ipc.cjs', {
  electron,
  real: [
    'character/character-profile.cjs', 'character/character-source.cjs', 'character/character-changes.cjs', 'pob/pob-build-data.cjs', 'pob/roll-ranges.cjs', 'host-files/store.cjs',
    'follow/import-input.cjs', 'follow/import-paste.cjs', 'follow/follow-errors.cjs', 'follow/pob-follow.cjs', 'follow/follow-model.cjs', 'follow/follow-payloads.cjs',
  ],
  stubs: {
    'app/shared.cjs': { config, mainWin: page },
    'app/debug-log.cjs': { dlog: (...args) => logged.push(JSON.stringify(args)) },
    'app/lang.cjs': { tr: (pt) => pt },
    'app/security.cjs': { isNetworkPath: (p) => /^[\\/]{2}/.test(p) },
  },
});
const { JsonStore } = require('../main/src/host-files/store.cjs');
const { CharacterSource } = require('../main/src/character/character-source.cjs');
const { CHARACTER_FILE, CHARACTER_PROFILE_ID } = require('../main/src/character/character-profile.cjs');

ipc.registerCharacterIpc();
const event = { sender: page.webContents, senderFrame: page.webContents.mainFrame };
const call = (name, ...args) => handlers[name](event, ...args);
const memory = () => new JsonStore(root, 'character-source').read();
const restart = () => ipc.initCharacterSource(new JsonStore(root, 'character-source'), dir);
// What the page saves after an import.
const setCharacter = (over = {}) =>
  Object.assign(config, {
    pob: { profiles: [{ id: CHARACTER_PROFILE_ID, name: 'x', xmlPath: path.join(dir, CHARACTER_FILE) }] },
    character: { profileId: CHARACTER_PROFILE_ID, pastedAt: 1, level: 100, className: 'Sorceress', ascendancy: 'Stormweaver', sourceUrl: '', ...over },
  });

const none = { level: null, items: false, gems: false, tree: false };
const own = path.join(root, 'Minha Sorc.xml');
let clock = Date.parse('2026-12-20T12:00:00Z') / 1000;
// Every save gets its own time: two in the same millisecond would look like the same file.
const saveFile = (text) => {
  fs.writeFileSync(own, text);
  clock += 60;
  fs.utimesSync(own, clock, clock);
};
const copy = () => fs.readFileSync(path.join(dir, CHARACTER_FILE), 'utf8');

// --- nothing linked yet ---
same(await call('character:refresh'), { ok: false, code: 'unlinked' }, 'sem personagem');
setCharacter();
same(await call('character:refresh'), { ok: false, code: 'unlinked' }, 'personagem de versão antiga ou de código: abre o painel de colar');
same(await call('character:source'), null, 'sem arquivo, a página não mostra nada');

// --- opened once in the Windows dialog ---
saveFile(xml);
same(await call('character:open-file'), { ok: false, code: 'cancelled' }, 'janela do Windows fechada');
same(memory(), null, 'cancelar não guarda arquivo');
picked = { canceled: false, filePaths: [own] };
same((await call('character:open-file')).ok, true, 'arquivo aberto');
same(memory()?.path, own, 'o caminho fica num arquivo só do processo principal');
const view = await call('character:source');
same(view, { name: 'Minha Sorc.xml', savedAt: clock * 1000, newer: false }, 'a página recebe o nome e a data');
ok(!JSON.stringify(view).includes(root), 'a página nunca vê a pasta');
await call('character:open-file');
same(asked.at(-1).defaultPath, root, 'a janela abre na pasta do último arquivo');

// --- same file: nothing to read, and the player is told when it was saved ---
same(await call('character:refresh'), { ok: false, code: 'same', savedAt: clock * 1000 }, 'arquivo sem mudança');

// --- saved again in PoB2 ---
const leveled = (level, text = xml) => text.replace(/level="100"/, `level="${level}"`);
setCharacter({ level: 98 });
saveFile(xml.replace('nodes="1104,', 'nodes="'));
same((await call('character:source')).newer, true, 'o arquivo é mais novo que o personagem');
{
  const res = await call('character:refresh');
  same([res.ok, res.changed], [true, { level: [98, 100], items: false, gems: false, tree: true }], 'nível e árvore mudaram');
  ok(copy().includes('nodes="1433,'), 'a cópia do app é a nova');
  same((await call('character:source')).newer, false, 'depois de atualizar não há nada mais novo');
  setCharacter();
  restart();
  same((await call('character:refresh')).code, 'same', 'o app reaberto depois de atualizar ainda lembra o arquivo');
}
setCharacter();
saveFile(xml.replace('nodes="1104,', 'nodes="').replace(/<Slot itemId="10"([^>]*)name="Belt"\/>/, '<Slot itemId="0"$1name="Belt"/>'));
same((await call('character:refresh')).changed, { level: null, items: true, gems: false, tree: false }, 'só itens');
saveFile(fs.readFileSync(own, 'utf8').replace('level="20" nameSpec="Elemental Storm"', 'level="19" nameSpec="Elemental Storm"'));
same((await call('character:refresh')).changed, { level: null, items: false, gems: true, tree: false }, 'só gemas');
saveFile(fs.readFileSync(own, 'utf8').replace('viewMode="TREE"', 'viewMode="ITEMS"'));
same((await call('character:refresh')).changed, { level: null, items: false, gems: false, tree: false }, 'salvo de novo sem mudança no personagem');

{
  const saved = fs.readFileSync(own, 'utf8');
  const jewel = /(<Socket[^>]*?itemId=")([1-9]\d*)"/;
  ok(jewel.test(saved), 'a amostra tem joia na árvore');
  saveFile(saved.replace(jewel, '$10"'));
  same((await call('character:refresh')).changed, { ...none, items: true }, 'só uma joia da árvore');
  saveFile(fs.readFileSync(own, 'utf8').replace(/itemId="0"([^>]*name="Weapon 1 Swap")/, 'itemId="4"$1'));
  same((await call('character:refresh')).changed, { ...none, items: true }, 'só a arma do outro conjunto');
}

// --- files that must not replace the character ---
const good = copy();
const refused = async (text, answer, msg) => {
  saveFile(text);
  same(await call('character:refresh'), { ok: false, code: answer }, msg);
  ok(copy() === good, `${msg}: o personagem continua como estava`);
  // Not marked as read: once PoB2 finishes, the same click works.
  same((await call('character:source')).newer, true, `${msg}: continua mais novo`);
};
await refused(xml.slice(0, -30), 'invalid', 'arquivo cortado que nunca termina');
await refused('', 'invalid', 'arquivo vazio');
await refused('<html></html>', 'invalid', 'arquivo que não é do PoB2');
await refused(xml.replace('className="Sorceress"', 'className="Monk"'), 'other', 'outra classe salva por cima');
await refused(leveled(12), 'other', 'outro personagem da mesma classe: nível não volta para trás');
saveFile(xml);
same((await call('character:refresh')).ok, true, 'depois de um arquivo ruim, o bom entra');

// PoB2 still writing: the click waits for the rest of the file, or says to try again while it grows.
saveFile(xml.slice(0, 5000));
{
  const click = call('character:refresh');
  setTimeout(() => saveFile(xml), 100);
  same((await click).ok, true, 'o PoB2 terminou de gravar durante o clique');
  saveFile(xml.slice(0, 5000));
  const early = call('character:refresh');
  setTimeout(() => saveFile(xml.slice(0, 9000)), 100);
  same((await early).code, 'file', 'o PoB2 ainda está gravando');
  saveFile(xml);
  const [first, second] = await Promise.all([call('character:refresh'), call('character:refresh')]);
  same([first.ok, second], [true, { ok: false, code: 'busy' }], 'dois cliques: só um lê');
}

// --- the app's copy is damaged, gone, or not the one on the screen: Update makes it again ---
for (const [what, spoil] of [['estragada', () => fs.writeFileSync(path.join(dir, CHARACTER_FILE), 'x')], ['apagada', () => fs.rmSync(path.join(dir, CHARACTER_FILE))]]) {
  spoil();
  same((await call('character:refresh')).ok, true, `cópia ${what}: o mesmo arquivo é lido de novo`);
  ok(copy() === xml, `cópia ${what}: refeita`);
  same((await call('character:refresh')).code, 'same', `cópia ${what}: depois disso, nada novo`);
  spoil();
  restart();
  same((await call('character:refresh')).ok, true, `cópia ${what} e app reaberto`);
}
setCharacter({ level: 98 });
same((await call('character:refresh')).changed?.level, [98, 100], 'a tela ficou com o nível antigo: lê de novo');
setCharacter();
{
  const { writeFileSync } = fs;
  saveFile(xml.replace('viewMode="TREE"', 'viewMode="CALCS"'));
  fs.writeFileSync = () => {
    throw Object.assign(new Error('full'), { code: 'ENOSPC' });
  };
  const res = await call('character:refresh');
  fs.writeFileSync = writeFileSync;
  same([res, copy() === xml], [{ ok: false, code: 'disk' }, true], 'disco cheio: diz isso e guarda o personagem');
  same((await call('character:refresh')).ok, true, 'com espaço, o mesmo clique funciona');
}

// An antivirus or PoB2 holding the file: it is not gone, and the same click works a moment later.
{
  saveFile(xml.replace('viewMode="TREE"', 'viewMode="NOTES"'));
  const { readFile } = fs.promises;
  fs.promises.readFile = (file, ...rest) => (file === own ? Promise.reject(Object.assign(new Error('held'), { code: 'EBUSY' })) : readFile(file, ...rest));
  const res = await call('character:refresh');
  fs.promises.readFile = readFile;
  same([res, (await call('character:refresh')).ok], [{ ok: false, code: 'file' }, true], 'arquivo preso por outro programa');
}
// Removed while a slow drive is being read: neither the character nor its file comes back.
{
  saveFile(xml);
  const { stat } = fs.promises;
  let answer;
  fs.promises.stat = (file, ...rest) => (file === own ? new Promise((done) => (answer = done)).then(() => stat(file, ...rest)) : stat(file, ...rest));
  const slow = call('character:refresh');
  while (!answer) await new Promise((r) => setTimeout(r, 5));
  fs.promises.stat = stat;
  await call('character:forget');
  fs.rmSync(path.join(dir, CHARACTER_FILE), { force: true });
  answer();
  same([(await slow).code, memory(), fs.existsSync(path.join(dir, CHARACTER_FILE))], ['unlinked', {}, false], 'personagem removido durante a leitura');
  picked = { canceled: false, filePaths: [own] };
  same((await call('character:open-file')).ok, true, 'e pode ser aberto de novo');
}

fs.rmSync(own);
same(await call('character:refresh'), { ok: false, code: 'gone' }, 'arquivo apagado ou renomeado');
same(await call('character:source'), { name: 'Minha Sorc.xml', savedAt: 0, newer: false }, 'o arquivo sumiu, mas a mensagem ainda sabe o nome dele');
ok(fs.existsSync(path.join(dir, CHARACTER_FILE)), 'arquivo sumiu: o personagem fica');
fs.mkdirSync(own);
same((await call('character:refresh')).code, 'invalid', 'pasta com o nome do arquivo');
fs.rmdirSync(own);

// --- the link survives a restart, and a code or "remove" ends it ---
saveFile(xml);
await call('character:open-file');
restart();
same((await call('character:refresh')).code, 'same', 'o app reaberto lembra o arquivo');
const pasted = await call('character:import', code);
same([pasted.ok, memory(), await call('character:source')], [true, {}, null], 'código colado: o botão não volta para o arquivo antigo');
await new Promise((r) => setTimeout(r, 20));
ok(!fs.readdirSync(root).some((f) => /^character-source/.test(f) && fs.readFileSync(path.join(root, f), 'utf8').includes('Sorc')), 'a pasta do jogador não fica em nenhuma cópia');
same(await call('character:refresh'), { ok: false, code: 'unlinked' }, 'código não tem o que ler de novo');
await call('character:open-file');
same((await call('character:import', 'olá mundo')).ok, false, 'código recusado');
same(memory()?.path, own, 'um código recusado não desliga o arquivo');
await call('character:forget');
same(memory(), {}, 'remover o personagem esquece o arquivo');

// --- the note about the file could not be written, or an old one came back: another character's file is never used ---
{
  saveFile(xml);
  await call('character:open-file');
  const old = memory();
  await call('character:import', code);
  new JsonStore(root, 'character-source').write(old);
  fs.writeFileSync(path.join(dir, CHARACTER_FILE), xml.replace('level="100"', 'level="101"'));
  restart();
  same([await call('character:source'), (await call('character:refresh')).code, memory()], [null, 'unlinked', {}], 'arquivo de um personagem anterior');
}

// --- where the Windows dialog opens ---
{
  const builds = path.join(root, 'Path of Building (PoE2)', 'Builds');
  fs.mkdirSync(builds, { recursive: true });
  await call('character:open-file');
  same(asked.at(-1).defaultPath, builds, 'sem arquivo antes: a pasta do PoB2');
  const away = path.join(root, 'sumiu');
  fs.mkdirSync(away);
  fs.copyFileSync(own, path.join(away, 'x.xml'));
  picked = { canceled: false, filePaths: [path.join(away, 'x.xml')] };
  await call('character:open-file');
  fs.rmSync(away, { recursive: true });
  picked = { canceled: true, filePaths: [] };
  await call('character:open-file');
  same(asked.at(-1).defaultPath, builds, 'a pasta do arquivo sumiu: volta para a do PoB2');
  const { getPath } = electron.app;
  electron.app.getPath = (name) => {
    if (name === 'documents') throw new Error('Failed to get path');
    return getPath(name);
  };
  const opened = asked.length;
  same([await call('character:open-file'), asked.length, 'defaultPath' in asked.at(-1)], [{ ok: false, code: 'cancelled' }, opened + 1, false], 'sem pasta Documentos no Windows, a janela abre mesmo assim');
  electron.app.getPath = getPath;
}

// --- a character kept in a set that is not the active one of the file ---
{
  // Set 2 is a copy of set 1 and set 1 loses its belt: the player wears set 2.
  const setOne = /<ItemSet id="1"[\s\S]*?<\/ItemSet>/.exec(xml)[0];
  const twoSets = xml.replace(setOne, () => setOne.replace(/itemId="10"/, 'itemId="0"') + setOne.replace('id="1"', 'id="2"'));
  saveFile(twoSets);
  picked = { canceled: false, filePaths: [own] };
  await call('character:open-file');
  setCharacter();
  Object.assign(config.pob.profiles[0], { itemSetId: '2', treeSetId: '7', loadoutId: 'Mapa' });
  saveFile(twoSets.replace(/(<ItemSet id="2"[\s\S]*?)itemId="8"/, '$1itemId="0"'));
  const res = await call('character:refresh');
  same([res.changed.items, res.sets], [true, { itemSetId: '2', treeSetId: '' }], 'anel tirado no conjunto 2; a árvore 7 não existe no arquivo');
  Object.assign(config.pob.profiles[0], { itemSetId: '9', treeSetId: '1' });
  saveFile(twoSets);
  same((await call('character:refresh')).sets, { itemSetId: '', treeSetId: '1' }, 'conjunto que saiu do arquivo; a árvore 1 continua');
}
// PoB2 numbers imported items again and writes the slots in any order.
{
  saveFile(xml);
  await call('character:open-file');
  setCharacter();
  const slots = /(<ItemSet id="1"[^>]*>)([\s\S]*?)(<\/ItemSet>)/;
  const shuffled = xml.replace(slots, (_all, open, body, close) => open + body.trim().split(/\n\s*/).reverse().join('\n') + close);
  const renumbered = shuffled.replace(/itemId="(\d+)"/g, (all, id) => (id === '0' ? all : `itemId="${Number(id) + 50}"`)).replace(/(<Item [^>]*?\bid=")(\d+)"/g, (_all, head, id) => `${head}${Number(id) + 50}"`);
  ok(renumbered !== xml, 'a amostra mudou de verdade');
  saveFile(renumbered);
  same((await call('character:refresh')).changed, none, 'mesmas peças com outros números');
}

// --- network addresses are never read by themselves ---
for (const net of ['\\\\servidor\\pasta\\eu.xml', '//servidor/pasta/eu.xml', '\\\\?\\UNC\\servidor\\eu.xml']) {
  const store = new JsonStore(root, 'rede');
  store.write({ path: net, seen: '' });
  const source = new CharacterSource(store, async () => '');
  same([source.link, await source.view()], [null, null], `endereço de rede guardado é ignorado: ${net}`);
  source.set(net, { mtimeMs: 1, size: 1 }, xml);
  same([source.link, store.read()], [null, { network: true }], `endereço de rede não é guardado: ${net}`);
  ok(new CharacterSource(store, async () => '').network, 'mas o app lembra por que não atualiza sozinho');
}
new JsonStore(root, 'character-source').write({ network: true });
restart();
same([await call('character:refresh'), await call('character:source')], [{ ok: false, code: 'network' }, null], 'pasta de rede: explica em vez de só abrir o painel');
saveFile(xml);
await call('character:import', code);
same([(await call('character:refresh')).code, memory()], ['unlinked', {}], 'código colado depois: a pasta de rede não é mais o motivo');
{
  // Each time the window gets the focus the page asks again: a drive that does not answer holds one read, not four.
  let reads = 0;
  const { stat } = fs.promises;
  const source = new CharacterSource({ read: () => ({ path: own, seen: '', copy: '' }), write: () => true }, async () => '');
  fs.promises.stat = (...args) => (reads++, stat(...args));
  await Promise.all([source.view(), source.view(), source.view()]);
  await source.view();
  fs.promises.stat = stat;
  same(reads, 2, 'pedidos ao mesmo tempo esperam a mesma leitura');
}
for (const bad of [null, [], { path: 5 }, { path: '' }, { path: null, seen: 1 }]) same(new CharacterSource({ read: () => bad, write: () => true }, async () => '').link, null, `memória estranha: ${JSON.stringify(bad)}`);

// --- only the main window may ask ---
const stranger = { sender: {}, senderFrame: {} };
same(await handlers['character:refresh'](stranger), { ok: false, code: 'invalid' }, 'outra janela não atualiza');
same(await handlers['character:source'](stranger), null, 'outra janela não vê o arquivo');
ok(logged.length > 5 && !logged.some((l) => l.includes('Sorc') || l.includes(root)), 'o registro não guarda nome nem pasta do arquivo');
same(fs.readdirSync(dir), [CHARACTER_FILE], 'nenhum arquivo temporário sobra');

// ---------- what the page says ----------
let reply;
let onDisk = { name: 'eu.xml', savedAt: 5, newer: false };
const bridge = { character: { source: async () => onDisk } };
class PobService {}
class CharacterService {}
class I18n {}
installTsHarness({
  virtual: { '../background/bridge': { bridge }, '../background/pob.service': { PobService }, '../i18n/i18n': { I18n }, './character.service': { CharacterService } },
  only: Object.fromEntries(['../background/bridge', '../background/pob.service', '../i18n/i18n', './character.service'].map((s) => [s, ['my-character/character-update.service.ts']])),
});
const { PT_BR } = await import('../renderer/src/web/i18n/pt-BR.ts');
const { EN } = await import('../renderer/src/web/i18n/en.ts');
let opened;
let stale = null;
provide(PobService, { refreshCharacter: async () => (typeof reply === 'function' ? reply() : reply), openCharacterFile: async () => (typeof opened === 'function' ? opened() : opened) });
provide(CharacterService, { formatDate: (n) => `data ${n}`, stale: () => stale });
provide(I18n, {
  t: (key, params) => {
    for (const dict of [PT_BR, EN]) ok(key in dict, `texto que falta: ${key}`);
    return Object.entries(params ?? {}).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, String(v)), PT_BR[key] ?? key);
  },
});
const { CharacterUpdateService } = await import('../renderer/src/web/my-character/character-update.service.ts');
const service = new CharacterUpdateService();
same([service.source(), service.old()], [undefined, false], 'antes de olhar o arquivo, a página não afirma nada sobre ele');
const press = async (answer) => {
  reply = answer;
  const handled = await service.update();
  return { handled, note: service.note() };
};
const updated = (changed) => press({ ok: true, changed: { ...none, ...changed } });

{
  const { handled, note } = await press({ ok: false, code: 'unlinked' });
  same([handled, note.good, note.text], [false, false, PT_BR['character.update.unlinked']], 'sem arquivo: a página diz o que fazer');
}
same((await updated({ level: [90, 92], items: true, tree: true })).note, { good: true, text: 'Atualizado: nível 90 para 92, itens, árvore.' }, 'o que mudou');
{
  const { note } = await updated({ level: [90, 93], items: true });
  same([note.good, note.text.includes('Passive Tree and Jewels')], [false, true], 'subiu de nível com a mesma árvore: faltou importar a árvore');
}
same((await updated({ level: [90, 92], items: true })).note.good, true, 'um ou dois pontos podem estar por gastar');
same((await updated({})).note.good, true, 'nada mudou no personagem');
for (const [failure, handled] of [['same', true], ['file', true], ['disk', true], ['busy', true], ['gone', false], ['other', false], ['invalid', false], ['network', false]]) {
  const res = await press({ ok: false, code: failure, savedAt: 7 });
  same([res.handled, res.note.good, res.note.reopen, /[{}]/.test(res.note.text)], [handled, false, !handled, false], `resposta ${failure}`);
}
same((await press({ ok: false, code: 'same', savedAt: 7 })).note.text.includes('data 7'), true, 'nada novo: diz quando o arquivo foi salvo');
same((await press(() => Promise.reject(new Error('x')))).note?.good, false, 'falha inesperada vira mensagem');
same(service.busy(), false, 'o botão volta depois de uma falha');
same((await updated({ gems: true })).note.text, 'Atualizado: gemas.', 'só as gemas mudaram');
await service.look();
ok((await press({ ok: false, code: 'gone' })).note.text.includes('eu.xml'), 'a mensagem diz qual arquivo sumiu');

// "Nothing new", and the player goes and saves it in PoB2: back in the app, the message gives way to the new file.
await press({ ok: false, code: 'same', savedAt: 5 });
await service.look();
ok(service.note(), 'o mesmo arquivo não apaga a mensagem');
onDisk = { name: 'eu.xml', savedAt: 9, newer: true };
await service.look();
same([service.note(), service.source().newer], [null, true], 'salvo de novo no PoB2: a mensagem antiga sai');
await press({ ok: false, code: 'other' });
await service.look();
ok(service.note()?.text.includes('outro personagem'), 'um arquivo recusado continua explicado, mesmo mais novo');
onDisk = { name: 'eu.xml', savedAt: 9, newer: false };
await updated({ items: true });
same(service.source().newer, false, 'depois de atualizar, a página sabe que não há nada mais novo');
// Orange button: a newer file, or the game says that the character is ahead of it.
onDisk = { name: 'eu.xml', savedAt: 9, newer: true };
await service.look();
const newer = service.old();
onDisk = null;
await service.changed();
stale = { level: 94 };
const ahead = service.old();
stale = null;
same([newer, ahead, service.old()], [true, true, false], 'personagem desatualizado');

// "Open the file" for a character that came from a code.
{
  opened = { ok: false, code: 'cancelled' };
  same([await service.open(), service.note(), service.busy()], ['', null, false], 'janela do Windows fechada sem escolher: nada a dizer');
  opened = { ok: false, code: 'not-pob' };
  same(await service.open(), 'not-pob', 'arquivo recusado: a página sabe por quê');
  opened = () => Promise.reject(new Error('x'));
  same([await service.open(), service.busy()], ['file', false], 'falha inesperada ao abrir');
  onDisk = { name: 'novo.xml', savedAt: 3, newer: false };
  opened = { ok: true };
  same([await service.open(), service.note(), service.source().name], ['', null, 'novo.xml'], 'arquivo aberto: o botão Atualizar já é o dele');
}
onDisk = null;
await service.changed();
same([service.note(), service.source()], [null, null], 'personagem novo apaga a mensagem e o arquivo antigos');
{
  const listeners = [];
  globalThis.window = { addEventListener: (_name, fn) => listeners.push(fn), removeEventListener: (_name, fn) => listeners.splice(listeners.indexOf(fn), 1) };
  let close;
  service.watch({ onDestroy: (fn) => (close = fn) });
  onDisk = { name: 'eu.xml', savedAt: 12, newer: true };
  listeners[0]();
  await new Promise((r) => setTimeout(r, 5));
  same(service.source()?.savedAt, 12, 'de volta do PoB2, a página olha o arquivo');
  close();
  same(listeners.length, 0, 'página fechada não olha mais');
}

fs.rmSync(root, { recursive: true, force: true });
done();
