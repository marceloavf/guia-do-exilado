// Usage: npm run test:export-save
// CSV/JSON export (IPC export:save in main/src/app/ipc.cjs) with the Sessions CSV lines: what Excel gets on disk.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module, { createRequire, registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const ipcFile = path.join(root, 'main', 'src', 'app', 'ipc.cjs');
// The app imports TypeScript files without extension.
registerHooks({
  resolve: (spec, ctx, next) => (spec.startsWith('.') && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const { csvLine } = await import(pathToFileURL(path.join(root, 'renderer/src/web/map-check/session-core.ts')).href);

const docs = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-export-'));
const handlers = {};
const opened = [];
const electron = {
  app: { getPath: () => docs },
  ipcMain: { handle: (ch, fn) => (handlers[ch] = fn), on: () => {} },
  clipboard: {},
  shell: { openPath: async (p) => (opened.push(p), '') },
};
// Every other module ipc.cjs needs is a stand-in: only export:save runs here.
const anything = new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? undefined : anything), apply: () => anything });
const keep = new Set(['./lang.cjs', '../host-files/user-folder.cjs']);
const originalLoad = Module._load;
Module._load = function (request, parent, ...rest) {
  if (parent?.filename === ipcFile) {
    if (request === 'electron') return electron;
    if (request.startsWith('.') && !keep.has(request)) return anything;
  }
  return originalLoad.call(this, request, parent, ...rest);
};
require(ipcFile).registerAppIpc();
Module._load = originalLoad;

let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log('ok   ' + name);
  } catch (err) {
    failed++;
    console.log('FAIL ' + name + '\n     ' + err.message);
  }
}

const save = (fileName, content) => handlers['export:save'](null, { fileName, content });
const dir = path.join(docs, 'Guia do Exilado');

await test('CSV das sessões: BOM, ponto e vírgula, CRLF e acentos', async () => {
  const csv = [['Data', 'Início', 'Personagem', 'Jogado'], ['21/12/2026', '01:00', 'Ação "Ç"', '1h 05m']].map(csvLine).join('\r\n');
  const file = await save('sessoes.csv', csv);
  assert.equal(path.dirname(file), dir);
  const buf = fs.readFileSync(file);
  assert.deepEqual([...buf.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'BOM UTF-8 para o Excel');
  const text = buf.subarray(3).toString('utf8');
  assert.equal(text, '"Data";"Início";"Personagem";"Jogado"\r\n"21/12/2026";"01:00";"Ação ""Ç""";"1h 05m"');
});

await test('JSON sai sem BOM', async () => {
  const file = await save('backup.json', '{"a":1}');
  assert.equal(fs.readFileSync(file, 'utf8'), '{"a":1}');
});

await test('nome com pasta, extensão estranha ou nome reservado do Windows vira o nome padrão', async () => {
  for (const bad of ['..\\..\\evil.csv', '../x.exe', 'nul.csv', 'COM1.json', '', null]) {
    const file = await save(bad, 'x');
    assert.equal(path.dirname(file), dir, String(bad));
    assert.doesNotMatch(path.basename(file), /[\\/]/);
  }
  assert.equal(path.basename(await save('../x.exe', 'x')), 'campanhas-poe2.csv');
  assert.equal(path.basename(await save('nul.csv', 'x')), 'campanhas-poe2.csv');
});

// What Defender's protected folders answer: "not found" for a new folder inside Documents, which exists.
// Node's own recursive mkdir never ends on that, so here it fails the test instead.
async function withRefusedFolder(fn) {
  const real = { mkdir: fs.promises.mkdir, mkdirSync: fs.mkdirSync };
  let tries = 0;
  const refuse = (p, opts) => {
    if (opts?.recursive || ++tries > 20) throw new Error('mkdir sem fim: ' + p);
    throw Object.assign(new Error('ENOENT: ' + p), { code: 'ENOENT' });
  };
  fs.promises.mkdir = async (p, opts) => refuse(p, opts);
  fs.mkdirSync = refuse;
  try {
    return await fn();
  } finally {
    Object.assign(fs.promises, { mkdir: real.mkdir });
    fs.mkdirSync = real.mkdirSync;
  }
}

await test('Windows recusa a pasta: a exportação falha com o erro dele e o app não fica preso', async () => {
  fs.rmSync(dir, { recursive: true, force: true });
  await withRefusedFolder(async () => {
    await assert.rejects(async () => save('campanhas-poe2.csv', 'x'), { code: 'ENOENT' });
    await handlers['shell:openExports']();
  });
  assert.equal(opened.at(-1), docs, 'abre Documentos quando a pasta do app não existe');
  // A refused save does not hold the next one.
  assert.equal(path.dirname(await save('campanhas-poe2.csv', 'x')), dir);
});

await test('pasta que já existe serve, mesmo que o Windows recuse criar outra', async () => {
  await withRefusedFolder(async () => assert.equal(path.dirname(await save('campanhas-poe2.csv', 'x')), dir));
});

await test('pasta lenta não para o app, e as gravações saem na ordem', async () => {
  const real = fs.promises.writeFile;
  const done = [];
  fs.promises.writeFile = async (f, text, ...rest) => {
    await new Promise((r) => setTimeout(r, text.includes('primeiro') ? 150 : 1));
    await real.call(fs.promises, f, text, ...rest);
    done.push(text.slice(1));
  };
  try {
    const t0 = Date.now();
    const saves = [save('campanhas-poe2.csv', 'primeiro'), save('campanhas-poe2.csv', 'segundo')];
    assert.ok(Date.now() - t0 < 50, 'a chamada volta na hora');
    await Promise.all(saves);
  } finally {
    fs.promises.writeFile = real;
  }
  assert.deepEqual(done, ['primeiro', 'segundo']);
  assert.match(fs.readFileSync(path.join(dir, 'campanhas-poe2.csv'), 'utf8'), /segundo$/);
});

await test('unidade que não existe: erro, sem repetir', async () => {
  const { ensureFolder } = require('../main/src/host-files/user-folder.cjs');
  const free = [...'QRSTUVWXYZ'].map((l) => l + ':\\').find((r) => !fs.existsSync(r));
  await assert.rejects(ensureFolder(path.join(free, 'Docs', 'Guia')), { code: /ENOENT|EPERM/ });
  const deep = path.join(docs, 'a', 'b', 'c');
  await ensureFolder(deep);
  assert.ok(fs.statSync(deep).isDirectory());
});

fs.rmSync(docs, { recursive: true, force: true });
if (failed) process.exit(1);
