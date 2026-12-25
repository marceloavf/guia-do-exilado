// Items as the game copies them (Ctrl+Alt+C), built from the app's own Craft tables. Test-only.
import fs from 'node:fs';
import path from 'node:path';
import { root } from '../item-fixtures.mjs';

const { lineKey } = await import('../../renderer/src/web/item-check/mod-tiers.ts');
const { worthTable } = await import('../../renderer/src/web/item-check/item-worth-table.ts');
const dir = path.join(root, 'renderer', 'public', 'data', 'craft');
const read = (slug) => JSON.parse(fs.readFileSync(path.join(dir, slug + '.json'), 'utf8'));

export const SLUGS = read('index').classes.map((c) => c.slug);
export const classOf = (slug) => (/Diamond|Emerald|Ruby|Sapphire/.test(slug) ? 'Jewels' : slug.replace(/_(str|dex|int).*$/, '').replace(/_/g, ' '));

const CORRUPTS = new Set(['corrupted', 'sacrifice']);
const tables = new Map();
// { worth, ladders, extra }: ladders[n][0] is T1; extra = essences, alloys and corruption, which have no tier in the game text (see extraMod).
export function craftTable(slug) {
  if (tables.has(slug)) return tables.get(slug);
  const d = read(slug);
  const families = new Map();
  for (const m of [...d.mods, ...(d.desecrated ?? []).map((r) => ({ ...r, desecrated: true }))]) {
    const id = [!!m.desecrated, m.fam, m.gen, lineKey(m.en.replace(/\n/g, ' | '))].join('|');
    const ladder = families.get(id) ?? families.set(id, []).get(id);
    // The same tier may come twice, with other weights.
    if (!ladder.some((x) => x.lvl === m.lvl)) ladder.push(m);
  }
  const ladders = [...families.values()].map((l) => l.sort((a, b) => b.lvl - a.lvl));
  const extra = [{ id: 'alloy', rows: d.alloys ?? [] }, { id: 'essence', rows: d.essences ?? [] }, ...(d.sources ?? [])].flatMap((s) => s.rows.map((r) => ({ ...r, source: s.id, corrupts: CORRUPTS.has(s.id) })));
  const table = { slug, bases: d.bases, worth: worthTable(d), ladders, extra };
  tables.set(slug, table);
  return table;
}

const TAGS = { energy_shield: 'Energy Shield' };
const tagText = (tags) => tags.map((t) => TAGS[t] ?? t[0].toUpperCase() + t.slice(1)).join(', ');

// The numbers of a line at this roll (0..1), with the range behind them as the game writes it.
function rolled(line, roll) {
  return line.replace(/\(([+-]?\d+(?:\.\d+)?)—([+-]?\d+(?:\.\d+)?)\)/g, (_all, a, b) => {
    const places = Math.max(...[a, b].map((n) => (n.split('.')[1] ?? '').length));
    return `${(Number(a) + (Number(b) - Number(a)) * roll).toFixed(places)}(${a}-${b})`;
  });
}

// One modifier: { ladder, tier, roll }.
export function modLines({ ladder, tier = 1, roll = 0.5 }, plain = false) {
  const m = ladder[tier - 1];
  const text = rolled(m.en, roll);
  if (plain) return text.replace(/\([^)]*\)/g, '');
  const kind = `${m.desecrated ? 'Desecrated ' : ''}${m.gen === 1 ? 'Prefix' : 'Suffix'}`;
  return `{ ${kind} Modifier "${m.name?.en ?? 'X'}" (Tier: ${tier})${m.tags.length ? ' — ' + tagText(m.tags) : ''} }\n${text}`;
}

const usualBase = (slug) => craftTable(slug).bases.find((b) => !b.implicit.length && b.props.some((p) => /^(Armour|Evasion|Energy Shield)/.test(p))) ?? craftTable(slug).bases[0];

// One of `extra`, at its best: these have no tier in the game text.
export function extraMod({ source, tags, en }) {
  const best = en.replace(/\(([+-]?[\d.]+)—([+-]?[\d.]+)\)/g, '$2($1-$2)');
  return `{ ${CORRUPTS.has(source) ? 'Corruption Enhancement' : 'Prefix Modifier "X"'}${tags?.length ? ' — ' + tagText(tags) : ''} }\n${best}`;
}

/** Whole item text. `mods`: { ladder, tier, roll } or text ready to paste. `plain` = copied without the details (Ctrl+C). */
export function craftItem(slug, mods, { rarity = 'Rare', itemLevel = 82, plain = false, lines = [], base = usualBase(slug) } = {}) {
  const head = [`Item Class: ${classOf(slug)}`, `Rarity: ${rarity}`, ...(rarity === 'Rare' ? ['Test Item'] : []), base.name];
  const body = mods.map((m) => (typeof m === 'string' ? m : modLines(m, plain)));
  return [head.join('\n'), base.props.join('\n'), base.req, `Item Level: ${itemLevel}`, body.join('\n'), ...lines].filter(Boolean).join('\n--------\n');
}

// First ladder whose text matches ("maximum life"); a one-line modifier wins over a hybrid.
export function findMod(slug, pattern, tier = 1, roll = 0.5) {
  const hits = craftTable(slug).ladders.filter((l) => pattern.test(l[0].en));
  const ladder = hits.find((l) => !l[0].en.includes('\n')) ?? hits[0];
  if (!ladder) throw new Error(`${slug}: no modifier like ${pattern}`);
  if (!ladder[tier - 1]) throw new Error(`${slug}: ${pattern} has only ${ladder.length} tiers`);
  return { ladder, tier, roll };
}

// Always the same "random" numbers: a failure can be repeated.
export function randomFrom(seed) {
  let a = seed;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, below: (n) => Math.floor(next() * n), pick: (list) => list[Math.floor(next() * list.length)] };
}

// One to three prefixes and suffixes of different families, any tier and roll.
export function randomMods(slug, random) {
  const { ladders } = craftTable(slug);
  const most = classOf(slug) === 'Jewels' ? 2 : 3;
  return [1, 2].flatMap((gen) => {
    const left = ladders.filter((l) => l[0].gen === gen);
    const used = new Set();
    const out = [];
    for (let want = 1 + random.below(most); want > out.length && left.length; ) {
      const [ladder] = left.splice(random.below(left.length), 1);
      if (used.has(ladder[0].fam)) continue;
      used.add(ladder[0].fam);
      out.push({ ladder, tier: 1 + random.below(ladder.length), roll: random.next() });
    }
    return out;
  });
}

const average = (text) => (Number(text.split('-')[0]) + Number(text.split('-')[1])) / 2;

// The numbers the game shows on a weapon of this base with these modifiers; the other classes stay as they are.
function weaponProps(base, texts) {
  const prop = (name) => base.props.find((p) => p.startsWith(name + ':'))?.split(': ')[1];
  if (!prop('Attacks per Second')) return base.props;
  const sum = (re) => texts.reduce((n, t) => n + (re.exec(t)?.slice(1).reduce((a, b) => a + Number(b), 0) ?? 0), 0);
  const physical = (average(prop('Physical Damage') ?? '0-0') + sum(/^Adds (\d+)\D* to (\d+)\D* Physical Damage$/) / 2) * (1 + sum(/^(\d+).*% increased Physical Damage$/) / 100);
  const added = ['Fire', 'Cold', 'Lightning', 'Chaos'].reduce((n, e) => n + average(prop(e + ' Damage') ?? '0-0') + sum(new RegExp(`^Adds (\\d+)\\S* to (\\d+)\\S* ${e} Damage$`)) / 2, 0);
  const speed = parseFloat(prop('Attacks per Second')) * (1 + sum(/^(\d+).*% increased Attack Speed$/) / 100);
  const same = (n) => `${Math.round(n)}-${Math.round(n)}`;
  return [`Physical Damage: ${same(physical)}`, ...(added ? [`Elemental Damage: ${same(added)}`] : []), `Attacks per Second: ${speed.toFixed(2)}`];
}

/** A rare as it drops: four to six modifiers (three or four on a jewel), as often as the game gives each one at this level. `dps` = what the card reads on a weapon. */
export function droppedItem(slug, random, { itemLevel = 82, base = topBase(slug) } = {}) {
  const jewel = classOf(slug) === 'Jewels';
  const { ladders } = craftTable(slug);
  const count = jewel ? 3 + random.below(2) : 4 + random.below(3);
  const side = jewel ? 2 : 3;
  const prefixes = Math.min(side, Math.max(count - side, Math.round(count / 2 + random.next() - 0.5)));
  const mods = [1, 2].flatMap((gen) => {
    const used = new Set();
    return Array.from({ length: gen === 1 ? prefixes : count - prefixes }, () => {
      const pool = ladders.flatMap((ladder) => (ladder[0].desecrated || ladder[0].gen !== gen || used.has(ladder[0].fam) ? [] : ladder.map((row, i) => ({ ladder, tier: i + 1, w: row.lvl <= itemLevel ? row.w : 0 }))));
      let at = random.next() * pool.reduce((n, x) => n + x.w, 0);
      const { ladder, tier } = pool.find((x) => (at -= x.w) < 0) ?? pool[0];
      used.add(ladder[0].fam);
      return { ladder, tier, roll: random.next() };
    });
  });
  return { slug, mods, base: { ...base, props: weaponProps(base, mods.flatMap((m) => modLines(m).split('\n').slice(1))) } };
}

// A top weapon base as players use them: the third in damage, like the bar of the sell rules, because the first ones are odd. On what is not a weapon any base does.
const topBases = new Map();
export function topBase(slug) {
  if (!topBases.has(slug)) topBases.set(slug, findTopBase(slug));
  return topBases.get(slug);
}
function findTopBase(slug) {
  const dps = (b) => {
    const [, , , speed] = weaponProps(b, []).join(' ').match(/^(Physical Damage: \d+-(\d+))(?:.*Attacks per Second: ([\d.]+))/) ?? [];
    return speed ? weaponProps(b, []).reduce((n, p) => n + (/Damage/.test(p) ? average(p.split(': ')[1]) : 0), 0) * speed : 0;
  };
  const plain = craftTable(slug).bases.filter((b) => !/^Rune(forged|mastered) /.test(b.name));
  const best = plain.sort((a, b) => dps(b) - dps(a))[Math.min(2, plain.length - 1)];
  return dps(best) ? best : usualBase(slug);
}
