'use strict';
// Meu personagem: a PoB2 code, PoB2 paste link or PoB2 file of the player's real character, saved as pob-builds/character.xml.
// main never writes config.character: the renderer keeps the profile and the config entry.
const fs = require('node:fs');
const path = require('node:path');
const { app, dialog, ipcMain } = require('electron');
const shared = require('../app/shared.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { tr } = require('../app/lang.cjs');
const { replaceOnDisk } = require('../host-files/store.cjs');
const { parseBuildMeta, isPobXml } = require('../pob/pob-build-data.cjs');
const { classifyInput } = require('../follow/import-input.cjs');
const { pobXmlFromText, xmlFromPaste } = require('../follow/import-paste.cjs');
const { FollowError } = require('../follow/follow-errors.cjs');
const { JsonStore } = require('../host-files/store.cjs');
const { CHARACTER_FILE, characterProfile } = require('./character-profile.cjs');
const { CharacterSource } = require('./character-source.cjs');
const { changedParts, pickedSets } = require('./character-changes.cjs');
const { activeStageFromPobXml } = require('../follow/pob-follow.cjs');

// Same cap as the follow PoB files, so the file is never refused when read back.
const MAX_POB_BYTES = 16 * 1024 * 1024;
const FETCH_CODES = new Set(['network', 'blocked', 'not-found']);
// PoB2 writes its file in one go: a cut one is whole again after this.
const SAVING_MS = 300;
// A folder on a drive that is gone can take long to answer.
const FOLDER_MS = 1000;

let importing = false;
let source = null;

const characterDir = () => path.join(app.getPath('userData'), 'pob-builds');

function defaultDeps() {
  const net = require('../follow/import-net.cjs');
  const page = require('../follow/page-window.cjs');
  return { fetchText: net.fetchText, pageFetch: page.pageFetch, dir: characterDir() };
}

function fromMain(e) {
  return Boolean(
    shared.mainWin &&
      !shared.mainWin.isDestroyed() &&
      e.sender === shared.mainWin.webContents &&
      e.senderFrame === shared.mainWin.webContents.mainFrame,
  );
}

const refuse = (code) => ({ ok: false, code });
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// Only a real character: PoB2 codes and paste links. Site planners and guides are someone else's build.
async function xmlFor(input, deps) {
  const target = classifyInput(input);
  if (target.error === 'empty') return refuse('empty');
  if (target.error === 'invalid') return refuse('invalid');
  if (target.error) return refuse('not-pob');
  if (target.kind === 'pob-code') {
    try {
      return { ok: true, xml: pobXmlFromText(target.code) };
    } catch {
      return refuse('invalid');
    }
  }
  if (target.kind !== 'paste') return refuse('not-pob');
  try {
    return { ok: true, xml: await xmlFromPaste(target, deps) };
  } catch (err) {
    const code = err instanceof FollowError ? err.code : '';
    return refuse(code && !FETCH_CODES.has(code) ? 'invalid' : 'fetch');
  }
}

// Written beside and renamed: a failed write never leaves half a file for the comparator.
function writeAtomic(dir, xml) {
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, CHARACTER_FILE);
  const tmp = `${target}.${process.pid}.tmp`;
  try {
    replaceOnDisk(target, tmp, xml);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
  return target;
}

async function importCharacter(input, deps = defaultDeps()) {
  const got = await xmlFor(String(input ?? ''), deps);
  if (!got.ok) return got;
  const res = saveCharacter(got.xml, deps.dir);
  // A code has nothing to read again: Update must not bring back the file from before it.
  if (res.ok) source?.clear();
  return res;
}

// xml = '' when the file is not a PoB2 build, or not a whole one.
async function readPobFile(file) {
  const st = await fs.promises.stat(file);
  if (!st.isFile() || st.size > MAX_POB_BYTES) return { st, xml: '' };
  const xml = await fs.promises.readFile(file, 'utf8');
  return { st, xml: isPobXml(xml) ? xml : '' };
}

const readCopy = (dir) => readPobFile(path.join(dir, CHARACTER_FILE)).then((got) => got.xml, () => '');

// The file is copied: moving or deleting the player's own file later changes nothing here.
async function importCharacterFile(file, dir = characterDir()) {
  try {
    const got = await readPobFile(file);
    if (!got.xml) return refuse('file');
    const res = saveCharacter(got.xml, dir);
    if (res.ok) source?.set(file, got.st, got.xml);
    return res;
  } catch (err) {
    dlog('meu personagem: arquivo não lido', { code: err?.code || 'erro' });
    return refuse('file');
  }
}

// Where PoB2 saves the builds unless the player chose another folder in it.
function pobBuildsFolder() {
  try {
    return path.join(app.getPath('documents'), 'Path of Building (PoE2)', 'Builds');
  } catch {
    // Windows has no Documents folder (its drive is gone): the dialog opens where Windows wants.
    return '';
  }
}

async function firstFolder(folders) {
  for (const folder of folders) {
    const st = await Promise.race([fs.promises.stat(folder).catch(() => null), wait(FOLDER_MS)]);
    if (st?.isDirectory()) return folder;
  }
  return '';
}

async function pickCharacterFile() {
  const linked = await source?.current();
  const defaultPath = await firstFolder([...(linked ? [path.dirname(linked.path)] : []), pobBuildsFolder()]);
  const res = await dialog.showOpenDialog(shared.mainWin, {
    title: tr('Abra o arquivo do seu personagem', 'Open your character file'),
    filters: [{ name: 'Path of Building 2 (XML)', extensions: ['xml'] }],
    properties: ['openFile'],
    ...(defaultPath ? { defaultPath } : {}),
  });
  return res.canceled || !res.filePaths[0] ? refuse('cancelled') : importCharacterFile(res.filePaths[0]);
}

// Update button: the file the player picked, as PoB2 saved it last. The page sends nothing.
async function refreshCharacter(dir = characterDir(), config = shared.config) {
  const profile = characterProfile(config);
  const link = profile ? await source?.current() : null;
  const file = link?.path;
  if (!file) return refuse(profile && source?.network ? 'network' : 'unlinked');
  const { className, level } = config.character;
  const oldXml = await readCopy(dir);
  const old = parseBuildMeta(oldXml);
  let got;
  try {
    const st = await fs.promises.stat(file);
    // A copy that is gone, damaged or not the one on the screen is made again.
    const good = oldXml && old.className === className && old.level === (level ?? 0);
    if (good && source.isRead(st)) return { ...refuse('same'), savedAt: Math.trunc(st.mtimeMs) };
    got = await readPobFile(file);
    if (!got.xml) {
      const before = got.st;
      await wait(SAVING_MS);
      got = await readPobFile(file);
      if (!got.xml) return refuse(got.st.size === before.size && got.st.mtimeMs === before.mtimeMs ? 'invalid' : 'file');
    }
  } catch (err) {
    dlog('meu personagem: arquivo não lido de novo', { code: err?.code || 'erro' });
    return refuse(err?.code === 'ENOENT' ? 'gone' : 'file');
  }
  const now = parseBuildMeta(got.xml);
  // A character never changes class or loses a level: another one, or a plan, was saved over it.
  if ((className && now.className !== className) || (level && now.level > 0 && now.level < level)) return refuse('other');
  const changed = changedParts(oldXml, got.xml, level, now.level);
  // Removed while a slow drive was being read: it does not come back.
  if (source.link !== link) return refuse('unlinked');
  const res = saveCharacter(got.xml, dir);
  if (!res.ok) return res;
  source.set(file, got.st, got.xml);
  return { ...res, changed, sets: pickedSets(got.xml, profile) };
}

function saveCharacter(xml, dir) {
  if (!isPobXml(xml) || Buffer.byteLength(xml, 'utf8') > MAX_POB_BYTES) return refuse('invalid');
  const m = parseBuildMeta(xml);
  const meta = { level: m.level > 0 ? m.level : null, className: m.className, ascendancy: m.ascendClassName };
  try {
    return { ok: true, xmlPath: writeAtomic(dir, xml), meta };
  } catch (err) {
    dlog('meu personagem: arquivo não gravado', { code: err?.code || 'erro' });
    return refuse('disk');
  }
}

async function guarded(run, busy = 'fetch') {
  if (importing) return refuse(busy);
  importing = true;
  try {
    const res = await run();
    // Only the outcome goes to the log: links can carry account names.
    dlog('meu personagem: importação', res.ok ? { ok: true } : { code: res.code });
    return res;
  } catch {
    return refuse('invalid');
  } finally {
    importing = false;
  }
}

// The pasted character as one stage (items, gems, tree) for the My character page; null when its file is gone or unreadable.
async function characterStage(itemSetId = '', treeSetId = '', config = shared.config) {
  const profile = characterProfile(config);
  if (!profile) return null;
  try {
    const st = await fs.promises.stat(profile.xmlPath);
    if (st.size > MAX_POB_BYTES) return null;
    const xml = await fs.promises.readFile(profile.xmlPath, 'utf8');
    return isPobXml(xml) ? activeStageFromPobXml(xml, String(itemSetId || ''), String(treeSetId || '')) : null;
  } catch (err) {
    dlog('meu personagem: leitura falhou', { code: err?.code || 'erro' });
    return null;
  }
}

function initCharacterSource(store, dir) {
  source = new CharacterSource(store, () => readCopy(dir));
}

function registerCharacterIpc() {
  initCharacterSource(new JsonStore(app.getPath('userData'), 'character-source'), characterDir());
  ipcMain.handle('character:import', (e, input) => (fromMain(e) ? guarded(() => importCharacter(input)) : refuse('invalid')));
  ipcMain.handle('character:open-file', (e) => (fromMain(e) ? guarded(pickCharacterFile) : refuse('invalid')));
  ipcMain.handle('character:refresh', (e) => (fromMain(e) ? guarded(() => refreshCharacter(), 'busy') : refuse('invalid')));
  ipcMain.handle('character:source', (e) => (fromMain(e) && characterProfile(shared.config) ? source.view() : null));
  ipcMain.handle('character:forget', (e) => (fromMain(e) ? source.clear() : undefined));
  ipcMain.handle('character:stage', (e, itemSetId, treeSetId) => (fromMain(e) ? characterStage(itemSetId, treeSetId) : null));
}

Object.assign(exports, { registerCharacterIpc, initCharacterSource, importCharacter, importCharacterFile, refreshCharacter, characterStage });
