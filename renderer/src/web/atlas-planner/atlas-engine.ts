// Pure Atlas & Mechanic Tree engine: shortest-path allocation, orphan pruning, stage diff and live bonus aggregation.
import type { AtlasBonusRow, AtlasBonusTopic, AtlasBranch, AtlasNode, AtlasStage, AtlasTreeAlloc, AtlasTreeData, AtlasTreeId } from './atlas-types';

export interface AtlasGraph {
  readonly tree: AtlasTreeData;
  readonly byId: ReadonlyMap<number, AtlasNode>;
  readonly adj: ReadonlyMap<number, readonly number[]>;
  readonly branches: readonly AtlasBranch[];
  readonly branchOf: ReadonlyMap<number, AtlasBranch>;
}

export const EMPTY_ALLOC: AtlasTreeAlloc = { nodes: [], choices: {} };

export const branchesOf = (tree: AtlasTreeData): readonly AtlasBranch[] => tree.branches ?? [{ id: tree.id, start: tree.start, maxPoints: tree.maxPoints }];

function mapBranches(branches: readonly AtlasBranch[], adj: AtlasGraph['adj']): ReadonlyMap<number, AtlasBranch> {
  const out = new Map<number, AtlasBranch>();
  for (const branch of branches) {
    const queue = [branch.start];
    out.set(branch.start, branch);
    for (const u of queue) {
      for (const v of adj.get(u) ?? []) {
        if (out.has(v)) continue;
        out.set(v, branch);
        queue.push(v);
      }
    }
  }
  return out;
}

export function buildGraph(tree: AtlasTreeData): AtlasGraph {
  const byId = new Map<number, AtlasNode>();
  const adj = new Map<number, number[]>();
  for (const n of tree.nodes) {
    byId.set(n.id, n);
    adj.set(n.id, []);
  }
  for (const [a, b] of tree.edges) {
    if (byId.has(a) && byId.has(b) && a !== b) {
      adj.get(a)!.push(b);
      adj.get(b)!.push(a);
    }
  }
  const branches = branchesOf(tree);
  return { tree, byId, adj, branches, branchOf: mapBranches(branches, adj) };
}

// Nodes of the Breach tree that give points to the Wombs of the Genesis Tree: all of them, or only one.
const WOMB_POINTS: Readonly<Record<number, { readonly n: number; readonly only?: string }>> = {
  21252: { n: 2 },
  29245: { n: 5, only: 'currency' },
  53248: { n: 5, only: 'amulets' },
};

/** The same graph with the points that the taken Breach nodes give. */
export function withBreach(graph: AtlasGraph, breach: readonly number[]): AtlasGraph {
  if (graph.tree.group !== 'genesis') return graph;
  const extra = (b: AtlasBranch): number => breach.reduce((sum, id) => sum + (WOMB_POINTS[id] && (WOMB_POINTS[id].only ?? b.id) === b.id ? WOMB_POINTS[id].n : 0), 0);
  const branches = graph.branches.map((b) => (b.maxPoints ? { ...b, maxPoints: b.maxPoints + extra(b) } : b));
  return { ...graph, branches, branchOf: mapBranches(branches, graph.adj) };
}

export interface BranchPoints extends AtlasBranch {
  readonly points: number;
}

export function pointsByBranch(graph: AtlasGraph, nodes: readonly number[]): readonly BranchPoints[] {
  const count = new Map<number, number>();
  for (const id of nodes) {
    const start = graph.branchOf.get(id)?.start;
    if (start !== undefined) count.set(start, (count.get(start) ?? 0) + 1);
  }
  return graph.branches.map((b) => ({ ...b, points: count.get(b.start) ?? 0 }));
}

/** A path stays in one branch: only its limit counts. */
export function hasRoom(graph: AtlasGraph, nodes: readonly number[], add: readonly number[]): boolean {
  const branch = graph.branchOf.get(add[0]);
  if (!branch) return false;
  return nodes.filter((id) => graph.branchOf.get(id) === branch).length + add.length <= branch.maxPoints;
}

export function isAllocatable(graph: AtlasGraph, id: number): boolean {
  const n = graph.byId.get(id);
  return !!n && n.kind !== 'start';
}

// Shortest list of unallocated nodes to add to reach `targetId` from a start node or any allocated node.
export function shortestPath(graph: AtlasGraph, alloc: AtlasTreeAlloc, targetId: number): number[] | null {
  if (!isAllocatable(graph, targetId)) return null;
  const taken = new Set(alloc.nodes);
  if (taken.has(targetId)) return [];

  const seeds = new Set<number>([...graph.branches.map((b) => b.start), ...alloc.nodes.filter((id) => graph.byId.has(id))]);
  const parent = new Map<number, number | null>();
  const queue: number[] = [];
  for (const s of seeds) {
    parent.set(s, null);
    queue.push(s);
  }

  let head = 0;
  let found = false;
  while (head < queue.length) {
    const u = queue[head++];
    for (const v of graph.adj.get(u) ?? []) {
      if (parent.has(v)) continue;
      parent.set(v, u);
      if (v === targetId) {
        found = true;
        break;
      }
      queue.push(v);
    }
    if (found) break;
  }
  if (!found) return null;

  const path: number[] = [];
  let cur: number | null | undefined = targetId;
  while (cur != null && !seeds.has(cur)) {
    path.push(cur);
    cur = parent.get(cur);
  }
  path.reverse();
  return path;
}

// Nodes still connected to start after removing `removeId`.
function reachableFromStart(graph: AtlasGraph, kept: ReadonlySet<number>): Set<number> {
  const queue = graph.branches.map((b) => b.start);
  const seen = new Set<number>(queue);
  let head = 0;
  while (head < queue.length) {
    const u = queue[head++];
    for (const v of graph.adj.get(u) ?? []) {
      if (!seen.has(v) && kept.has(v)) {
        seen.add(v);
        queue.push(v);
      }
    }
  }
  for (const b of graph.branches) seen.delete(b.start);
  return seen;
}

export function nodesDroppedIfRemoved(graph: AtlasGraph, alloc: AtlasTreeAlloc, targetId: number): number[] {
  const taken = new Set(alloc.nodes);
  if (!taken.has(targetId)) return [];
  taken.delete(targetId);
  const keep = reachableFromStart(graph, taken);
  return alloc.nodes.filter((id) => !keep.has(id));
}

export function toggleNode(graph: AtlasGraph, alloc: AtlasTreeAlloc, targetId: number): AtlasTreeAlloc {
  if (!isAllocatable(graph, targetId)) return alloc;
  const taken = new Set(alloc.nodes);
  if (taken.has(targetId)) {
    taken.delete(targetId);
    const keep = reachableFromStart(graph, taken);
    const nodes = alloc.nodes.filter((id) => keep.has(id));
    const choices: Record<string, number> = {};
    for (const [k, v] of Object.entries(alloc.choices)) {
      if (keep.has(Number(k))) choices[k] = v;
    }
    return { nodes, choices };
  }

  const add = shortestPath(graph, alloc, targetId);
  if (!add || !add.length) return alloc;
  if (!hasRoom(graph, alloc.nodes, add)) return alloc;

  const nodes = [...alloc.nodes, ...add];
  const choices: Record<string, number> = { ...alloc.choices };
  for (const id of add) {
    const node = graph.byId.get(id);
    if (node?.choices?.length && choices[String(id)] === undefined) {
      choices[String(id)] = node.choices[0].id;
    }
  }
  return { nodes, choices };
}

export function setChoice(graph: AtlasGraph, alloc: AtlasTreeAlloc, nodeId: number, choiceId: number): AtlasTreeAlloc {
  const node = graph.byId.get(nodeId);
  if (!node?.choices?.some((c) => c.id === choiceId)) return alloc;
  const base = alloc.nodes.includes(nodeId) ? alloc : toggleNode(graph, alloc, nodeId);
  if (!base.nodes.includes(nodeId)) return alloc;
  return { nodes: base.nodes, choices: { ...base.choices, [String(nodeId)]: choiceId } };
}

// Allocate a list of target nodes sequentially via shortestPath (used by presets and imports).
export function allocateTargets(
  graph: AtlasGraph,
  targets: readonly number[],
  choices: Readonly<Record<string, number>> = {},
  seed: AtlasTreeAlloc = EMPTY_ALLOC,
): AtlasTreeAlloc {
  let cur = seed;
  for (const id of targets) {
    if (!cur.nodes.includes(id)) cur = toggleNode(graph, cur, id);
  }
  const mergedChoices: Record<string, number> = { ...cur.choices };
  for (const [k, v] of Object.entries(choices)) {
    const node = graph.byId.get(Number(k));
    if (cur.nodes.includes(Number(k)) && node?.choices?.some((c) => c.id === v)) {
      mergedChoices[k] = v;
    }
  }
  return { nodes: cur.nodes, choices: mergedChoices };
}

/**
 * Brings back a stored tree with the very nodes it had: a longer route the player kept must not turn into the shortest one.
 * Loose nodes (a hand-written list) get the shortest path to them. Counts every extra point the tree could have.
 */
export function restoreAlloc(base: AtlasGraph, nodes: readonly number[], choices: Readonly<Record<string, number>>): AtlasTreeAlloc {
  const graph = withBreach(base, Object.keys(WOMB_POINTS).map(Number));
  const wanted = new Set(nodes.filter((id) => isAllocatable(graph, id)));
  // Set order grows from the start node, so any cut keeps the tree connected.
  const linked = [...reachableFromStart(graph, wanted)];
  const kept = new Set(graph.branches.flatMap((b) => linked.filter((id) => graph.branchOf.get(id)?.start === b.start).slice(0, b.maxPoints)));
  const ordered = [...wanted].filter((id) => kept.has(id));
  const picks: Record<string, number> = {};
  for (const id of ordered) {
    const first = graph.byId.get(id)?.choices?.[0];
    if (first) picks[String(id)] = first.id;
  }
  return allocateTargets(graph, [...wanted], choices, { nodes: ordered, choices: picks });
}

export interface StageDiff {
  readonly kept: ReadonlySet<number>;
  readonly added: ReadonlySet<number>;
  readonly removed: ReadonlySet<number>;
}

export function diffStage(prev: readonly number[], curr: readonly number[]): StageDiff {
  const prevSet = new Set(prev);
  const currSet = new Set(curr);
  const kept = new Set<number>();
  const added = new Set<number>();
  const removed = new Set<number>();
  for (const id of curr) (prevSet.has(id) ? kept : added).add(id);
  for (const id of prev) if (!currSet.has(id)) removed.add(id);
  return { kept, added, removed };
}

export function nodeName(n: AtlasNode, pt: boolean): string {
  return pt && n.namePt ? n.namePt : n.name;
}

export function nodeStats(n: AtlasNode, pt: boolean): readonly string[] {
  return pt && n.statsPt?.length ? n.statsPt : n.stats;
}

/** A line ending in ":" and the list it opens are one bonus, with a line break between the items. */
export function joinLists(lines: readonly string[]): readonly string[] {
  const at = lines.findIndex((l) => l.endsWith(':'));
  return at < 0 ? lines : [...lines.slice(0, at), lines.slice(at).join('\n')];
}

export function choiceStats(n: AtlasNode, choiceId: number | undefined, pt: boolean): readonly string[] {
  if (!n.choices?.length) return [];
  const chosen = n.choices.find((c) => c.id === choiceId) ?? n.choices[0];
  return pt && chosen.statsPt?.length ? chosen.statsPt : chosen.stats;
}

// `fold` drops accents and case; `query` comes already folded.
export function searchNodes(tree: AtlasTreeData, query: string, fold: (s: string) => string): Set<number> {
  const both = (o: { stats: readonly string[]; statsPt?: readonly string[] }): readonly string[] => [...o.stats, ...(o.statsPt ?? [])];
  const text = (n: AtlasNode): string => [n.name, n.namePt ?? '', ...both(n), ...(n.choices ?? []).flatMap(both)].join('\n');
  return new Set(tree.nodes.filter((n) => n.kind !== 'start' && fold(text(n)).includes(query)).map((n) => n.id));
}

const NUM_RE = /\d+(?:\.\d+)?/g;
// "Minimum Modifier Level 40" twice is still level 40.
const NOT_A_SUM = /\b(level|at least)\b/i;
const ONLY_A_PROMPT = / (be|of type)$/;

const TOPICS: readonly (readonly [AtlasBonusTopic, RegExp])[] = [
  ['exiles', /rogue exile/i],
  ['strongboxes', /strongbox/i],
  ['essences', /essence/i],
  ['shrines', /shrine/i],
  ['spirits', /azmeri|possessed|spirit/i],
  ['circles', /summoning circle/i],
  ['bosses', /boss|unique monster/i],
  ['maps', /waystone|tablet/i],
  ['monsters', /monster|pack/i],
];
const WOMB_ORDER = ['currency', 'amulets', 'rings', 'belts'];
export const TOPIC_ORDER: readonly AtlasBonusTopic[] = [...TOPICS.map(([t]) => t), 'other'];

const topicOf = (en: string): AtlasBonusTopic => TOPICS.find(([, re]) => re.test(en))?.[0] ?? 'other';

interface AggEntry {
  label?: string;
  text: string;
  // Set only for a bonus with a single number that adds up.
  value: number | null;
  count: number;
  times: number;
  isChoice: boolean;
  treeId: AtlasTreeId;
  topic: AtlasBonusTopic;
  branch?: string;
  nodeId: number;
}

// The English line says which number adds up: the Portuguese one writes "an additional item" as "1 item adicional".
function summable(line: string, en: string): { value: number; before: string; after: string } | null {
  const only = [...en.matchAll(NUM_RE)];
  if (only.length !== 1 || NOT_A_SUM.test(en)) return null;
  const value = Number(only[0][0]);
  const percent = en[only[0].index + only[0][0].length] === '%';
  const spots = [...line.matchAll(NUM_RE)].filter((m) => Number(m[0]) === value);
  const m = spots.find((s) => (line[s.index + s[0].length] === '%') === percent) ?? spots[0];
  return m ? { value, before: line.slice(0, m.index), after: line.slice(m.index + m[0].length) } : null;
}

function collectStats(
  treesById: ReadonlyMap<AtlasTreeId, AtlasTreeData>,
  allocs: Readonly<Partial<Record<AtlasTreeId, AtlasTreeAlloc>>>,
  pt: boolean,
  onlyTree?: AtlasTreeId,
): Map<string, AggEntry> {
  const out = new Map<string, AggEntry>();
  const ids = onlyTree ? [onlyTree] : (Object.keys(allocs) as AtlasTreeId[]);

  for (const treeId of ids) {
    const tree = treesById.get(treeId);
    const alloc = allocs[treeId];
    if (!tree || !alloc?.nodes.length) continue;
    const { byId, branchOf } = buildGraph(tree);

    const push = (node: AtlasNode, line: string, en: string, isChoice: boolean): void => {
      const sum = isChoice ? null : summable(line, en);
      const branch = tree.branches ? branchOf.get(node.id)?.id : undefined;
      const key = `${treeId}${branch ? `/${branch}` : ''}|${isChoice ? node.id : ''}|${sum ? sum.before + '#' + sum.after : line}`;
      const prev = out.get(key);
      if (!prev) {
        const topic = topicOf(isChoice ? `${node.stats.join(' ')} ${en}` : en);
        out.set(key, { ...(isChoice ? { label: nodeName(node, pt) } : {}), text: line, value: sum?.value ?? null, count: 1, times: 1, isChoice, treeId, topic, ...(branch ? { branch } : {}), nodeId: node.id });
        return;
      }
      prev.count += 1;
      if (prev.value === null || !sum) {
        prev.times += 1;
        return;
      }
      prev.value = Math.round((prev.value + sum.value) * 100) / 100;
      prev.text = sum.before + prev.value + sum.after;
    };

    for (const nid of alloc.nodes) {
      const node = byId.get(nid);
      if (!node || node.kind === 'start') continue;
      const lines = joinLists(nodeStats(node, pt));
      const enLines = joinLists(node.stats);
      const hasChoice = !!node.choices?.length;
      if (hasChoice) {
        const pick = alloc.choices[String(nid)];
        push(node, choiceStats(node, pick, pt).join(' · '), choiceStats(node, pick, false).join(' '), true);
      }
      lines.forEach((line, i) => {
        const en = enLines[i] ?? line;
        // On a node with options, a line without a number only asks to pick one.
        if (!hasChoice || (/\d/.test(en) && !ONLY_A_PROMPT.test(en))) push(node, line, en, false);
      });
    }
  }
  return out;
}

export function summarizeBonuses(
  treesById: ReadonlyMap<AtlasTreeId, AtlasTreeData>,
  curr: Readonly<Partial<Record<AtlasTreeId, AtlasTreeAlloc>>>,
  pt: boolean,
  opts?: { onlyTree?: AtlasTreeId; prev?: Readonly<Partial<Record<AtlasTreeId, AtlasTreeAlloc>>> | null },
): AtlasBonusRow[] {
  const now = collectStats(treesById, curr, pt, opts?.onlyTree);
  const old = opts?.prev ? collectStats(treesById, opts.prev, pt, opts?.onlyTree) : null;

  const rows = [...now].map(([key, e]): AtlasBonusRow => {
    const before = old?.get(key);
    const isNew = !!old && !before;
    const delta = before && e.value !== null && before.value !== null ? Math.round((e.value - before.value) * 100) / 100 : 0;
    return {
      key,
      ...(e.label ? { label: e.label } : {}),
      text: e.text,
      isChoice: e.isChoice,
      count: e.count,
      times: e.times,
      treeId: e.treeId,
      topic: e.topic,
      ...(e.branch ? { branch: e.branch } : {}),
      nodeId: e.nodeId,
      ...(isNew ? { isNew } : {}),
      ...(delta ? { delta } : {}),
    };
  });
  return rows.sort((a, b) => Number(b.isChoice) - Number(a.isChoice) || b.count - a.count || a.text.localeCompare(b.text));
}

export interface BonusGroup {
  readonly treeId: AtlasTreeId;
  // The Atlas tree is split by subject; the others are one group each.
  readonly topic: AtlasBonusTopic | null;
  // And the Genesis Tree by Womb.
  readonly branch: string | null;
  readonly nodeId: number;
  readonly rows: readonly AtlasBonusRow[];
}

export function groupBonuses(rows: readonly AtlasBonusRow[], treeOrder: readonly AtlasTreeId[]): BonusGroup[] {
  const groups: BonusGroup[] = [];
  for (const treeId of treeOrder) {
    const mine = rows.filter((r) => r.treeId === treeId);
    const add = (list: readonly AtlasBonusRow[], topic: AtlasBonusTopic | null, branch: string | null): void => {
      if (list.length) groups.push({ treeId, topic, branch, nodeId: list[0].nodeId, rows: list });
    };
    if (treeId === 'atlas') for (const topic of TOPIC_ORDER) add(mine.filter((r) => r.topic === topic), topic, null);
    else if (treeId === 'genesis') for (const branch of WOMB_ORDER) add(mine.filter((r) => r.branch === branch), null, branch);
    else add(mine, null, null);
  }
  return groups;
}

export function totalPointsOf(stage: AtlasStage): number {
  let sum = 0;
  for (const alloc of Object.values(stage.trees)) {
    if (alloc) sum += alloc.nodes.length;
  }
  return sum;
}
