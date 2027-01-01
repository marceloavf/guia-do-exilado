'use strict';
// The areas played in the character's last completed level, read from the end of Client.txt backwards.
const fs = require('node:fs');
const { parseLine } = require('./log-watcher.cjs');

const CHUNK = 1024 * 1024;
// A level that takes more log than this is not looked for.
const MAX_BYTES = 256 * 1024 * 1024;
const MARKS = ['] Generating level ', '] : ', '] connected to ', '***** LOG FILE OPENING'];

const timeOf = (time) => (time ? Date.parse(time.replaceAll('/', '-').replace(' ', 'T')) : NaN);
const lineAt = (text, i) => {
  const start = text.lastIndexOf('\n', i) + 1;
  const end = text.indexOf('\n', i);
  return { start, line: text.slice(start, end < 0 ? text.length : end).trimEnd() };
};

// Events of a piece of the log, the newest first. Only the lines with a mark are read.
function eventsOf(text, from) {
  const found = new Map();
  for (const mark of MARKS) {
    for (let i = text.indexOf(mark); i >= 0; i = text.indexOf(mark, i + mark.length)) {
      const { start, line } = lineAt(text, i);
      if (start < from || found.has(start)) continue;
      const ev = parseLine(line);
      if (!ev || !['area', 'level', 'login'].includes(ev.type)) continue;
      // The game was closed some time before: the last line it wrote says when.
      const before = ev.type === 'login' && start > 1 ? /^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}/.exec(lineAt(text, start - 2).line)?.[0] : null;
      found.set(start, { ...ev, at: timeOf(before ?? ev.time) });
    }
  }
  return [...found].sort((a, b) => b[0] - a[0]).map(([, ev]) => ev);
}

async function readAt(fh, start, len) {
  const buf = Buffer.alloc(len);
  const { bytesRead } = await fh.read(buf, 0, len, start);
  return buf.subarray(0, bytesRead);
}

// Newest first, from `size` down to `floor`; stops when `visit` returns true.
async function walkBack(fh, size, floor, visit) {
  let end = size;
  let rest = Buffer.alloc(0);
  while (end > floor) {
    const start = Math.max(floor, end - CHUNK);
    const buf = Buffer.concat([await readAt(fh, start, end - start), rest]);
    // The first line can have its start in the piece before, and the next one needs the time of the line above it: both wait.
    const first = start > floor ? buf.indexOf(10) + 1 : 0;
    const second = start > floor ? first && buf.indexOf(10, first) + 1 : 0;
    const waits = start > floor && !second;
    rest = buf.subarray(0, waits ? buf.length : second);
    if (!waits) for (const ev of eventsOf(buf.toString('utf8', first), second ? 1 : 0)) if (visit(ev)) return;
    end = start;
  }
}

async function readLastLevel(file, character) {
  const name = character.toLowerCase();
  const fh = await fs.promises.open(file, 'r');
  try {
    const { size } = await fh.stat();
    let done = null;
    let from = null;
    let next = NaN;
    let started = null;
    const areas = [];
    const played = (ev, start) => ({ areaId: ev.areaId, seed: ev.seed ?? '', secs: next > start ? Math.round((next - start) / 1000) : 0 });
    await walkBack(fh, size, Math.max(0, size - MAX_BYTES), (ev) => {
      const own = ev.type === 'level' && ev.character.toLowerCase() === name;
      if (!done) {
        if (own) [done, next] = [ev, ev.at];
        return false;
      }
      if (from) {
        if (ev.type === 'area') started = played(ev, from.at);
        return ev.type === 'area' || ev.type === 'login';
      }
      if (own) from = ev;
      else if (ev.type === 'area') {
        areas.push(played(ev, ev.at));
        next = ev.at;
      } else if (ev.type === 'login') next = ev.at;
      return false;
    });
    // A level missing in between (another PC, a log that was deleted) would add up two levels.
    const complete = done && from && from.level === done.level - 1;
    return { size, data: complete ? { level: from.level, started, areas: areas.reverse() } : null };
  } finally {
    await fh.close();
  }
}

// Whether the character leveled in the part written since the last reading.
async function leveledSince(file, character, since) {
  const fh = await fs.promises.open(file, 'r');
  try {
    const { size } = await fh.stat();
    if (size < since) return true;
    let hit = false;
    await walkBack(fh, size, since, (ev) => (hit ||= ev.type === 'level' && ev.character.toLowerCase() === character.toLowerCase()));
    return hit;
  } finally {
    await fh.close();
  }
}

let last = null;
let queue = Promise.resolve();

async function read(file, character) {
  const key = `${file}|${character}`;
  if (last?.key !== key || (await leveledSince(file, character, last.size))) last = { key, ...(await readLastLevel(file, character)) };
  return last.data;
}

// One reading at a time: the log can have hundreds of MB.
function lastLevel(file, character) {
  if (!file || !character) return Promise.resolve(null);
  const run = queue.then(() => read(file, character));
  queue = run.catch(() => undefined);
  return run;
}

module.exports = { lastLevel };
