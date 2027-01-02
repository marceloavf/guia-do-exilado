import type { CharacterStage, FollowItem } from '../../../../../ipc/models';

const SUFFIX: Readonly<Record<number, string>> = { 1: '', 2: ' Swap', 3: ' Set 3' };
const WEAPON_SLOTS = [
  ['weapon', 'Weapon 1'],
  ['offhand', 'Weapon 2'],
] as const;

export const isWeaponSlot = (slot: string): boolean => slot === 'weapon' || slot === 'offhand';

// Weapon set of a PoB2 slot name; 0 when it is not a weapon slot.
export function weaponSetOf(slotName: string): number {
  const m = /^Weapon [12]( Swap| Set 3)?$/.exec(slotName);
  if (!m) return 0;
  return m[1] === ' Swap' ? 2 : m[1] ? 3 : 1;
}

// Sets the player can switch to; none when only the first one has weapons.
export function weaponSets(stage: CharacterStage | null | undefined): number[] {
  const others = new Set((stage?.otherWeapons ?? []).map((w) => weaponSetOf(w.slotName)).filter((n) => n > 1));
  return others.size ? [1, ...[...others].sort()] : [];
}

// The equipment with the weapons of another set in hand.
export function itemsWithWeapons(stage: CharacterStage, set: number): FollowItem[] {
  if (set <= 1) return stage.items;
  const weapons = WEAPON_SLOTS.flatMap(([slot, name]) => {
    const found = (stage.otherWeapons ?? []).find((w) => w.slotName === name + SUFFIX[set]);
    return found ? [{ ...found.item, slot } as FollowItem] : [];
  });
  return [...weapons, ...stage.items.filter((i) => !isWeaponSlot(i.slot))];
}
