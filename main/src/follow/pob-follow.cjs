'use strict';
// PoB2 build XML → followed build. Stages are the build's skill sets, trees and item sets matched by title.
const pobData = require('../pob/pob-build-data.cjs');
const model = require('./follow-model.cjs');
const { MAX_STAGES } = require('./follow-payloads.cjs');

// The PoB XML a build came from (not saved in the build file): with it the build is also the Upgrader's.
const pobXmls = new WeakMap();
function withPobXml(build, xml) {
  if (build && xml) pobXmls.set(build, xml);
  return build;
}
const pobXmlOf = (build) => (build && pobXmls.get(build)) || '';

function key(title) {
  return model.fold(model.cleanTitle(title)).replace(/[^a-z0-9]+/g, ' ').trim();
}

function groupsOf(skillSet) {
  return (skillSet?.groups || [])
    .filter((g) => !g.source)
    .map((g) => ({
      label: g.label,
      enabled: g.enabled,
      gems: g.gems.filter((x) => x.name).map((x) => ({ name: x.name, support: x.support, level: x.level, gameId: x.gemId || '' })),
    }))
    .filter((g) => g.gems.length);
}

function treeOf(spec) {
  if (!spec) return null;
  return { version: spec.treeVersion, classId: spec.classId, ascendClassId: spec.ascendClassId, nodes: spec.nodes, ...model.treeSets(spec) };
}

function itemsOf(set, byId) {
  if (!set) return [];
  const out = [];
  for (const [slotName, itemId] of Object.entries(set.slots)) {
    const slot = model.slotOf(slotName);
    const item = byId.get(itemId);
    if (slot && item) out.push({ slot, ...item });
  }
  return out;
}

// A row's start level: the source's own (Maxroll minLevel) or the one written in its title.
function rowLevel(row) {
  return Number.isInteger(row?.level) && row.level > 0 ? row.level : model.levelHints(row?.title).level;
}

// PoB2 joins the sets that share an id in braces into one loadout ("Leveling {1,2}" and "Act 1 {1}").
function linksOf(row) {
  const ids = /\{([a-z\d,]+)\}/i.exec(String(row.title || '').slice(0, 300));
  return ids ? ids[1].split(',').filter(Boolean) : [];
}

// One list drives the stages (the longest); the others join by PoB2 link, then by title, then by position when the counts match,
// then by start level; otherwise a stage keeps the previous stage's row. A list with a single entry is shared by every stage.
// Cut before pairing: every row is compared with every row of the other lists.
function pairStages(allSkills, allSpecs, allItems) {
  const [skillSets, specs, itemSets] = [allSkills, allSpecs, allItems].map((rows) => rows.slice(0, MAX_STAGES));
  const lists = [
    { kind: 'skills', rows: skillSets },
    { kind: 'tree', rows: specs },
    { kind: 'items', rows: itemSets },
  ];
  const lead = lists.reduce((a, b) => (b.rows.length > a.rows.length ? b : a));
  const [keyOf, levelOf] = [model.once((row) => key(row.title)), model.once(rowLevel)];
  const sameTitle = (a, b) => Boolean(keyOf(a)) && keyOf(a) === keyOf(b);
  const byLink = model.once((rows) => new Map(rows.flatMap((r) => linksOf(r).map((id) => [id, r]))));
  const used = new Set();
  const pick = (rows, row, index, prev) => {
    if (!rows.length) return null;
    if (rows.length === 1) return rows[0];
    const linked = linksOf(row).map((id) => byLink(rows).get(id)).filter(Boolean);
    if (linked.length) return linked.find((r) => !used.has(r)) ?? linked[0];
    const byTitle = rows.find((r) => sameTitle(r, row));
    if (byTitle) return byTitle;
    if (rows.length === lead.rows.length) return rows[index];
    const level = levelOf(row);
    if (level != null) {
      const below = rows.filter((r) => levelOf(r) != null && levelOf(r) <= level);
      if (below.length) return below.reduce((a, b) => (levelOf(b) >= levelOf(a) ? b : a));
    }
    if (prev) return prev;
    // First stage with no match: the first row no other stage claims by title (not the endgame one).
    return rows.find((r) => !lead.rows.some((l) => sameTitle(r, l))) ?? rows[0];
  };
  const out = [];
  lead.rows.forEach((row, index) => {
    const prev = out[index - 1];
    const stage = {
      title: row.title,
      skills: lead.kind === 'skills' ? row : pick(skillSets, row, index, prev?.skills),
      spec: lead.kind === 'tree' ? row : pick(specs, row, index, prev?.spec),
      itemSet: lead.kind === 'items' ? row : pick(itemSets, row, index, prev?.itemSet),
    };
    for (const r of [stage.skills, stage.spec, stage.itemSet]) used.add(r);
    out.push(stage);
  });
  return out;
}

// Each profile of a planner has its own stages: the profiles past the last stage kept are not read.
function stagesOfProfiles(profiles, read) {
  const out = [];
  for (let i = 0; i < profiles.length && out.length < MAX_STAGES; i++) out.push(...read(profiles[i], i));
  return out.slice(0, MAX_STAGES);
}

function buildFromPobXml(xml, opts = {}) {
  if (!pobData.isPobXml(xml)) throw new Error('Not a Path of Building build');
  const data = pobData.parseBuildData(xml);
  const items = pobData.parseItems(xml);
  const pairs = pairStages(data.skillSets, data.treeSpecs, items.sets);
  const [groups, tree, gear] = [model.once(groupsOf), model.once(treeOf), model.once((set) => itemsOf(set, items.byId))];
  const stages = pairs.map((p, i) =>
    model.makeStage({
      id: String(i + 1),
      title: p.title,
      groups: groups(p.skills),
      tree: tree(p.spec),
      items: gear(p.itemSet),
    }),
  );
  const build = model.makeBuild({
    id: opts.id,
    name: opts.name || data.meta.ascendClassName || data.meta.className,
    className: data.meta.className,
    ascendancy: data.meta.ascendClassName,
    sourceKind: opts.sourceKind || 'pob',
    sourceUrl: opts.sourceUrl,
    importedAt: opts.importedAt,
    notes: pobData.parseNotes(xml),
    stages,
  });
  return withPobXml(build, xml);
}


// A pasted character: its active set, or the item set and tree picked in the app. jewels = the ones in the tree and in items.
function activeStageFromPobXml(xml, itemSetId = '', treeSetId = '') {
  if (!pobData.isPobXml(xml)) throw new Error('Not a Path of Building build');
  const data = pobData.parseBuildData(xml);
  const items = pobData.parseItems(xml);
  const pick = (rows, id) => rows.find((r) => String(r.id) === id) ?? rows.find((r) => r.active) ?? rows[0] ?? null;
  const set = pick(items.sets, itemSetId);
  const spec = pick(data.treeSpecs, treeSetId);
  const stage = model.makeStage({
    id: 'character',
    title: '',
    groups: groupsOf(pick(data.skillSets, '')),
    tree: treeOf(spec),
    items: itemsOf(set, items.byId),
  });
  return { ...stage, jewels: jewelsOf(set, spec, items.byId), otherWeapons: otherWeaponsOf(set, items.byId) };
}

// Weapon sets 2 and 3, with PoB2's slot names: the engine tells which one the main skill uses.
function otherWeaponsOf(set, byId) {
  return Object.entries(set?.otherWeapons ?? {})
    .filter(([, itemId]) => byId.has(itemId))
    .map(([slotName, itemId]) => ({ slotName, item: byId.get(itemId) }));
}

function jewelsOf(set, spec, byId) {
  const inItems = Object.entries(set?.slots ?? {})
    .filter(([slotName]) => /Jewel Socket/i.test(slotName))
    .map(([slotName, itemId]) => ({ slotName, nodeId: null, itemId }));
  const inTree = (spec?.jewels ?? []).map((j) => ({ slotName: `Jewel ${j.nodeId}`, nodeId: j.nodeId, itemId: j.itemId }));
  return [...inItems, ...inTree]
    .filter((j) => byId.has(j.itemId))
    .map(({ slotName, nodeId, itemId }) => ({ slotName, nodeId, item: { slot: 'jewel', ...byId.get(itemId) } }));
}

Object.assign(exports, { buildFromPobXml, activeStageFromPobXml, pairStages, stagesOfProfiles, withPobXml, pobXmlOf });
