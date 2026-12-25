// Small characters for the real PoB2 engine: class, one skill, gear as PoB saves it and some modifiers in the place of the tree. Test-only.
const CLASS_ID = { Ranger: 2, Warrior: 6, Sorceress: 7 };
const escaped = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// An item as PoB saves it; `runes` by name, `anoint` = the notables, `corrupted` = what a corruption gave, `catalyst` = [name, quality].
// The effect of runes, anoint and catalyst is worked out by PoB.
export function worn(name, base, mods, { rarity = 'RARE', quality = 0, runes = [], anoint = [], corrupted = [], catalyst, implicit = [], level = 60 } = {}) {
  const enchants = [...[anoint].flat().map((n) => 'Allocates ' + n), ...corrupted].map((l) => '{enchant}' + l);
  return [
    `Rarity: ${rarity}`, name, base, 'Item Level: 80',
    ...(catalyst ? [`Catalyst: ${catalyst[0]}`, ...(catalyst[1] ? [`CatalystQuality: ${catalyst[1]}`] : [])] : []),
    ...(quality ? [`Quality: ${quality}`] : []),
    ...(runes.length ? [`Sockets: ${runes.map(() => 'S').join(' ')}`, ...runes.map((r) => 'Rune: ' + r)] : []),
    `LevelReq: ${level}`, `Implicits: ${implicit.length + enchants.length}`, ...enchants, ...implicit, ...mods,
    ...(corrupted.length ? ['Corrupted'] : []),
  ].join('\n');
}

export function characterXml({ cls, level = 80, skill: [name, id], gear, mods, secondSet = false }) {
  const slots = Object.entries(gear);
  return `<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding2>
<Build characterLevelAutoMode="false" className="${cls}" ascendClassName="None" level="${level}" mainSocketGroup="1" targetVersion="0_1" viewMode="TREE"/>
<Config activeConfigSet="1"><ConfigSet id="1" title="Default"><CustomModifierBlock title="Default" enabled="true">${escaped(mods.join('\n'))}</CustomModifierBlock></ConfigSet></Config>
<Items activeItemSet="1" useSecondWeaponSet="${secondSet}">${slots.map(([, text], i) => `<Item id="${i + 1}">\n${escaped(text)}\n</Item>`).join('\n')}
<ItemSet id="1" title="Default" useSecondWeaponSet="${secondSet}">${slots.map(([slot], i) => `<Slot name="${slot}" itemId="${i + 1}"/>`).join('')}</ItemSet></Items>
<Skills activeSkillSet="1" defaultGemLevel="normalMaximum"><SkillSet id="1"><Skill enabled="true" includeInFullDPS="false" mainActiveSkill="1" mainActiveSkillCalcs="1"><Gem enableGlobal1="true" enableGlobal2="true" enabled="true" count="1" level="18" quality="0" nameSpec="${name}" skillId="${id}"/></Skill></SkillSet></Skills>
<Tree activeSpec="1"><Spec classId="${CLASS_ID[cls]}" classInternalId="${CLASS_ID[cls]}" ascendClassId="0" treeVersion="1_0" nodes="" masteryEffects="" secondaryAscendClassId="0"><Sockets></Sockets></Spec></Tree>
</PathOfBuilding2>`;
}

const maulMods = (p, a, b, s) => [`${p}% increased Physical Damage`, `Adds ${a} to ${b} Physical Damage`, `${s}% increased Attack Speed`];
const armour = {
  Helmet: worn('Grim Helm', 'Ancestral Tiara', ['+80 to maximum Life', '+35% to Fire Resistance', '+35% to Cold Resistance']),
  'Body Armour': worn('Victory Shell', 'Soldier Cuirass', ['+100 to maximum Life', '80% increased Armour', '+35% to Fire Resistance', '+35% to Lightning Resistance', '+30 to Strength'], { level: 65 }),
  Gloves: worn('Pain Hand', 'Titan Mitts', ['+60 to maximum Life', '+30% to Cold Resistance', '+30% to Lightning Resistance']),
  Boots: worn('Fast Step', 'Dragonscale Boots', ['30% increased Movement Speed', '+60 to maximum Life', '+30% to Cold Resistance', '+30% to Lightning Resistance']),
  Belt: worn('Plague Cord', 'Heavy Belt', ['+80 to maximum Life', '+30% to Fire Resistance', '+25 to Strength'], { implicit: ['25% increased Stun Threshold'] }),
};
const strong = ['+140 to Strength', '+60 to Dexterity', '+60 to Intelligence', '150% increased Physical Damage', '100% increased Armour', '80% increased maximum Life'];
const mace = (name, p, a, b, s) => worn(name, 'Marauding Mace', maulMods(p, a, b, s), { level: 65 });
const BONESHATTER = ['Boneshatter', 'BoneshatterPlayer'];

export const CHARACTERS = {
  // A finished weapon and an anointed amulet; the second weapon set has a one-hand mace.
  maul: characterXml({
    cls: 'Warrior',
    skill: BONESHATTER,
    mods: strong,
    gear: {
      ...armour,
      'Weapon 1': worn('Doom Maul', 'Massive Greathammer', maulMods(120, 20, 38, 15), { quality: 20, runes: ['Greater Iron Rune', 'Greater Iron Rune'], level: 77 }),
      'Weapon 1 Swap': mace('Spare Mace', 60, 5, 9, 8),
      Amulet: worn('Brood Noose', 'Amber Amulet', ['+60 to maximum Life', '+30 to Strength', '30% increased Armour'], { anoint: 'Paragon', implicit: ['+15 to Strength'] }),
    },
  }),
  // The left mace is much worse than the right one.
  twoMaces: characterXml({ cls: 'Warrior', skill: BONESHATTER, mods: strong, gear: { ...armour, 'Weapon 1': mace('Right Mace', 110, 14, 24, 14), 'Weapon 2': mace('Left Mace', 15, 2, 4, 5) } }),
  // PoB does not read what makes the belt worth wearing; without the Strength of the amulet the gear cannot stay on.
  headhunter: characterXml({
    cls: 'Ranger',
    skill: ['Lightning Arrow', 'LightningArrowPlayer'],
    mods: ['+15 to Strength', '+150 to Dexterity', '+60 to Intelligence', '150% increased Attack Damage', '60% increased maximum Life'],
    gear: {
      ...armour,
      Belt: worn('Headhunter', 'Heavy Belt', ['+48 to maximum Life', '+29 to Strength', '+37 to Dexterity', 'When you kill a Rare monster, you gain its Modifiers for 60 seconds'], { rarity: 'UNIQUE', implicit: ['27% increased Stun Threshold', 'Has 2 Charm Slots'], level: 50 }),
      Amulet: worn('Agony Choker', 'Amber Amulet', ['+30 to Strength'], { implicit: ['+15 to Strength'] }),
      'Weapon 1': worn('Doom Bow', 'Warmonger Bow', maulMods(110, 14, 24, 14), { level: 77 }),
      'Weapon 2': worn('Doom Barb', 'Primed Quiver', ['Adds 6 to 12 Physical Damage to Attacks', '+40 to maximum Life', '20% increased Damage with Bow Skills'], { implicit: ['8% increased Attack Speed'], level: 51 }),
    },
  }),
};
