// Cloudflare Worker of the live badge, the castle war history and the hourly economy (cloudflare/twitch-status/worker.js), with a fake network.
// Usage: node --no-warnings scripts/test-twitch-worker.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync(new URL('../cloudflare/twitch-status/worker.js', import.meta.url), 'utf8');
const env = { TWITCH_CLIENT_ID: 'id', TWITCH_CLIENT_SECRET: 'secret', GITHUB_TOKEN: 'gh' };
const at = (hhmm) => ({ scheduledTime: Date.parse(`2026-12-22T${hhmm}:00Z`) });
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const realFetch = globalThis.fetch;
const realError = console.error;
let copy = 0;

// Runs one cron tick on a fresh copy of the Worker (it keeps the Twitch token in memory). fail = { 'part of the url': status }.
async function tick(event, { vars = env, fail = {} } = {}) {
  const worker = (await import(`data:text/javascript,${encodeURIComponent(`${source}\n// ${copy++}`)}`)).default;
  const calls = [];
  const logs = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method ?? 'GET', auth: init.headers?.Authorization, body: init.body });
    const broken = Object.keys(fail).find((part) => String(url).includes(part));
    if (broken) return json({ message: 'no' }, fail[broken]);
    if (url.includes('id.twitch.tv')) return json({ access_token: 'tw', expires_in: 3600 });
    if (url.includes('api.twitch.tv')) return json({ data: [{ type: 'live', title: 'x', game_name: 'PoE 2', viewer_count: 3 }] });
    if (url.includes('/dispatches')) return new Response(null, { status: 204 });
    if (url.includes('web.poecdn.com')) return json({}, 404);
    if (url.includes('/git/trees/castles')) return json({ tree: [] });
    return json({ sha: 'abc' });
  };
  console.error = (line) => logs.push(line);
  let error = null;
  try {
    await worker.scheduled(event, vars);
  } catch (err) {
    error = err;
  } finally {
    globalThis.fetch = realFetch;
    console.error = realError;
  }
  return { error, logs, dispatches: calls.filter((c) => c.url.includes('/dispatches')), read: calls.filter((c) => c.url.includes('web.poecdn.com')).map((c) => decodeURIComponent(c.url.split('/').pop())), order: calls.map((c) => c.url), published: calls.some((c) => c.method === 'PATCH' && c.url.endsWith('/heads/main')) };
}

let count = 0;
async function test(name, fn) {
  try {
    await fn();
    count++;
  } catch (err) {
    process.exitCode = 1;
    console.error(`ERRO: ${name}\n  ${err.message}`);
  }
}

await test('minuto 15: grava o selo e chama a Action da economia uma vez', async () => {
  const r = await tick(at('07:15'));
  assert.equal(r.error, null);
  assert.equal(r.published, true);
  assert.equal(r.dispatches.length, 1);
  const [d] = r.dispatches;
  assert.equal(d.url, 'https://api.github.com/repos/zahduk/guia-do-exilado-status/actions/workflows/economy.yml/dispatches');
  assert.deepEqual([d.method, d.auth, JSON.parse(d.body)], ['POST', 'Bearer gh', { ref: 'actions' }]);
});

await test('24 horas de cron: 96 rodadas, 24 chamadas da economia', async () => {
  let n = 0;
  for (let i = 0; i < 96; i++) n += (await tick({ scheduledTime: Date.parse('2026-12-22T00:00:00Z') + i * 15 * 60_000 })).dispatches.length;
  assert.equal(n, 24);
});

await test('minutos 0, 30 e 45: só o selo', async () => {
  for (const t of ['07:00', '07:30', '07:45']) {
    const r = await tick(at(t));
    assert.deepEqual([r.error, r.published, r.dispatches.length], [null, true, 0], t);
  }
});

await test('Twitch fora do ar: a economia roda mesmo assim e o erro aparece', async () => {
  const r = await tick(at('07:15'), { fail: { 'api.twitch.tv': 503 } });
  assert.equal(r.dispatches.length, 1);
  assert.match(r.error.message, /streams HTTP 503/);
  assert.equal(r.published, false);
});

await test('chave sem permissão de Actions: o selo é gravado e o log diz o motivo', async () => {
  const r = await tick(at('07:15'), { fail: { '/dispatches': 403 } });
  assert.equal(r.published, true);
  assert.deepEqual(r.logs, ['economy: could not start the Action (403)']);
  assert.equal(r.error.status, 403);
});

await test('GitHub negando a gravação: a economia ainda é chamada', async () => {
  const r = await tick(at('07:15'), { fail: { '/git/trees': 401 } });
  assert.equal(r.dispatches.length, 1);
  assert.deepEqual([...r.logs].sort(), ['castles: reading not saved (github 401)', 'twitch status: GitHub write failed (401)']);
});

await test('sem os segredos: sem a chave do GitHub nada é chamado; sem a Twitch, só a economia', async () => {
  const none = await tick(at('07:15'), { vars: {} });
  assert.deepEqual([none.dispatches.length, none.published, !!none.error], [0, false, true]);
  const noTwitch = await tick(at('07:15'), { vars: { GITHUB_TOKEN: 'gh' } });
  assert.deepEqual([noTwitch.dispatches.length, noTwitch.published, !!noTwitch.error], [1, false, true]);
});

await test('o segredo nunca aparece no log nem no erro', async () => {
  const r = await tick(at('07:15'), { vars: { ...env, GITHUB_TOKEN: 'TOKEN-SECRETO' }, fail: { 'api.github.com': 403 } });
  assert.ok(!JSON.stringify([r.logs, r.error?.message]).includes('TOKEN-SECRETO'));
});

await test('cron de 5 em 5 minutos: castelos sempre, selo só de 15 em 15', async () => {
  for (const [t, live] of [['07:05', false], ['07:10', false], ['07:15', true], ['07:20', false]]) assert.equal((await tick(at(t))).published, live, t);
});

await test('castelos: uma liga por rodada, a principal a cada 10 minutos, e só depois do selo e da economia', async () => {
  const seen = [];
  for (let m = 0; m < 60; m += 5) seen.push(...(await tick(at(`07:${String(m).padStart(2, '0')}`))).read);
  const n = (l) => seen.filter((x) => x === l).length;
  assert.deepEqual([seen.length, n('Conquerors of Wraeclast'), n('SSF Conquerors of Wraeclast'), n('HC Conquerors of Wraeclast'), n('HC SSF Conquerors of Wraeclast')], [12, 6, 2, 2, 2]);
  const { order } = await tick(at('07:15'));
  const first = order.findIndex((u) => u.includes('web.poecdn.com'));
  assert.ok(first > order.findIndex((u) => u.endsWith('/heads/main')) && first > order.findIndex((u) => u.includes('/dispatches')));
});

await test('GGG fora do ar: o selo e a economia continuam', async () => {
  const r = await tick(at('07:15'), { fail: { 'web.poecdn.com': 503 } });
  assert.deepEqual([r.published, r.dispatches.length, r.logs], [true, 1, ['castles: reading not saved (castles HTTP 503)']]);
});

const war = await import(`data:text/javascript,${encodeURIComponent(source)}`);
const T0 = Date.parse('2026-12-28T06:00:00Z') / 1000;
const iso = (s) => new Date(s * 1000).toISOString();
const row = (index, faction, account, captured, extra = {}) => ({ index, block_x: index, block_y: -index, faction, account, captured: iso(captured), relative_strength: 1, commanders: 1, adjacent_castle_indices: [], flags: {}, ...extra });
const reply = (at, rows) => ({ data: rows, meta: { last_update: iso(at) } });
const read = (h, at, rows, source = at) => war.addReading(h, war.castleRows({ data: rows }), at, source);

await test('castelos: começo guarda os donos; depois só o que mudou, na hora em que caiu', () => {
  const h = war.startHistory('L', war.castleRows({ data: [row(1, 'Ezomyte', 'A#1', T0 - 900), row(2, 'Karui', 'B#2', T0 - 500)] }), T0);
  assert.deepEqual([h.accounts, h.places, h.base, h.changes], [['A#1', 'B#2'], [[1, 1, -1], [2, 2, -2]], [[1, 0, 0, T0 - 900], [2, 2, 1, T0 - 500]], []]);
  assert.equal(read(h, T0 + 300, [row(1, 'Ezomyte', 'A#1', T0 - 900), row(2, 'Karui', 'B#2', T0 - 500)]), 0);
  assert.equal(read(h, T0 + 600, [row(1, 'Maraketh', 'C#3', T0 + 480), row(2, 'Ezomyte', 'A#1', T0 + 400)]), 2);
  assert.deepEqual(h.changes, [[T0 + 400, 2, 0, 0], [T0 + 480, 1, 1, 2]]);
  assert.equal(h.updated, T0 + 600);
});

await test('castelos: cópia antiga do site não devolve castelo ao dono antigo', () => {
  const old = [row(1, 'Ezomyte', 'A#1', T0 - 900)];
  const h = war.startHistory('L', war.castleRows({ data: old }), T0);
  read(h, T0 + 300, [row(1, 'Karui', 'B#2', T0 + 200)]);
  assert.equal(read(h, T0 + 600, old, T0), 0);
  assert.equal(h.changes.length, 1);
});

await test('castelos: destruído vira sem dono, e some da resposta fica como estava', () => {
  const h = war.startHistory('L', war.castleRows({ data: [row(1, 'Ezomyte', 'A#1', T0 - 900), row(2, 'Karui', 'B#2', T0 - 500)] }), T0);
  assert.equal(read(h, T0 + 300, [row(1, 'Ezomyte', 'A#1', T0 - 900, { flags: { Destroyed: true } })]), 1);
  assert.deepEqual(h.changes[0].slice(0, 3), [T0 + 300, 1, -1]);
  assert.equal(read(h, T0 + 600, [row(1, 'Ezomyte', 'A#1', T0 - 900, { flags: ['Destroyed'] }), row(9, 'Karui', 'B#2', T0 + 500)]), 1);
  assert.deepEqual(h.places.at(-1), [9, 9, -9]);
});

await test('castelos: linha ruim sai, formato errado é recusado inteiro', () => {
  assert.deepEqual(war.castleRows({ data: [row(1, 'Vaal', 'A#1', T0), row(2, 'Karui', 'x\u0000y', T0), row(3, 'Karui', 'B#2', T0, { block_x: null })] }).map((c) => [c.index, c.account]), [[2, '']]);
  for (const bad of [null, {}, { data: {} }, { data: [{}] }]) assert.throws(() => war.castleRows(bad));
  for (const bad of ['', '{}', '{"v":2}', JSON.stringify({ v: 1, league: 'M', accounts: [], places: [], base: [], changes: [] })]) assert.throws(() => war.readHistory(bad, 'L'));
});

await test('castelos: liga muito longa dobra as trocas mais antigas no começo', () => {
  const h = war.startHistory('L', war.castleRows({ data: [row(1, 'Ezomyte', 'A#1', T0 - 900)] }), T0);
  h.accounts.push('B#2');
  for (let i = 0; i < 20003; i++) h.changes.push([T0 + i + 1, 1, i % 2 ? 0 : 2, i % 2 ? 0 : 1]);
  war.foldOldest(h);
  assert.deepEqual([h.changes.length, h.start, h.base], [20000, T0 + 3, [[1, 2, 1, T0 + 3]]]);
});

// A small GitHub in memory: trees, blobs and the branch.
function fakeGitHub(replies) {
  const blobs = new Map();
  const trees = new Map();
  const commits = new Map();
  let head = null;
  let n = 0;
  const writes = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith('https://web.poecdn.com/')) {
      const r = replies[decodeURIComponent(u.split('/').pop())];
      return r === undefined ? json({}, 404) : typeof r === 'number' ? json({}, r) : json(r);
    }
    const method = init.method ?? 'GET';
    if (method !== 'GET') writes.push(`${method} ${u.split('/git/')[1]}`);
    if (u.endsWith('/git/trees/castles')) return head ? json({ tree: trees.get(commits.get(head)) }) : json({}, 404);
    if (u.includes('/git/blobs/')) return new Response(blobs.get(u.split('/').pop()));
    const body = JSON.parse(init.body);
    const sha = `s${++n}`;
    if (u.endsWith('/git/trees')) {
      trees.set(sha, body.tree.map((f) => {
        const id = f.sha ?? `b${++n}`;
        if (f.content !== undefined) blobs.set(id, f.content);
        return { path: f.path, type: 'blob', sha: id };
      }));
    } else if (u.endsWith('/git/commits')) {
      assert.deepEqual(body.parents, []);
      commits.set(sha, body.tree);
    } else head = body.sha;
    return json({ sha });
  };
  const file = (path) => {
    const f = head && trees.get(commits.get(head)).find((x) => x.path === path);
    return f ? JSON.parse(blobs.get(f.sha)) : null;
  };
  return { file, writes, blobs, paths: () => trees.get(commits.get(head)).map((f) => f.path) };
}

const TRADE = 'Conquerors of Wraeclast';
await test('castelos: cria o ramo, regrava só com mudança e mantém as outras ligas', async () => {
  const replies = { [TRADE]: reply(T0, [row(1, 'Ezomyte', 'A#1', T0 - 900)]), [`HC ${TRADE}`]: reply(T0, [row(1, 'Karui', 'H#1', T0 - 900)]) };
  const gh = fakeGitHub(replies);
  try {
    await war.updateCastles(env, T0);
    assert.deepEqual(gh.writes, ['POST trees', 'POST commits', 'POST refs']);
    assert.deepEqual(gh.paths(), ['conquerors-of-wraeclast.json', 'hc-conquerors-of-wraeclast.json']);
    gh.writes.length = 0;
    await war.updateCastles(env, T0 + 300);
    assert.deepEqual(gh.writes, [], 'nada mudou, nada gravado');
    replies[TRADE] = reply(T0 + 600, [row(1, 'Karui', 'B#2', T0 + 500)]);
    replies[`HC ${TRADE}`] = 503;
    await assert.rejects(war.updateCastles(env, T0 + 600), /503/);
    assert.deepEqual(gh.writes, ['POST trees', 'POST commits', 'PATCH refs/heads/castles']);
    assert.deepEqual(gh.file('conquerors-of-wraeclast.json').changes, [[T0 + 500, 1, 2, 1]]);
    assert.equal(gh.file('hc-conquerors-of-wraeclast.json').base.length, 1, 'a liga que falhou fica como estava');
    gh.writes.length = 0;
    delete replies[`HC ${TRADE}`];
    replies[TRADE] = reply(T0 + 4300, [row(1, 'Karui', 'B#2', T0 + 500)]);
    await war.updateCastles(env, T0 + 4300);
    assert.equal(gh.file('conquerors-of-wraeclast.json').updated, T0 + 4300, 'uma vez por hora grava mesmo sem mudança');
  } finally {
    globalThis.fetch = realFetch;
  }
});

await test('castelos: data no futuro numa resposta não trava as próximas leituras', async () => {
  const replies = { [TRADE]: reply(T0, [row(1, 'Ezomyte', 'A#1', T0 - 900)]) };
  const gh = fakeGitHub(replies);
  try {
    await war.updateCastles(env, T0);
    replies[TRADE] = reply(T0 + 365 * 86400, [row(1, 'Karui', 'B#2', T0 + 200)]);
    await war.updateCastles(env, T0 + 300);
    replies[TRADE] = reply(T0 + 600, [row(1, 'Maraketh', 'C#3', T0 + 500)]);
    await war.updateCastles(env, T0 + 600);
    assert.equal(gh.file('conquerors-of-wraeclast.json').changes.length, 2);
  } finally {
    globalThis.fetch = realFetch;
  }
});

await test('castelos: arquivo estragado no GitHub não é trocado por um vazio', async () => {
  const replies = { [TRADE]: reply(T0, [row(1, 'Ezomyte', 'A#1', T0 - 900)]) };
  const gh = fakeGitHub(replies);
  try {
    await war.updateCastles(env, T0);
    for (const k of gh.blobs.keys()) gh.blobs.set(k, '{"v":1');
    gh.writes.length = 0;
    await assert.rejects(war.updateCastles(env, T0 + 300));
    assert.deepEqual(gh.writes, []);
  } finally {
    globalThis.fetch = realFetch;
  }
});

if (!process.exitCode) console.log(`Worker da live, dos castelos e da economia: ${count} testes OK`);
