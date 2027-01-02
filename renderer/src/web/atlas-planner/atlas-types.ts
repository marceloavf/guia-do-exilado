export type AtlasTreeId =
  | 'atlas'
  | 'breach'
  | 'delirium'
  | 'expedition'
  | 'ritual'
  | 'abyss'
  | 'incursion'
  | 'genesis';

export type AtlasTreeGroup = 'atlas' | 'genesis';
export type AtlasNodeKind = 'start' | 'small' | 'notable' | 'keystone';

export interface AtlasChoice {
  readonly id: number;
  readonly stats: readonly string[];
  readonly statsPt?: readonly string[];
}

export interface AtlasNode {
  readonly id: number;
  readonly kind: AtlasNodeKind;
  readonly x: number;
  readonly y: number;
  // Place in art/atlas/skills.webp: x, y, width, height.
  readonly icon?: readonly [number, number, number, number];
  // Genesis Tree: name of the image in art/atlas.
  readonly pic?: string;
  readonly name: string;
  readonly namePt?: string;
  readonly stats: readonly string[];
  readonly statsPt?: readonly string[];
  readonly choices?: readonly AtlasChoice[];
}

export interface AtlasBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

// A part of the tree with its own start and its own points.
export interface AtlasBranch {
  readonly id: string;
  readonly start: number;
  readonly maxPoints: number;
}

export interface AtlasTreeData {
  readonly id: AtlasTreeId;
  readonly group: AtlasTreeGroup;
  readonly start: number;
  readonly maxPoints: number;
  // Only the Genesis Tree: one for each Womb.
  readonly branches?: readonly AtlasBranch[];
  readonly bounds: AtlasBounds;
  readonly nodes: readonly AtlasNode[];
  // Third value: radius of a curved line; its sign is the side it bends to.
  readonly edges: readonly (readonly [number, number, number?])[];
}

export interface AtlasDataset {
  readonly version: string;
  readonly trees: readonly AtlasTreeData[];
}

export interface AtlasTreeAlloc {
  // Ordered allocated node IDs (excluding the free start node).
  readonly nodes: readonly number[];
  // Keystone/multi-choice node ID (string) -> selected choice effect ID.
  readonly choices: Readonly<Record<string, number>>;
}

export interface AtlasStage {
  readonly id: string;
  // Empty: the screen shows "Stage 1", "Stage 2"... in the current language.
  readonly label: string;
  readonly trees: Readonly<Partial<Record<AtlasTreeId, AtlasTreeAlloc>>>;
}

export interface AtlasPlan {
  readonly name: string;
  readonly notes: string;
  readonly activeTree: AtlasTreeId;
  readonly stageIndex: number;
  readonly stages: readonly AtlasStage[];
}

export type AtlasBonusTopic = 'exiles' | 'strongboxes' | 'essences' | 'shrines' | 'spirits' | 'circles' | 'bosses' | 'maps' | 'monsters' | 'other';

export interface AtlasBonusRow {
  readonly key: string;
  // Name of the node, only on a chosen option.
  readonly label?: string;
  readonly text: string;
  readonly isChoice: boolean;
  // Nodes that give this bonus.
  readonly count: number;
  // Same line repeated without adding up.
  readonly times: number;
  readonly treeId: AtlasTreeId;
  readonly topic: AtlasBonusTopic;
  // Genesis Tree: a bonus only counts for the items of its Womb.
  readonly branch?: string;
  // A node with this bonus, for the icon.
  readonly nodeId: number;
  readonly isNew?: boolean;
  readonly delta?: number;
}

export interface AtlasPresetSpec {
  readonly id: string;
  readonly tree: AtlasTreeId;
  readonly variants: readonly AtlasPresetVariant[];
}

export interface AtlasPresetVariant {
  readonly id: string;
  // The option picked in each node, by tree.
  readonly trees: Readonly<Partial<Record<AtlasTreeId, Readonly<Record<number, number>>>>>;
}
