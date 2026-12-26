// Usage: npm run test:support-log
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-support-log-'));
const shown = [];
require.cache[require.resolve('electron')] = {
  exports: { app: { getPath: () => dir }, shell: { showItemInFolder: (f) => shown.push(['item', f]), openPath: async (f) => (shown.push(['folder', f]), '') } },
};
os.homedir = () => 'C:\\Users\\Fulano de Tal';
const { supportInfo, revealDebugLog } = require('../main/src/app/support-log.cjs');
const { debugLogFile, dlog } = require('../main/src/app/debug-log.cjs');

const shared = {
  updater: { current: '0.12.2', kind: 'portable' },
  config: { ui: { lang: 'en', gameNames: 'pt' }, trade: { account: 'Someone#1234' } },
  gameElevated: false,
  gameMissing: true,
  hotkeyConflicts: new Set(['Ctrl+D']),
};

try {
  assert.deepEqual(supportInfo(shared, true), { version: '0.12.2', kind: 'portable', lang: 'en', gameNames: 'pt', game: 'not found', log: true, refused: ['Ctrl+D'] });
  assert.equal(supportInfo({ ...shared, gameElevated: true }, false).game, 'administrator', 'administrator wins over not found');
  assert.equal(supportInfo({ ...shared, gameMissing: false }, false).game, 'ok');
  assert.deepEqual(supportInfo({}, false), { version: '?', kind: '?', lang: '?', gameNames: '?', game: 'ok', log: false, refused: [] }, 'nothing loaded yet');

  assert.equal(revealDebugLog(shared, true), true);
  const text = fs.readFileSync(debugLogFile(), 'utf8');
  assert.match(text, /suporte .*"version":"0\.12\.2"/, 'the file exists even on a first run, with the support line');
  assert.ok(!text.includes('Someone'), 'no account name');
  assert.deepEqual(shown, [['item', path.join(dir, 'debug.log')]], 'opens the folder with the file selected');

  // The user folder is often the player's real name; the session opens the trade account.
  dlog('pasta C:\\Users\\Fulano de Tal\\Documents', { file: 'C:\\Users\\Fulano de Tal\\a.txt', url: 'file:///c:/users/fulano de tal/b.txt' }, 'POESESSID=0123456789abcdef');
  const line = fs.readFileSync(debugLogFile(), 'utf8').trimEnd().split('\n').at(-1);
  assert.match(line, /pasta ~\\Documents .*"~\\\\a\.txt".*file:\/\/\/~\/b\.txt/, 'the user folder becomes "~" in every spelling');
  assert.ok(!/fulano|0123456789abcdef/i.test(line), 'neither the name nor the session is in the log');

  // The log could not be written (disk full, locked): the folder still opens.
  fs.rmSync(debugLogFile());
  shown.length = 0;
  const append = fs.appendFileSync;
  fs.appendFileSync = () => {
    throw new Error('ENOSPC');
  };
  assert.equal(revealDebugLog(shared, true), false);
  fs.appendFileSync = append;
  assert.deepEqual(shown, [['folder', dir]]);
  console.log('debug.log para o suporte OK');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
