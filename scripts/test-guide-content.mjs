// Usage: npm run test:guide-content
// The ready-made searches of the guides: each piece of one finds something in the game texts of the kind of item it is about.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, collector } from './fixtures/test-harness.mjs';

const { ok, done } = collector('textos dos guias');
const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
const LIMIT = 250;

// ---------- Game texts ----------
const REGEX = 'renderer/public/data/regex';
const LANGS = { en: 'pattern', pt: 'patternPt' };
const itemTexts = (files, lang) => files.map((f) => json(`${REGEX}/${f}`)).flatMap((d) => [...d.bases.map((b) => b[lang]), ...d.mods.flatMap((m) => m[lang] ?? []), ...(d.extra?.[lang] ?? [])]);
const CLASSES = { en: ['Item Class: Rings', 'Item Class: Amulets'], pt: ['Classe do Item: Anéis', 'Classe do Item: Amuletos', 'Classe do Item: Bestas'] };
const DROP = { en: 'Waystone Drop Chance: +#%', pt: 'Chance de Obtenção de Pedra-guia: +#%' };
const files = fs.readdirSync(path.join(ROOT, REGEX));
const { mods } = json('renderer/public/data/map-mods.json');
const texts = Object.fromEntries(
  Object.keys(LANGS).map((lang) => [
    lang,
    {
      tablet: itemTexts(['tablet.json'], lang),
      waystone: [...mods.flatMap((m) => (lang === 'en' ? m.patterns : (m.ptPatterns ?? [])).flat()), DROP[lang]],
      gear: [...itemTexts(files.filter((f) => f !== 'tablet.json'), lang), ...CLASSES[lang]],
    },
  ]),
);
const withNumber = (line) => ['12', '112'].map((n) => line.replace(/#/g, n));

// ---------- Searches ----------
let searches = 0;
for (const id of fs.readdirSync(path.join(ROOT, 'content/guides')))
  for (const b of json(`content/guides/${id}/pt.json`).chapters.flatMap((c) => c.blocks)) {
    if (b.t !== 'code') continue;
    const kind = /tablet/i.test(b.label) ? 'tablet' : /waystone/i.test(b.label) ? 'waystone' : 'gear';
    for (const [lang, field] of Object.entries(LANGS)) {
      const search = b[field];
      if (!search) continue;
      searches++;
      const where = `${id}, "${b.label}" (${lang})`;
      const terms = [...search.matchAll(/"([^"]*)"/g)].map((m) => m[1]);
      ok(terms.length && search === terms.map((t) => `"${t}"`).join(' ') && search.length <= LIMIT, `${where}: ${search} não cabe na busca do jogo`);
      const lines = texts[lang][kind].flatMap(withNumber);
      for (const piece of terms.flatMap((t) => t.replace(/^!/, '').split(/\|(?![^(]*\))/))) {
        const rx = new RegExp(piece, 'i');
        ok(lines.some((l) => rx.test(l)), `${where}: "${piece}" não acha nenhum texto do jogo`);
      }
    }
  }
ok(searches >= 20, `só ${searches} buscas conferidas`);
done();
