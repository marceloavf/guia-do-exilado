'use strict';
// poe.ninja character page → the character's PoB export (one stage). Only what the page itself asks for: its rules forbid other requests.
const { buildFromPobText } = require('./import-paste.cjs');
const { gameIcon } = require('./follow-model.cjs');
const { pobXmlOf, withPobXml } = require('./pob-follow.cjs');

const COPY_LABEL = '\\bPoB\\b';
const isCharacterApi = (url) => String(url).includes('/api/protected/characters/');
const isModelUrl = (url) => /\/characters\/.+\/model\/\d+$/.test(String(url).split('?')[0]);

// The character as the page shows it: the PoB code of its copy button and the page's own data (only for the art; null when missed).
async function readCharacter(target, deps) {
  const { text, seen } = await deps.pageCopy('ninja', target.url, { label: COPY_LABEL, capture: isModelUrl, api: isCharacterApi, pick: (json) => json?.charModel ?? null });
  return { code: text, char: seen };
}

const arr = (v) => (Array.isArray(v) ? v : []);

// The character's own item and gem art, by lower-case name (magic items have no name: the full type line).
function ninjaIcons(char) {
  const items = new Map();
  const gems = new Map();
  const put = (map, key, icon) => {
    const url = gameIcon(icon);
    if (typeof key === 'string' && key && url && !map.has(key.toLowerCase())) map.set(key.toLowerCase(), url);
  };
  for (const it of [...arr(char?.items), ...arr(char?.flasks), ...arr(char?.jewels)]) {
    const d = it?.itemData;
    put(items, d?.name || d?.typeLine, d?.icon);
  }
  for (const skill of arr(char?.skills)) for (const g of arr(skill?.allGems)) put(gems, g?.name, g?.itemData?.icon);
  return { items, gems };
}

function withIcons(build, { items, gems }) {
  const gem = (g) => (gems.has(g.name.toLowerCase()) ? { ...g, icon: gems.get(g.name.toLowerCase()) } : g);
  const item = (i) => {
    const icon = items.get(i.name.toLowerCase()) ?? items.get(i.base.toLowerCase());
    return icon ? { ...i, icon } : i;
  };
  const stages = build.stages.map((s) => ({
    ...s,
    groups: s.groups.map((g) => ({ ...g, gems: g.gems.map(gem) })),
    items: s.items.map(item),
  }));
  return withPobXml({ ...build, stages }, pobXmlOf(build));
}

function buildFromNinja({ code, char }, opts = {}) {
  return withIcons(buildFromPobText(code, { ...opts, sourceKind: 'ninja' }), ninjaIcons(char));
}

async function importNinja(target, opts, deps) {
  return buildFromNinja(await readCharacter(target, deps), {
    ...opts,
    name: opts.name || target.character,
    sourceUrl: target.url,
  });
}

Object.assign(exports, { COPY_LABEL, isCharacterApi, isModelUrl, readCharacter, buildFromNinja, importNinja });
