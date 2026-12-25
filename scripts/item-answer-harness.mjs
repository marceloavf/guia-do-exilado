// Runs the answer of the item card outside Angular's build: the real state, component, texts, PobService and translator,
// with Angular's own signals and effects. Only the bridge, the saved config and the disk are faked. Used by test-item-answer-card.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { draw as paint, find, readTemplates, textOf } from './fixtures/draw.mjs';

const root = path.resolve(import.meta.dirname, '..');
const webDir = path.join(root, 'renderer', 'src', 'web');

const STUBS = {
  'background/bridge.ts': 'export const bridge = globalThis.__gdeBridge;',
  'background/config.service.ts': 'export class ConfigService {}',
};

registerHooks({
  resolve: (spec, ctx, next) => (/^\.\.?\//.test(spec) && !/\.(ts|m?js|json)$/.test(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
  // Node only strips types; Angular's decorators need a real transpile.
  load: (url, ctx, next) => {
    if (!url.startsWith('file:') || !url.endsWith('.ts')) return next(url, ctx);
    const file = fileURLToPath(url);
    const stub = STUBS[path.relative(webDir, file).replace(/\\/g, '/')];
    if (stub) return { format: 'module', source: stub, shortCircuit: true };
    const compilerOptions = { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, experimentalDecorators: true, useDefineForClassFields: false };
    return { format: 'module', source: ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file, compilerOptions }).outputText, shortCircuit: true };
  },
});

const bridge = { isElectron: true };
globalThis.__gdeBridge = bridge;
globalThis.document ??= { documentElement: {}, body: { classList: { add: () => undefined } }, getElementById: () => null };
// The app reads its own data files by address.
export const disk = { broken: false };
const parsed = new Map();
globalThis.fetch = async (url) => {
  const file = path.join(root, 'renderer', 'public', ...String(url).split('/'));
  if (disk.broken || !fs.existsSync(file)) return { ok: false, json: async () => null };
  if (!parsed.has(file)) parsed.set(file, JSON.parse(fs.readFileSync(file, 'utf8')));
  return { ok: true, json: async () => parsed.get(file) };
};

// "Wait five minutes" without waiting.
const realNow = Date.now.bind(Date);
export const clock = { skip: 0 };
Date.now = () => realNow() + clock.skip;

await import('@angular/compiler');
const ng = await import('@angular/core');
const imp = (rel) => import(pathToFileURL(path.join(webDir, rel)).href);
const { ConfigService } = await imp('background/config.service.ts');
const { PobService } = await imp('background/pob.service.ts');
const { I18n } = await imp('i18n/i18n.ts');
const { ItemInfoState } = await imp('item-check/item-info.state.ts');
const { ItemInfoComponent } = await imp('item-check/item-info.component.ts');
const { ItemLangService } = await imp('item-check/item-lang.service.ts');
const { ItemAnswerState } = await imp('item-check/item-answer.state.ts');
const { ItemAnswerComponent } = await imp('item-check/item-answer.component.ts');
const { ItemTiersComponent } = await imp('item-check/item-tiers.component.ts');

await readTemplates(ng, webDir);

export const CHARACTER = { id: 'character', name: 'Eu', sourceKind: 'xml', xmlPath: 'C:/me.xml', context: 'BOSS', itemSetId: '2', treeSetId: '3', loadoutId: '4', skillId: '5' };

export function cardConfig(over = {}) {
  return {
    ui: { lang: 'en', gameNames: 'en' },
    itemInfo: { enabled: true, omnikey: true, tiers: true, answer: true },
    mapInfo: { enabled: false, ranks: {}, hidden: {} },
    hotkeys: { priceCheck: 'Ctrl+D', pobCompare: 'Ctrl+Shift+C' },
    price: { enabled: true, league: '' },
    pob: { enabled: true, pobPath: 'C:/PoB2', activeProfileId: 'build', profiles: [{ id: 'build', name: 'Guia', sourceKind: 'xml', xmlPath: 'C:/build.xml', context: 'MAP' }, CHARACTER] },
    character: { profileId: 'character' },
    ...over,
  };
}

// Services of the whole app live here; effects run when the test flushes them.
const rootInjector = (providers) =>
  ng.Injector.create({
    providers: [{ provide: ng.ɵINJECTOR_SCOPE, useValue: 'root' }, { provide: ng.ɵChangeDetectionScheduler, useValue: { notify: () => undefined, runningTick: false } }, ...providers],
  });

/**
 * One card window. `lists` = the trade lists of a Portuguese client ({ en, pt }, or a promise of them); without it they fail.
 * `ninja` = the poe.ninja lists by name ({ UniqueArmours: { lines, rates } }, or a promise of them); without it they fail too.
 * Every comparison waits in `calls` until the test answers it: calls[0].reply(...).
 */
export function openCard({ config = cardConfig(), lists = null, ninja = null } = {}) {
  const calls = [];
  const priceLists = [];
  let leagueAsks = 0;
  const problems = [];
  const shows = [];
  const other = [];
  const listReply = async (lang) => {
    const got = await lists;
    return got ? { ok: true, data: got[lang] } : { ok: false, error: 'off' };
  };
  Object.assign(bridge, {
    item: { onShow: (cb) => (shows.push(cb), () => shows.splice(shows.indexOf(cb), 1)), interactive: () => undefined },
    pob: {
      onStatus: () => () => undefined,
      status: async () => ({ state: 'idle' }),
      evaluate: (opts) => new Promise((resolve, reject) => calls.push({ opts, reply: resolve, fail: reject })),
    },
    // Any other request of this feature is a mistake: the card never searches the trade site.
    price: new Proxy(
      {
        data: async () => listReply('en'),
        statsPt: async () => listReply('pt'),
        leagues: async () => (leagueAsks++, ninja ? { ok: true, data: { list: [], suggested: 'Test League' } } : { ok: false, error: 'off' }),
        ninja: async (league, type) => {
          priceLists.push([league, type]);
          const data = (await ninja)?.[type];
          return data ? { ok: true, data } : { ok: false, error: 'off' };
        },
      },
      { get: (own, name) => own[name] ?? (() => (other.push(String(name)), Promise.resolve({ ok: false, error: 'off' }))) },
    ),
  });
  const cfg = { config: ng.signal(config), patch: () => undefined, update: () => undefined };
  const injector = rootInjector([
    { provide: ng.DOCUMENT, useValue: globalThis.document },
    { provide: ng.ElementRef, useValue: {} },
    // An error inside an effect or a loader must not pass in silence.
    { provide: ng.ɵINTERNAL_APPLICATION_ERROR_HANDLER, useValue: (err) => problems.push(err) },
    { provide: ConfigService, useValue: cfg },
    { provide: ItemInfoState, useClass: ItemInfoState, deps: [] },
    { provide: ItemAnswerState, useClass: ItemAnswerState, deps: [] },
  ]);
  const effects = injector.get(ng.ɵEffectScheduler);
  const window = ng.runInInjectionContext(injector, () => new ItemInfoComponent());
  // The box, the modifier list and their state only exist from the first item on.
  let box = null;
  const draw = () => {
    box ??= ng.runInInjectionContext(injector, () => ({ state: injector.get(ItemAnswerState), card: new ItemAnswerComponent(), list: new ItemTiersComponent() }));
  };
  const settle = async () => {
    for (let i = 0; i < 12; i++) {
      effects.flush();
      await new Promise((r) => setImmediate(r));
    }
  };
  return {
    cfg,
    calls,
    priceLists,
    leagueAsks: () => leagueAsks,
    other,
    problems,
    settle,
    state: () => box?.state,
    i18n: injector.get(I18n),
    pob: injector.get(PobService),
    lang: injector.get(ItemLangService),
    // The key pressed on an item. Returns what the box shows before anything has loaded: with the new text alone, and once the effects ran.
    async press(text) {
      for (const cb of [...shows]) cb(text);
      draw();
      const atOnce = [box.card.view()];
      effects.flush();
      atOnce.push(box.card.view());
      await settle();
      return atOnce.map((v) => v?.kind ?? null);
    },
    // Everything the player reads on the box.
    read() {
      const v = box?.card.view();
      return v && { ...v, text: [v.title, ...v.lines, ...v.next.map((n) => n.label)].join('\n') };
    },
    kind: () => box?.card.view()?.kind ?? null,
    // The same through the real templates: what is on the screen, not what the component has ready.
    drawn() {
      const [card, list] = [ItemAnswerComponent, ItemTiersComponent].map((c) => paint(ng, c, injector));
      const all = (root, name) => find(root, name).map((n) => textOf(n).trim());
      const [answer] = find(card.root, 'answer');
      const next = find(card.root, 'next').flatMap((n) => n.kids.map(textOf)).filter(Boolean);
      const seen = answer ? { classes: [...answer.classes].sort(), title: all(answer, 'tt').join(), lines: all(answer, 'ln'), next, sells: find(list.root, 'sells').flatMap((n) => all(n, 'tx')) } : null;
      card.destroy();
      list.destroy();
      return seen;
    },
    // Lines of the modifier list painted as "sells".
    painted: () => (box?.list.view()?.rows ?? []).filter((r) => box.list.sells(r.at)).map((r) => r.text),
    setConfig: (fn) => cfg.config.update((old) => {
      const next = structuredClone(old);
      fn(next);
      return next;
    }),
    close: () => (box?.state.ngOnDestroy(), window.ngOnDestroy()),
    listeners: () => shows.length,
  };
}

// The box for an answer made by hand: `state` = { answer, worth, partial, hasCharacter, slotCount, price, pricing }.
export function readBox(state, config = cardConfig()) {
  const injector = rootInjector([
    { provide: ConfigService, useValue: { config: () => config } },
    { provide: ItemAnswerState, useValue: Object.fromEntries(Object.entries({ price: null, pricing: false, ...state }).map(([k, v]) => [k, () => v])) },
  ]);
  return ng.runInInjectionContext(injector, () => new ItemAnswerComponent()).view();
}

// The box by the names of its texts, so that a better wording breaks nothing: "wear: compare.sum.gain(primary_offense) | [details]".
export function inKeys(card) {
  const short = (key) => key.replace(/^(answer|compare\.noun|compare\.attr)\./, '');
  const real = card.i18n.t;
  card.i18n.t = (key, params) => (key === 'compare.sum.and' ? ' + ' : params ? `${short(key)}(${Object.values(params).join(', ')})` : short(key));
  // The box only reads its texts again when something in the settings changes.
  card.setConfig(() => undefined);
  const { title, lines, next } = card.read();
  card.i18n.t = real;
  card.setConfig(() => undefined);
  return `${title}: ${[...lines, ...next.map((n) => `[${n.label}]`)].join(' | ')}`;
}

export function textsOf(lang) {
  const config = cardConfig({ ui: { lang, gameNames: lang === 'en' ? 'en' : 'pt' } });
  return rootInjector([{ provide: ConfigService, useValue: { config: () => config } }]).get(I18n);
}
