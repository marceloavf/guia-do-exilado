// Usage: npm run test:craft-screen
// The craft screen with its real state and components: what the player picks, sees and pays.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, collector, installTsHarness, provide } from './fixtures/test-harness.mjs';
import { useAngularSignals } from './fixtures/angular-signals.mjs';
import { transpileTs } from './fixtures/transpile-hook.mjs';

const t = collector('tela do craft');
globalThis.window = globalThis;
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) };

class CraftDataService {}
class DataService {}
class I18n {}
installTsHarness({
  virtual: {
    '@angular/common': { NgTemplateOutlet: class {} },
    '../background/data.service': { DataService },
    '../i18n/i18n': { I18n, TPipe: class {} },
    './craft-data.service': { CraftDataService },
    './craft-price.component': { CraftPriceComponent: class {} },
    './trimmed-icon.directive': { TrimmedIconDirective: class {} },
  },
});
transpileTs();
const nothing = () => () => undefined;
Object.assign(globalThis.__harnessModules['@angular/core'], { HostListener: nothing, Input: nothing });
const { signal } = useAngularSignals();

const PRICES = {};
const classes = new Map();
const cls = (slug) => classes.get(slug) ?? classes.set(slug, JSON.parse(fs.readFileSync(path.join(ROOT, `renderer/public/data/craft/${slug}.json`), 'utf8'))).get(slug);
provide(CraftDataService, {
  index: signal({ classes: [] }),
  info: () => PRICES,
  info1: (name) => PRICES[name],
  exPerDivine: () => 100,
  iconOf: () => '',
  iconAny: () => '',
  loadIndex: async () => undefined,
  loadPrices: () => undefined,
  loadClass: async (slug) => cls(slug),
  pendingImport: signal(null),
  session: null,
});
provide(I18n, { t: (k, p) => (p ? k + JSON.stringify(p) : k), locale: () => 'pt-BR' });
provide(DataService, { gameName: (n) => n, namesMode: () => 'en', term: (k) => k });

const web = '../renderer/src/web/craft/';
const { CraftState } = await import(web + 'craft.state.ts');
const open = async (file, name) => new (await import(`${web}${file}.ts`))[name]();
const make = (slug) => {
  const state = new CraftState();
  provide(CraftState, state);
  state.classData.set(cls(slug));
  state.resetItem();
  return state;
};

// ---------- Materials: the chosen tab ----------
{
  const state = make('Ruby');
  const mats = await open('craft-materials.component', 'CraftMaterialsComponent');
  const shown = () => [mats.tab(), mats.sections().map((s) => s.id)];
  mats.pickTab('emotions');
  t.same(shown(), ['emotions', ['emotions']], 'materiais: a joia abre na aba escolhida');
  state.classData.set(cls('Bows'));
  t.same(shown(), ['currencies', ['currencies']], 'materiais: numa classe sem a aba escolhida, a lista mostra as moedas em vez de ficar vazia');
  state.classData.set(cls('Ruby'));
  t.same(shown(), ['emotions', ['emotions']], 'materiais: de volta à joia, a aba escolhida volta');
  mats.pickTab('all');
  t.ok(mats.sections().length === mats.tabs().length, 'materiais: "todos" continua mostrando todas as abas');
}

// ---------- Modifiers: the ones of other origins ----------
{
  const state = make('Bows');
  const pool = await open('craft-pool.component', 'CraftPoolComponent');
  const found = (id, q) => (state.query.set(q), pool.otherList().find((s) => s.id === id)?.rows.map((r) => r.text) ?? []);
  t.same(['Fire', 'Lightning', 'Cold'].flatMap((x) => found('destruction', `Explicit ${x} Modifier`)), ['Fire', 'Lightning', 'Cold'].map((x) => `#% increased Explicit ${x} Modifier magnitudes`), 'outras origens: a busca acha o modificador de cada elemento, não só o primeiro da família');
  state.classData.set(cls('Body_Armours_dex'));
  t.same([found('soul', 'Evasion').map((x) => x.replace('\n', ' | ')), found('soul', 'Armour')], [['#% increased Evasion Rating | +# to maximum Mana', '#% increased Evasion Rating | +# to Spirit'], []], 'outras origens: a armadura de evasão só mostra os modificadores que ela pode ter');
}

t.done();
