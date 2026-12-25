// Usage: npm run test:checkup-page
// What surrounds the check-up of My character: what PoB2 is asked, what an update or another character changes in the saved
// choices, when the numbers are read again, where each button goes, and what the screen it opens says.
import { collector, installTsHarness, provide, signal } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('página da conferência');

// ---------- saved choices (PobService) ----------
class ConfigService {}
class I18n {}
class ItemLangService {}
class FollowGemData {}
class RewardsService {}
class UpgradeSearchService {}
class PobUpgradeStore {}
class DataService {}
class WaystoneTradeService {}
class CharacterService {}
class CharacterUpdateService {}
class FollowArtService {}
class Router {}
const calls = [];
let answer;
const bridge = {
  isElectron: true,
  pob: {
    onStatus: () => () => undefined,
    status: async () => ({ state: 'idle' }),
    loadBuild: async (o) => (calls.push(['loadBuild', o]), { ok: true, data: { presets: null } }),
    characterFacts: async (o) => (calls.push(['characterFacts', o]), { ok: true, data: {} }),
    damageSkills: async (o) => (calls.push(['damageSkills', o]), { ok: true, data: [] }),
    deleteXml: async (p) => calls.push(['deleteXml', p]),
  },
  character: {
    import: async () => (calls.push(['import']), answer),
    openFile: async () => (calls.push(['openFile']), answer),
    refresh: async () => (calls.push(['refresh']), answer),
    forget: async () => calls.push(['forget']),
  },
};
const asIs = (cls) => ({ [cls.name]: cls });
installTsHarness({
  virtual: {
    './bridge': { bridge },
    '../background/bridge': { bridge },
    './config.service': asIs(ConfigService),
    '../background/config.service': asIs(ConfigService),
    '../i18n/i18n': { I18n, TPipe: class {} },
    '../item-check/item-lang.service': asIs(ItemLangService),
    '../builds/follow/card/follow-gem-data': asIs(FollowGemData),
    '../leveling/rewards.service': asIs(RewardsService),
    '../upgrader/upgrade-search.service': asIs(UpgradeSearchService),
    '../ui/icon.component': { IconComponent: class {} },
    '../ui/busy.directive': { BusyDirective: class {} },
    '../builds/follow/follow-art.service': asIs(FollowArtService),
    './character-update.service': asIs(CharacterUpdateService),
    '@angular/common': { NgTemplateOutlet: class {} },
    './pob-upgrade.store': { PobUpgradeStore, DEFAULT_WEIGHTS: [], MAX_PAGES: 10 },
    '../background/data.service': asIs(DataService),
    '../map-check/waystone-trade.service': asIs(WaystoneTradeService),
    './character.service': asIs(CharacterService),
    '@angular/router': { Router, RouterLink: class {} },
  },
});
const { ElementRef, Injector } = await import('@angular/core');
const EMPTY = { pob: { enabled: true, pobPath: 'C:\\PoB', profiles: [], activeProfileId: '' }, character: null, checkup: { dismissed: [] } };
const config = signal(EMPTY);
const cfg = { config, update: (fn) => config.set(fn(config())), patch: (key, part) => config.update((c) => ({ ...c, [key]: { ...c[key], ...part } })) };
provide(ConfigService, cfg);
provide(I18n, { t: (key, params) => `${key}${params ? ' ' + JSON.stringify(params) : ''}`, locale: () => 'pt-BR' });
provide(ItemLangService, {});
const { PobService } = await import('../renderer/src/web/background/pob.service.ts');
const pob = new PobService();
const profile = () => pob.characterProfile();
const dismissed = () => config().checkup.dismissed;
const last = (name) => calls.findLast(([n]) => n === name)?.[1];
const good = (level, className = 'Monk', ascendancy = 'Invoker', more = {}) => ({ ok: true, xmlPath: 'C:\\x\\character.xml', meta: { level, className, ascendancy }, ...more });

answer = good(90);
await pob.setCharacter('codigo');
same([profile().itemSetId, profile().treeSetId, profile().loadoutId, config().character.level], [undefined, undefined, undefined, 90], 'personagem novo começa com os conjuntos do arquivo');
config.update((c) => ({ ...c, pob: { ...c.pob, profiles: c.pob.profiles.map((p) => ({ ...p, itemSetId: '2', treeSetId: '3', loadoutId: 'Mapa', skillId: 's1', context: 'BOSS' })) }, checkup: { dismissed: ['gem'] } }));

const picks = { pobPath: 'C:\\PoB', buildPath: 'C:\\x\\character.xml', context: 'BOSS', itemSet: '2', treeSet: '3', loadout: 'Mapa', skill: 's1' };
await pob.characterFacts(true);
same(last('characterFacts'), { ...picks, quiet: true }, 'a conferência usa os conjuntos escolhidos, e a que abre com a página não pergunta nada');
await pob.characterFacts(false);
same(last('characterFacts').quiet, false, 'o clique pode perguntar');
await pob.loadActiveProfile();
await pob.damageSkills();
same([last('loadBuild'), last('damageSkills')], [picks, picks], 'as mesmas escolhas em todas as chamadas: o PoB2 não carrega de novo');

calls.length = 0;
answer = good(92, 'Monk', 'Invoker', { changed: {}, sets: { itemSetId: '2', treeSetId: '' } });
same((await pob.refreshCharacter()).ok, true, 'atualizar');
same(calls.filter(([n]) => ['refresh', 'openFile', 'import'].includes(n)), [['refresh']], 'Atualizar lê o arquivo lembrado, sem abrir a janela do Windows');
same([profile().itemSetId, profile().treeSetId, profile().loadoutId, profile().skillId, profile().context], ['2', '', 'Mapa', 's1', 'BOSS'], 'Atualizar guarda as escolhas que o arquivo ainda tem');
same([config().character.level, dismissed()], [92, ['gem']], 'o mesmo personagem continua com o que foi escondido');

const before = config();
answer = { ok: false, code: 'gone' };
await pob.refreshCharacter();
ok(config() === before, 'uma atualização que falhou não muda nada');
answer = good(98, 'Monk', 'Acolyte of Chayula');
await pob.openCharacterFile();
same([dismissed(), profile().itemSetId], [[], undefined], 'outro personagem da mesma classe: nada escondido, nenhum conjunto herdado');
// Which file the character comes from: two of the same class are only told apart by it.
{
  const first = pob.characterFile();
  await pob.refreshCharacter();
  const updated = pob.characterFile();
  answer = { ok: false, code: 'cancelled' };
  await pob.openCharacterFile();
  const cancelled = pob.characterFile();
  answer = good(99, 'Monk', 'Acolyte of Chayula');
  await new Promise((r) => setTimeout(r, 2));
  await pob.openCharacterFile();
  const another = pob.characterFile();
  await pob.setCharacter('codigo');
  same([first > 0, updated === first, cancelled === first, another > first, pob.characterFile()], [true, true, true, true, 0], 'Atualizar é o mesmo arquivo; abrir outro é outro personagem; um código não tem arquivo');
}
config.update((c) => ({ ...c, checkup: { dismissed: ['gem'] } }));
answer = good(12, 'Witch', '');
await pob.setCharacter('codigo');
same(dismissed(), [], 'outra classe');

config.update((c) => ({ ...c, checkup: { dismissed: ['gem'] } }));
calls.length = 0;
await pob.clearCharacter();
same([profile(), dismissed(), calls.map(([n]) => n)], [null, [], ['deleteXml', 'forget']], 'remover esquece o personagem, o arquivo e o que foi escondido');

// ---------- when the numbers are read again (CheckupService) ----------
const { CheckupService } = await import('../renderer/src/web/my-character/checkup.service.ts');
{
  const reads = [];
  const read = (over) => ({ ok: true, data: { level: 90, quests: 'lent', ...over } });
  let next = read();
  provide(PobService, { characterFacts: async (quiet) => (reads.push(quiet), typeof next === 'function' ? next() : next) });
  const service = new CheckupService();
  const day = (n) => config.update((c) => ({ ...c, character: { pastedAt: n } }));
  same([await service.facts('a', 1, true), await service.facts('a', 1, true), reads], [next, next, [true]], 'abrir a página de novo não calcula de novo');
  same([service.good().facts.level, service.before()], [90, null], 'a primeira leitura não tem com o que comparar');
  next = read({ level: 91 });
  await service.facts('a', 2, true);
  same([service.good().facts.level, service.before()?.level], [91, 90], 'o mesmo personagem em outro dia: guarda a leitura de antes');
  next = read({ level: 80 });
  await service.facts('a', 3, true);
  same(service.before(), null, 'nível menor é outro personagem');
  next = read({ level: 95 });
  await Promise.all([service.facts('b', 4, true), service.facts('b', 4, true)]);
  same([reads.length, service.before()], [4, null], 'outro personagem calcula, dois pedidos juntos são um só, e nada é comparado');

  day(4);
  same(service.lent(), true, 'os bônus da campanha estão só na conferência: o Upgrader avisa');
  day(5);
  same(service.lent(), false, 'o aviso é do personagem conferido, não do que veio depois');
  next = read({ quests: 'listed' });
  await service.facts('b', 5, true);
  same(service.lent(), false, 'o código já traz os bônus: nada a avisar');

  next = { ok: false, code: 'POB_PATH_UNTRUSTED' };
  same((await service.facts('c', 6, true)).ok, false, 'pasta não confirmada');
  same(service.good().who, 'b', 'uma falha não apaga a última leitura boa');
  next = read();
  same(await service.facts('c', 6, true), next, 'uma falha não fica guardada: a pasta pode ter sido confirmada');
  next = () => Promise.reject(new Error('x'));
  same(await service.facts('d', 7, false), null, 'uma falha inesperada não quebra a página');

  // The slow answer of a character that is no longer the one on the page.
  let late;
  next = () => new Promise((resolve) => (late = resolve));
  const old = service.facts('e', 8, true);
  next = read({ level: 50 });
  await service.facts('f', 9, true);
  late(read({ level: 99 }));
  await old;
  same([service.good().who, service.good().facts.level], ['f', 50], 'uma resposta atrasada não troca o personagem');

  const line = { kind: 'points', keys: ['points'], go: { to: 'tree' } };
  day(10);
  service.setErrand(line);
  const kept = service.errand();
  day(11);
  same([kept === line, service.errand()], [true, null], 'o motivo da visita vale só para o personagem daquele clique');
  config.set(EMPTY);
}

// ---------- the panel (CheckupComponent) ----------
const { VendorChoicesStore } = await import('../renderer/src/web/stash-search/vendor-choices.store.ts');
{
  const store = new VendorChoicesStore();
  store.classes.set(new Set(['boots']));
  store.options.set(new Set(['attr:int']));
  store.modMode.set('all');
  for (const s of [store.moveSpeed, store.minItemLevel, store.maxReqLevel]) s.set(30);
  store.saveName.set('minha busca');
  store.fromSaved.set('id');
  store.justSavedId = 'id';
  store.open({ options: ['res:fire'] });
  same(
    [[...store.classes()], [...store.options()], store.modMode(), store.moveSpeed(), store.minItemLevel(), store.maxReqLevel(), store.saveName(), store.fromSaved(), store.justSavedId],
    [[], ['res:fire'], 'any', 0, 0, 0, '', null, null],
    'a busca de vendedor abre só com o que falta',
  );
  const went = [];
  const rewards = { query: signal(''), act: signal(null), status: signal('') };
  // error = what the check of the folder says; the app also leaves one there when it looks for PoB2 by itself.
  const folder = { found: [], picked: true, picking: false, wrong: '', error: 'sem pasta' };
  let saved = null;
  let file = 5;
  provide(PobService, {
    characterProfile: () => saved,
    characterFile: () => file,
    picking: () => folder.picking,
    activeProfile: () => null,
    pobConfig: () => ({}),
    loadedBuild: () => null,
    discover: async (force) => folder.found.push(force),
    error: () => folder.error,
    clearError: () => (folder.error = ''),
    pickPobFolder: async () => ((folder.error = folder.wrong), folder.picked),
  });
  provide(FollowGemData, { name: (n) => n, icon: (n) => `${n}.png`, load: () => undefined });
  provide(FollowArtService, { itemIcon: (i) => `${i.name}.png`, load: () => undefined });
  provide(CharacterUpdateService, {});
  provide(Injector, {});
  const focused = [];
  provide(ElementRef, { nativeElement: { querySelector: (s) => ({ focus: () => focused.push(s) }) } });
  const service = new CheckupService();
  service.setErrand({ keys: ['points'], go: { to: 'tree' } });
  provide(CheckupService, service);
  provide(VendorChoicesStore, store);
  provide(UpgradeSearchService, { askFor: (...a) => went.push(['askFor', ...a]) });
  provide(RewardsService, { list: rewards });
  provide(Router, { navigate: async (path, extra) => went.push([path[0], extra.queryParams]) });
  provide(CharacterService, { info: () => null, stale: () => null });
  const { CheckupComponent } = await import('../renderer/src/web/my-character/checkup.component.ts');
  const panel = new CheckupComponent();
  same(service.errand(), null, 'de volta à página, o motivo da visita acabou');
  panel.show = { emit: (to) => went.push(['show', to]) };
  const press = (go, more) => {
    went.length = 0;
    panel.go({ kind: 'x', go, ...more });
    return went.slice();
  };
  const vendor = { to: 'vendor', options: ['attr:str'], classes: ['boots'], maxReqLevel: 40 };
  same([press(vendor), [...store.options()], [...store.classes()], store.maxReqLevel()], [[['/regex', { type: 'vendor', view: 'create' }]], ['attr:str'], ['boots'], 40], 'Buscar no vendedor');
  same(service.errand()?.go, vendor, 'a tela do vendedor diz por que a pessoa está lá');
  same(press({ to: 'upgrader', slot: 'Belt', want: null }), [['askFor', 'Belt', null], ['/upgrader', { sub: 'gear' }]], 'Procurar no Upgrader');
  same(press({ to: 'upgrader', slot: 'Belt', want: { element: 'fire', min: 25 } })[0], ['askFor', 'Belt', { element: 'fire', min: 25, text: 'compare.noun.fire_res' }], 'o Upgrader já pede a resistência que falta');
  same(service.errand()?.go.to, 'upgrader', 'e diz o que arrumar');
  same([press({ to: 'rewards', query: 'Spirit', act: 3 }), rewards.query(), rewards.act(), rewards.status()], [[['/campanha', { tab: 'rewards' }]], 'Spirit', 3, 'all'], 'Ver onde pegar');
  same([press({ to: 'gems' }, { kind: 'gem', name: 'Spark' }), press({ to: 'gems' }), press({ to: 'tree' })], [[['show', { panel: 'gems', gem: 'Spark' }]], [['show', { panel: 'gems', gem: '' }]], [['show', { panel: 'tree', gem: '' }]]], 'gemas e árvore ficam na própria página');

  const show = (reply, loading = false) => {
    panel.reply = { isLoading: () => loading, hasValue: () => !!reply, value: () => reply, reload: () => went.push(['reload']) };
  };
  for (const [reply, failure] of [[{ ok: false, code: 'POB_PATH_INVALID' }, 'folder'], [{ ok: false, code: 'POB_PATH_UNTRUSTED' }, 'confirm'], [{ ok: false, code: 'TIMEOUT' }, 'read'], [null, 'read']]) {
    show(reply);
    same([panel.failure(), panel.result(), panel.status()], [failure, null, `checkup.fail.${failure}`], `falha ${reply?.code}`);
  }

  // ---------- a character with four things to fix ----------
  const NAMES = ['Weapon 1', 'Weapon 2', 'Helmet', 'Body Armour', 'Gloves', 'Boots', 'Amulet', 'Ring 1', 'Ring 2', 'Belt'];
  const facts = (over) => ({
    level: 92,
    level_known: true,
    quests: 'lent',
    quests_taken: [],
    unread: [],
    resists: Object.fromEntries(['fire', 'cold', 'lightning', 'chaos'].map((e) => [e, { total: 75, cap: 75, chosen: 0, fixed: false }])),
    chaos_immune: false,
    hits: { physical: 5000, fire: 9000, cold: 9000, lightning: 9000, chaos: 8000 },
    attributes: Object.fromEntries(['str', 'dex', 'int'].map((a) => [a, { have: 100, need: 90, source: 'Item', slot: 'Boots', name: 'B' }])),
    points: 114,
    points_lost: 0,
    extra_points: 0,
    open_attributes: 0,
    passives: [],
    spirit: { free: 0, sure: true },
    slots: NAMES.map((slot) => ({ slot, equipped: slot !== 'Belt', name: 'T', rarity: 'RARE', level: 60, from_game: true, resists: { fire: 30, cold: 30, lightning: 30, chaos: 0 } })),
    gem: { name: 'Spark', level: 12, allowed: 20, top: 12, corrupted: false },
    damage: true,
    ...over,
  });
  const poor = facts({ points: 80 });
  poor.resists.fire = { total: 41, cap: 75, chosen: 0, fixed: false };
  poor.hits = { ...poor.hits, fire: 4000 };
  config.set({ ...EMPTY, checkup: { dismissed: ['chaos'] } });
  show({ ok: true, data: poor });
  panel.items = signal([{ slot: 'boots', name: 'Botas de teste', base: 'B' }]);
  const ids = (rows) => rows.map((r) => (r.gone ? `(${r.id})` : r.id));
  same([ids(panel.rows()), ids(panel.rest()), panel.open()], [['empty:Belt', 'resist:fire', 'points'], ['gem'], false], 'três linhas, e a quarta atrás de "Ver mais"');
  same(panel.rows().map((r) => [r.pic.img, r.pic.tone]), [['', 'none'], ['Botas de teste.png', ''], ['', '']], 'a foto é da peça que a linha manda trocar');
  same(panel.rest()[0].pic, { img: 'Spark.png', icon: 'gem', tone: 'gem' }, 'a gema com a foto dela');
  ok(panel.status().includes('"n":4'), 'o leitor de tela ouve quantas coisas há');

  panel.dismiss(panel.rows()[0], 0);
  same([dismissed(), ids(panel.rows()), ids(panel.rest()), focused.at(-1)], [['chaos', 'empty:Belt'], ['(empty:Belt)', 'resist:fire', 'points'], ['gem'], '[data-row="0"]'], 'a linha escondida fica no lugar, com o Desfazer, e nada muda de posição');
  ok(panel.status().includes('"n":3') && !panel.status().includes('compare.slot.Belt'), 'o leitor de tela conta só o que sobrou');
  panel.undo(panel.rows()[0], 0);
  same([dismissed(), ids(panel.rows())], [['chaos'], ['empty:Belt', 'resist:fire', 'points']], 'Desfazer traz a linha de volta, sem mexer no que foi escondido antes');
  panel.dismiss(panel.rows()[0], 0);
  panel.dismiss(panel.rows()[1], 1);
  same([dismissed(), panel.result().hidden], [['chaos', 'empty:Belt', 'resist:fire'], 2], 'esconder duas');
  panel.toggleOpen();
  same(panel.open(), true, 'ver mais');
  show({ ok: true, data: { ...poor } });
  same([ids(panel.rows()), panel.open()], [['points', 'gem'], false], 'outra leitura: as escondidas saem do lugar, e a lista volta fechada');
  panel.restore();
  same([dismissed(), ids(panel.rows()), focused.at(-1)], [[], ['empty:Belt', 'resist:fire', 'points'], 'h3'], 'mostrar de novo');

  {
    const opened = panel.who();
    saved = { context: 'MAP', itemSetId: '', treeSetId: '', loadoutId: undefined };
    const updated = panel.who();
    saved = { context: 'MAP' };
    same(panel.who(), updated, 'a primeira atualização grava conjuntos vazios: continua o mesmo personagem');
    saved = { context: 'MAP', itemSetId: '2' };
    ok(panel.who() !== updated, 'outro conjunto de itens muda a conta');
    saved = null;
    file = 6;
    ok(panel.who() !== opened, 'outro arquivo é outro personagem, mesmo com a mesma classe');
    file = 5;
  }

  // ---------- while an update is being calculated, and after it ----------
  const who = panel.who();
  service.good.set({ who, pastedAt: 1, facts: poor });
  show(null, true);
  same([panel.waiting(), ids(panel.rows()).length, panel.failure(), panel.status()], [true, 3, null, 'checkup.loading'], 'durante o cálculo as linhas de antes ficam no lugar');
  service.good.set({ who: 'outro', pastedAt: 1, facts: poor });
  same([panel.waiting(), panel.rows()], [false, []], 'mas nunca as de outro personagem');
  service.before.set(poor);
  show({ ok: true, data: facts() });
  ok(panel.better().includes('41%') && panel.better().includes('75%'), `o que melhorou: ${panel.better()}`);
  ok(panel.status().startsWith('checkup.better') && panel.status().includes(' checkup.status'), 'o leitor de tela também ouve o que melhorou');
  service.before.set(null);
  same(panel.better(), '', 'sem leitura de antes, nada a comemorar');
  show({ ok: true, data: facts({ gem: undefined, slots: poor.slots.map((s) => ({ ...s, equipped: true })) }) });
  same([panel.none(), panel.status()], ['checkup.noneSure', 'checkup.noneSure'], 'nada a arrumar, mas nem tudo foi conferido');

  // ---------- the Upgrader asking for what is missing ----------
  {
    const { UpgradeSearchService: Search } = await import('../renderer/src/web/upgrader/upgrade-search.service.ts');
    const state = Object.fromEntries(['selectedSlot', 'selectedNodeId', 'slotMods', 'tempBaselineRaw', 'tempBaselineLabel', 'itemNotice', 'detectedNotice', 'requiredMods', 'blockedMods'].map((k) => [k, signal('')]));
    state.searching = signal(false);
    for (const k of ['error', 'progress', 'loadingMeta', 'resultKey', 'selectedId']) state[k] = signal('');
    state.result = signal(null);
    let day = 1;
    provide(PobUpgradeStore, { ...state, pastedAt: () => day, lastModsKey: 'x' });
    for (const s of [DataService, WaystoneTradeService]) provide(s, {});
    const search = new Search();
    state.selectedSlot.set('Ring 1');
    state.selectedNodeId.set(7);
    state.blockedMods.set([{ id: 'antigo' }]);
    state.tempBaselineRaw.set('item colado');
    search.askFor('Boots', { element: 'fire', min: 25, text: 'Resistência a Fogo' });
    same([state.selectedSlot(), state.selectedNodeId(), state.blockedMods(), state.tempBaselineRaw(), state.searching()], ['Boots', null, [], '', false], 'abre na peça, sem nada da busca anterior, e não busca sozinho');
    same(state.requiredMods(), [{ id: 'pseudo.pseudo_total_fire_resistance', text: 'Resistência a Fogo', min: 25 }], 'o filtro do site de trade para a resistência');
    same([search.modText(state.requiredMods()[0]), search.modText({ id: 'explicit.stat_1', text: 'Vida', min: null })], ['Resistência a Fogo ≥ 25%', 'Vida'], 'o filtro escrito na tela');
    search.askFor('Boots', { element: 'cold', min: 10, text: 'Gelo' });
    same(state.requiredMods().map((m) => m.text), ['Gelo'], 'a mesma peça por outro motivo troca o filtro');
    const texts = (slot, node = null) => (search.pickSlot(slot, node), state.requiredMods().map((m) => m.text));
    same([texts('Helmet'), texts('Boots')], [[], ['Gelo']], 'olhar outra peça e voltar mantém o pedido');
    day = 2;
    same([texts('Helmet'), texts('Boots')], [[], []], 'personagem novo: o pedido era do outro');
    search.askFor('Boots', { element: 'cold', min: 10, text: 'Gelo' });
    // The listings on screen are always the ones of the filter written above them, also when the search was still running.
    let answer;
    const running = search.runOnce(() => new Promise((resolve) => (answer = resolve)));
    search.askFor('Boots', { element: 'fire', min: 25, text: 'Fogo' });
    answer({ ok: true, data: { items: ['gelo'] } });
    await running;
    const other = search.result();
    await search.runOnce(async () => ({ ok: true, data: { items: ['fogo'] } }));
    same([other, search.result()], [null, { items: ['fogo'] }], 'anúncios de uma busca com outro pedido não aparecem');
    search.removeConstraint('required', state.requiredMods()[0].id);
    same(search.result(), null, 'sem o filtro, os anúncios filtrados não valem mais');
    same([state.requiredMods(), texts('Helmet'), texts('Boots')], [[], [], []], 'Tirar vale também depois de olhar outra peça');
    search.askFor('Belt', null);
    same([state.selectedSlot(), state.requiredMods()], ['Belt', []], 'espaço vazio: nada a exigir');
  }

  // ---------- PoB2 not found ----------
  went.length = 0;
  show({ ok: false, code: 'POB_PATH_INVALID' });
  await panel.retry();
  same([folder.found, went], [[true], []], 'Tentar de novo procura o PoB2 outra vez');
  show({ ok: false, code: 'TIMEOUT' });
  await panel.retry();
  same([folder.found.length, went], [1, [['reload']]], 'as outras falhas só calculam de novo');
  went.length = 0;
  folder.picked = false;
  same(panel.wrongFolder(), '', 'sem escolher pasta, o erro da procura automática não aparece');
  await panel.pickFolder();
  same([went, panel.wrongFolder()], [[], ''], 'escolha de pasta cancelada');
  folder.wrong = 'pasta errada';
  await panel.pickFolder();
  same([went, panel.wrongFolder()], [[], 'pasta errada'], 'pasta errada: diz na hora');
  folder.wrong = '';
  folder.picked = true;
  await panel.pickFolder();
  same([went, focused.at(-1), panel.wrongFolder()], [[['reload']], 'h3', ''], 'pasta escolhida: confere');
  folder.picking = true;
  await panel.pickFolder();
  same(went.length, 1, 'a janela já está aberta: um segundo clique não faz nada');
}
done();
