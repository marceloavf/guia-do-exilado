'use strict';
// What is new between two saves of the same PoB2 file.
const crypto = require('node:crypto');
const { parseBuildData, parseItems } = require('../pob/pob-build-data.cjs');

// Every set of the file, because the character may be in one that is not the active one. PoB2 gives new ids to the items it
// imports and writes the slots in any order.
function partsOf(xml) {
  const { skillSets, treeSpecs } = parseBuildData(xml);
  const { sets, byId } = parseItems(xml);
  // A short mark of each item: the same one can be in many sets.
  const marks = new Map([...byId].map(([id, item]) => [id, crypto.createHash('sha256').update(JSON.stringify(item)).digest('hex')]));
  const inSlots = (slots) => Object.entries(slots).map(([slot, id]) => [slot, marks.get(id)]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return {
    items: [sets.map((s) => [s.active, inSlots(s.slots), inSlots(s.otherWeapons)]), treeSpecs.map((t) => inSlots(Object.fromEntries(t.jewels.map((j) => [j.nodeId, j.itemId]))))],
    // Skills that an item gives come and go with it.
    gems: skillSets.map((s) => [s.active, s.groups.filter((g) => !g.source)]),
    tree: treeSpecs.map(({ id: _id, title: _title, jewels: _jewels, ...spec }) => spec),
  };
}

// PoB2 brings the tree and the items in two separate steps: saying which part is new shows when one of them was left out.
function changedParts(oldXml, xml, oldLevel, level) {
  const before = oldXml ? partsOf(oldXml) : {};
  const now = partsOf(xml);
  const isNew = (part) => JSON.stringify(before[part]) !== JSON.stringify(now[part]);
  return { level: oldLevel && level && oldLevel !== level ? [oldLevel, level] : null, items: isNew('items'), gems: isNew('gems'), tree: isNew('tree') };
}

// The item set and the tree picked in the app, while the file still has them.
function pickedSets(xml, profile) {
  const has = (rows, id) => rows.some((r) => String(r.id) === id);
  const items = String(profile.itemSetId || '');
  const tree = String(profile.treeSetId || '');
  return { itemSetId: has(parseItems(xml).sets, items) ? items : '', treeSetId: has(parseBuildData(xml).treeSpecs, tree) ? tree : '' };
}

module.exports = { changedParts, pickedSets };
