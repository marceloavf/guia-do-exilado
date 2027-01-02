'use strict';
// Guides and builds of creators: the public list (GitHub) and, for who sends or approves, the Services Worker with the Discord sign-in.
const path = require('node:path');
const { app, ipcMain, net } = require('electron');
const { dlog } = require('../app/debug-log.cjs');
const client = require('../services/services-client.cjs');
const { ServiceError, errorText, needId } = require('../services/services-model.cjs');
const { importBuild } = require('../follow/follow-import.cjs');
const { PUBLIC_KEY } = require('./content-key.cjs');
const { ContentFeed } = require('./content-feed.cjs');
const rules = require('./content-rules.cjs');

// The images in base64 plus the text: same limit as the Worker.
const BIG = { maxBody: 1_800_000, maxReply: 5_000_000, timeoutMs: 60_000 };
const REPLY = { maxReply: 1024 * 1024 };

let feed = null;

const isImage = (i) => i && typeof i.data === 'string' && rules.isWebp(Buffer.from(i.data, 'base64'));

// → { body } ready to send, or { where } of the first field that is not accepted.
function check(raw) {
  try {
    return { body: rules.contentOf(raw), where: '' };
  } catch (err) {
    if (err?.message !== 'bad_content') throw err;
    return { body: null, where: String(err.where) };
  }
}

async function send({ id, body, images, message } = {}) {
  const ready = check(body);
  if (!ready.body) throw new ServiceError('bad_input');
  const needed = new Set(rules.imagesOf(ready.body));
  const data = (Array.isArray(images) ? images : []).filter((i) => needed.has(i?.hash));
  if (!data.every(isImage)) throw new ServiceError('bad_input');
  return client.call('POST', '/v1/content', {
    auth: true,
    body: { id: id == null ? null : needId(id), body: ready.body, images: data.map((i) => ({ data: i.data })), message: String(message ?? '').slice(0, 300) },
    ...BIG,
  });
}

// Only reads the page: the build the player follows is not touched.
async function readLink(url) {
  const link = rules.linkOf(url, 'links').url;
  const build = await importBuild(link);
  return { url: link, name: build.name, className: build.className, ascendancy: build.ascendancy };
}

const reply = (fn) => async (_e, ...args) => {
  try {
    return { ok: true, data: await fn(...args) };
  } catch (err) {
    const code = err instanceof ServiceError ? err.code : 'server';
    if (code === 'server') dlog('conteúdo: erro', { msg: String(err?.message || err).slice(0, 120) });
    return { ok: false, code, error: errorText(code) };
  }
};

// A public file that did not come: only the network can be the reason the player can act on.
const publicReply = (fn) =>
  reply(async (...args) => {
    try {
      return await fn(...args);
    } catch (err) {
      dlog('conteúdo: arquivo não veio', { msg: String(err?.message || err).slice(0, 80) });
      throw new ServiceError('offline');
    }
  });

function registerContentIpc() {
  feed = new ContentFeed({ dir: path.join(app.getPath('userData'), 'content'), publicKey: PUBLIC_KEY, fetch: (url, init) => net.fetch(url, init), log: dlog });
  const call = (id, end, body) => client.call('POST', `/v1/content/${needId(id)}/${end}`, { auth: true, body });
  const post = (id, end, body) => call(id, end, body).then(() => true);

  ipcMain.handle('content:list', reply(async (force) => {
    const { index, offline } = await feed.list(force === true);
    return { enabled: feed.enabled, offline, readAt: feed.checkedAt, creators: index.creators, gone: index.gone, guides: index.guides, builds: index.builds };
  }));
  ipcMain.handle('content:guide', publicReply((hash) => feed.guide(String(hash))));
  ipcMain.handle('content:image', publicReply((hash) => feed.image(String(hash))));

  ipcMain.handle('content:home', reply(() => client.call('GET', '/v1/content', { auth: true, ...REPLY })));
  ipcMain.handle('content:queue', reply(() => client.call('GET', '/v1/content/queue', { auth: true, ...REPLY })));
  ipcMain.handle('content:open', reply((id) => client.call('GET', `/v1/content/${needId(id)}`, { auth: true, ...BIG })));
  ipcMain.handle('content:check', (_e, body) => check(body).where);
  ipcMain.handle('content:send', reply(send));
  ipcMain.handle('content:read-link', reply(async (url) => readLink(url).catch((err) => {
    dlog('conteúdo: link não lido', { msg: String(err?.message || err).slice(0, 80) });
    throw new ServiceError('link');
  })));
  ipcMain.handle('content:withdraw', reply((id) => post(id, 'withdraw')));
  ipcMain.handle('content:take-down', reply(async (id) => ({ late: (await call(id, 'take-down')).late === true })));
  ipcMain.handle('content:return', reply((id, hash, note) => post(id, 'return', { hash: String(hash), note: String(note ?? '').slice(0, 500) })));
  ipcMain.handle('content:approve', reply((id, hash) => call(id, 'approve', { hash: String(hash) })));
}

module.exports = { registerContentIpc };
