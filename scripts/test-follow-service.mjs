// Usage: npm run test:follow-service
// The followed build while the player plays: from the game log to the stage on the Alt+B card and the in-game notice. And the sites the import screen names.
import { createRequire } from 'node:module';
import { computed, linkedSignal, signal } from '@angular/core';
import { collector, installTsHarness, provide } from './fixtures/test-harness.mjs';

const { same, done } = collector('build seguida');
const require = createRequire(import.meta.url);
const { makeBuild, makeStage } = require('../main/src/follow/follow-model.cjs');
const { HOSTS } = require('../main/src/follow/import-input.cjs');

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, String(v)) };

class ConfigService {}
class DataService {}
class PobService {}
class FollowImportStore {}
const game = { event: () => undefined };
const screen = { card: null, notices: [], build: null };
const bridge = {
  isElectron: true,
  log: { onEvent: (cb) => (game.event = cb), restart: async () => ({ file: 'Client.txt' }) },
  env: { onUpdate: () => undefined },
  follow: {
    active: async () => ({ ok: true, data: screen.build }),
    onChanged: () => undefined,
    onViewed: () => undefined,
    publish: (card) => (screen.card = card),
    notify: (notice) => screen.notices.push(notice.stageTitle),
  },
};
installTsHarness({
  virtual: {
    './config.service': { ConfigService },
    '../../background/config.service': { ConfigService },
    '../../background/data.service': { DataService },
    '../../background/pob.service': { PobService },
    './bridge': { bridge },
    '../../background/bridge': { bridge },
    './follow-import.store': { FollowImportStore },
    '../../i18n/i18n': { TPipe: class {} },
    '../../ui/icon.component': { IconComponent: class {} },
  },
});
// Angular's own signals; the effects run after each event of the game.
let effects = [];
const settle = () => effects.forEach((fn) => fn());
Object.assign(globalThis.__harnessModules['@angular/core'], { signal, computed, linkedSignal, effect: (fn) => effects.push(fn) });
const web = '../renderer/src/web/';
const { LogWatcherService } = await import(web + 'background/log-watcher.service.ts');
const { FollowService } = await import(web + 'builds/follow/follow.service.ts');
const { FollowImportComponent } = await import(web + 'builds/follow/follow-import.component.ts');

const ACTS = [
  [1, 1],
  [2, 13],
  [3, 28],
  [4, 40],
].map(([act, levelMin]) => ({ act, levelMin }));
provide(DataService, { areas: () => ACTS });
provide(PobService, { profiles: () => [], setFollowed: () => undefined });

// Follows a build with these stage titles and plays: ['g2_1', 14] = enters that area, then levels up to 14.
async function play(titles, steps, follow = {}) {
  store.clear();
  effects = [];
  Object.assign(screen, {
    card: null,
    notices: [],
    build: makeBuild({ id: 'b', name: 'Build', stages: titles.map((title, i) => makeStage({ id: i, title, notes: title })) }),
  });
  provide(ConfigService, { config: () => ({ log: {}, character: {}, pob: {}, follow: { enabled: true, notify: true, ...follow } }) });
  const log = new LogWatcherService();
  provide(LogWatcherService, log);
  const service = new FollowService();
  log.start();
  service.init();
  await new Promise(setImmediate);
  settle();
  const out = [];
  for (const [areaId, level] of steps) {
    if (areaId) game.event({ type: 'area', areaId, areaLevel: null, seed: null, initial: false });
    settle();
    if (level) game.event({ type: 'level', character: 'Brasa', className: 'Witch', level, initial: false });
    settle();
    out.push(screen.card.build.stages[screen.card.current].title);
  }
  return { stages: out, notices: screen.notices };
}

// The finished build with its price comes first in the creator's list; on screen it goes after the campaign.
const PRICED = ['Endgame (50+ div)', 'Act 1', 'Act 2', 'Early maps (Level 65+)', 'Level 80+'];
{
  const { stages, notices } = await play(PRICED, [
    ['g1_1', 3],
    ['g2_1', 14],
    [null, 65],
    ['MapBluff', 66],
    [null, 79],
    [null, 80],
    [null, 81],
  ]);
  // Regression: in the maps, the card stayed on the priced build and the level 80 notice never came.
  same(
    stages,
    ['Act 1', 'Act 2', ...Array(3).fill('Early maps (Level 65+)'), 'Level 80+', 'Level 80+'],
    'endgame com preço no começo da lista: Alt+B segue as etapas de nível',
  );
  same(notices, ['Act 2', 'Early maps (Level 65+)', 'Level 80+'], 'e o aviso sai uma vez em cada etapa nova');
}

{
  const { stages, notices } = await play(
    ['Act 1', 'Act 2', 'Early Endgame', 'Level 90+'],
    [
      ['g1_1', 3],
      ['g2_1', 20],
      ['MapBluff', 70],
      [null, 71],
      [null, 90],
    ],
  );
  same(
    stages,
    ['Act 1', 'Act 2', 'Early Endgame', 'Early Endgame', 'Level 90+'],
    'lista já em ordem: a etapa de endgame começa nos mapas e dá lugar à do nível 90',
  );
  same(notices, ['Act 2', 'Early Endgame', 'Level 90+'], 'e avisa ao entrar em cada uma');
}

{
  const { stages, notices } = await play(
    ['Endgame', 'Act 1', 'Act 2'],
    [
      ['g1_1', 3],
      ['g2_1', 20],
      ['MapBluff', 70],
    ],
  );
  same([stages.at(-1), notices.at(-1)], ['Endgame', 'Endgame'], 'sem outra etapa para os mapas, o endgame do começo da lista é o que vale');
}

{
  const { stages, notices } = await play(PRICED, [['g1_1', 3], [null, 80], ['MapBluff']], { notify: false });
  same([stages.at(-1), notices], ['Level 80+', []], 'com o aviso desligado, só o cartão muda');
}

// --- Import screen: a site the app reads but the screen does not name is one the player never tries
{
  provide(FollowImportStore, {});
  const plain = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const named = new FollowImportComponent().sites.map(plain);
  // api.pob.codes and the like only serve the data of a site.
  const accepted = Object.values(HOSTS).filter((h) => h.split('.').length === 2);
  same(accepted.filter((h) => !named.some((n) => plain(h).startsWith(n))), [], 'a tela de importar mostra todos os sites aceitos');
}

done();
