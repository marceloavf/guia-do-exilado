// Usage: npm run test:checkup
// Check-up of My character: which lines appear, in which order, and everything it must stay quiet about.
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { ROOT, collector } from './fixtures/test-harness.mjs';

// The app imports TypeScript files without extension.
registerHooks({
  resolve: (spec, ctx, next) => (/^\.\.?\//.test(spec) && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
const { checkup, improved, keepsDismissed, MAX_LINES } = await import('../renderer/src/web/my-character/checkup.ts');
const { checkupText, errandText, gainList, topicList, unsureText, wantText } = await import('../renderer/src/web/my-character/checkup-text.ts');
const { resolveGameMarkers } = await import('../renderer/src/web/background/game-terms.ts');
const { VENDOR_CLASSES, VENDOR_GROUPS } = await import('../renderer/src/web/stash-search/vendor-regex.ts');
const { rewardMatcher } = await import('../renderer/src/web/leveling/reward-search.ts');
const { PT_BR } = await import('../renderer/src/web/i18n/pt-BR.ts');
const { EN } = await import('../renderer/src/web/i18n/en.ts');

const { ok, same, done } = collector('conferência do personagem');

const SLOTS = ['Weapon 1', 'Weapon 2', 'Helmet', 'Body Armour', 'Gloves', 'Boots', 'Amulet', 'Ring 1', 'Ring 2', 'Belt'];
const resist = (total, over = {}) => ({ total, cap: 75, chosen: 0, fixed: false, ...over });
const attribute = (have, need, over = {}) => ({ have, need, source: 'Item', slot: 'Boots', name: 'Test Boots', ...over });
const slot = (name, over = {}) => ({ slot: name, equipped: true, name: 'Test Thing', rarity: 'RARE', level: 60, from_game: true, resists: { fire: 30, cold: 30, lightning: 30, chaos: 0 }, ...over });

// A finished level 92 character with nothing to fix; each case changes only what it is about.
const facts = (over = {}) => ({
  level: 92,
  level_known: true,
  quests: 'lent',
  quests_taken: [],
  unread: [],
  resists: { fire: resist(75), cold: resist(76), lightning: resist(75), chaos: resist(40) },
  chaos_immune: false,
  hits: { physical: 5000, fire: 9000, cold: 9100, lightning: 9000, chaos: 8000 },
  attributes: { str: attribute(120, 100), dex: attribute(90, 90), int: attribute(200, 150) },
  points: 114,
  points_lost: 0,
  extra_points: 0,
  open_attributes: 0,
  passives: [],
  spirit: { total: 100, free: 0, sure: true },
  slots: SLOTS.map((s) => slot(s)),
  gem: { name: 'Spark', level: 19, allowed: 20, top: 14, corrupted: false },
  damage: true,
  ...over,
});
const without = (name, base = facts()) => base.slots.map((s) => (s.slot === name ? { slot: name, equipped: false } : s));
const kinds = (over, dismissed) => checkup(facts(over), dismissed).lines.map((l) => l.kind);
const line = (over, dismissed) => checkup(facts(over), dismissed).lines[0];
const fire = (total, over) => ({ ...facts().resists, fire: resist(total, over) });
const hits = (over) => ({ ...facts().hits, ...over });

const TOPICS = ['empty', 'resist', 'attribute', 'points', 'gem'];
same(checkup(facts()), { notice: null, lines: [], checked: TOPICS, unsure: [], unread: [], rest: [], hidden: 0 }, 'personagem em ordem não tem linha');

// --- resistances ---
{
  const l = line({ resists: fire(59), hits: hits({ fire: 5500 }) });
  same([l.kind, l.gaps, l.campaign, l.now, l.keys], ['resist', [{ element: 'fire', total: 59, goal: 75 }], false, true, ['resist:fire']], 'fogo abaixo do teto');
  same(kinds({ resists: fire(66), hits: hits({ fire: 6000 }) }), [], 'menos de 10 pontos abaixo: o ato é um palpite');
  same(kinds({ resists: fire(61), hits: hits({ fire: 6000 }) }), [], 'faltam 14 numa importação sem recompensas: 5 podem ser da tatuagem');
  same(kinds({ quests: 'listed', quests_taken: ['Gembloom Skull', 'Gemrot Skull', 'Gemcrust Skull', 'Head of the Winter Wolf', 'Sisters of Garukhan', 'The Flame Core'], resists: fire(61), hits: hits({ fire: 6000 }) }), ['resist'], 'com as recompensas na importação a tatuagem já está na conta');
  same(kinds({ resists: fire(40), hits: hits({ fire: 8000 }) }), [], 'elemento que já aguenta tanto quanto os do teto (Doryani, conversão de dano)');
  same(kinds({ resists: fire(40, { fixed: true }), hits: hits({ fire: 4000 }) }), [], 'resistência que a build fixa não é erro');
  same(kinds({ quests: 'unknown', resists: fire(10), hits: hits({ fire: 2000 }) }), [], 'sem as recompensas de missão a conta não vale');
  same(kinds({ resists: fire(59), hits: hits({ fire: 5500 }), unread: ['+20% to all Elemental Resistances per Test'] }), [], 'linha de resistência que o PoB2 não entendeu, sem dizer quanto');
  const archon = { unread: ['Archon Buffs also grant +20% to all Elemental Resistances'] };
  same(kinds({ ...archon, resists: fire(50), hits: hits({ fire: 5000 }) }), [], 'os 20% que o PoB2 não leu podem cobrir a falta');
  same(kinds({ ...archon, resists: fire(-45), hits: hits({ fire: 2000 }) }), ['resist'], 'nem com os 20% chega: a linha aparece');
  same(kinds({ resists: fire(59), hits: hits({ fire: 5500 }), unread: ['Damage Penetrates 15% Fire Resistance', 'Enemies have -10% to Fire Resistance', 'Minions have +20% to all Elemental Resistances'] }), ['resist'], 'resistência de inimigo e lacaio não cala a linha');
  same(kinds({ resists: fire(74, { chosen: 30 }), hits: hits({ fire: 5500 }) }), ['resist'], 'o que a pessoa escreveu na configuração do PoB2 não conta');
  same(line({ resists: fire(80, { cap: 90 }), hits: hits({ fire: 7000 }) })?.kind, undefined, 'teto alto: 10 abaixo, e a tatuagem cobre metade');
}
// --- where the resistance button goes ---
{
  const weak = facts().slots.map((s) => (s.slot === 'Ring 2' ? slot('Ring 2', { resists: { fire: 0, cold: 40, lightning: 40, chaos: 0 } }) : s));
  same(line({ slots: weak, resists: fire(50), hits: hits({ fire: 5000 }) }).go, { to: 'upgrader', slot: 'Ring 2', want: { element: 'fire', min: 25 } }, 'mapas: a peça que menos dá a resistência que falta');
  const unique = weak.map((s) => (s.slot === 'Ring 2' ? { ...s, rarity: 'UNIQUE' } : s));
  same(line({ slots: unique, resists: fire(50), hits: hits({ fire: 5000 }) }).go, { to: 'upgrader', slot: 'Boots', want: { element: 'fire', min: 35 } }, 'único não é a peça a trocar');
  const none = facts().slots.map((s) => (s.slot === 'Boots' ? slot('Boots', { resists: { fire: 0, cold: 37, lightning: 37 } }) : s.slot === 'Gloves' ? slot('Gloves', { resists: {} }) : s));
  const cold = { resists: fire(50), hits: hits({ fire: 5000 }) };
  same(line({ ...cold, slots: none }).weakSlot, 'Gloves', 'entre duas sem fogo, a que não segura mais nada');
  same(line({ ...cold, slots: none, passives: ['Way of the Stonefist'] }).weakSlot, 'Boots', 'as luvas que viram punhos ficam');
  const plain = facts().slots.map((s) => (s.slot === 'Body Armour' ? slot('Body Armour', { rarity: 'NORMAL', resists: {} }) : s));
  same([line({ ...cold, slots: plain }).weakSlot, line({ ...cold, slots: plain, passives: ["Smith's Masterwork"] }).weakSlot], ['Body Armour', 'Boots'], 'Smith of Kitava só pode usar a armadura Normal');
  const low = line({ level: 40, points: 39, resists: { fire: resist(5), cold: resist(30), lightning: resist(-12), chaos: resist(0) }, hits: { physical: 900, fire: 800, cold: 1100, lightning: 700, chaos: 900 } });
  same([low.go, low.campaign, low.now, low.gaps.map((g) => g.goal)], [{ to: 'vendor', options: ['res:fire', 'res:light', 'res:allres'], classes: [], maxReqLevel: 40 }, true, true, [30, 30]], 'campanha: busca de vendedor, e resistência bem negativa é para agora');
  same(line({ level: 40, points: 39, resists: { fire: resist(-10), cold: resist(30), lightning: resist(30) } }).now, false, 'até -10% pode ser só o ato que o PoB2 supôs');
  const at = (level) => line({ level, points: level - 1, resists: { fire: resist(5), cold: resist(30), lightning: resist(30) } }).maybeMaps;
  same([at(59), at(60), at(64)], [false, true, true], 'do nível 60 ao 64 o personagem já pode estar nos mapas');
  const amulet = facts().slots.map((s) => (s.slot === 'Amulet' ? slot('Amulet', { resists: {} }) : s));
  same([line({ ...cold, slots: amulet }).weakSlot, line({ ...cold, slots: amulet, passives: ['Necromantic Talisman'] }).weakSlot], ['Amulet', 'Boots'], 'com Necromantic Talisman o amuleto só ajuda os lacaios');
  same(line({ level: 40, points: 39, resists: { fire: resist(15), cold: resist(30), lightning: resist(30), chaos: resist(0) } }).now, false, 'campanha: 15% ainda não é urgente');
}
same(kinds({ level: 19, points: 18, resists: fire(-20), hits: hits({ fire: 300 }) }), [], 'antes do nível 20 ninguém tem resistência');
same(kinds({ level: 40, points: 39, resists: fire(21) }), [], 'campanha: 21% perto da meta de 30%');

// --- attributes ---
{
  const l = line({ attributes: { ...facts().attributes, str: attribute(82, 100) } });
  same([l.kind, l.attribute, l.short, l.name, l.gem, l.go], ['attribute', 'str', 18, 'Boots', false, { to: 'vendor', options: ['attr:str'], classes: [], maxReqLevel: 0 }], 'força que falta para uma peça');
  const g = line({ attributes: { ...facts().attributes, dex: attribute(60, 90, { source: 'Gem', name: 'Spark' }) } });
  same([g.name, g.gem], ['Spark', true], 'destreza que falta para a gema');
  same(kinds({ attributes: { ...facts().attributes, str: attribute(87, 100) } }), [], 'até 13 faltam em personagens completos do ranking');
  same(kinds({ attributes: { ...facts().attributes, str: attribute(40, 100, { source: 'Support Gems' }) } }), [], 'suportes dos dois conjuntos de armas são somados pelo PoB2');
  same(kinds({ attributes: { ...facts().attributes, str: attribute(40, 100, { source: 'Other Set', name: 'Infernal Cry' }) } }), [], 'gema que só liga no outro conjunto de armas');
  same(kinds({ open_attributes: 2, attributes: { ...facts().attributes, str: attribute(40, 100) } }), [], 'nós de atributo sem escolha: a conta não vale');
  same(kinds({ unread: ['+5 to all Attributes per Test'], attributes: { ...facts().attributes, str: attribute(40, 100) } }), [], 'linha de atributo que o PoB2 não entendeu');
}

// --- passive points ---
same([line({ points: 85 }).points, line({ points: 85 }).now, line({ points: 85 }).go], [6, false, { to: 'tree' }], 'pontos passivos fora da árvore');
same(kinds({ points: 89 }), [], 'dois pontos na mão são normais');
same(kinds({ points: 85, points_lost: 5 }), [], 'pontos que o PoB2 não achou na árvore não estão sobrando');
same(kinds({ points: 85, level_known: false }), [], 'importação sem nível não diz nada sobre pontos');

// --- empty slots ---
same([line({ slots: without('Belt') }).slots, line({ slots: without('Belt') }).go], [['Belt'], { to: 'upgrader', slot: 'Belt', want: null }], 'espaço vazio');
same(kinds({ slots: without('Weapon 2') }), [], 'mão secundária vazia é escolha');
same(kinds({ slots: without('Weapon 1') }), [], 'mãos vazias que causam dano são uma build');
same(line({ slots: without('Weapon 1'), damage: false }).slots, ['Weapon 1'], 'sem arma e sem dano nenhum');
same(line({ slots: without('Weapon 1'), damage: false }).go, { to: 'vendor', options: [], classes: [], maxReqLevel: 0 }, 'sem arma, o Upgrader não sabe qual procurar: a pessoa escolhe no vendedor');
same(line({ slots: without('Weapon 1', facts({ slots: without('Boots') })), damage: false }).go, { to: 'upgrader', slot: 'Boots', want: null }, 'sem arma e sem botas: o Upgrader abre nas botas');
{
  const early = { level: 30, points: 29, resists: {}, ...{ slots: without('Ring 1', facts({ slots: without('Ring 2', facts({ slots: without('Boots') })) })).map((s) => ({ ...s, level: 28 })) } };
  same(line(early).go, { to: 'vendor', options: [], classes: ['boots', 'rings'], maxReqLevel: 30 }, 'na campanha, o vendedor já abre nas peças que faltam e no nível do personagem');
  same(line({ ...early, slots: without('Weapon 1').map((s) => ({ ...s, level: 28 })), damage: false }).go.classes, [], 'só a arma falta: a pessoa marca qual');
}
for (const build of [{ passives: ['Hollow Palm Technique'] }, { passives: ['Way of the Stonefist'] }]) same(kinds({ slots: without('Weapon 1'), damage: false, ...build }), [], `mãos vazias de propósito: ${build.passives}`);
same(kinds({ slots: without('Weapon 1').map((s) => (s.slot === 'Gloves' ? { ...s, name: 'Facebreaker, Test' } : s)), damage: false }), [], 'mãos vazias de propósito: Facebreaker');
same(kinds({ slots: without('Ring 1').map((s) => (s.slot === 'Ring 1' ? { ...s, closed: true } : s)) }), [], 'espaço que outro item manda deixar vazio');
same(kinds({ slots: without('Gloves'), passives: ['Way of the Stonefist'] }), [], 'luvas viram punhos: o PoB2 não lê a peça');
same(kinds({ slots: without('Helmet').map((s) => (s.slot === 'Body Armour' ? { ...s, name: 'Sorrowshroud, Test' } : s)) }), [], 'armadura que ocupa o capacete');
same(kinds({ level: 15, points: 14, resists: {}, slots: without('Ring 1') }), [], 'joias antes do nível 20');
same(kinds({ level: 11, points: 10, resists: {}, slots: without('Helmet') }), [], 'armadura antes do nível 12');

// --- a piece that PoB2 does not know: it is worn, and nothing that depends on it can be told ---
{
  const poor = { resists: { ...facts().resists, fire: resist(40), chaos: resist(-20) }, hits: hits({ fire: 4000, chaos: 2500 }), attributes: { ...facts().attributes, str: attribute(40, 100) } };
  same(kinds(poor), ['resist', 'attribute', 'chaos'], 'com todas as peças lidas');
  const unread = { ...poor, slots: without('Boots').map((s) => (s.slot === 'Boots' ? { ...s, unread: true } : s)) };
  same([kinds(unread), checkup(facts(unread)).unsure, checkup(facts(unread)).unread], [[], ['resist', 'attribute'], ['Boots']], 'botas de uma base nova: nem "nada equipado", nem o que elas dariam');
  same(kinds({ ...poor, slots: without('Gloves'), passives: ['Way of the Stonefist'] }), [], 'luvas viradas punhos que o arquivo não traz: podem ter a resistência que falta');
}

// --- main gem ---
{
  const gem = (over) => ({ gem: { ...facts().gem, ...over } });
  same([line(gem({ level: 14 })).kind, line(gem({ level: 14 })).allowed], ['gem', 18], 'gema principal atrasada; acima de 18 é raro');
  same(kinds(gem({ level: 16 })), [], 'gema 16 nos mapas não é erro');
  same(kinds(gem({ level: 12, corrupted: true })), [], 'gema corrompida não sobe');
  same(kinds({ ...gem({ level: 1, allowed: 20 }), damage: false }), [], 'skill principal que não causa dano (lacaio, aura) não é a gema a subir');
  same(kinds(gem({ level: 3, top: 20 })), [], 'uma gema muito atrás das outras é só ajuda, não a principal');
  same(kinds(gem({ level: 12, top: 14 })), ['gem'], 'todas atrasadas');
  same(kinds({ gem: undefined }), [], 'sem gema principal');
}

// --- campaign rewards ---
{
  const all = ['Gembloom Skull', 'Gemrot Skull', 'Gemcrust Skull', 'Head of the Winter Wolf', 'Sisters of Garukhan', 'The Flame Core'];
  same(kinds({ quests: 'listed', quests_taken: all }), [], 'todas as recompensas pegas');
  const l = line({ quests: 'listed', quests_taken: all.filter((r) => r !== 'Gemrot Skull') });
  same([l.kind, l.reward, l.amount, l.what, l.now, l.go], ['reward', 'Gemrot Skull', 30, 'spirit', false, { to: 'rewards', query: 'Spirit', act: 3 }], 'espírito deixado para trás');
  same(kinds({ quests: 'lent', quests_taken: [] }), [], 'importação que não lista recompensas não acusa nenhuma');
  const noSkull = { quests: 'listed', quests_taken: all.filter((r) => r !== 'Gemrot Skull') };
  same(kinds({ ...noSkull, spirit: { total: 70, free: -30, sure: true } }), [], 'reserva mais Espírito do que o PoB2 vê: a recompensa só não foi marcada');
  same(kinds({ ...noSkull, passives: ['Embrace the Night'] }), [], 'build que não tem Espírito');
  same(kinds({ level: 24, points: 23, resists: {}, quests: 'listed', quests_taken: ['The Flame Core'], slots: facts().slots.map((s) => ({ ...s, level: 20 })) }), [], 'nível 24: o ato 1 acabou há pouco');
  same(kinds({ level: 45, points: 44, quests: 'listed', quests_taken: ['Gembloom Skull', 'Head of the Winter Wolf', 'Sisters of Garukhan'], resists: { fire: resist(40), cold: resist(40), lightning: resist(40) } }), [], 'recompensa de ato que ainda não acabou');
}

// --- chaos and Spirit ---
{
  const poor = { resists: { ...facts().resists, chaos: resist(-20) }, hits: hits({ chaos: 2500 }) };
  same([line(poor).kind, line(poor).total, line(poor).now], ['chaos', -20, false], 'caos abaixo do golpe físico');
  same(kinds({ ...poor, chaos_immune: true }), [], 'Inoculação do Caos');
  same(kinds({ ...poor, hits: hits({ chaos: 4200 }) }), [], 'caos perto do físico não é o que mata');
  same(kinds({ ...poor, level: 74, points: 73 }), [], 'caos antes do nível 75');
  same(kinds({ resists: { ...facts().resists, chaos: resist(30) }, hits: hits({ chaos: 2500 }) }), [], 'caos com 30% já está cuidado');
  same(kinds({ ...poor, resists: { ...facts().resists, chaos: resist(-20, { fixed: true }) } }), [], 'caos que um item fixa');
  same(kinds({ ...poor, resists: { ...facts().resists, chaos: resist(20, { chosen: -30 }) } }), [], 'caos que a build abre mão de propósito');
  same(kinds({ ...poor, unread: ['+13% to Chaos Resistance per Test'] }), [], 'linha de caos que o PoB2 não entendeu');
  const all = ['Gembloom Skull', 'Gemrot Skull', 'Gemcrust Skull', 'Head of the Winter Wolf', 'Sisters of Garukhan', 'The Flame Core'];
  same(line({ quests: 'listed', quests_taken: all, spirit: { total: 100, free: 40, sure: true } }).free, 40, 'espírito sobrando');
  same(kinds({ quests: 'listed', quests_taken: all, spirit: { total: 100, free: 29, sure: true } }), [], 'menos de 30 livres pode estar guardado para suportes');
  same(kinds({ quests: 'lent', spirit: { total: 100, free: 60, sure: true } }), [], 'espírito das missões é suposto: não acusa');
  same(kinds({ quests: 'listed', quests_taken: all, spirit: { total: 100, free: 60, sure: false } }), [], 'lacaios: o PoB2 não sabe quantos são');
  same(line({ quests: 'listed', quests_taken: all, spirit: { total: 100, free: 60, sure: true }, unread: ['Possessed by Spirit Of The Wolf for 11 seconds on use'] }).free, 60, 'o espírito do lobo não é o Espírito');
}

// --- codes that cannot be checked ---
const notice = (over) => checkup(facts(over)).notice;
const itemsOf = (level) => ({ slots: facts().slots.map((s) => ({ ...s, level })) });
same(notice({ slots: SLOTS.map((s) => ({ slot: s, equipped: false })) }), { kind: 'no-items', n: 0 }, 'importação sem itens');
same(notice({ slots: facts().slots.map((s) => ({ ...s, from_game: false })) }), { kind: 'plan', n: 0 }, 'plano feito à mão');
same(notice({ slots: facts().slots.map((s) => ({ ...s, from_game: s.slot === 'Belt' })) }), null, 'um item do jogo basta para ser um personagem');
same(notice({ points: 14 }).kind, 'no-tree', 'só os itens foram importados');
// The first import of only the items: with no tree, PoB2 goes back to level 1.
same(notice({ level: 1, level_known: false, points: 0, resists: {}, ...itemsOf(60) }).kind, 'no-tree', 'só os itens, e o PoB2 voltou para o nível 1');
same(checkup(facts({ level_known: false, attributes: { ...facts().attributes, str: attribute(10, 100) } })).lines, [], 'nível calculado pelo PoB2: atributos não valem');
same(notice({ points: 60, points_lost: 31 }).kind, 'no-tree', 'árvore que o PoB2 não reconhece');
same(notice({ points: 83, points_lost: 8 }), null, 'poucos nós perdidos são de joia e unção');
same(notice({ points: 80, points_lost: 10 }), null, 'um de cada nove pontos perdido ainda é normal');
same(notice({ points: 70 }), null, 'árvore atrasada, mas ainda deste personagem');
same(notice({ level: 10, level_known: false, points: 9, resists: {}, ...itemsOf(8) }), null, 'importação sem nível próprio é conferida');
same(notice({ points: 40 }), { kind: 'old-tree', n: 40 }, 'árvore de outro dia, e o texto diz quantos pontos ela tem');
same(notice({ level: 12, points: 3, resists: {} }), null, 'poucos pontos no começo não são importação pela metade');
same(kinds({ level: 24, points: 13, resists: {}, ...itemsOf(22) }), ['points'], 'novato que guardou quase metade dos pontos recebe a conferência');
same(notice({ level: 45, points: 44, resists: {}, ...itemsOf(11) }), { kind: 'old-items', n: 11 }, 'itens de outro dia');
same(notice({ level: 45, points: 44, resists: {}, ...itemsOf(24) }), null, 'itens um pouco atrasados são só isso');

// --- items imported again without the tree: what depends on the tree is not "fix now" ---
{
  const str = { attributes: { ...facts().attributes, str: attribute(82, 100) } };
  const behind = line({ ...str, points: 108 });
  same([behind.kind, behind.oldTree, behind.now], ['attribute', true, false], 'faltam pontos das missões: pode ser a árvore antiga');
  same([line({ ...str, points: 112 }).oldTree, line({ ...str, points: 112 }).now], [false, true], 'árvore completa: o atributo falta mesmo');
  const both = checkup(facts({ ...str, points: 85 })).lines;
  same(both.map((l) => [l.kind, l.now]), [['points', false], ['attribute', false]], 'a árvore vem antes do atributo');
  same(line({ level: 40, points: 44, ...str, resists: {}, ...itemsOf(38) }).oldTree, false, 'nível 40 com os pontos da primeira parte');
  same(line({ level: 40, points: 32, ...str, resists: {}, ...itemsOf(38) }, ['points']).oldTree, true, 'itens do nível 40 e árvore do 32');
}

// --- at most three, the most urgent first, and "does not apply to me" ---
{
  const mess = {
    slots: without('Belt'),
    resists: { ...facts().resists, fire: resist(30), chaos: resist(-40) },
    hits: hits({ fire: 3000, chaos: 2000 }),
    attributes: { ...facts().attributes, str: attribute(60, 100) },
    points: 80,
    gem: { name: 'Spark', level: 12, allowed: 20, top: 12, corrupted: false },
  };
  const all = checkup(facts(mess));
  same([all.lines.map((l) => l.kind), all.rest.map((l) => l.kind), MAX_LINES], [['empty', 'resist', 'points'], ['attribute', 'gem', 'chaos'], 3], 'no máximo três, da mais urgente para a menos');
  ok(![...all.lines, ...all.rest].some((l) => 'rank' in l), 'a ordem interna não sai');
  const less = checkup(facts(mess), ['empty:Belt', 'resist:fire']);
  same([less.lines.map((l) => l.kind), less.rest.map((l) => l.kind), less.hidden], [['points', 'attribute', 'gem'], ['chaos'], 2], 'esconder uma linha traz a próxima');
  const two = { resists: { ...facts().resists, fire: resist(40), cold: resist(45) }, hits: hits({ fire: 4000, cold: 4000 }) };
  same(line(two, ['resist:fire']).gaps.map((g) => g.element), ['cold'], 'esconder o fogo não esconde o frio');
  same(checkup(facts(), ['resist:fire', 'chaos']).hidden, 0, 'o que já foi resolvido não conta como escondido');
  same(checkup(facts(two), ['resist:fire', 'resist:cold']).hidden, 1, 'uma linha com dois elementos conta como uma escondida');
}

// --- what the Upgrader asks of the new piece ---
{
  const gives = (element, n) => facts().slots.map((s) => (s.slot === 'Ring 2' ? slot('Ring 2', { resists: { fire: 0, cold: 0, lightning: 0, chaos: 0, [element]: n } }) : { ...s, rarity: 'UNIQUE' }));
  const want = (total, given) => line({ slots: gives('fire', given), resists: fire(total), hits: hits({ fire: 5000 }) }).go.want;
  same(want(41, 0), { element: 'fire', min: 25 }, 'faltam 34 e o anel não dá nada: 25, que peças comuns alcançam');
  same(want(58, 0), { element: 'fire', min: 15 }, 'faltam 17: pede só o que falta, em passos de 5');
  same(want(41, 18), { element: 'fire', min: 25 }, 'sempre mais do que a peça de hoje');
  same(want(41, 30), { element: 'fire', min: 35 }, 'peça boa: ainda há melhores');
  same(want(41, 38), null, 'peça que já dá muito: o filtro esconderia quase tudo');
  const two = line({ slots: gives('fire', 0), resists: { ...facts().resists, fire: resist(60), cold: resist(20) }, hits: hits({ fire: 5000, cold: 3000 }) });
  same(two.go.want, { element: 'cold', min: 25 }, 'com dois elementos, pede o que falta mais');
  const chaos = line({ slots: gives('fire', 0), resists: { ...facts().resists, chaos: resist(-20) }, hits: hits({ chaos: 2500 }) });
  same([chaos.weakSlot, chaos.go.want], ['Ring 2', { element: 'chaos', min: 10 }], 'caos é mais raro: pede 10');
  same(line({ level: 92, resists: fire(50), hits: hits({ fire: 5000 }), slots: facts().slots.map((s) => ({ ...s, rarity: 'UNIQUE' })) }).go, { to: 'vendor', options: ['res:fire', 'res:allres'], classes: [], maxReqLevel: 0 }, 'só únicos: vendedor, sem limite de nível no fim do jogo');
}

// --- "it got better": only what the check-up had pointed at, and only what both readings prove ---
{
  const poor = { resists: { ...facts().resists, fire: resist(41), chaos: resist(-20) }, hits: hits({ fire: 4000, chaos: 2500 }), attributes: { ...facts().attributes, str: attribute(61, 79) }, gem: { ...facts().gem, level: 14 } };
  const gains = (now, was = poor, dismissed = []) => improved(facts(was), facts({ ...poor, ...now }), dismissed);
  const fireNow = (total, over) => ({ resists: { ...poor.resists, fire: resist(total, over) } });
  same(gains({}), [], 'nada mudou: nada a dizer');
  same(gains(fireNow(75)), [{ kind: 'resist', element: 'fire', from: 41, to: 75 }], 'fogo arrumado');
  same(gains(fireNow(60)), [{ kind: 'resist', element: 'fire', from: 41, to: 60 }], 'melhorou, mesmo sem chegar lá');
  same(gains(fireNow(84)).map((g) => g.to), [75], 'o que passa do máximo não conta');
  same(gains(fireNow(30)), [], 'piorou: a linha já diz, sem comentário');
  same(gains(fireNow(75, { chosen: 34 })), [], 'número escrito na configuração do PoB2 não é melhora');
  same(gains({ resists: { ...poor.resists, chaos: resist(15) } }), [{ kind: 'resist', element: 'chaos', from: -20, to: 15 }], 'caos');
  same(gains({ attributes: { ...facts().attributes, str: attribute(79, 79) } }), [{ kind: 'attribute', attribute: 'str', from: 61, to: 79 }], 'força');
  same(gains({ attributes: { ...facts().attributes, str: attribute(61, 50) } }), [{ kind: 'attribute', attribute: 'str', from: 61, to: 61 }], 'a peça que pedia força saiu');
  same(gains({ gem: { ...facts().gem, level: 17 } }), [{ kind: 'gem', name: 'Spark', from: 14, to: 17 }], 'gema');
  same(gains({ gem: { ...facts().gem, name: 'Arc', level: 17 } }), [], 'outra gema principal não é a mesma mais alta');
  same(gains(fireNow(75), poor, ['resist:fire']), [], 'o que não vale para a pessoa não é comemorado');
  same(gains({ ...fireNow(75), unread: ['Cold Resistance is unaffected by Area Penalties', '+20% to all Elemental Resistances per Test'] }), [], 'agora não dá para conferir: não diz que melhorou');
  same(gains({ ...fireNow(75), quests: 'listed', quests_taken: [] }), [], 'recompensas contadas de outro jeito: o número mudou sem o personagem mudar');
  same(gains({ ...fireNow(75), slots: SLOTS.map((s) => ({ slot: s, equipped: false })) }), [], 'importação sem itens não é melhora');
  // At level 65 the app lends one more reward, and nothing on the character changed.
  const early = { ...poor, level: 91, points: 113 };
  same([gains(fireNow(51), early), gains(fireNow(52), early).length], [[], 1], 'subiu de nível: 10 pontos podem ser só da recompensa emprestada');
  const bare = { slots: without('Belt') };
  same(gains({}, { ...poor, ...bare }), [{ kind: 'empty', slot: 'Belt' }], 'espaço preenchido');
  same(improved(facts(bare), facts({ slots: without('Belt').map((s) => (s.slot === 'Belt' ? { ...s, unread: true } : s)) })), [{ kind: 'empty', slot: 'Belt' }], 'peça que o PoB2 não conhece também preenche');
}

// --- the same character later ---
{
  const who = (className, level, ascendancy = '') => ({ className, ascendancy, level });
  same(keepsDismissed(who('Monk', 80), who('Monk', 84)), true, 'mesma classe, nível maior');
  same(keepsDismissed(who('Monk', 80), who('Monk', 12)), false, 'nível menor é outro personagem');
  same(keepsDismissed(who('Monk', 80), who('Witch', 90)), false, 'outra classe');
  same(keepsDismissed(who('Monk', 80, 'Invoker'), who('Monk', 90, 'Acolyte of Chayula')), false, 'outra ascendência');
  same(keepsDismissed(who('Monk', 30), who('Monk', 45, 'Invoker')), true, 'ainda na campanha, com a ascendência nova');
  same(keepsDismissed(who('Monk', 60), who('Monk', 66)), false, 'nos mapas as metas são outras: o que foi escondido na campanha volta');
  same(keepsDismissed(who('', null), who('', null)), false, 'sem classe não dá para saber');
}

// --- what the panel says that it checked ---
{
  const told = (over) => checkup(facts(over));
  same(told({ unread: ['Cold Resistance is unaffected by Area Penalties'], resists: fire(-39), hits: hits({ fire: 2000 }) }).unsure, ['resist'], 'resistência que não dá para conferir não é dita como conferida');
  same(told({ open_attributes: 2 }).unsure, ['attribute'], 'atributos sem escolha na árvore');
  same(told({ damage: false }).unsure, ['gem'], 'skill principal que não causa dano');
  same(told({ level_known: false }).unsure, ['attribute', 'points'], 'nível calculado pelo PoB2');
  same([told({ slots: without('Belt') }).checked, told({ slots: without('Belt') }).unsure], [TOPICS, []], 'uma linha na tela também é coisa conferida');
}

// --- every kind of line: hidden by its button, led to a screen that has what it asks, and written in both languages ---
{
  const bonuses = JSON.parse(fs.readFileSync(path.join(ROOT, 'renderer/public/data/campaign-bonuses.json'), 'utf8')).bonuses;
  const vendorClasses = new Set(VENDOR_CLASSES.flatMap((g) => g.options.map((o) => o.id)));
  const vendorOptions = new Set(VENDOR_GROUPS.flatMap((g) => g.options.map((o) => `${g.id}:${o.id}`)));
  const TO = { empty: 'upgrader', points: 'tree', gem: 'gems', reward: 'rewards', spirit: 'gems', attribute: 'vendor' };
  const quests = { quests: 'listed', quests_taken: [] };
  const cases = [
    { slots: without('Belt') },
    { slots: without('Belt', facts({ slots: without('Boots') })) },
    { slots: without('Weapon 1'), damage: false },
    { level: 62, points: 61, resists: { fire: resist(5), cold: resist(30), lightning: resist(30) } },
    { resists: { ...facts().resists, chaos: resist(-20) }, hits: hits({ chaos: 2500 }), slots: facts().slots.map((s) => ({ ...s, rarity: 'UNIQUE' })) },
    { level: 30, points: 29, resists: {}, slots: without('Belt', facts({ slots: without('Ring 2') })).map((s) => ({ ...s, level: 28 })) },
    ...['Gembloom Skull', 'Gemrot Skull', 'Gemcrust Skull', 'Head of the Winter Wolf', 'Sisters of Garukhan', 'The Flame Core'].map((r, _i, all) => ({ ...quests, quests_taken: all.filter((x) => x !== r) })),
    { resists: fire(50), hits: hits({ fire: 5000 }) },
    { resists: fire(50), hits: hits({ fire: 5000 }), slots: facts().slots.map((s) => ({ ...s, rarity: 'UNIQUE' })) },
    { level: 40, points: 39, resists: { fire: resist(5), cold: resist(30), lightning: resist(30) } },
    ...['str', 'dex', 'int'].map((a) => ({ attributes: { ...facts().attributes, [a]: attribute(50, 100) } })),
    { attributes: { ...facts().attributes, dex: attribute(50, 100, { source: 'Gem', name: 'Spark' }) } },
    { points: 80 },
    { gem: { name: 'Spark', level: 10, allowed: 20, top: 10, corrupted: false } },
    { ...quests },
    { ...quests, quests_taken: ['Gembloom Skull', 'Gemrot Skull', 'Gemcrust Skull'] },
    { resists: { ...facts().resists, chaos: resist(-20) }, hits: hits({ chaos: 2500 }) },
    { ...quests, quests_taken: ['Gembloom Skull', 'Gemrot Skull', 'Gemcrust Skull', 'Head of the Winter Wolf', 'Sisters of Garukhan', 'The Flame Core'], spirit: { free: 50, sure: true } },
  ];
  for (const over of cases)
    for (const l of checkup(facts(over)).lines) {
      const again = checkup(facts(over), l.keys);
      ok(!again.lines.some((x) => x.keys.some((k) => l.keys.includes(k))), `"Não vale para mim" some com a linha ${l.kind}`);
      same(again.hidden, 1, `uma linha ${l.kind} escondida`);
      if (l.go.to === 'vendor') ok(l.go.options.every((o) => vendorOptions.has(o)) && l.go.classes.every((c) => vendorClasses.has(c)), `a busca de vendedor tem ${l.go.options} e ${l.go.classes}`);
      if (l.kind === 'attribute') same(l.go.options, [`attr:${l.attribute}`], 'o botão procura o atributo que falta');
      if (l.kind === 'reward') {
        const found = bonuses.filter((b) => b.act === l.go.act && rewardMatcher(l.go.query)(b.act, [b.title, b.how, b.where]));
        same([l.go.act, found.map((b) => [b.value, JSON.stringify(b).includes(l.reward)])], [l.act, [[l.amount, true]]], `Recompensas mostra ${l.reward} no ato ${l.act}`);
      }
      if (TO[l.kind] && l.kind !== 'empty') same(l.go.to, TO[l.kind], `botão da linha ${l.kind}`);
    }
  const seen = new Set();
  const written = (lang, what, value) => ok(value && !/[{}]|undefined|NaN/.test(value), `${lang} ${what}: ${value}`);
  for (const [lang, dict] of [['pt-BR', PT_BR], ['en', EN]]) {
    const missing = [];
    const t = (key, params) => {
      if (!(key in dict)) missing.push(key);
      let text = resolveGameMarkers(dict[key] ?? key, 'en', lang, (en) => en);
      for (const [k, v] of Object.entries(params ?? {})) text = text.replaceAll(`{${k}}`, String(v));
      return text;
    };
    for (const over of cases)
      for (const l of checkup(facts(over)).lines) {
        seen.add(l.kind);
        const i18n = { t, locale: () => lang };
        const { chips, ...text } = checkupText(i18n, l, (name) => name);
        for (const [part, value] of Object.entries(text)) written(lang, `${l.kind} ${part}`, value);
        for (const c of chips) written(lang, `${l.kind} etiqueta`, c.text);
        ok(chips.every((c) => text.title.includes(c.text) && text.title.includes(c.value)), `${lang} ${l.kind}: o título inteiro diz o que as etiquetas mostram`);
        if (l.go.to === 'vendor' || l.go.to === 'upgrader') written(lang, `${l.kind} na outra tela`, errandText(i18n, l, (name) => name).reason);
        if (l.go.want) written(lang, 'filtro do Upgrader', wantText(i18n, l.go.want));
      }
    same(missing, [], `${lang}: chaves que faltam`);
  }
  // The numbers and names of the character, and not only a sentence without holes.
  const t = (key, params) => Object.entries(params ?? {}).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, String(v)), resolveGameMarkers(PT_BR[key], 'en', 'pt-BR', (en) => en));
  const pt = { t, locale: () => 'pt-BR' };
  const text = (over) => checkupText(pt, line(over), (n) => `<${n}>`);
  const has = (value, parts, msg) => ok(parts.every((p) => value.includes(p)), `${msg}: ${value}`);
  const low = text({ level: 40, points: 39, resists: { fire: resist(5), cold: resist(30), lightning: resist(-12) } });
  has(low.title, ['5%', '-12%'], 'o número do personagem');
  has(low.detail, ['30%', 'campanha'], 'a meta da campanha');
  has(text({ level: 62, points: 61, resists: { fire: resist(5), cold: resist(30), lightning: resist(30) } }).detail, ['30%', '75%'], 'fim da campanha: as duas metas');
  has(text({ resists: fire(50), hits: hits({ fire: 5000 }) }).detail, ['75%', 'Botas'], 'a meta dos mapas e a peça');
  const titles = ['str', 'dex', 'int'].map((a) => text({ attributes: { ...facts().attributes, [a]: attribute(50, 100) } }).title);
  same([new Set(titles).size, titles.every((s) => s.includes('50'))], [3, true], 'cada atributo com o seu nome e quanto falta');
  has(text({ gem: { name: 'Spark', level: 10, allowed: 20, top: 10, corrupted: false } }).title, ['<Spark>', '10'], 'a gema no idioma do jogo');
  has(text({ points: 108, attributes: { ...facts().attributes, str: attribute(50, 100) } }).detail, ['árvore', 'importe'], 'árvore antiga');
  const all = ['Gembloom Skull', 'Gemrot Skull', 'Gemcrust Skull', 'Head of the Winter Wolf', 'Sisters of Garukhan', 'The Flame Core'];
  has(text({ ...quests, quests_taken: all.filter((r) => r !== 'Gemrot Skull') }).title, ['+30 ', 'ato 3'], 'Espírito sem porcentagem');
  has(text({ ...quests, quests_taken: all.filter((r) => r !== 'The Flame Core') }).title, ['+10% ', 'ato 3'], 'resistência com porcentagem');
  has(text({ slots: without('Belt', facts({ slots: without('Boots') })) }).title, ['Botas', 'Cinto'], 'todas as peças que faltam');
  has(topicList(pt, ['resist', 'attribute', 'gem']), ['resistências, atributos e gema principal'], 'lista do que foi conferido');
  // Names of the game stay in English here: the test has no lists of the game.
  const errand = (over) => errandText(pt, line(over), (n) => `<${n}>`);
  const two = errand({ resists: { ...facts().resists, fire: resist(50), cold: resist(40) }, hits: hits({ fire: 5000, cold: 4000 }) });
  same([two.reason.endsWith(': Fire 50%, Cold 40%.'), two.hint], [true, ''], 'no Upgrader: só o que arrumar, porque ele já abre na peça');
  ok(errand({ attributes: { ...facts().attributes, str: attribute(50, 100) } }).hint.includes('Ctrl+F'), 'no vendedor: como usar o texto no jogo');
  ok(errand({ slots: without('Weapon 1'), damage: false }).hint.startsWith('Marque a sua arma'), 'sem arma: antes, marcar o tipo dela');
  const unsure = (over) => unsureText(pt, checkup(facts(over)));
  const boots = { slots: without('Boots').map((s) => (s.slot === 'Boots' ? { ...s, unread: true } : s)) };
  same([unsure({}), unsure(boots).length, unsure({ ...boots, damage: false }).length], [[], 1, 2], 'a peça que o PoB2 não leu explica só o que depende dela');
  has(unsure(boots)[0], ['Botas', 'resistências e atributos'], 'qual peça, e o que ficou sem conferir');
  has(unsure({ ...boots, damage: false })[1], ['gema principal'], 'o resto tem outro motivo');
  const gains = [
    { kind: 'resist', element: 'fire', from: 41, to: 75 },
    { kind: 'attribute', attribute: 'str', from: 61, to: 61 },
    { kind: 'gem', name: 'Spark', from: 14, to: 17 },
    { kind: 'empty', slot: 'Belt' },
  ];
  same(gainList(pt, gains, (n) => `<${n}>`), 'Fire 41% → 75%, Strength e <Spark> 14 → 17', 'no máximo três melhoras, curtas');
  same(gainList(pt, gains.slice(3), String), 'Cinto', 'uma só');
  same([...seen].sort(), ['attribute', 'chaos', 'empty', 'gem', 'points', 'resist', 'reward', 'spirit'], 'todos os tipos de linha passaram pelo texto');
}
done();
