// How the game draws what is in a socket: the pictures and which one each rune, soul core or idol uses. Pure.
// Taken from the game's own table (CustomSocketArt); the pictures are in public/icons/sockets.
const NAMES: Record<string, readonly string[]> = {
  rune: ['Desert Rune', 'Glacial Rune', 'Storm Rune', 'Iron Rune', 'Body Rune', 'Mind Rune', 'Rebirth Rune', 'Inspiration Rune', 'Stone Rune', 'Vision Rune', 'Lesser Desert Rune', 'Lesser Glacial Rune', 'Lesser Storm Rune', 'Lesser Iron Rune', 'Lesser Body Rune', 'Lesser Mind Rune', 'Lesser Rebirth Rune', 'Lesser Inspiration Rune', 'Lesser Stone Rune', 'Lesser Vision Rune', 'Greater Desert Rune', 'Greater Glacial Rune', 'Greater Storm Rune', 'Greater Iron Rune', 'Greater Body Rune', 'Greater Mind Rune', 'Greater Rebirth Rune', 'Greater Inspiration Rune', 'Greater Stone Rune', 'Greater Vision Rune', 'Lesser Robust Rune', 'Robust Rune', 'Greater Robust Rune', 'Lesser Adept Rune', 'Adept Rune', 'Greater Adept Rune', 'Lesser Resolve Rune', 'Resolve Rune', 'Greater Resolve Rune', 'Lesser Tempered Rune', 'Tempered Rune', 'Greater Tempered Rune', 'Masterwork Rune'],
  'rune-special': ['Greater Rune of Leadership', 'Greater Rune of Tithing', 'Greater Rune of Alacrity', 'Greater Rune of Nobility', "Hedgewitch Assandra's Rune of Wisdom", "Saqawal's Rune of the Sky", "Fenumus' Rune of Agony", "Farrul's Rune of Grace", "Farrul's Rune of the Chase", "Craiceann's Rune of Warding", "Saqawal's Rune of Memory", "Saqawal's Rune of Erosion", "Farrul's Rune of the Hunt", "Craiceann's Rune of Recovery", "Courtesan Mannan's Rune of Cruelty", "Thane Grannell's Rune of Mastery", "Fenumus' Rune of Spinning", "Countess Seske's Rune of Archery", "Thane Girt's Rune of Wildness", "Fenumus' Rune of Draining", "Thane Myrk's Rune of Summer", "Lady Hestra's Rune of Winter", "Thane Leld's Rune of Spring", "The Greatwolf's Rune of Claws", "The Greatwolf's Rune of Willpower", 'Ancient Rune of Splinters', 'Ancient Rune of Dueling', 'Ancient Rune of the Titan', 'Ancient Rune of Shattering', 'Ancient Rune of Prowess', 'Ancient Rune of Control', 'Ancient Rune of Discovery', 'Ancient Rune of Decay', 'Ancient Rune of Witchcraft', 'Ancient Rune of the Horde', 'Ancient Rune of Animosity', 'Ancient Rune of Detonation', 'Ancient Rune of Retaliation', 'Rune of Vitality', 'Rune of the Hunt', 'Rune of Liberation', 'Rune of Culmination', 'Rune of Renown', 'Rune of Accumulation', 'Rune of Foundations', 'Rune of the Prism', 'Rune of the Blossom', 'Rune of Consistency', 'Rune of Reach'],
  'soul-cores': ['Soul Core of Tacati', 'Soul Core of Opiloti', 'Soul Core of Jiquani', 'Soul Core of Zalatl', 'Soul Core of Citaqualotl', 'Soul Core of Puhuarte', 'Soul Core of Tzamoto', 'Soul Core of Xopec', 'Soul Core of Azcapa', 'Soul Core of Topotante', 'Soul Core of Quipolatl', 'Soul Core of Ticaba', 'Soul Core of Atmohua', 'Soul Core of Cholotl', 'Soul Core of Zantipi'],
  'soul-cores-special': ["Hayoxi's Soul Core of Heatproofing", "Zalatl's Soul Core of Insulation", "Topotante's Soul Core of Dampening", "Atmohua's Soul Core of Retreat", "Quipolatl's Soul Core of Flow", "Tzamoto's Soul Core of Ferocity", "Uromoti's Soul Core of Attenuation", "Opiloti's Soul Core of Assault", "Guatelitzi's Soul Core of Endurance", "Xopec's Soul Core of Power", "Estazunti's Soul Core of Convalescence", "Tacati's Soul Core of Affliction", "Cholotl's Soul Core of War", "Citaqualotl's Soul Core of Foulness", "Xipocado's Soul Core of Dominion", "Jiquani's Soul Core of Automation", "Jiquani's Soul Core of Malediction", "Jiquani's Soul Core of Targeting", "Jiquani's Soul Core of Rallying", "Jiquani's Soul Core of Radiance", "Jiquani's Soul Core of Severing", "Jiquani's Soul Core of Rippling", "Jiquani's Soul Core of Quaking", "Jiquani's Soul Core of Munitions", "Jiquani's Soul Core of Snares", "Jiquani's Soul Core of Abundance", "Jiquani's Soul Core of Squalls", "Jiquani's Soul Core of Thundering", "Atziri's Soul Core of Devotion", "Atziri's Soul Core of Vitality", "Atziri's Soul Core of Alacrity", "Atziri's Soul Core of Inoculation", "Guatelitzi's Thesis", "Citaqualotl's Thesis", "Jiquani's Thesis", "Quipolatl's Thesis"],
  'azmeri-primal': ['Snake Idol', 'Primate Idol', 'Owl Idol'],
  'azmeri-vivid': ['Cat Idol', 'Wolf Idol', 'Stag Idol'],
  'azmeri-wild': ['Boar Idol', 'Bear Idol', 'Ox Idol'],
  'azmeri-sacred': ['Rabbit Idol', 'Fox Idol', 'Idol of Yeena', 'Idol of Eramir'],
  'azmeri-vivid-special': ['Idol of Sirrius', 'Idol of Egrin', 'Idol of Maxarius', 'Idol of Kraityn'],
  'azmeri-primal-special': ['Idol of Thruldana', 'Idol of Eeshta', 'Idol of Ralakesh', 'Idol of Greust', 'Idol of Alira'],
  'azmeri-wild-special': ['Idol of Grold', 'Idol of Oak', 'Idol of Silk'],
  ritual: ['Idol of the Sycophant', 'Idol of the Martyr', 'Idol of the Pharisee'],
  'azmeri-conquerors-special': ['Bat Idol'],
  'abyss-amanamu': ["Amanamu's Gaze"],
  'abyss-tecrod': ["Tecrod's Gaze"],
  'abyss-kurgal': ["Kurgal's Gaze"],
  'abyss-ulaman': ["Ulaman's Gaze"],
  'wardic-rune': ['Warding Rune of Reinforcement', 'Warding Rune of Protection', 'Warding Rune of Disintegration', 'Warding Rune of Desperation', 'Warding Rune of Symbiosis', 'Warding Rune of Courage', 'Warding Rune of Stability', 'Warding Rune of Glancing', 'Warding Rune of Heart', 'Warding Rune of Nourishment'],
  'endgame-rune': ['Perfect Desert Rune', 'Perfect Glacial Rune', 'Perfect Storm Rune', 'Perfect Iron Rune', 'Perfect Body Rune', 'Perfect Mind Rune', 'Perfect Rebirth Rune', 'Perfect Inspiration Rune', 'Perfect Stone Rune', 'Perfect Vision Rune', 'Perfect Robust Rune', 'Perfect Adept Rune', 'Perfect Resolve Rune'],
  'rune-fire': ['Passion of Aldur', "Thrud's Might"],
  'rune-cold': ['Breath of Aldur'],
  'rune-lightning': ['Ire of Aldur'],
  'rune-chaos': ['Betrayal of Aldur', "Katla's Gloom"],
  delirium: ['Raven-Touched Shard'],
  'unique-warped-rune-special': ["Aldur's Legacy", 'Legacy of Bramblejack', 'Legacy of Blackbraid', "Legacy of Edyrn's Tusks", 'Legacy of Kingsguard', 'Legacy of Bristleboar', 'Legacy of Foxshade', 'Legacy of Ashrend', 'Legacy of Briskwrap', 'Legacy of The Unleashed', 'Legacy of Horns of Brynden', 'Legacy of Wings of Caelyn', 'Legacy of Ezomyte Peak', 'Legacy of Deidbell', 'Legacy of Elevore', "Legacy of Starkonja's Head", 'Legacy of Crown of Thorns', 'Legacy of Greymake', "Legacy of Erian's Cobble", 'Legacy of The Smiling Knight', 'Legacy of The Vile Knight', 'Legacy of Northpaw', 'Legacy of Candlemaker', 'Legacy of Deathblow', 'Legacy of Legionstride', 'Legacy of Trampletoe', 'Legacy of Briarpatch', 'Legacy of Bushwhack', 'Legacy of Wanderlust', 'Legacy of The Knight-errant', "Legacy of Obern's Bastion", 'Legacy of Dionadair', 'Legacy of Wulfsbane', "Legacy of Chernobog's Pillar", 'Legacy of Alkem Eira', 'Legacy of Oaksworn', 'Legacy of Dunkelhalt', 'Legacy of Rondel de Ezo', "Legacy of Brynhand's Mark", 'Legacy of Trenchtimbre', 'Legacy of Mjölner', 'Legacy of Twisted Empyrean', 'Legacy of Hoghunt', "Legacy of Hrimnor's Hymn", 'Legacy of Brain Rattler', 'Legacy of Lifesprig', 'Legacy of Duality', "Legacy of Tyranny's Grip", 'Legacy of The Sentry', "Legacy of Adonia's Ego", 'Legacy of Cursecarver', 'Legacy of Dusk Vigil', 'Legacy of The Blood Thorn', 'Legacy of Quill Rain', 'Legacy of Ironbound', 'Legacy of Amor Mandragora', 'Legacy of Spiteful Floret', 'Legacy of Svalinn', 'Legacy of Keeper of the Arc', 'Legacy of Olrovasara', 'Legacy of Eyes of the Runefather', "Legacy of Serle's Grit", "Legacy of Runeseeker's Call", 'Legacy of Facebreaker', "Legacy of Winter's Bite", 'Legacy of Shiversting', 'Legacy of Greentusk', 'Legacy of Bluetongue', 'Legacy of Redbeak', 'Legacy of Aegis Aurora', 'Legacy of The Fallen Formation', "Legacy of Seske's Spoon", "Legacy of Ervig's Cane", 'Legacy of Gatecrasher'],
  'rune-time': ["Uhtred's Sidereus"],
  'rune-dex': ["Kolr's Hunt"],
  'rune-physical': ["Vorana's Carnage"],
  'rune-soul': ["Medved's Tending"],
  'warped-rune-special': ["Serle's Triumph", "Cadigan's Epiphany", "Astrid's Creativity"],
};

const ART = new Map(Object.entries(NAMES).flatMap(([art, names]) => names.map((n) => [n, art] as const)));

export const EMPTY_SOCKET = 'icons/sockets/empty.webp';

// '' when the game has no socket picture for it.
export const socketArt = (name: string): string => (ART.has(name) ? `icons/sockets/${ART.get(name)}.webp` : '');

// Weapons one square wide in the inventory: their sockets go one under the other, on the rest in pairs.
const ONE_WIDE = new Set([
  'Acrid Wand', 'Akoyan Spear', 'Ashen Staff', 'Attuned Wand', 'Barbed Spear', 'Bladed Spear', 'Bloodletting Dagger', 'Bone Wand', 'Branched Spear',
  'Broad Spear', 'Charged Dirk', 'Chiming Staff', 'Cinquedea', 'Coursing Spear', 'Crescent Dagger', 'Critical Wand', 'Crone Knife', 'Crossblade Spear',
  'Dark Staff', 'Druidic Staff', 'Dueling Wand', 'Engraved Knife', 'Ethereal Blade', 'Fishing Rod', 'Flying Spear', 'Forked Spear', 'Frigid Wand',
  'Galvanic Wand', 'Gelid Staff', 'Glass Shank', 'Grand Spear', 'Guardian Spear', 'Hardwood Spear', 'Helix Spear', 'Hexed Blade', 'Honed Dagger',
  'Hunting Spear', 'Icicle Staff', 'Ironhead Spear', 'Jagged Spear', 'Mail Breaker', 'Massive Spear', 'Midnight Dirk', 'Moon Dagger', 'Obsidian Dagger',
  'Offering Wand', 'Orichalcum Spear', 'Ornate Knife', 'Paralysing Staff', 'Parrying Dagger', 'Perching Staff', 'Permafrost Staff', 'Phantom Kris',
  'Plate Piercer', 'Primordial Wand', 'Pronged Spear', 'Pyrophyte Staff', 'Ravenous Staff', 'Reaping Staff', 'Reflecting Staff', 'Rending Staff',
  'Ritual Dagger', 'Roaring Staff', 'Rotwood Oar', 'Runeforged Barbed Spear', 'Runeforged Bloodletting Dagger', 'Runeforged Crone Knife',
  'Runeforged Forked Spear', 'Runeforged Glass Shank', 'Runeforged Hardwood Spear', 'Runeforged Hunting Spear', 'Runeforged Ironhead Spear',
  'Runeforged War Spear', 'Runeforged Winged Spear', 'Runemastered Ironhead Spear', 'Sanctified Staff', 'Seaglass Spear', 'Searing Wand',
  'Simple Dagger', 'Siphoning Wand', 'Skinning Knife', 'Soaring Spear', 'Spectral Kris', 'Spiked Spear', 'Stalking Spear', 'Steelhead Spear',
  'Storm Dagger', 'Striking Spear', 'Swift Spear', 'Temple Spear', 'Torture Wand', 'Twisted Wand', 'Volatile Wand', 'Voltaic Staff', 'War Spear',
  'Winged Dagger', 'Winged Spear', 'Withered Wand',
]);

// A magic item has its base inside the name: "Heavy Obsidian Dagger of Skill".
export const isOneWide = (base: string): boolean => ONE_WIDE.has(base) || [...ONE_WIDE].some((name) => ` ${base} `.includes(` ${name} `));
