// Usage: npm run test:checkup-page
// What surrounds the check-up of My character: what PoB2 is asked, what an update or another character changes in the saved
// choices, when the numbers are read again, and where each button goes.
import { collector, installTsHarness, provide, signal } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('página da conferência');

// ---------- saved choices (PobService) ----------
class ConfigService {}
class I18n {}
class ItemLangService {}
class FollowGemData {}
class RewardsService {}
class UpgradeSearchService {}
class CharacterService {}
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
    './config.service': asIs(ConfigService),
    '../background/config.service': asIs(ConfigService),
    '../i18n/i18n': { I18n, TPipe: class {} },
    '../item-check/item-lang.service': asIs(ItemLangService),
    '../builds/follow/card/follow-gem-data': asIs(FollowGemData),
    '../leveling/rewards.service': asIs(RewardsService),
    '../upgrader/upgrade-search.service': asIs(UpgradeSearchService),
    '../ui/icon.component': { IconComponent: class {} },
    './character.service': asIs(CharacterService),
    '@angular/router': { Router, RouterLink: class {} },
  },
});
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
  let reads = [];
  let next = { ok: true, data: 1 };
  provide(PobService, { characterFacts: async (quiet) => (reads.push(quiet), typeof next === 'function' ? next() : next) });
  const service = new CheckupService();
  same([await service.facts('a', true), await service.facts('a', true), reads], [next, next, [true]], 'abrir a página de novo não calcula de novo');
  await Promise.all([service.facts('b', true), service.facts('b', true)]);
  same(reads, [true, true], 'outro personagem calcula, e dois pedidos juntos são um só');
  next = { ok: false, code: 'POB_PATH_UNTRUSTED' };
  same((await service.facts('c', true)).ok, false, 'pasta não confirmada');
  next = { ok: true, data: 2 };
  same(await service.facts('c', true), next, 'uma falha não fica guardada: a pasta pode ter sido confirmada');
  next = () => Promise.reject(new Error('x'));
  same(await service.facts('d', false), null, 'uma falha inesperada não quebra a página');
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
  provide(PobService, { characterProfile: () => null, pobConfig: () => ({}), loadedBuild: () => null });
  provide(FollowGemData, { name: (n) => n });
  provide(CheckupService, {});
  provide(VendorChoicesStore, store);
  provide(UpgradeSearchService, { pickSlot: (...a) => went.push(['pickSlot', ...a]) });
  provide(RewardsService, { list: rewards });
  provide(Router, { navigate: async (path, extra) => went.push([path[0], extra.queryParams]) });
  provide(CharacterService, { info: () => null, stale: () => null });
  const { CheckupComponent } = await import('../renderer/src/web/my-character/checkup.component.ts');
  const panel = new CheckupComponent();
  panel.show = { emit: (to) => went.push(['show', to]) };
  const press = (go) => {
    went.length = 0;
    panel.go({ go });
    return went.slice();
  };
  same([press({ to: 'vendor', options: ['attr:str'] }), [...store.options()]], [[['/regex', { type: 'vendor', view: 'create' }]], ['attr:str']], 'Buscar no vendedor');
  same(press({ to: 'upgrader', slot: 'Belt' }), [['pickSlot', 'Belt', null], ['/upgrader', { sub: 'gear' }]], 'Procurar no Upgrader');
  same([press({ to: 'rewards', query: 'Spirit', act: 3 }), rewards.query(), rewards.act(), rewards.status()], [[['/campanha', { tab: 'rewards' }]], 'Spirit', 3, 'all'], 'Ver onde pegar');
  same([press({ to: 'gems' }), press({ to: 'tree' })], [[['show', 'gems']], [['show', 'tree']]], 'gemas e árvore ficam na própria página');

  config.set({ ...EMPTY, checkup: { dismissed: ['gem'] } });
  panel.dismiss({ keys: ['resist:fire', 'resist:cold'] });
  same(dismissed(), ['gem', 'resist:fire', 'resist:cold'], 'esconder guarda todos os elementos da linha');
  panel.dismiss({ keys: ['gem'] });
  same(dismissed().length, 3, 'sem repetir');
  panel.restore();
  same(dismissed(), [], 'mostrar de novo');

  for (const [reply, failure] of [[{ ok: false, code: 'POB_PATH_INVALID' }, 'folder'], [{ ok: false, code: 'POB_PATH_UNTRUSTED' }, 'confirm'], [{ ok: false, code: 'TIMEOUT' }, 'read'], [null, 'read']]) {
    panel.reply = { isLoading: () => false, hasValue: () => true, value: () => reply };
    same([panel.failure(), panel.result()], [failure, null], `falha ${reply?.code}`);
  }
}
done();
