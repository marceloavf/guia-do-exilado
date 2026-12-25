// Usage: npm run test:craft-bases
// Craft simulator: bases that share a name (Two-Stone Ring, the Runeforged and Runemastered ones) picked from the list and taken from a copied item.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, collector, installTsHarness, provide } from './fixtures/test-harness.mjs';
import { transpileTs } from './fixtures/transpile-hook.mjs';

const { ok, same, done } = collector('bases do craft com o mesmo nome');

class CraftDataService {}
class DataService {}
class I18n {}
installTsHarness({
  virtual: {
    '../background/data.service': { DataService },
    '../i18n/i18n': { I18n, TPipe: class {} },
    '../ui/select.component': { SelectComponent: class {} },
    './craft-data.service': { CraftDataService },
  },
});
transpileTs();
const read = (name) => JSON.parse(fs.readFileSync(path.join(ROOT, 'renderer/public/data/craft', `${name}.json`), 'utf8'));
const index = read('index');
const classes = new Map(index.classes.map((c) => [c.slug, read(c.slug)]));
let lang = 'en';
provide(I18n, { t: (k) => k });
provide(DataService, { gameName: (n) => n, namesMode: () => lang });
provide(CraftDataService, { index: () => index, loadIndex: async () => undefined, loadClass: async (slug) => classes.get(slug) });
const web = '../renderer/src/web/craft/';
const { CraftState } = await import(web + 'craft.state.ts');
const { CraftSetupComponent } = await import(web + 'craft-setup.component.ts');
const state = new CraftState();
provide(CraftState, state);
const setup = new CraftSetupComponent();
const picked = () => [state.item().base.name, ...state.item().base.implicit];
const bodyOf = ({ name, implicit, props, req }) => JSON.stringify([name, implicit, props, req]);

// ---------- The list ----------
await state.pickClass('Rings');
const twoStone = setup.baseOptions().filter((o) => o.label.startsWith('Two-Stone Ring'));
const resists = ['Fire and Cold', 'Fire and Lightning', 'Cold and Lightning'];
same(twoStone.map((o) => o.label).sort(), resists.map((r) => `Two-Stone Ring · +12–16% to ${r} Resistances`).sort(), 'o rótulo diz qual anel é');
for (const r of resists) {
  setup.pickBase(twoStone.find((o) => o.label.includes(r)).value);
  same(picked(), ['Two-Stone Ring', `+(12—16)% to ${r} Resistances`], `escolher ${r}`);
  same(setup.baseOptions().find((o) => o.value === setup.baseValue())?.label.includes(r), true, `a lista mostra ${r} escolhido`);
}
state.resetItem();
same(picked(), ['Two-Stone Ring', '+(12—16)% to Cold and Lightning Resistances'], 'recomeçar mantém a base escolhida');
same(setup.baseOptions().find((o) => o.label.startsWith('Ruby Ring')).label, 'Ruby Ring (8)', 'base de nome único continua só com o nome e o nível');

for (lang of ['en', 'pt'])
  for (const [slug, data] of classes) {
    await state.pickClass(slug);
    const labels = new Map();
    let wrong = 0;
    for (const o of setup.baseOptions()) {
      setup.pickBase(o.value);
      const base = bodyOf(state.item().base);
      if (labels.has(o.label) && labels.get(o.label) !== base) wrong++;
      labels.set(o.label, base);
    }
    same([wrong, new Set(labels.values()).size], [0, new Set(data.bases.map(bodyOf)).size], `${slug} (${lang}): toda base diferente tem o seu rótulo e pode ser escolhida`);
  }
lang = 'en';

// ---------- A copied item ----------
const REQ = /\d+ (?:Str|Dex|Int)/g;
const copied = (cls, base, mods = []) =>
  [
    `Item Class: ${cls}\nRarity: Rare\nDoom Song\n${base.name}`,
    base.props.filter((p) => !p.startsWith('Base Movement Speed')).join('\n'),
    // The level asked can come from a modifier, the attributes only from the base.
    `Requires: ${['Level 78', ...(base.req.match(REQ) ?? [])].join(', ')}`,
    'Item Level: 80',
    ...base.implicit.filter((l) => !/hidden/.test(l)).map((l) => (l.startsWith('Grants Skill: ') ? l.replace(': ', ': Level 19 ') : `{ Implicit Modifier }\n${l.replace(/\(([\d.]+)—([\d.]+)\)/g, '$1($1-$2)')}`)),
    mods.map(([side, text]) => `{ ${side} Modifier "X" (Tier: 1) }\n${text}`).join('\n'),
  ]
    .filter(Boolean)
    .join('\n--------\n');

await state.importText(copied('Rings', { name: 'Two-Stone Ring', props: [], req: '', implicit: ['+(12—16)% to Cold and Lightning Resistances'] }, [['Prefix', '+92(85-99) to maximum Life'], ['Suffix', '+40(36-40)% to Fire Resistance']]));
same([picked(), state.item().mods.length], [['Two-Stone Ring', '+(12—16)% to Cold and Lightning Resistances'], 2], 'anel copiado: o implícito diz qual base é, não os modificadores');

// Every base that shares its name, in its class or in another one of the same kind.
const byName = new Map();
for (const c of index.classes) for (const base of classes.get(c.slug).bases) byName.set(`${c.title.en}|${base.name}`, [...(byName.get(`${c.title.en}|${base.name}`) ?? []), { slug: c.slug, title: c.title.en, base }]);
const shared = [...byName.values()].filter((list) => list.length > 1).flat();
ok(shared.length > 80, `bases de nome repetido: ${shared.length}`);
for (const { slug, title, base } of shared) {
  await state.importText(copied(title, base, [['Prefix', '+92(85-99) to maximum Life']]));
  same([state.slug(), bodyOf(state.item().base)], [slug, bodyOf(base)], `importar ${base.name} (${base.req})`);
}

done();
