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
    '../ui/click-outside.directive': { ClickOutsideDirective: class {} },
    '../ui/select.component': { SelectComponent: class {} },
    './craft-data.service': { CraftDataService },
    './craft-price.component': { CraftPriceComponent: class {} },
    './trimmed-icon.directive': { TrimmedIconDirective: class {} },
  },
});
transpileTs();
const nothing = () => () => undefined;
Object.assign(globalThis.__harnessModules['@angular/core'], { HostListener: nothing, Input: nothing });
const { signal, flush } = useAngularSignals();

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
const { CURRENCIES, OMENS, addManual, apply } = await import(web + 'craft-engine.ts');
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

// ---------- Modifiers: the chances with an omen ----------
{
  const state = make('Rings');
  const pool = await open('craft-pool.component', 'CraftPoolComponent');
  const life = cls('Rings').mods.find((r) => r.fam === 'IncreasedLife');
  const one = addManual(state.item(), life, () => 0).item;
  for (const [rarity, orb, omen] of [['rare', 'exalt', 'om-hom-exal'], ['magic', 'regal', 'om-hom-coro']]) {
    state.item.set({ ...one, rarity });
    state.sel.set(CURRENCIES.find((m) => m.id === orb));
    state.omens.set([OMENS.find((o) => o.id === omen)]);
    // What the engine really gives, over evenly spread draws.
    const n = 4000;
    const came = {};
    for (let i = 0; i < n; i++) {
      const { fam } = apply(state.item(), state.data(), state.sel(), state.omens(), () => (i + 0.5) / n).added[0].row;
      came[fam] = (came[fam] ?? 0) + 1 / n;
    }
    const shown = Object.fromEntries(pool.poolShown().filter((g) => g.chance).map((g) => [g.fam, g.chance]));
    t.same(Object.keys(shown).sort(), Object.keys(came).sort(), `chances: com ${omen}, só aparecem os modificadores que podem vir`);
    t.ok(Object.keys(came).every((fam) => Math.abs((shown[fam] ?? 0) - came[fam]) < 0.002), `chances: com ${omen}, cada uma é a do jogo simulado`);
  }
}

// ---------- Another screen and back ----------
{
  const visit = async () => {
    const state = new CraftState();
    provide(CraftState, state);
    const screen = await open('craft.component', 'CraftComponent');
    await screen.ngOnInit();
    flush();
    return { state, card: await open('craft-card.component', 'CraftCardComponent') };
  };
  const options = ({ state, card }) => (card.openReveal(), state.openReveal()?.opts.map((r) => r.id));
  const first = await visit();
  const rare = { ...first.state.item(), rarity: 'rare' };
  first.state.item.set(apply(rare, first.state.data(), first.state.bones().find((m) => m.name === 'Preserved Jawbone'), []).item);
  const seen = options(first);
  flush();
  t.same([seen.length, options(await visit())], [3, seen], 'revelar: sair do Craft e voltar mostra as mesmas opções, sem sorteio de graça');
}

t.done();
