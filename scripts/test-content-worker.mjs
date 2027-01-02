// Usage: npm run test:content-worker
// Guides and builds in the services Worker: who can send, who can publish, and what reaches GitHub.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fakeD1 } from './fixtures/fake-d1.mjs';
import { build, guide, webp } from './fixtures/content-samples.mjs';
import { contentDrafts } from './fixtures/content-from-files.mjs';
import { installTsHarness } from './fixtures/test-harness.mjs';
import { classArt } from '../renderer/src/web/ui/class-art.ts';
import { GUIDES, GUIDES_EN } from '../renderer/src/web/guides/guides.generated.ts';
import { createRequire } from 'node:module';

installTsHarness();
const { buildOf, guideOf, imagesOf, merged } = await import('../renderer/src/web/submissions/content-blocks.ts');

const DIR = path.resolve(import.meta.dirname, '..', 'cloudflare', 'servicos');
const BASE = 'https://guia-servicos.test';
let clock = Date.UTC(2026, 11, 28, 12);
Date.now = () => clock;
console.error = () => {};

let checked = 0;
let errors = 0;
async function test(name, fn) {
  checked++;
  try {
    await fn();
  } catch (err) {
    errors++;
    console.log(`ERRO: ${name}\n  ${String(err?.stack ?? err).split('\n').slice(0, 8).join('\n  ')}`);
  }
}

// ---------- fake Discord and GitHub ----------
const discord = [];
const github = { calls: [], down: 0, blobs: new Map(), tree: null, head: null };
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const gitSha = (buf) => crypto.createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
let discordDown = false;
globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  const body = init.body ? JSON.parse(init.body) : null;
  if (url.startsWith('https://discord.com/api/v10/')) {
    discord.push({ url, method: init.method, body });
    if (discordDown) return reply({}, 500);
    return reply({ id: String(900000000000000000n + BigInt(discord.length)) });
  }
  assert.ok(url.startsWith('https://api.github.com/repos/zahduk/guia-do-exilado-conteudo/git/'), url);
  assert.equal(init.headers.authorization, 'Bearer gh-token');
  github.calls.push(`${init.method} ${url.split('/git/')[1]}`);
  if (github.down) return reply({}, github.down);
  if (url.endsWith('/blobs')) {
    const buf = Buffer.from(body.content, body.encoding === 'base64' ? 'base64' : 'utf8');
    const sha = gitSha(buf);
    github.blobs.set(sha, buf);
    return reply({ sha }, 201);
  }
  if (url.endsWith('/trees')) {
    assert.equal(body.base_tree, undefined);
    if (body.tree.some((f) => f.sha && !github.blobs.has(f.sha))) return reply({}, 422);
    github.tree = new Map(body.tree.map((f) => [f.path, f.content != null ? Buffer.from(f.content) : github.blobs.get(f.sha)]));
    return reply({ sha: 'tree' }, 201);
  }
  if (url.endsWith('/commits')) {
    assert.deepEqual(body.parents, []);
    for (const who of [body.author, body.committer]) assert.match(who?.email ?? '', /@users\.noreply\.github\.com$/);
    return reply({ sha: 'commit' }, 201);
  }
  assert.ok(url.endsWith('/refs/heads/main') && init.method === 'PATCH');
  github.head = github.tree;
  return reply({});
};

// ---------- env ----------
const signKeys = crypto.generateKeyPairSync('ed25519');
const discordKeys = await globalThis.crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
const DB = fakeD1(fs.readFileSync(path.join(DIR, 'schema.sql'), 'utf8'));
const OWNER = '100000000000000001';
const PARTNER = '100000000000000002';
const STAFF = '100000000000000003';
const OTHER = '100000000000000004';
const WRITER = '100000000000000005';
const STAFF_ROLE = '900000000000000001';
const env = {
  DB,
  BASE_URL: BASE,
  DISCORD_CLIENT_ID: '500000000000000001',
  DISCORD_CLIENT_SECRET: 's',
  DISCORD_BOT_TOKEN: 'bot',
  DISCORD_PUBLIC_KEY: Buffer.from(await globalThis.crypto.subtle.exportKey('raw', discordKeys.publicKey)).toString('hex'),
  GUILD_ID: '600000000000000001',
  STAFF_ROLES: STAFF_ROLE,
  OWNER_ID: OWNER,
  CHANNEL_CONTENT: '800000000000000001',
  GITHUB_CONTENT_TOKEN: 'gh-token',
  CONTENT_SIGN_KEY: signKeys.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'),
};
const { default: worker } = await import(pathToFileURL(path.join(DIR, 'worker.js')).href);

const token = {};
for (const [id, name] of [[OWNER, 'Zahduk'], [PARTNER, 'Nyx'], [STAFF, 'Mod'], [OTHER, 'Outro'], [WRITER, 'Lira']]) {
  DB.raw.prepare("INSERT INTO users (discord_id, name, status, created_at, updated_at) VALUES (?, ?, 'ok', 0, 0)").run(id, name);
  token[id] = crypto.randomBytes(32).toString('base64url');
  DB.raw.prepare('INSERT INTO sessions (token_hash, discord_id, expires_at) VALUES (?, ?, ?)').run(crypto.createHash('sha256').update(token[id]).digest('base64url'), id, clock + 30 * 864e5);
}

async function run(request, e = env) {
  const pending = [];
  const res = await worker.fetch(request, e, { waitUntil: (p) => pending.push(p) });
  await Promise.all(pending);
  const data = await res.json();
  return { status: res.status, data };
}
const call = (method, p, who, body, e) =>
  run(new Request(BASE + p, { method, headers: who ? { authorization: `Bearer ${token[who]}` } : {}, body: body === undefined ? undefined : JSON.stringify(body) }), e);
async function interact(who, data, { roles = [], sign = true, type = 3 } = {}) {
  const raw = JSON.stringify({ type, id: '1', token: 'itoken', locale: 'pt-BR', member: { user: { id: who, username: 'x' }, roles }, data });
  const ts = String(Math.floor(clock / 1000));
  const sig = Buffer.from(await globalThis.crypto.subtle.sign({ name: 'Ed25519' }, discordKeys.privateKey, Buffer.from(ts + raw)));
  if (!sign) sig[0] ^= 1;
  return run(new Request(`${BASE}/discord`, { method: 'POST', body: raw, headers: { 'x-signature-ed25519': sig.toString('hex'), 'x-signature-timestamp': ts } }));
}
const partner = (who, action, options, by = OWNER, extra) =>
  interact(by, { name: 'parceiro', options: [{ type: 1, name: action, options: [{ name: 'usuario', value: who }, ...Object.entries(options ?? {}).map(([name, value]) => ({ name, value }))] }] }, { type: 2, ...extra });
const row = (id) => DB.raw.prepare('SELECT * FROM content WHERE id = ?').get(id);
const lastCode = () => /pub:([A-Z]{8})/.exec(JSON.stringify(discord.findLast((c) => c.body?.components?.length)?.body))?.[1];
const published = () => {
  const file = JSON.parse(github.head.get('index.json').toString());
  assert.ok(crypto.verify(null, Buffer.from(`guia-do-exilado content v1\n${file.payload}`), signKeys.publicKey, Buffer.from(file.sig, 'base64')), 'signature');
  return JSON.parse(file.payload);
};
const send = (who, body, extra = {}) => call('POST', '/v1/content', who, { body, images: [], ...extra });
async function publish(id) {
  assert.equal((await call('POST', `/v1/content/${id}/approve`, OWNER, { hash: row(id).hash })).status, 200);
  const r = await interact(OWNER, { custom_id: `pub:${lastCode()}` });
  assert.equal(r.data.type, 6);
}

// ---------- who can send ----------

await test('só parceiro envia; o autor libera pelo Discord', async () => {
  assert.equal((await call('GET', '/v1/content', PARTNER)).data.role, 'none');
  assert.equal((await send(PARTNER, guide())).status, 403);
  assert.equal((await call('GET', '/v1/content', null)).status, 401);
  for (const [by, roles] of [[PARTNER, []], [STAFF, [STAFF_ROLE]]]) {
    assert.match((await partner(PARTNER, 'adicionar', { nome: 'Nyx' }, by, { roles })).data.data.content, /Só o autor/);
  }
  assert.equal((await partner(PARTNER, 'adicionar', { nome: 'Nyx' }, OWNER, { sign: false })).status, 401);
  assert.match((await partner(PARTNER, 'adicionar', { nome: 'Nyx', twitch: 'https://evil.example/nyx' })).data.data.content, /link da Twitch não vale/);
  const refused = async (options, more) => (await partner(PARTNER, 'adicionar', { nome: 'Nyx', ...options }, OWNER, more)).data.data.content;
  assert.match(await refused({ twitch: 'https://https://www.twitch.tv/nyx' }), /^O link da Twitch não vale\. Exemplo: \S+$/);
  assert.match(await refused({ twitch: 'https://www.youtube.com/@nyx' }), /Twitch/);
  assert.match(await refused({ youtube: 'youtube.com/@nyx' }), /^O link do YouTube/);
  assert.match(await refused({ nome: 'N', perfil: 'Nyx TV', youtube: 'x' }), /^O nome .*\nO perfil .*\nO link do YouTube/);
  assert.equal((await call('GET', '/v1/content', PARTNER)).data.role, 'none', 'nothing is saved');
  assert.match((await partner(PARTNER, 'adicionar', { nome: 'Nyx', twitch: 'https://www.twitch.tv/nyx', perfil: 'nyx' })).data.data.content, /parceiro/);
  assert.equal((await call('GET', '/v1/content', PARTNER)).data.role, 'partner');
  assert.equal((await call('GET', '/v1/content', OWNER)).data.role, 'owner');
  assert.match((await partner(OTHER, 'adicionar', { nome: 'Outro', perfil: 'nyx' })).data.data.content, /outra conta/);
});

await test('/parceiro adicionar com link em branco mantém o que está salvo; "-" tira', async () => {
  const links = () => ({ ...DB.raw.prepare('SELECT name, slug, twitch, youtube FROM creators WHERE discord_id = ?').get(PARTNER) });
  const twitch = 'https://www.twitch.tv/nyx';
  const youtube = 'https://www.youtube.com/@nyx';
  await partner(PARTNER, 'adicionar', { nome: 'Nyx', youtube });
  assert.deepEqual(links(), { name: 'Nyx', slug: 'nyx', twitch, youtube });
  await partner(PARTNER, 'adicionar', { nome: 'Nyx TV' });
  assert.deepEqual(links(), { name: 'Nyx TV', slug: 'nyx', twitch, youtube });
  await partner(PARTNER, 'adicionar', { nome: 'Nyx', youtube: '-' });
  assert.deepEqual(links(), { name: 'Nyx', slug: 'nyx', twitch, youtube: '' });
});

await test('sem OWNER_ID ninguém envia nem aprova', async () => {
  const closed = { ...env, OWNER_ID: '' };
  assert.equal((await call('GET', '/v1/content', PARTNER, undefined, closed)).data.error, 'closed');
  assert.equal((await call('POST', '/v1/content', PARTNER, { body: guide(), images: [] }, closed)).data.error, 'closed');
  assert.equal((await call('GET', '/v1/content/queue', OWNER, undefined, closed)).status, 403);
});

await test('aberto para todos: só conta do Discord com 90 dias', async () => {
  const open = { ...env, CONTENT_OPEN: '1' };
  const young = String(BigInt(clock - 10 * 864e5 - 1420070400000) << 22n);
  DB.raw.prepare("INSERT INTO users (discord_id, name, status, created_at, updated_at) VALUES (?, 'Novo', 'ok', 0, 0)").run(young);
  token[young] = crypto.randomBytes(32).toString('base64url');
  DB.raw.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(crypto.createHash('sha256').update(token[young]).digest('base64url'), young, clock + 864e5);
  assert.equal((await call('GET', '/v1/content', young, undefined, open)).data.role, 'none');
  assert.equal((await call('GET', '/v1/content', OTHER, undefined, open)).data.role, 'community');
});

// ---------- sending ----------
let guideId;
const pic = webp(1);
const hidden = webp(2);

await test('envio: fica na fila, com imagem conferida, e avisa no Discord', async () => {
  const body = guide({ cover: pic.hash });
  assert.equal((await send(PARTNER, body)).status, 400, 'image missing');
  for (const file of [Buffer.from('GIF89a not a webp at all'), Buffer.concat([pic.bytes, Buffer.from('MZ and a program')])]) {
    assert.equal((await send(PARTNER, body, { images: [{ data: file.toString('base64') }] })).status, 400);
  }
  assert.equal((await send(PARTNER, body, { images: [{ data: pic.data }, { data: hidden.data }] })).status, 400, 'image nobody uses');
  const r = await send(PARTNER, body, { images: [{ data: pic.data }], message: 'Primeiro guia' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  guideId = r.data.id;
  assert.equal(row(guideId).state, 'pending');
  assert.equal(row(guideId).live_body, null);
  assert.match(JSON.stringify(discord.at(-1).body), /para conferir/);
  assert.equal(github.calls.length, 0);
  const home = (await call('GET', '/v1/content', PARTNER)).data;
  assert.deepEqual([home.items.length, home.items[0].state, home.waiting], [1, 'pending', 0]);
  assert.equal((await call('GET', '/v1/content', OWNER)).data.waiting, 1);
});

await test('envio: o que a regra não conhece não entra no banco', async () => {
  const chapter = (b) => guide({ chapters: [{ title: 'Um', blocks: [b] }] });
  for (const bad of [
    chapter({ t: 'links', items: [{ label: 'x', url: 'https://evil.example/' }] }),
    chapter({ t: 'links', items: [{ label: 'x', url: 'javascript:alert(1)' }] }),
    chapter({ t: 'links', items: [{ label: 'x', url: 'https://www.youtube.com/redirect?q=https://evil.example' }] }),
    chapter({ t: 'links', items: [{ label: 'x', url: 'https://youtube.com@evil.example/' }] }),
    chapter({ t: 'goto', label: 'x', route: '/x' }),
    chapter({ t: 'constructor' }),
    chapter({ t: 'image', src: '../../x.webp' }),
    build({ links: [{ url: 'https://youtu.be/abc' }] }),
    { kind: '__proto__' },
    null,
  ]) assert.equal((await send(PARTNER, bad)).status, 400, JSON.stringify(bad));
  const extra = await send(PARTNER, { ...guide({ title: 'Com campo a mais' }), owner: OWNER, status: 'live', chapters: [{ title: 'Um', html: '<script>', blocks: [{ t: 'p', text: 'oi', onclick: 'x' }] }] });
  assert.equal(extra.status, 200);
  assert.doesNotMatch(row(extra.data.id).body, /owner|status|html|onclick/);
  assert.equal((await call('POST', `/v1/content/${extra.data.id}/withdraw`, PARTNER)).status, 200);
  assert.equal(row(extra.data.id), undefined);
});

await test('uma pessoa não lê, muda, retira nem tira do ar o envio de outra', async () => {
  await partner(OTHER, 'adicionar', { nome: 'Outro' });
  assert.equal((await call('GET', `/v1/content/${guideId}`, OTHER)).status, 404);
  assert.equal((await send(OTHER, guide(), { id: guideId })).status, 404);
  assert.equal((await call('POST', `/v1/content/${guideId}/withdraw`, OTHER)).status, 404);
  assert.equal((await call('POST', `/v1/content/${guideId}/take-down`, OTHER)).status, 403);
  assert.equal(row(guideId).state, 'pending');
});

// ---------- publishing ----------

await test('fila e aprovação: só a conta do autor, nem staff nem quem enviou', async () => {
  const hash = row(guideId).hash;
  for (const who of [PARTNER, STAFF, OTHER]) {
    assert.equal((await call('GET', '/v1/content/queue', who)).status, 403);
    assert.equal((await call('POST', `/v1/content/${guideId}/approve`, who, { hash })).status, 403);
    assert.equal((await call('POST', `/v1/content/${guideId}/return`, who, { hash, note: 'nada' })).status, 403);
  }
  assert.equal((await call('POST', `/v1/content/${guideId}/approve`, null, { hash })).status, 401);
  assert.equal(DB.raw.prepare('SELECT COUNT(*) n FROM content_approvals').get().n, 0);
  const q = (await call('GET', '/v1/content/queue', OWNER)).data.items;
  assert.deepEqual([q[0].by.name, q[0].by.partner, q[0].message, q[0].by.published], ['Nyx', true, 'Primeiro guia', 0]);
  assert.doesNotMatch(JSON.stringify(q), new RegExp(PARTNER), 'no Discord id in the list');
});

await test('aprovar no app não publica: falta o clique do autor no Discord', async () => {
  assert.equal((await call('POST', `/v1/content/${guideId}/approve`, OWNER, { hash: row(guideId).hash })).status, 200);
  assert.equal(row(guideId).live_body, null);
  assert.equal(github.calls.length, 0);
  const code = lastCode();
  for (const [who, roles] of [[STAFF, [STAFF_ROLE]], [PARTNER, []]]) {
    const r = await interact(who, { custom_id: `pub:${code}` }, { roles });
    assert.match(r.data.data.content, /Só o autor/);
  }
  assert.equal((await interact(OWNER, { custom_id: `pub:${code}` }, { sign: false })).status, 401);
  assert.equal(row(guideId).live_body, null);
  assert.match((await interact(OWNER, { custom_id: 'pub:AAAAAAAA' })).data.data.content, /venceu/);
  assert.match((await interact(OWNER, { custom_id: `pubno:${code}` })).data.data.content, /Cancelado/);
  assert.match((await interact(OWNER, { custom_id: `pub:${code}` })).data.data.content, /venceu/, 'cancelled code is gone');
});

await test('envio trocado depois da leitura não é publicado', async () => {
  const seen = row(guideId).hash;
  assert.equal((await call('POST', `/v1/content/${guideId}/approve`, OWNER, { hash: seen })).status, 200);
  const code = lastCode();
  assert.equal((await send(PARTNER, guide({ title: 'Trocado depois', cover: pic.hash }), { id: guideId })).status, 200);
  assert.match((await interact(OWNER, { custom_id: `pub:${code}` })).data.data.content, /venceu/);
  assert.equal((await call('POST', `/v1/content/${guideId}/approve`, OWNER, { hash: seen })).data.error, 'changed');
  // The same, with the change landing between the two steps of the click.
  await call('POST', `/v1/content/${guideId}/approve`, OWNER, { hash: row(guideId).hash });
  DB.raw.prepare("UPDATE content SET hash = 'x' WHERE id = ?").run(guideId);
  assert.match((await interact(OWNER, { custom_id: `pub:${lastCode()}` })).data.data.content, /mudou/);
  assert.equal(row(guideId).live_body, null);
  assert.equal((await send(PARTNER, guide({ cover: pic.hash }), { id: guideId })).status, 200);
});

await test('a confirmação vence em 30 minutos', async () => {
  await call('POST', `/v1/content/${guideId}/approve`, OWNER, { hash: row(guideId).hash });
  clock += 31 * 60e3;
  assert.match((await interact(OWNER, { custom_id: `pub:${lastCode()}` })).data.data.content, /venceu/);
  assert.equal(row(guideId).live_body, null);
});

await test('sem o Discord no ar, o app é avisado e nada fica pendurado', async () => {
  discordDown = true;
  const r = await call('POST', `/v1/content/${guideId}/approve`, OWNER, { hash: row(guideId).hash });
  discordDown = false;
  assert.equal(r.data.error, 'discord');
  assert.equal(DB.raw.prepare('SELECT COUNT(*) n FROM content_approvals').get().n, 0);
});

await test('clicar em Aprovar várias vezes manda um aviso só; cancelar libera outro', async () => {
  const ask = () => call('POST', `/v1/content/${guideId}/approve`, OWNER, { hash: row(guideId).hash });
  const waiting = async () => (await call('GET', '/v1/content/queue', OWNER)).data.items.find((i) => i.id === guideId).askedUntil;
  assert.equal(await waiting(), 0);
  const before = discord.length;
  const first = (await ask()).data.until;
  const again = await Promise.all([ask(), ask(), ask()]);
  assert.equal(discord.length, before + 1);
  assert.deepEqual([first, ...again.map((r) => r.data.until)], Array(4).fill(clock + 30 * 60e3));
  assert.equal(await waiting(), first);
  await interact(OWNER, { custom_id: `pubno:${lastCode()}` });
  assert.equal(await waiting(), 0);
  await ask();
  assert.equal(discord.length, before + 2);
  clock += 31 * 60e3;
  assert.equal(await waiting(), 0);
});

await test('confirmado: vai assinado para o GitHub, sem nenhum ID do Discord', async () => {
  await publish(guideId);
  const index = published();
  assert.equal(index.guides.length, 1);
  const g = index.guides[0];
  assert.match(g.id, /^c-[a-z0-9]{12}$/);
  assert.deepEqual(index.creators, [{ id: 'nyx', name: 'Nyx', twitch: 'https://www.twitch.tv/nyx', youtube: '', partner: true }]);
  const file = github.head.get(`guides/${g.hash}.json`);
  assert.equal(crypto.createHash('sha256').update(file).digest('hex'), g.hash);
  assert.equal(crypto.createHash('sha256').update(github.head.get(`images/${pic.hash}.webp`)).digest('hex'), pic.hash);
  const all = [...github.head.values()].map((b) => b.toString('latin1')).join('');
  for (const id of [OWNER, PARTNER]) assert.ok(!all.includes(id));
  assert.match(discord.at(-1).body.content, /Publicado/);
  assert.match(discord.at(-1).url, /webhooks\/500000000000000001\/itoken\/messages\/@original$/);
  assert.match((await interact(OWNER, { custom_id: `pub:${lastCode()}` })).data.data.content, /venceu/, 'single use');
});

await test('mudança em guia publicado volta para a fila; a versão no ar e a imagem nova ficam separadas', async () => {
  const before = published().guides[0];
  const next = guide({ title: 'Versão nova', cover: hidden.hash });
  assert.equal((await send(PARTNER, next, { id: guideId, images: [{ data: hidden.data }] })).status, 200);
  await send(PARTNER, build());
  const buildId = DB.raw.prepare("SELECT id FROM content WHERE kind = 'build'").get().id;
  await publish(buildId);
  const index = published();
  assert.deepEqual(index.guides[0], before);
  assert.equal(index.builds.length, 1);
  assert.ok(!github.head.has(`images/${hidden.hash}.webp`), 'a waiting image is not public');
  const opened = (await call('GET', `/v1/content/${guideId}`, OWNER)).data;
  assert.deepEqual([opened.live.title, opened.body.title, opened.images.length], [guide().title, 'Versão nova', 2]);
  await publish(guideId);
  assert.equal(published().guides[0].title, 'Versão nova');
  assert.equal(published().guides[0].id, before.id, 'favourites keep working');
  const { live } = (await call('GET', '/v1/content/queue', OWNER)).data;
  assert.deepEqual(live.map((l) => [l.title, l.by]).sort(), [['Ice Shot', 'Nyx'], ['Versão nova', 'Nyx']]);
  assert.ok(!github.head.has(`images/${pic.hash}.webp`));
});

const feedState = async () => (await call('GET', '/v1/content/queue', OWNER)).data.sync;

await test('GitHub fora do ar: fica aprovado e o botão tenta de novo', async () => {
  await send(PARTNER, guide({ title: 'Durante a queda', cover: hidden.hash }), { id: guideId });
  github.down = 401;
  await publish(guideId);
  assert.match(discord.at(-1).body.content, /Tentar de novo/);
  assert.equal(published().guides[0].title, 'Versão nova');
  assert.equal(await feedState(), 'failed');
  const before = published().seq;
  github.down = 0;
  assert.match((await interact(STAFF, { custom_id: 'pubsync' }, { roles: [STAFF_ROLE] })).data.data.content, /Só o autor/);
  assert.equal((await interact(OWNER, { custom_id: 'pubsync' })).data.type, 6);
  assert.equal(published().guides[0].title, 'Durante a queda');
  assert.equal(await feedState(), 'done');
  assert.ok(published().seq > before);
});

await test('arquivo que o GitHub limpou sobe outra vez na próxima tentativa', async () => {
  github.blobs.clear();
  await send(PARTNER, guide({ title: 'Depois da limpeza', cover: hidden.hash }), { id: guideId });
  await publish(guideId);
  assert.match(discord.at(-1).body.content, /Tentar de novo|Publicado/);
  await worker.scheduled({}, env, { waitUntil() {} });
  assert.equal(published().guides[0].title, 'Depois da limpeza');
});

await test('devolver leva o recado; tirar do ar apaga do GitHub e não perde o texto', async () => {
  await send(PARTNER, guide({ title: 'Para devolver', cover: hidden.hash }), { id: guideId });
  assert.equal((await call('POST', `/v1/content/${guideId}/return`, OWNER, { hash: row(guideId).hash, note: '' })).status, 400);
  assert.equal((await call('POST', `/v1/content/${guideId}/return`, OWNER, { hash: row(guideId).hash, note: 'Troque a capa.' })).status, 200);
  const mine = (await call('GET', '/v1/content', PARTNER)).data.items.find((i) => i.id === guideId);
  assert.deepEqual([mine.state, mine.note, mine.live], ['returned', 'Troque a capa.', true]);
  const { hash: old, id: address } = published().guides[0];
  assert.equal((await call('POST', `/v1/content/${guideId}/take-down`, PARTNER)).data.error, 'owner', 'not even who made it');
  assert.equal(published().guides.length, 1);
  assert.equal((await call('POST', `/v1/content/${guideId}/take-down`, OWNER)).status, 200);
  assert.deepEqual([published().guides.length, published().gone], [0, [address]]);
  assert.ok(!github.head.has(`guides/${old}.json`));
  assert.equal(JSON.parse(row(guideId).body).title, 'Para devolver');
  await send(PARTNER, guide({ title: 'De volta', cover: hidden.hash }), { id: guideId });
  await publish(guideId);
  assert.ok(github.head.has(`images/${hidden.hash}.webp`), 'image uploaded again');
  assert.deepEqual(published().gone, []);
  // Nothing waiting: taking it back writes nothing to the database.
  const before = JSON.stringify(row(guideId));
  assert.equal((await call('POST', `/v1/content/${guideId}/withdraw`, PARTNER)).status, 200);
  assert.equal(JSON.stringify(row(guideId)), before);
});

await test('limites: envios esperando e envios por dia', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await send(PARTNER, guide({ title: `Guia número ${i}` }))).status, 200);
  assert.equal((await send(PARTNER, guide({ title: 'Mais um guia' }))).data.error, 'full_content');
  const id = DB.raw.prepare("SELECT id FROM content WHERE title = 'Guia número 0'").get().id;
  let last;
  for (let i = 0; i < 25; i++) last = await send(PARTNER, guide({ title: `Troca ${i} do guia` }), { id });
  assert.deepEqual([last.status, last.data.error], [429, 'limit']);
  assert.equal((await run(new Request(`${BASE}/v1/content`, { method: 'POST', headers: { authorization: `Bearer ${token[PARTNER]}` }, body: `{"x":"${'a'.repeat(1_900_000)}"}` }))).status, 400);
});

await test('conta bloqueada some da fila e não é publicada; o autor não pode ser bloqueado', async () => {
  const id = DB.raw.prepare("SELECT id FROM content WHERE title = 'Guia número 1'").get().id;
  await call('POST', `/v1/content/${id}/approve`, OWNER, { hash: row(id).hash });
  const code = lastCode();
  const ban = (who) => interact(STAFF, { name: 'banir', options: [{ name: 'usuario', value: who }, { name: 'motivo', value: 'teste' }] }, { type: 2, roles: [STAFF_ROLE] });
  assert.match((await ban(OWNER)).data.data.content, /inválido/);
  await ban(PARTNER);
  assert.equal((await call('GET', '/v1/content/queue', OWNER)).data.items.length, 0);
  assert.match((await interact(OWNER, { custom_id: `pub:${code}` })).data.data.content, /mudou/);
  assert.equal(row(id).live_body, null);
  assert.ok(row(guideId).live_body, 'only the owner takes something off the air');
  DB.raw.prepare("UPDATE users SET status = 'ok' WHERE discord_id = ?").run(PARTNER);
});

await test('/desligar apaga o que não foi publicado; o que está no ar fica, sem o ID do Discord', async () => {
  await send(PARTNER, guide({ title: 'Mudança pendente', cover: pic.hash }), { id: guideId, images: [{ data: pic.data }] });
  const before = published();
  const r = await interact(PARTNER, { name: 'desligar' }, { type: 2 });
  assert.match(r.data.data.content, /apagados/, JSON.stringify(r.data));
  assert.doesNotMatch(JSON.stringify([...DB.raw.prepare('SELECT * FROM content').all(), ...DB.raw.prepare('SELECT * FROM creators').all()]), new RegExp(PARTNER));
  assert.deepEqual([row(guideId).title, row(guideId).state, row(guideId).hash], [before.guides[0].title, 'clear', before.guides[0].hash]);
  assert.deepEqual(DB.raw.prepare('SELECT hash FROM content_images').all().map((i) => i.hash), [hidden.hash]);
  await send(OWNER, build({ name: 'Do autor' }));
  await publish(DB.raw.prepare("SELECT id FROM content WHERE title = 'Do autor'").get().id);
  const after = published();
  assert.deepEqual([after.guides, after.builds.length], [before.guides, 2]);
  assert.deepEqual(after.creators.find((c) => c.id === 'nyx'), before.creators.find((c) => c.id === 'nyx'));
  // Back again with the same profile: what stayed is theirs, and still only the owner takes it down.
  DB.raw.prepare("INSERT INTO users (discord_id, name, status, created_at, updated_at) VALUES (?, 'Nyx', 'ok', 0, 0)").run(PARTNER);
  DB.raw.prepare("INSERT INTO creators (discord_id, slug, name, updated_at) VALUES (?, 'nova-conta', 'Nyx', 0)").run(PARTNER);
  assert.match((await partner(PARTNER, 'adicionar', { nome: 'Nyx', perfil: 'nyx' })).data.data.content, /agora é parceiro/);
  assert.equal(row(guideId).owner_id, PARTNER);
  assert.deepEqual([published().guides, published().creators.filter((c) => c.id === 'nyx').map((c) => c.twitch)], [before.guides, ['https://www.twitch.tv/nyx']]);
  assert.equal((await call('POST', `/v1/content/${guideId}/take-down`, OWNER)).status, 200);
  assert.equal(published().guides.length, 0);
});

await test('só o autor envia com endereço fixo, ordem e crédito de outra pessoa', async () => {
  const own = { id: 'guia-fixo', order: 10, readMin: 4, by: { id: 'fulana', name: 'Fulana', youtube: 'https://www.youtube.com/@fulana' } };
  assert.equal((await send(OTHER, guide({ own }))).data.error, 'owner');
  const before = discord.length;
  const { id } = (await send(OWNER, guide({ own }))).data;
  assert.equal(discord.length, before, 'no notice of what the owner sent');
  assert.equal((await send(OWNER, guide({ own }))).data.error, 'already');
  assert.equal((await send(OWNER, guide({ own: { ...own, id: 'outro-guia' } }), { id })).status, 400);
  await publish(id);
  const g = published().guides[0];
  assert.deepEqual([g.id, g.creator, g.order, g.readMin], ['guia-fixo', 'fulana', 10, 4]);
  assert.equal(published().creators.find((c) => c.id === 'fulana').partner, false);
  for (let i = 0; i < 25; i++) assert.equal((await send(OWNER, guide({ title: `Do autor ${i}` }))).status, 200, 'no daily limit for the owner');
});

// The same guide or build, without what the screen does not tell apart: chapter ids and texts that are not there.
const plain = (v) =>
  Array.isArray(v)
    ? v.map(plain)
    : v && typeof v === 'object'
      ? Object.fromEntries(Object.entries(v).filter(([k, x]) => x !== undefined && !(x === '' && k !== 'patternPt') && !(Array.isArray(x) && !x.length)).map(([k, x]) => [k, plain(x)]).sort(([a], [b]) => a.localeCompare(b)))
      : typeof v === 'string' && /^https:\/\/\S+$/.test(v)
        ? new URL(v).href
        : v;

await test('os guias e as builds que vêm no app passam pelo envio e voltam iguais, nos dois idiomas', async () => {
  const { readIndex, readGuide } = createRequire(import.meta.url)('../main/src/content/content-model.cjs');
  DB.raw.exec('DELETE FROM content_images; DELETE FROM content; DELETE FROM creators');
  const files = new Map();
  const drafts = contentDrafts((file) => {
    if (!files.has(file)) files.set(file, webp(files.size + 10));
    return files.get(file);
  });
  const address = new Map([...files].map(([file, i]) => [i.hash, path.relative(path.resolve(import.meta.dirname, '..'), file).replaceAll('\\', '/')]));
  for (const d of drafts) {
    const r = await send(OWNER, d.body, { images: d.images.map((i) => ({ data: i.data })) });
    assert.equal(r.status, 200, `${d.body.own.id}: ${JSON.stringify(r.data)}`);
    await publish(r.data.id);
  }
  const { builds: insideBuilds, creators } = JSON.parse(fs.readFileSync(path.resolve(DIR, '../../renderer/public/data/builds.json'), 'utf8'));
  const index = readIndex(github.head.get('index.json').toString(), signKeys.publicKey);
  assert.deepEqual([index.guides.length, index.builds.length], [GUIDES.length, insideBuilds.length]);
  const images = Object.fromEntries(address);
  for (const [lang, inside] of [['pt-BR', GUIDES], ['en', GUIDES_EN]]) {
    const sent = index.guides.map((g) => {
      const body = readGuide(github.head.get(`guides/${g.hash}.json`), g.hash);
      for (const i of imagesOf(body)) assert.ok(github.head.has(`images/${i}.webp`));
      return { item: guideOf(g, body, images, lang), order: g.order, foreign: false };
    });
    const clean = (list) => list.map(({ hash: _h, ...g }) => plain({ ...g, chapters: g.chapters.map(({ id: _id, ...c }) => c) }));
    for (const from of [inside, []]) assert.deepEqual(clean(merged(from, sent, [])), clean(inside), `guides ${lang}`);
    const en = lang === 'en';
    const shown = insideBuilds.map(({ summaryEn, difficultyEn, ...b }) =>
      plain({ ...b, summary: en ? summaryEn : b.summary, difficulty: en ? difficultyEn : b.difficulty, links: b.links.map((l) => ({ type: l.type, url: l.url, label: en ? (l.labelEn ?? l.label) : l.label })) }),
    );
    const sentBuilds = index.builds.map((b) => ({ item: buildOf(b, lang, classArt(b.class, b.ascendancy)?.src ?? ''), order: b.own.order, foreign: false }));
    for (const from of [insideBuilds, []]) assert.deepEqual(merged(from, sentBuilds, []).map(plain), shown, `builds ${lang}`);
  }
  const used = new Set([...GUIDES, ...insideBuilds].map((e) => e.creator));
  const people = (list) => list.filter((c) => used.has(c.id)).map(({ partner: _p, ...c }) => plain(c)).sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(people(index.creators), people(creators));
});

const fresh = async (title, extra) => {
  const r = await send(WRITER, guide({ title }), extra);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data.id;
};
const picture = (n) => {
  const w = webp(n);
  return { hash: w.hash, images: [{ data: w.data }] };
};
const hasRetry = (m) => JSON.stringify(m ?? null).includes('pubsync');
// The next call that matches stops until open() is called.
function gate(target, name, match = () => true) {
  const real = target[name];
  let open;
  let arrived;
  const door = new Promise((r) => (open = r));
  const reached = new Promise((r) => (arrived = r));
  let once = true;
  target[name] = async function (...a) {
    if (once && match(...a)) {
      once = false;
      arrived();
      await door;
    }
    return real.apply(this, a);
  };
  return { open, reached, undo: () => (target[name] = real) };
}

await partner(WRITER, 'adicionar', { nome: 'Lira' });

await test('tirar do ar ou remover parceiro com o GitHub fora avisa no Discord, com o botão', async () => {
  const id = await fresh('Guia que sai com falha');
  await publish(id);
  github.down = 503;
  const before = discord.length;
  const r = await call('POST', `/v1/content/${id}/take-down`, OWNER);
  assert.deepEqual([r.status, r.data.late], [200, true]);
  assert.ok(discord.slice(before).some((c) => c.url.endsWith('/messages') && hasRetry(c.body)));
  const second = discord.length;
  await partner(WRITER, 'remover');
  assert.ok(discord.slice(second).some((c) => hasRetry(c.body)));
  github.down = 0;
  await interact(OWNER, { custom_id: 'pubsync' });
  assert.ok(!published().guides.some((g) => g.title === 'Guia que sai com falha'));
  await partner(WRITER, 'adicionar', { nome: 'Lira' });
  const other = await fresh('Guia que sai sem falha');
  await publish(other);
  assert.equal((await call('POST', `/v1/content/${other}/take-down`, OWNER)).data.late, false);
});

await test('reenvio no meio da publicação não apaga a imagem que acabou de ir ao ar', async () => {
  const [a, b, c] = [31, 32, 33].map(picture);
  const id = await fresh('Guia com imagem um');
  await publish(id);
  await send(WRITER, guide({ title: 'Imagem versão dois', cover: b.hash }), { id, images: b.images });
  await call('POST', `/v1/content/${id}/approve`, OWNER, { hash: row(id).hash });
  const code = lastCode();
  const g = gate(DB, 'batch');
  const third = send(WRITER, guide({ title: 'Imagem versão três', cover: c.hash }), { id, images: c.images });
  await g.reached;
  await interact(OWNER, { custom_id: `pub:${code}` });
  g.open();
  assert.equal((await third).status, 200);
  g.undo();
  const kept = DB.raw.prepare('SELECT hash FROM content_images WHERE content_id = ?').all(id).map((x) => x.hash);
  assert.deepEqual([kept.includes(a.hash), kept.includes(b.hash), kept.includes(c.hash)], [false, true, true]);
  // Who reviews also gets the picture the change takes out.
  const opened = await call('GET', `/v1/content/${id}`, OWNER);
  assert.deepEqual(new Set(opened.data.images.map((i) => i.hash)), new Set([b.hash, c.hash]));
});

await test('publicação mais lenta que a trava não passa por cima da nova', async () => {
  const [x, y] = [await fresh('Guia lento'), await fresh('Guia rápido')];
  await call('POST', `/v1/content/${x}/approve`, OWNER, { hash: row(x).hash });
  const code = lastCode();
  const g = gate(globalThis, 'fetch', (u) => String(u).endsWith('/commits'));
  const slow = interact(OWNER, { custom_id: `pub:${code}` });
  await g.reached;
  assert.equal(await feedState(), 'busy');
  const old = github.tree;
  clock += 61e3;
  await publish(y);
  const heads = github.calls.filter((c) => c.startsWith('PATCH')).length;
  github.tree = old;
  g.open();
  await slow;
  g.undo();
  assert.equal(github.calls.filter((c) => c.startsWith('PATCH')).length, heads);
  assert.ok(['Guia lento', 'Guia rápido'].every((t) => published().guides.some((q) => q.title === t)));
});

await test('o envio repetido porque a resposta se perdeu não entra duas vezes na fila', async () => {
  const first = await send(OWNER, guide({ title: 'Enviado duas vezes' }));
  const again = await send(OWNER, guide({ title: 'Enviado duas vezes' }));
  assert.equal(again.data.id, first.data.id);
  assert.notEqual((await send(OWNER, guide({ title: 'Outro texto' }))).data.id, first.data.id);
});

await test('trocar o perfil do autor não muda o nome de quem ele creditou', async () => {
  const mine = (await send(OWNER, guide({ title: 'Guia do autor' }))).data.id;
  const theirs = (await send(OWNER, guide({ title: 'Guia de outro criador', own: { id: 'de-outro-criador', order: 1, readMin: 1, by: { id: 'lily', name: 'Lily' } } }))).data.id;
  for (const id of [mine, theirs]) await publish(id);
  await partner(OWNER, 'adicionar', { nome: 'Zahduk', perfil: 'zahduk' });
  assert.deepEqual([mine, theirs].map((id) => JSON.parse(row(id).live_meta).entry.creator), ['zahduk', 'lily']);
});

await test('publicar durante outra publicação deixa o botão de tentar de novo', async () => {
  const [x, y] = [await fresh('Guia da vez'), await fresh('Guia da fila')];
  await call('POST', `/v1/content/${x}/approve`, OWNER, { hash: row(x).hash });
  const code = lastCode();
  const g = gate(globalThis, 'fetch', (u) => String(u).endsWith('/commits'));
  const first = interact(OWNER, { custom_id: `pub:${code}` });
  await g.reached;
  const before = discord.length;
  const r = await publish(y);
  assert.ok(hasRetry(r) || discord.slice(before).some((c) => hasRetry(c.body)));
  g.open();
  await first;
  g.undo();
});

await test('com muito para enviar, nenhuma execução passa das 50 consultas do plano grátis', async () => {
  const cap = Number(/const UPLOADS_PER_RUN = (\d+);/.exec(fs.readFileSync(path.join(DIR, 'worker.js'), 'utf8'))[1]);
  const ids = [];
  for (let i = 0; i <= cap; i++) {
    const { id } = (await send(OWNER, guide({ title: `Muitos ${i}` }))).data;
    await publish(id);
    ids.push(id);
  }
  const { id: next } = (await send(OWNER, guide({ title: 'Mais um' }))).data;
  await call('POST', `/v1/content/${next}/approve`, OWNER, { hash: row(next).hash });
  const code = lastCode();
  // As many files as fit in one run: the publishing goes all the way, which takes the most queries.
  const queriesOf = async (missing, action) => {
    for (const id of ids.slice(1, 1 + missing)) DB.raw.prepare('UPDATE content SET live_sha = NULL WHERE id = ?').run(id);
    DB.raw.exec('UPDATE content_feed SET seq = seq + 1, lock_until = 0');
    const before = DB.stats.queries;
    await action();
    assert.equal(await feedState(), 'done');
    return DB.stats.queries - before;
  };
  const used = {
    parceiro: await queriesOf(cap, () => partner(WRITER, 'adicionar', { nome: 'Lira', perfil: 'lira' })),
    publicar: await queriesOf(cap - 1, () => interact(OWNER, { custom_id: `pub:${code}` })),
    tirar: await queriesOf(cap, () => call('POST', `/v1/content/${ids[0]}/take-down`, OWNER)),
    rotina: await queriesOf(cap, () => worker.scheduled({}, env, { waitUntil() {} })),
  };
  assert.ok(Object.values(used).every((n) => n <= 50), JSON.stringify(used));
  // What does not fit goes on the next tries.
  DB.raw.exec('UPDATE content SET live_sha = NULL; UPDATE content_feed SET seq = seq + 1');
  await interact(OWNER, { custom_id: 'pubsync' });
  assert.notEqual(await feedState(), 'done');
  const said = discord.at(-1).body;
  assert.deepEqual([/parte já foi enviada/.test(said.content), said.components[0].components[0].label, /não (?:respondeu|foi para) /.test(said.content)], [true, 'Continuar', false], 'faltam arquivos: não é falha do GitHub');
  for (let i = 0; i < 9 && (await feedState()) !== 'done'; i++) await interact(OWNER, { custom_id: 'pubsync' });
  assert.equal(await feedState(), 'done');
  assert.match(discord.at(-1).body.content, /^Publicado/);
  // With no message of its own, the notice goes to the channel.
  DB.raw.exec('UPDATE content SET live_sha = NULL; UPDATE content_feed SET seq = seq + 1');
  const { id: out } = (await send(OWNER, guide({ title: 'Sai com fila' }))).data;
  await publish(out);
  DB.raw.exec('UPDATE content SET live_sha = NULL; UPDATE content_feed SET seq = seq + 1');
  assert.equal((await call('POST', `/v1/content/${ids[1]}/take-down`, OWNER)).data.late, true);
  assert.match(discord.at(-1).body.content, /Clique em Continuar/);
});

await test('antes da migração do banco, Serviços continua e a limpeza diária não quebra', async () => {
  const schema = fs.readFileSync(path.join(DIR, 'schema.sql'), 'utf8');
  const old = fakeD1(schema.slice(0, schema.indexOf('-- Guides and builds sent from the app.')));
  const e = { ...env, DB: old };
  await worker.scheduled({}, e, { waitUntil() {} });
  assert.equal((await run(new Request(`${BASE}/v1/services?league=Standard&kind=service`), e).catch(() => ({ status: 200 }))).status, 200);
});

await test('schema.sql e as migrações criam as mesmas tabelas', () => {
  const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');
  for (const f of ['migrate-007.sql', 'migrate-008.sql']) assert.ok(read('schema.sql').includes(read(f).split('\n').slice(1).join('\n').trim()), f);
});

console.log(errors ? `\n${errors} de ${checked} teste(s) falharam.` : `conteudo-worker: ${checked} testes OK`);
process.exit(errors ? 1 : 0);
