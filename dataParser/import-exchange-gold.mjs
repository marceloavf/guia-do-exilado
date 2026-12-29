// Usage: node dataParser/import-exchange-gold.mjs [saved-page.html]
// Gold the in-game Currency Exchange charges for each unit asked, for the "Ouro" column of Economia > Flip.
// New items arrive with each league: run it again then. An item without a value shows a dash.
import fs from 'node:fs';
import path from 'node:path';

const URL_PAGE = 'https://poe2db.tw/us/Currency_Exchange';
const UA = { 'User-Agent': 'guia-do-exilado-data-import (github.com/zahduk/guia-do-exilado)' };
const DATA = path.join(import.meta.dirname, '..', 'renderer', 'public', 'data');
const OUT = path.join(DATA, 'exchange-gold.json');
// The page listed 700 items on 26 Dec 2026: far fewer means its layout changed.
const MIN_ITEMS = 500;

const decode = (s) =>
  s
    .replace(/<[^>]+>/g, '')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();

const html = process.argv[2] ? fs.readFileSync(process.argv[2], 'utf8') : await (await fetch(URL_PAGE, { headers: UA })).text();
const ITEM = /<div class="flex-grow-1 ms-2 d-flex justify-content-between align-items-center"><a [^>]*>([\s\S]*?)<\/a><span>([\d,]+)<\/span>/g;
const gold = {};
for (const [, name, fee] of html.matchAll(ITEM)) gold[decode(name)] ??= Number(fee.replace(/,/g, ''));

const names = Object.keys(gold);
if (names.length < MIN_ITEMS || !(gold['Divine Orb'] > gold['Exalted Orb'])) throw new Error(`page layout changed: ${names.length} items read`);
const items = Object.fromEntries(names.sort().map((n) => [n, gold[n]]));
const out = { generated: new Date().toISOString().slice(0, 10), source: 'poe2db.tw/us/Currency_Exchange', items };
fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
console.log(`${names.length} items → ${path.relative(process.cwd(), OUT)}`);
