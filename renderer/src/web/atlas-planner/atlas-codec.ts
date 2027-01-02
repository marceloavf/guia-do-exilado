// Import/export codec for Atlas Planner plans: native Guia do Exilado code, PoE2DB Atlas URLs, and raw node ID/name lists.
import { buildGraph, restoreAlloc } from './atlas-engine';
import type { AtlasDataset, AtlasPlan, AtlasStage, AtlasTreeAlloc, AtlasTreeData, AtlasTreeId } from './atlas-types';

export const NAME_MAX = 48;
export const STAGE_LABEL_MAX = 28;
export const NOTES_MAX = 1000;
const APP = 'guia-do-exilado';
const KIND = 'atlas-planner';
const CODE_MAX = 60_000;
const LIST_ITEM_MAX = 120;
const OWN_KEYS = /"(?:stages|trees)"/;

export const cleanName = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) : '');
export const cleanStageLabel = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, STAGE_LABEL_MAX) : '');
export const cleanNotes = (v: unknown): string => (typeof v === 'string' ? v.trim().slice(0, NOTES_MAX) : '');

export function toCode(plan: AtlasPlan): string {
  return JSON.stringify({
    app: APP,
    kind: KIND,
    v: 1,
    name: cleanName(plan.name),
    notes: cleanNotes(plan.notes),
    activeTree: plan.activeTree,
    stageIndex: plan.stageIndex,
    stages: plan.stages.map((s) => ({
      id: s.id,
      label: s.label,
      trees: Object.fromEntries(
        Object.entries(s.trees)
          .filter(([, a]) => a && a.nodes.length > 0)
          .map(([tid, a]) => [tid, { nodes: [...a!.nodes], ...(Object.keys(a!.choices).length ? { choices: a!.choices } : {}) }]),
      ),
    })),
  });
}

function sanitizeTrees(
  raw: unknown,
  treesById: ReadonlyMap<AtlasTreeId, AtlasTreeData>,
): Partial<Record<AtlasTreeId, AtlasTreeAlloc>> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Partial<Record<AtlasTreeId, AtlasTreeAlloc>> = {};
  for (const [tid, val] of Object.entries(raw as Record<string, unknown>)) {
    const tree = treesById.get(tid as AtlasTreeId);
    if (!tree || !val || typeof val !== 'object') continue;
    const rec = val as Record<string, unknown>;
    const rawNodes = Array.isArray(rec['nodes']) ? rec['nodes'].filter((x): x is number => typeof x === 'number' && Number.isInteger(x)) : [];
    const rawChoices: Record<string, number> = {};
    if (rec['choices'] && typeof rec['choices'] === 'object' && !Array.isArray(rec['choices'])) {
      for (const [k, v] of Object.entries(rec['choices'] as Record<string, unknown>)) {
        if (typeof v === 'number' && Number.isInteger(v) && String(Number(k)) === k) rawChoices[k] = v;
      }
    }
    const alloc = restoreAlloc(buildGraph(tree), rawNodes, rawChoices);
    if (alloc.nodes.length) out[tid as AtlasTreeId] = alloc;
  }
  return out;
}

function fromNativeJson(text: string, dataset: AtlasDataset): AtlasPlan | null {
  try {
    const o = JSON.parse(text) as Record<string, unknown> | null;
    if (o?.['app'] !== APP || o['kind'] !== KIND || !Array.isArray(o['stages']) || !o['stages'].length) return null;
    const treesById = new Map(dataset.trees.map((t) => [t.id, t]));
    const stages: AtlasStage[] = [];
    for (let i = 0; i < Math.min(o['stages'].length, 12); i++) {
      const s = o['stages'][i] as Record<string, unknown> | null;
      if (!s || typeof s !== 'object') continue;
      const id = typeof s['id'] === 'string' ? s['id'].slice(0, 24) : '';
      stages.push({
        id: id && !stages.some((x) => x.id === id) ? id : `s-${i + 1}-${stages.length}`,
        label: cleanStageLabel(s['label']),
        trees: sanitizeTrees(s['trees'], treesById),
      });
    }
    if (!stages.length) return null;
    const activeTree = treesById.has(o['activeTree'] as AtlasTreeId) ? (o['activeTree'] as AtlasTreeId) : firstPopulatedTree(stages[0]) ?? 'atlas';
    const at = o['stageIndex'];
    const stageIndex = typeof at === 'number' && Number.isInteger(at) && at >= 0 && at < stages.length ? at : stages.length - 1;
    return { name: cleanName(o['name']), notes: cleanNotes(o['notes']), activeTree, stageIndex, stages };
  } catch {
    return null;
  }
}

function firstPopulatedTree(stage: AtlasStage): AtlasTreeId | null {
  const keys = Object.keys(stage.trees) as AtlasTreeId[];
  return keys.find((k) => (stage.trees[k]?.nodes.length ?? 0) > 0) ?? null;
}

// Decode base64url bytes (pure JS, works in both browser and Node).
function b64Bytes(s: string): Uint8Array | null {
  const norm = s.replace(/-/g, '+').replace(/_/g, '/');
  const pad = norm.length % 4 ? '='.repeat(4 - (norm.length % 4)) : '';
  try {
    const bin = atob(norm + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

// PoE2DB Atlas / Genesis URL format: standard GGG passive tree base64 binary (header + uint16 big-endian node IDs).
function fromPoe2dbUrl(text: string, dataset: AtlasDataset): AtlasPlan | null {
  const m = /poe2db\.tw\/(?:[a-z]{2}\/)?(atlas-skill-tree|the-genesis-tree)\/([A-Za-z0-9_-]{8,})/i.exec(text);
  if (!m) return null;
  const bytes = b64Bytes(m[2]);
  if (!bytes || bytes.length < 8) return null;

  const nodeIds = new Set<number>();
  // Standard PoE2 tree payload starts with a 6-byte or 7-byte header followed by uint16 big-endian node IDs.
  // Scan both byte alignments against known valid node IDs in the target dataset group.
  const targetGroup = m[1].toLowerCase() === 'the-genesis-tree' ? 'genesis' : 'atlas';
  const validIds = new Set<number>();
  for (const t of dataset.trees) {
    if (t.group === targetGroup) for (const n of t.nodes) if (n.kind !== 'start') validIds.add(n.id);
  }

  let best: number[] = [];
  for (const offset of [6, 7, 4, 8]) {
    const found: number[] = [];
    for (let i = offset; i + 1 < bytes.length; i += 2) {
      const id = (bytes[i] << 8) | bytes[i + 1];
      if (validIds.has(id)) found.push(id);
    }
    if (found.length > best.length) best = found;
  }
  for (const id of best) nodeIds.add(id);
  if (!nodeIds.size) return null;

  return planFromNodeIds(dataset, [...nodeIds]);
}

const ONLY_NUMBERS = /^\s*(?:(?:id|node)s?\s*:)?[\d\s,;|/"'()[\]*•#.-]+$/i;
const LINK = /https?:\/\/[^\s"'<>]+/gi;

function isJsonList(text: string): boolean {
  if (!text.includes('[')) return false;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

// Generic extractor: accepts pasted JSON (e.g. Mobalytics/Maxroll tree payload) or comma-separated IDs/names.
function fromNodeListOrJson(text: string, dataset: AtlasDataset): AtlasPlan | null {
  const allValid = new Map<number, AtlasTreeId>();
  const byName = new Map<string, number>();
  for (const t of dataset.trees) {
    for (const n of t.nodes) {
      if (n.kind === 'start') continue;
      allValid.set(n.id, t.id);
      if (n.kind !== 'small') {
        byName.set(n.name.toLowerCase(), n.id);
        if (n.namePt) byName.set(n.namePt.toLowerCase(), n.id);
      }
    }
  }

  const matchedIds = new Set<number>();
  // 1) Try explicit numeric node IDs (4-5 digits matching valid PoE2 Atlas/Genesis IDs).
  // Inside any other text a number is a price or a percentage, not a node.
  const ids = ONLY_NUMBERS.test(text) || isJsonList(text) ? /\b(\d{3,5})\b/g : /\bnode-(\d{3,5})\b/gi;
  for (const m of text.matchAll(ids)) {
    const id = Number(m[1]);
    if (allValid.has(id)) matchedIds.add(id);
  }
  // 2) Also match exact notable/keystone names in EN or PT-BR (useful when pasting a guide list).
  let rest = text.toLowerCase();
  // A name alone in its line or between commas counts whatever its size.
  for (const item of rest.split(/[\n,;]+/)) {
    if (item.length > LIST_ITEM_MAX) continue;
    const id = byName.get(item.replace(/^[\s\-*•\d.)]+|[\s.]+$/g, ''));
    if (id !== undefined) matchedIds.add(id);
  }
  // Longest first, and taken out of the text: some names are the start of another.
  for (const [name, id] of [...byName].sort((a, b) => b[0].length - a[0].length)) {
    if (name.length < 8 || !rest.includes(name)) continue;
    matchedIds.add(id);
    rest = rest.replaceAll(name, '|');
  }

  if (!matchedIds.size) return null;
  return planFromNodeIds(dataset, [...matchedIds]);
}

function planFromNodeIds(dataset: AtlasDataset, ids: readonly number[]): AtlasPlan | null {
  const trees: Partial<Record<AtlasTreeId, AtlasTreeAlloc>> = {};
  const idSet = new Set(ids);
  for (const tree of dataset.trees) {
    const mine = tree.nodes.filter((n) => n.kind !== 'start' && idSet.has(n.id)).map((n) => n.id);
    if (!mine.length) continue;
    const alloc = restoreAlloc(buildGraph(tree), mine, {});
    if (alloc.nodes.length) trees[tree.id] = alloc;
  }
  const activeTree = (Object.keys(trees)[0] as AtlasTreeId | undefined) ?? null;
  if (!activeTree) return null;
  return {
    name: '',
    notes: '',
    activeTree,
    stageIndex: 0,
    stages: [{ id: 's-1', label: '', trees }],
  };
}

export function fromCode(raw: string, dataset: AtlasDataset): AtlasPlan | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text || text.length > CODE_MAX) return null;
  // Our own code cut short still has valid numbers in it: opening those would bring half a plan.
  if (text.includes(KIND) || text.includes(APP) || OWN_KEYS.test(text)) return fromNativeJson(text, dataset);
  // The numbers in the address of another site are not nodes.
  return fromPoe2dbUrl(text, dataset) ?? fromNodeListOrJson(text.replace(LINK, ' '), dataset);
}
