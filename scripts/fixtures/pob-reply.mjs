// What the app gets back from "compare this item", with the real scoring (pob-evaluator.cjs and pob-verdict.cjs) and made-up PoB numbers. Test-only.
import { createRequire } from 'node:module';

const { evaluateItem } = createRequire(import.meta.url)('../../main/src/pob/pob-evaluator.cjs');

// The character as it is now.
export const NOW = {
  CombinedDPS: 1000,
  TotalDPS: 1000,
  TotalEHP: 10000,
  PhysicalMaximumHitTaken: 5000,
  FireMaximumHitTaken: 8000,
  ColdMaximumHitTaken: 8000,
  LightningMaximumHitTaken: 8000,
  ChaosMaximumHitTaken: 6000,
  Life: 2000,
  EnergyShield: 500,
  Mana: 800,
  Spirit: 100,
  SpiritUnreserved: 10,
  ManaPerSecondCost: 20,
  ManaRegenRecovery: 40,
  MovementSpeedMod: 1.2,
  FireResist: 75,
  ColdResist: 75,
  LightningResist: 75,
  ChaosResist: 20,
  FireResistMax: 75,
  ColdResistMax: 75,
  LightningResistMax: 75,
  ChaosResistMax: 75,
  CharacterLevel: 80,
  Str: 100,
  Dex: 100,
  Int: 100,
  ReqStr: 80,
  ReqDex: 80,
  ReqInt: 80,
};
const BUILD = { main_skill_identity: { skill_id: 'SparkPlayer', skill_name: 'Spark', damage_owner: 'PLAYER' }, full_dps_skills: [] };
const MINE = { name: 'Old Ring', title: 'Old Ring, Ruby Ring', base_name: 'Ruby Ring', level_req: 20 };

/**
 * `slots`: [{ slot, change, mine, fair, copied, error }]: `change` = the numbers that differ with the new item on; `mine` = what is worn there (null = empty slot);
 * `fair` = the same with what `copied` names taken from the worn item. An empty list = the item fits nowhere.
 * `item`: what PoB read from the copied text; `now` = numbers of the character that differ from NOW.
 */
export function pobReply(slots, { item = {}, now = {}, build = BUILD, quiet = true } = {}) {
  const before = { ...NOW, ...now };
  const list = (Array.isArray(slots) ? slots : [{ change: slots }]).map((s) => ({ slot: 'Ring 1', mine: MINE, ...s }));
  const find = (name) => list.find((s) => s.slot === name);
  const asked = [];
  const bridge = {
    parse_item: () => ({ item: { name: 'Golem Finger', base_name: 'Breach Ring', rarity: 'RARE', type: 'Ring', ...item }, compatible_slots: list.map((s) => s.slot), category: 'Ring' }),
    resolve_compatible_slots: () => ({ compatible_slots: [] }),
    match_worn: ({ slot }) => (find(slot).fair ? { item_raw: 'fair', copied: find(slot).copied ?? ['quality', 'runes'] } : { copied: [] }),
    evaluate_item_slots: ({ slots: names, item_raw: raw }) => ({
      baseline: { metrics: before },
      slots: names.map(find).map((s) => ({
        slot: s.slot,
        error: s.error,
        slot_item: s.mine ?? undefined,
        candidate: s.error ? undefined : { metrics: { ...before, ...(raw === 'fair' ? s.fair : s.change) } },
      })),
    }),
  };
  const host = { dispatchBridge: (cmd, params) => (asked.push(cmd), bridge[cmd](params)) };
  try {
    return { ok: true, data: evaluateItem(host, { identityKey: 'x', buildInfo: build, context: 'MAP' }, { item_raw: 'Item Class: Rings', match_worn: quiet }), asked };
  } catch (err) {
    if (!err.code) throw err;
    return { ok: false, error: err.message, code: err.code, details: err.details, asked };
  }
}

export const damage = (pct) => ({ CombinedDPS: NOW.CombinedDPS * (1 + pct / 100), TotalDPS: NOW.TotalDPS * (1 + pct / 100) });
const HITS = ['Physical', 'Fire', 'Cold', 'Lightning', 'Chaos'].map((k) => k + 'MaximumHitTaken');
const scaled = (keys, pct) => Object.fromEntries(keys.map((k) => [k, NOW[k] * (1 + pct / 100)]));
export const hits = (pct) => scaled(HITS, pct);
export const life = (pct) => scaled(['TotalEHP', 'Life', ...HITS], pct);
