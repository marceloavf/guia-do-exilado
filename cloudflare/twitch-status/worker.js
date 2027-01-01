// Every 5 min (cron) reads GGG's public castle war file and keeps who took what in the "castles" branch of a separate status repo.
// Every 15 min asks Twitch if the channel is live and writes twitch.json to that repo.
// Once an hour it also starts the economy Action of that repo: GitHub skips most of its own scheduled runs.
// The app reads those files from GitHub only, so app users never hit this Worker (the free plan's 100k/day is account-wide).
// Dashboard secrets: TWITCH_CLIENT_ID, TWITCH_CLIENT_SECRET, GITHUB_TOKEN (fine-grained, status repo only: Contents and Actions read/write).
// Optional vars: STATUS_REPO, STATUS_BRANCH, TWITCH_CHANNEL.

const DEFAULT_CHANNEL = 'zahduk';
// A repo of its own, so a leaked token can only touch this one file.
const DEFAULT_REPO = 'zahduk/guia-do-exilado-status';
const DEFAULT_BRANCH = 'main';
const STATUS_FILE = 'twitch.json';
const ECONOMY_WORKFLOW = 'economy.yml';
const ECONOMY_BRANCH = 'actions';
// At minute 15 the exchange has already closed the last hour.
const ECONOMY_MINUTE = 15;
const TWITCH_EVERY_MIN = 15;
const REPO_RE = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
const BRANCH_RE = /^[A-Za-z0-9_./-]{1,100}$/;

class GitHubError extends Error {
  constructor(status) {
    super(`github HTTP ${status}`);
    this.status = status;
  }
}

function target(env) {
  const repo = env.STATUS_REPO || DEFAULT_REPO;
  const branch = env.STATUS_BRANCH || DEFAULT_BRANCH;
  if (!REPO_RE.test(repo) || !BRANCH_RE.test(branch) || branch.includes('..')) throw new Error('STATUS_REPO ou STATUS_BRANCH invalido');
  return { repo, branch };
}

let token = { value: '', expires: 0 };

async function getToken(env) {
  if (token.value && Date.now() < token.expires) return token.value;
  const res = await fetch('https://id.twitch.tv/oauth2/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.TWITCH_CLIENT_ID,
      client_secret: env.TWITCH_CLIENT_SECRET,
      grant_type: 'client_credentials',
    }),
  });
  if (!res.ok) throw new Error('token HTTP ' + res.status);
  const data = await res.json();
  if (!data.access_token) throw new Error('token sem access_token');
  token = { value: data.access_token, expires: Date.now() + Math.max(60, (data.expires_in || 3600) - 300) * 1000 };
  return token.value;
}

async function queryStatus(env) {
  const channel = (env.TWITCH_CHANNEL || DEFAULT_CHANNEL).toLowerCase().replace(/[^a-z0-9_]/g, '');
  const url = 'https://api.twitch.tv/helix/streams?user_login=' + encodeURIComponent(channel) + '&first=1';
  let res = await fetch(url, { headers: { 'Client-Id': env.TWITCH_CLIENT_ID, Authorization: 'Bearer ' + (await getToken(env)) } });
  if (res.status === 401) {
    token = { value: '', expires: 0 };
    res = await fetch(url, { headers: { 'Client-Id': env.TWITCH_CLIENT_ID, Authorization: 'Bearer ' + (await getToken(env)) } });
  }
  if (!res.ok) throw new Error('streams HTTP ' + res.status);
  const data = await res.json();
  const s = (data.data || []).find((x) => x && x.type === 'live');
  return {
    live: !!s,
    title: s ? String(s.title || '').slice(0, 140) : '',
    game: s ? String(s.game_name || '').slice(0, 80) : '',
    viewers: s ? Number(s.viewer_count) || 0 : 0,
    updated: new Date().toISOString(),
  };
}

async function github(env, repo, method, path, body, accept = 'application/vnd.github+json') {
  const res = await fetch(`https://api.github.com/repos/${repo}${path}`, {
    method,
    headers: {
      Authorization: 'Bearer ' + env.GITHUB_TOKEN,
      Accept: accept,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'guia-twitch-status',
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new GitHubError(res.status);
  if (accept.endsWith('.raw+json')) return res.text();
  return res.status === 204 ? null : res.json();
}

// One parentless commit, force-pushed: the branch never grows a history.
async function publish(env, status) {
  const { repo, branch } = target(env);
  const tree = await github(env, repo, 'POST', '/git/trees', {
    tree: [{ path: STATUS_FILE, mode: '100644', type: 'blob', content: JSON.stringify(status) + '\n' }],
  });
  const commit = await github(env, repo, 'POST', '/git/commits', { message: 'Twitch status', tree: tree.sha, parents: [] });
  await github(env, repo, 'PATCH', `/git/refs/heads/${branch}`, { sha: commit.sha, force: true });
}

// Starting it twice in one hour is harmless: a run only reads the hours it still misses.
async function startEconomy(env) {
  await github(env, target(env).repo, 'POST', `/actions/workflows/${ECONOMY_WORKFLOW}/dispatches`, { ref: ECONOMY_BRANCH });
}

// --- castle war history ---

const CASTLES_BRANCH = 'castles';
const CASTLES_API = 'https://web.poecdn.com/api/endgame-castles/';
const CASTLES_LEAGUES = ['Conquerors of Wraeclast', 'SSF Conquerors of Wraeclast', 'HC Conquerors of Wraeclast', 'HC SSF Conquerors of Wraeclast'];
// One league per run keeps each run inside the free plan's CPU limit: the main one every 10 minutes, the others every 30.
const CASTLES_TURNS = [0, 1, 0, 2, 0, 3];
const leagueAt = (scheduledTime) => CASTLES_LEAGUES[CASTLES_TURNS[Math.floor(new Date(scheduledTime).getUTCMinutes() / 5) % CASTLES_TURNS.length]];
const CASTLES_FACTIONS = ['Ezomyte', 'Maraketh', 'Karui'];
const CASTLES_VERSION = 1;
const NOBODY = -1;
const MAX_CASTLES = 2000;
const MAX_CHANGES = 20000;
// With no change, the file is still written this often, so the app can tell a quiet war from a stopped reader.
const CASTLES_BEAT_S = 60 * 60;
const seconds = (ms) => Math.floor(ms / 1000);
const leagueFile = (league) => league.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.json';

// One row per castle: { index, x, y, faction (-1 = destroyed), account, captured in seconds }. A wrong shape is refused whole.
function castleRows(json) {
  if (!json || !Array.isArray(json.data) || json.data.length > MAX_CASTLES) throw new Error('castles: unexpected shape');
  const rows = new Map();
  for (const c of json.data) {
    const faction = CASTLES_FACTIONS.indexOf(c?.faction);
    const captured = seconds(Date.parse(c?.captured));
    if (!Number.isInteger(c?.index) || c.index < 0 || faction < 0 || !Number.isFinite(captured) || !Number.isFinite(c.block_x) || !Number.isFinite(c.block_y)) continue;
    const flags = Array.isArray(c.flags) ? c.flags : Object.keys(c.flags ?? {}).filter((k) => c.flags[k]);
    const destroyed = flags.some((f) => /^destroyed$/i.test(f));
    const account = typeof c.account === 'string' && c.account.length <= 64 && !/[\u0000-\u001f\u007f]/.test(c.account) ? c.account.trim() : '';
    if (!rows.has(c.index)) rows.set(c.index, { index: c.index, x: c.block_x, y: c.block_y, faction: destroyed ? NOBODY : faction, account: destroyed ? '' : account, captured });
  }
  if (json.data.length && !rows.size) throw new Error('castles: no valid row');
  return [...rows.values()];
}

// history: { v, league, start, updated, source, accounts: [name], places: [[index, x, y]], base: [[index, faction, account, captured]], changes: [[time, index, faction, account]] }
// base = who held each castle at `start`; changes = every new owner since then. Times in seconds (source = the reply's own date), accounts by position in the list.
function startHistory(league, rows, now, source = now) {
  const h = { v: CASTLES_VERSION, league, start: now, updated: now, source, accounts: [], places: [], base: [], changes: [] };
  const id = accountIds(h);
  for (const c of rows) {
    h.places.push([c.index, c.x, c.y]);
    h.base.push([c.index, c.faction, id(c.account), Math.min(c.captured, now)]);
  }
  return h;
}

function accountIds(h) {
  const at = new Map(h.accounts.map((a, i) => [a, i]));
  return (name) => {
    if (!at.has(name)) at.set(name, h.accounts.push(name) - 1);
    return at.get(name);
  };
}

// Adds what changed since the last reading; returns how many changes. A castle missing from one reply is left as it was.
function addReading(h, rows, now, source = now) {
  // An older cached copy would give castles back to their old owners.
  if (source < h.source) return 0;
  const owner = new Map(h.base.map(([index, faction, account, at]) => [index, { faction, account, at }]));
  for (const [at, index, faction, account] of h.changes) owner.set(index, { faction, account, at });
  const placed = new Set(h.places.map(([index]) => index));
  const id = accountIds(h);
  const fresh = [];
  for (const c of rows) {
    if (!placed.has(c.index)) h.places.push([c.index, c.x, c.y]);
    const old = owner.get(c.index);
    if (old && old.faction === c.faction && h.accounts[old.account] === c.account) continue;
    // The reply says when the castle fell; a destroyed one keeps the date of its last capture, so it is dated by the reading.
    const at = c.faction !== NOBODY && c.captured <= now && c.captured > (old?.at ?? 0) ? c.captured : now;
    fresh.push([at, c.index, c.faction, id(c.account)]);
  }
  h.changes.push(...fresh.sort((a, b) => a[0] - b[0]));
  h.updated = now;
  h.source = source;
  foldOldest(h);
  return fresh.length;
}

// Very long league: the oldest changes become the new starting point.
function foldOldest(h) {
  const extra = h.changes.length - MAX_CHANGES;
  if (extra <= 0) return;
  const base = new Map(h.base.map((b) => [b[0], b]));
  for (const [at, index, faction, account] of h.changes.splice(0, extra)) {
    base.set(index, [index, faction, account, at]);
    h.start = at;
  }
  h.base = [...base.values()];
}

// A file that exists but cannot be read stops the league: weeks of history are never replaced by an empty one.
function readHistory(text, league) {
  const h = JSON.parse(text);
  if (h?.v !== CASTLES_VERSION || h.league !== league || ![h.accounts, h.places, h.base, h.changes].every(Array.isArray)) throw new Error('castles: history file has an unexpected shape');
  return h;
}

async function readLeague(env, repo, league, entry, now) {
  const res = await fetch(CASTLES_API + encodeURIComponent(league), { headers: { 'User-Agent': 'GuiaDoExilado', Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
  // The league has no castle war.
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('castles HTTP ' + res.status);
  const json = await res.json();
  const rows = castleRows(json);
  // A date in the future would make every later reading look old.
  const source = Math.min(seconds(Date.parse(json.meta?.last_update)) || now, now);
  if (!entry) return rows.length ? JSON.stringify(startHistory(league, rows, now, source)) : null;
  const h = readHistory(await github(env, repo, 'GET', `/git/blobs/${entry.sha}`, undefined, 'application/vnd.github.raw+json'), league);
  const last = h.updated;
  const changed = addReading(h, rows, now, source);
  return changed || h.updated - last >= CASTLES_BEAT_S ? JSON.stringify(h) : null;
}

// The branch is one parentless commit; leagues that did not change keep the file they had.
async function updateCastles(env, now = seconds(Date.now()), leagues = CASTLES_LEAGUES) {
  const { repo } = target(env);
  let files = [];
  try {
    files = (await github(env, repo, 'GET', `/git/trees/${CASTLES_BRANCH}`)).tree.filter((f) => f.type === 'blob');
  } catch (err) {
    if (!(err instanceof GitHubError && err.status === 404)) throw err;
  }
  const exists = files.length > 0;
  const tree = new Map(files.map((f) => [f.path, { path: f.path, mode: '100644', type: 'blob', sha: f.sha }]));
  const results = await Promise.allSettled(leagues.map((league) => readLeague(env, repo, league, tree.get(leagueFile(league)), now)));
  let written = 0;
  results.forEach((r, i) => {
    if (r.status !== 'fulfilled' || !r.value) return;
    const path = leagueFile(leagues[i]);
    tree.set(path, { path, mode: '100644', type: 'blob', content: r.value });
    written++;
  });
  if (written) {
    const made = await github(env, repo, 'POST', '/git/trees', { tree: [...tree.values()] });
    const commit = await github(env, repo, 'POST', '/git/commits', { message: 'Castle war', tree: made.sha, parents: [] });
    if (exists) await github(env, repo, 'PATCH', `/git/refs/heads/${CASTLES_BRANCH}`, { sha: commit.sha, force: true });
    else await github(env, repo, 'POST', '/git/refs', { ref: `refs/heads/${CASTLES_BRANCH}`, sha: commit.sha });
  }
  const failed = results.find((r) => r.status === 'rejected');
  if (failed) throw failed.reason;
}

const isEconomyTime = (scheduledTime) => new Date(scheduledTime).getUTCMinutes() === ECONOMY_MINUTE;
const isTwitchTime = (scheduledTime) => new Date(scheduledTime).getUTCMinutes() % TWITCH_EVERY_MIN === 0;

const reasonOf = (err) => (err instanceof GitHubError ? err.status : 'network');

async function updateTwitch(env) {
  if (!env.TWITCH_CLIENT_ID || !env.TWITCH_CLIENT_SECRET) throw new Error('segredos nao configurados');
  const status = await queryStatus(env);
  try {
    await publish(env, status);
  } catch (err) {
    // Shows in the Worker's logs; 401/403 usually means the token expired or lost access to the repo.
    console.error(`twitch status: GitHub write failed (${reasonOf(err)})`);
    throw err;
  }
}

async function updateEconomy(env) {
  try {
    await startEconomy(env);
  } catch (err) {
    // 403 = the token has no Actions permission; 404/422 = the workflow is missing or switched off.
    console.error(`economy: could not start the Action (${reasonOf(err)})`);
    throw err;
  }
}

async function recordCastles(env, league) {
  try {
    await updateCastles(env, undefined, [league]);
  } catch (err) {
    console.error(`castles: reading not saved (${err instanceof GitHubError ? 'github ' + err.status : String(err?.message ?? err).slice(0, 80)})`);
    throw err;
  }
}

export default {
  // The public URL is switched off; answer nothing so re-enabling it can't become a per-user poll again.
  async fetch() {
    return new Response('Not found', { status: 404 });
  },

  async scheduled(event, env) {
    if (!env.GITHUB_TOKEN) throw new Error('segredos nao configurados');
    // Apart from each other: Twitch being down must not hold the economy or the castles, nor the other way around.
    const jobs = [];
    if (isTwitchTime(event.scheduledTime)) jobs.push(updateTwitch(env));
    if (isEconomyTime(event.scheduledTime)) jobs.push(updateEconomy(env));
    const done = await Promise.allSettled(jobs);
    // Last: a run stopped by the CPU limit here has already saved the other two.
    done.push(...(await Promise.allSettled([recordCastles(env, leagueAt(event.scheduledTime))])));
    const failed = done.find((r) => r.status === 'rejected');
    if (failed) throw failed.reason;
  },
};

export { queryStatus, publish, startEconomy, castleRows, startHistory, addReading, foldOldest, readHistory, updateCastles };
