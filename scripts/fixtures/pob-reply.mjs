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
  StrReq: 80,
  DexReq: 80,
  IntReq: 80,
};
const BUILD = { main_skill_identity: { skill_id: 'SparkPlayer', skill_name: 'Spark', damage_owner: 'PLAYER' }, full_dps_skills: [] };
const MINE = { name: 'Old Ring', title: 'Old Ring, Ruby Ring', base_name: 'Ruby Ring', level_req: 20 };

/**
 * `slots`: [{ slot, change, mine, error }]: `change` = the numbers that differ with the new item on; `mine` = what is worn there (null = empty slot).
 * `item`: what PoB read from the copied text; `now` = numbers of the character that differ from NOW.
 */
export function pobReply(slots, { item = {}, now = {}, build = BUILD } = {}) {
  const before = { ...NOW, ...now };
  const list = (Array.isArray(slots) ? slots : [{ change: slots }]).map((s) => ({ slot: 'Ring 1', mine: MINE, ...s }));
  const host = {
    dispatchBridge: (cmd) =>
      cmd === 'parse_item'
        ? { item: { name: 'Golem Finger', base_name: 'Breach Ring', rarity: 'RARE', type: 'Ring', ...item }, compatible_slots: list.map((s) => s.slot), category: 'Ring' }
        : {
            baseline: { metrics: before },
            slots: list.map((s) => ({ slot: s.slot, error: s.error, slot_item: s.mine ?? undefined, candidate: s.error ? undefined : { metrics: { ...before, ...s.change } } })),
          },
  };
  return { ok: true, data: evaluateItem(host, { identityKey: 'x', buildInfo: build, context: 'MAP' }, { item_raw: 'Item Class: Rings' }) };
}

export const damage = (pct) => ({ CombinedDPS: NOW.CombinedDPS * (1 + pct / 100), TotalDPS: NOW.TotalDPS * (1 + pct / 100) });
export const life = (pct) =>
  Object.fromEntries(['TotalEHP', 'Life', 'PhysicalMaximumHitTaken', 'FireMaximumHitTaken', 'ColdMaximumHitTaken', 'LightningMaximumHitTaken', 'ChaosMaximumHitTaken'].map((k) => [k, NOW[k] * (1 + pct / 100)]));
