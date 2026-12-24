// Usage: npm run test:pob-profile
// My character's build in the Upgrader and the comparison card when the chosen PoB2 loadout is not in the build any more.
import { collector, installTsHarness, provide, signal } from './fixtures/test-harness.mjs';

const { ok, same, done } = collector('perfil do PoB');

class ConfigService {}
class DataService {}
class ItemLangService {}
globalThis.document = { body: { classList: { add: () => undefined } }, documentElement: {} };

// Stands for PoB2: `loadouts` are the ones the build has now, `down` the error it gives after finding the loadout.
const engine = { loadouts: [], down: '' };
const failed = (code) => ({ ok: false, code, error: `engine: ${code}` });
const card = { show: () => undefined };
const bridge = {
  isElectron: true,
  pob: {
    onStatus: () => () => undefined,
    status: async () => ({ state: 'idle' }),
    setPreset: (o) => bridge.pob.loadBuild(o),
    evaluate: async (o) => {
      const { ok, code, error } = await bridge.pob.loadBuild(o);
      return ok ? { ok, data: { with: o.loadout } } : { ok, code, error };
    },
    loadBuild: async (o) => {
      if (o.loadout && !engine.loadouts.includes(o.loadout)) return failed('LOADOUT_NOT_FOUND');
      if (engine.down) return failed(engine.down);
      return { ok: true, data: { opened: { loadout: o.loadout, context: o.context, skill: o.skill }, presets: { loadouts: engine.loadouts } } };
    },
  },
  compare: { onState: (cb) => ((card.show = cb), () => undefined) },
};
installTsHarness({
  virtual: {
    './config.service': { ConfigService },
    '../background/config.service': { ConfigService },
    '../background/data.service': { DataService },
    '../item-check/item-lang.service': { ItemLangService },
    './bridge': { bridge },
    '../background/bridge': { bridge },
    './compare-card.component': { CompareCardComponent: class {} },
  },
});
// Names these files import that the harness does not have.
Object.assign(globalThis.__harnessModules['@angular/core'], { Pipe: null, PipeTransform: null, OnDestroy: null });
const web = '../renderer/src/web/';
const { I18n } = await import(web + 'i18n/i18n.ts');
const { PobService } = await import(web + 'background/pob.service.ts');
const { CompareOverlayComponent } = await import(web + 'compare/compare-overlay.component.ts');

provide(ItemLangService, { isPt: () => false, translate: (text) => text });
provide(DataService, { namesMode: () => 'en', gameName: (en) => en });

// The app with My character saved as `choices` says.
function open(choices, lang = 'pt-BR') {
  const config = signal({
    ui: { lang },
    character: { profileId: 'character' },
    pob: {
      pobPath: 'pob2',
      profiles: [
        { id: 'other', name: 'Outra', xmlPath: 'other.xml', loadoutId: 'Mapas' },
        { id: 'character', xmlPath: 'character.xml', context: 'MAP', ...choices },
      ],
    },
  });
  provide(ConfigService, { config, update: config.update, patch: (k, v) => config.update((c) => ({ ...c, [k]: { ...c[k], ...v } })) });
  provide(I18n, new I18n());
  Object.assign(engine, { loadouts: ['Mapas', 'Chefes'], down: '' });
  const pob = new PobService();
  const saved = (id = 'character') => config().pob.profiles.find((p) => p.id === id);
  return { pob, saved };
}

{
  const { pob, saved } = open({ loadoutId: 'Mapas', context: 'BOSS', skillId: 'arc' });
  same(
    [await pob.loadActiveProfile(), pob.loadedBuild()?.opened, pob.error()],
    [true, { loadout: 'Mapas', context: 'BOSS', skill: 'arc' }, ''],
    'loadout que existe: a build abre com ele, sem mensagem',
  );
  same(saved().loadoutId, 'Mapas', 'e a escolha continua salva');
}

{
  // Regression: with the saved loadout gone, the Upgrader never opened the build again and only showed a generic error.
  const { pob, saved } = open({ loadoutId: 'Mapas', context: 'BOSS', skillId: 'arc' });
  engine.loadouts = ['Chefes'];
  same(
    [await pob.loadActiveProfile(), pob.loadedBuild()?.opened],
    [true, { loadout: '', context: 'BOSS', skill: 'arc' }],
    'loadout que sumiu: a build abre como foi salva, com as outras escolhas do jogador',
  );
  same(pob.presets()?.loadouts, ['Chefes'], 'e mostra os loadouts que ela tem agora');
  ok(/loadout/i.test(pob.error()) && !/engine/.test(pob.error()), `a mensagem fala do loadout, sem o texto cru do PoB2: "${pob.error()}"`);
  ok(!pob.busy(), 'os botões do Upgrader voltam a funcionar');
  same([saved().loadoutId, saved('other').loadoutId], ['', 'Mapas'], 'a escolha antiga é esquecida só no Meu personagem');
  same([await pob.loadActiveProfile(), pob.error()], [true, ''], 'na próxima vez abre sem repetir a mensagem');
}

{
  const { pob, saved } = open({ loadoutId: 'Mapas', itemSetId: '3', treeSetId: '2' });
  engine.loadouts = ['Chefes'];
  await pob.loadActiveProfile();
  same(
    [await pob.updatePreset({ loadoutId: 'Chefes' }), pob.loadedBuild()?.opened.loadout, pob.error()],
    [true, 'Chefes', ''],
    'escolher outro loadout, como a mensagem sugere, resolve',
  );
  same(
    [saved().loadoutId, saved().itemSetId, saved().treeSetId],
    ['Chefes', '', ''],
    'e o loadout novo não fica com os conjuntos de itens e de árvore de antes',
  );
}

// PoB2 saved the build without the loadout while the Upgrader was open.
{
  const { pob, saved } = open({ loadoutId: 'Mapas' });
  await pob.loadActiveProfile();
  engine.loadouts = ['Chefes'];
  same(
    [await pob.updatePreset({ context: 'BOSS' }), pob.loadedBuild()?.opened, saved().loadoutId, pob.presets()?.loadouts],
    [true, { loadout: '', context: 'BOSS', skill: '' }, '', ['Chefes']],
    'loadout que sumiu com o Upgrader aberto: trocar outra escolha abre a build com ela',
  );
  ok(/loadout/i.test(pob.error()), 'e a mensagem fala do loadout');
}
{
  const { pob, saved } = open({ loadoutId: 'Mapas' });
  await pob.loadActiveProfile();
  engine.loadouts = ['Chefes'];
  const res = await pob.evaluateText('Item Class: Rings');
  same([res.ok, res.data?.with, saved().loadoutId], [true, '', ''], 'e colar um item compara com a build como foi salva');
  ok(/loadout/i.test(pob.error()) && !pob.busy(), 'com a mensagem do loadout e os botões funcionando');
}
{
  const { pob, saved } = open({ loadoutId: 'Mapas' });
  await pob.loadActiveProfile();
  Object.assign(engine, { loadouts: [], down: 'BUILD_NOT_FOUND' });
  const res = await pob.evaluateText('Item Class: Rings');
  same([res.ok, saved().loadoutId, pob.busy()], [false, '', false], 'se a build também não abre sem o loadout, o item não é comparado e nada fica preso');
}

{
  const { pob, saved } = open({ loadoutId: 'Mapas' });
  engine.down = 'WORKER_UNHEALTHY';
  const opened = await pob.loadActiveProfile();
  same([opened, pob.loadedBuild(), saved().loadoutId], [false, null, 'Mapas'], 'PoB2 parado não apaga o loadout escolhido');
  ok(pob.error() && !/loadout/i.test(pob.error()), `e a mensagem não fala do loadout: "${pob.error()}"`);
}

{
  const { pob } = open({ loadoutId: 'Mapas' });
  Object.assign(engine, { loadouts: [], down: 'BUILD_NOT_FOUND' });
  same(
    [await pob.loadActiveProfile(), pob.errorCode(), pob.busy()],
    [false, 'BUILD_NOT_FOUND', false],
    'se a build também não abre sem o loadout, o erro mostrado é o de agora',
  );
}

// --- Ctrl+Shift+C card
for (const lang of ['pt-BR', 'en']) {
  open({}, lang);
  const overlay = new CompareOverlayComponent();
  const shown = (code) => {
    card.show({ status: 'error', seq: 1, raw: '', code, error: 'engine: unknown' });
    return { title: overlay.errorTitle(), body: overlay.errorBody() };
  };
  const lost = shown('LOADOUT_NOT_FOUND');
  ok(
    /loadout/i.test(lost.title) && /Upgrader/.test(lost.body),
    `cartão de comparação (${lang}): diz que o loadout sumiu e onde resolver: ${JSON.stringify(lost)}`,
  );
  const other = shown('SOMETHING_NEW');
  ok(
    !/loadout/i.test(other.title) && !/engine|compare\.err/.test(other.title + other.body),
    `cartão de comparação (${lang}): erro desconhecido fica com o texto geral: ${JSON.stringify(other)}`,
  );
}

done();
