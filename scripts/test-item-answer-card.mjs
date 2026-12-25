// "Use, sell or leave?" from the key press to the words on the card: the real state, component, texts and translator
// (item-answer-harness.mjs) with the real PoB scoring (fixtures/pob-reply.mjs). Rules for any item: test-item-answer-rules.mjs.
// Usage: npm run test:item-answer-card
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { CHARACTER, cardConfig, clock, disk, inKeys, openCard, readBox, textsOf } from './item-answer-harness.mjs';
import { fixtureText, loadFixtures, root, runner } from './item-fixtures.mjs';
import { SLUGS, classOf, craftItem, craftTable, findMod, randomFrom } from './fixtures/craft-items.mjs';
import { NOW, damage, hits, life, pobReply } from './fixtures/pob-reply.mjs';
import { requireMain } from './fixtures/test-harness.mjs';

const { itemAnswer } = await import('../renderer/src/web/item-check/item-answer.ts');
const { itemWorth } = await import('../renderer/src/web/item-check/item-worth.ts');
const { uniquePriceText } = await import('../renderer/src/web/item-check/item-unique-price.ts');
const { lineKey } = await import('../renderer/src/web/item-check/mod-tiers.ts');
const { parseItem } = await import('../renderer/src/parser/item-parser.ts');
const { buildDicts, translateItemText } = await import('../renderer/src/parser/item-lang.ts');
const collect = runner('usar, vender ou deixar no card');
// The shared runner is not async: the error found is handed to it.
const test = async (name, fn) => {
  let error = null;
  try {
    await fn();
  } catch (err) {
    error = err;
  }
  collect.test(name, () => {
    if (error) throw error;
  });
};

const fixtures = loadFixtures();
const real = (name) => fixtureText(fixtures, name);
// Nothing on it sells; it sells whatever the character thinks of it; a unique; not gear.
const POOR = real('items/breach-ring.txt');
const POOR2 = POOR.replace('Golem Finger', 'Dusk Finger');
const GOOD = real('items/obliterator-bow.txt');
const UNIQUE = real('items/headhunter.txt');
const CURRENCY = 'Item Class: Stackable Currency\nRarity: Currency\nChaos Orb\n--------\nStack Size: 1/20';
const BETTER = pobReply(damage(20));
const WORSE = pobReply(damage(-10));
const FAILED = { ok: false, code: 'WORKER_UNHEALTHY', error: 'x' };

const answered = async (text, reply, options) => {
  const card = openCard(options);
  await card.press(text);
  card.calls[0]?.reply(reply);
  await card.settle();
  return card;
};
const copied = (call) => call.opts.itemRaw;
const EN = textsOf('en');
const listed = (price) => EN.t('answer.unique.price', { price });
const GAINS_DAMAGE = EN.t('compare.sum.gain', { gain: 'damage' });

// ---------- one comparison per key press ----------

await test('a tecla compara o item com o personagem salvo, sem perguntar nada e sem buscar no trade', async () => {
  const card = openCard();
  assert.equal(card.read(), undefined, 'sem item não há resposta');
  const atOnce = await card.press(POOR);
  assert.deepEqual(atOnce, [null, null], 'enquanto os tiers não chegam, nada de palpite');
  assert.equal(card.kind(), 'busy');
  // The followed guide has its own PoB build: never that one.
  assert.deepEqual(card.calls.map((c) => c.opts), [
    { itemRaw: POOR, buildPath: CHARACTER.xmlPath, pobPath: 'C:/PoB2', context: 'BOSS', itemSet: '2', treeSet: '3', loadout: '4', skill: '5', quiet: true },
  ]);
  card.calls[0].reply(WORSE);
  await card.settle();
  assert.equal(card.kind(), 'leave');
  await card.press(GOOD);
  card.calls[1].reply(WORSE);
  await card.settle();
  assert.equal(card.kind(), 'price');
  assert.deepEqual([card.other, card.problems], [[], []], 'nenhum outro pedido, nenhum erro calado');
});

await test('personagem salvo só com o arquivo: o resto vai vazio, no contexto de mapas', async () => {
  const { opts } = (await answered(POOR, WORSE, { config: cardConfig({ pob: { enabled: true, pobPath: '', profiles: [{ id: 'character', xmlPath: 'C:/me.xml' }] } }) })).calls[0];
  assert.deepEqual(opts, { itemRaw: POOR, buildPath: 'C:/me.xml', pobPath: undefined, context: 'MAP', itemSet: '', treeSet: '', loadout: '', skill: '', quiet: true });
});

await test('três teclas rápidas: compara a primeira e a última, e nunca mostra a resposta de um item no outro', async () => {
  const card = openCard();
  await card.press(POOR);
  await card.press(GOOD);
  await card.press(POOR2);
  assert.deepEqual(card.calls.map(copied), [POOR], 'uma comparação por vez');
  assert.equal(card.kind(), 'busy');
  card.calls[0].reply(BETTER);
  await card.settle();
  assert.equal(card.kind(), 'busy', 'a resposta era do primeiro item');
  assert.deepEqual(card.calls.map(copied), [POOR, POOR2], 'o do meio já saiu da tela');
  card.calls[1].reply(WORSE);
  await card.settle();
  assert.equal(card.kind(), 'leave');
});

await test('a resposta de um item some no instante em que outro entra', async () => {
  const card = await answered(POOR, BETTER);
  assert.deepEqual([card.kind(), await card.press(POOR2)], ['wear', ['busy', 'busy']]);
  card.calls[1].reply(WORSE);
  await card.settle();
  assert.deepEqual([card.kind(), await card.press(POOR)], ['leave', ['busy', 'busy']]);
});

await test('voltou ao primeiro item antes da resposta: ela ainda serve', async () => {
  const card = openCard();
  await card.press(POOR);
  await card.press(POOR2);
  await card.press(POOR);
  card.calls[0].reply(BETTER);
  await card.settle();
  assert.deepEqual([card.kind(), card.calls.length], ['wear', 1]);
});

await test('o mesmo item de novo: com resposta não compara outra vez; com falha, tenta', async () => {
  const card = await answered(POOR, BETTER);
  await card.press(POOR);
  assert.deepEqual([card.kind(), card.calls.length], ['wear', 1]);
  // Each way of failing, one after the other.
  await card.press(POOR2);
  const ways = [(c) => c.reply(FAILED), (c) => c.fail(new Error('gone')), (c) => c.reply({ ok: true, data: { slots: [] } }), (c) => c.reply({ ok: true, data: {} })];
  for (const [i, end] of ways.entries()) {
    assert.equal(card.calls.length, i + 2, `tentativa ${i + 1}`);
    assert.equal(card.kind(), 'busy');
    end(card.calls.at(-1));
    await card.settle();
    assert.equal(card.kind(), 'noSell');
    assert.deepEqual(card.read().lines, [card.i18n.t('answer.vs.failed')]);
    await card.press(POOR2);
  }
  card.calls.at(-1).reply(BETTER);
  await card.settle();
  assert.equal(card.kind(), 'wear');
  await card.press(POOR);
  assert.equal(card.calls.length, ways.length + 3, 'outro item compara, mesmo já tendo sido visto');
});

await test('moeda ou waystone no meio não perde a conta nem deixa resposta na tela', async () => {
  const card = openCard();
  await card.press(POOR);
  await card.press(CURRENCY);
  assert.equal(card.kind(), null);
  card.calls[0].reply(BETTER);
  await card.settle();
  assert.equal(card.kind(), null, 'a resposta do anel não aparece na moeda');
  await card.press(GOOD);
  assert.deepEqual([card.kind(), card.calls.map(copied)], ['price', [POOR, GOOD]]);
  card.calls[1].reply(BETTER);
  await card.settle();
  assert.equal(card.kind(), 'wear');
  await card.press(CURRENCY);
  await card.press(GOOD);
  assert.equal(card.calls.length, 3, 'depois da moeda o item é comparado de novo');
});

await test('único: o preço sai do nome, com ou sem comparação', async () => {
  const card = openCard();
  await card.press(UNIQUE);
  assert.equal(card.kind(), 'price');
  assert.ok(card.read().lines.includes(card.i18n.t('answer.unique')));
  card.calls[0].reply(WORSE);
  await card.settle();
  assert.equal(card.kind(), 'price');
  assert.equal((await answered(UNIQUE, BETTER)).kind(), 'wear');
  assert.deepEqual(card.painted(), []);
});

// ---------- what a unique costs ----------

const priceList = (rows, rates = { exalted: 300 }) => ({ rates, primary: 'divine', at: 0, lines: Object.fromEntries(rows.map(([name, base, value], i) => ['u' + i, { name, base, value }])) });
const uniqueItem = (cls, name, base) => `Item Class: ${cls}\nRarity: Unique\n${name}\n${base}\n--------\nItem Level: 80\n--------\n{ Unique Modifier }\n+10 to maximum Life`;
const CLUB = uniqueItem('One Hand Maces', "Brynhand's Mark", 'Wooden Club');
const NINJA = {
  UniqueWeapons: priceList([["Brynhand's Mark", 'Wooden Club', 0.25 / 300], ["Brynhand's Mark", 'Runemastered Wooden Club', 0.4], ['Test Bow', 'Crude Bow', 40 / 300]]),
  UniqueArmours: priceList([['Test Ward', 'Braced Tower Shield', 1 / 300]]),
  UniqueAccessories: priceList([['Headhunter', 'Heavy Belt', 1.234]]),
};

await test('único comum: "talvez", com o preço do poe.ninja; nunca "não vale guardar"', async () => {
  const card = await answered(CLUB, WORSE, { ninja: NINJA });
  assert.deepEqual([card.kind(), card.read().lines], ['maybe', [listed('0.3 ex'), card.i18n.t('answer.vs.worse')]]);
  assert.deepEqual([card.priceLists, card.other, card.problems], [[['Test League', 'UniqueWeapons']], [], []]);
  const better = await answered(CLUB, BETTER, { ninja: NINJA });
  assert.deepEqual([better.kind(), better.read().lines.at(-1), better.read().next.map((n) => n.key)], ['wear', listed('0.3 ex'), ['Ctrl+Shift+C']]);
});

await test('único que vale: o card diz por quanto costuma sair, na moeda certa', async () => {
  const line = async (text, options) => {
    const card = await answered(text, WORSE, { ninja: NINJA, ...options });
    return [card.kind(), card.read().lines[0]];
  };
  assert.deepEqual(await line(UNIQUE), ['price', listed('1.2 div')]);
  assert.deepEqual(await line(uniqueItem('Bows', 'Test Bow', 'Crude Bow')), ['price', listed('40 ex')]);
  assert.deepEqual(await line(uniqueItem('Tower Shields', 'Test Ward', 'Braced Tower Shield')), ['price', listed('1 ex')], 'a partir de um exalted vale o clique');
  assert.deepEqual(await line(UNIQUE, { config: cardConfig({ ui: { lang: 'pt-BR', gameNames: 'en' } }) }), ['price', textsOf('pt-BR').t('answer.unique.price', { price: '1,2 div' })]);
  // A list without the bases, or with another one: the name is enough.
  for (const base of ['', undefined, 'Another Belt']) assert.deepEqual(await line(UNIQUE, { ninja: { UniqueAccessories: priceList([['Headhunter', base, 1.234]]) } }), ['price', listed('1.2 div')], base);
  // The league chosen in the price check wins over the current one.
  const chosen = await answered(UNIQUE, WORSE, { ninja: NINJA, config: cardConfig({ price: { enabled: true, league: 'Standard' } }) });
  assert.deepEqual(chosen.priceLists, [['Standard', 'UniqueAccessories']]);
});

await test('o preço curto: sem casas que ninguém lê, e nunca "0"', () => {
  const pt = textsOf('pt-BR');
  const said = [
    [0.034, '0.03 ex', '0,03 ex'],
    [0.96, '1 ex', '1 ex'],
    [1, '1 ex', '1 ex'],
    [1.26, '1.3 ex', '1,3 ex'],
    [9.7, '9.7 ex', '9,7 ex'],
    [10.4, '10 ex', '10 ex'],
    [239, '239 ex', '239 ex'],
    [240, '0.8 div', '0,8 div'],
    [300, '1 div', '1 div'],
    [3214 * 300, '3,214 div', '3.214 div'],
  ];
  for (const [ex, en, ptBr] of said) assert.deepEqual([EN, pt].map((i18n) => uniquePriceText(i18n, { ex, div: ex / 300 })), [en, ptBr], String(ex));
  assert.equal(uniquePriceText(EN, { ex: null, div: 0.0042 }), '0.004 div', 'sem o valor do Exalted');
});

await test('sem preço certo o único continua como antes: vale ver, sem número', async () => {
  const usual = async (text, ninja, config) => {
    const card = await answered(text, WORSE, { ninja, ...(config && { config }) });
    assert.deepEqual([card.kind(), card.read().lines[0], card.problems], ['price', card.i18n.t('answer.unique'), []]);
    return card;
  };
  await usual(CLUB, null);
  await usual(CLUB, { UniqueWeapons: priceList([]) });
  // A list in another shape, or a call that breaks, never leaves the card waiting.
  await usual(CLUB, { UniqueWeapons: { lines: { x: { value: 1 } }, rates: {} } });
  await usual(CLUB, { UniqueWeapons: {} });
  for (const nothing of [0, null, undefined, NaN]) await usual(CLUB, { UniqueWeapons: priceList([["Brynhand's Mark", 'Wooden Club', nothing]]) });
  const broken = Promise.reject(new Error('IPC'));
  broken.catch(() => undefined);
  await usual(CLUB, broken);
  await usual(uniqueItem('Bows', 'New Bow', 'Crude Bow'), NINJA);
  // The plain version is cheap; this one may not be.
  await usual(uniqueItem('One Hand Maces', 'Test Bow', 'Runeforged Crude Bow'), NINJA);
  // The value of the Exalted is missing: no way to tell what is cheap.
  const noRate = await answered(CLUB, WORSE, { ninja: { UniqueWeapons: priceList([["Brynhand's Mark", 'Wooden Club', 0.0008]], {}) } });
  assert.equal(noRate.kind(), 'price');
  const off = await usual(CLUB, NINJA, cardConfig({ price: { enabled: false, league: '' } }));
  assert.deepEqual(off.priceLists, [], 'preço desligado nas configurações: nada é pedido');
  const rare = await answered(GOOD, WORSE, { ninja: NINJA });
  assert.deepEqual(rare.priceLists, [], 'raro não tem preço de lista');
});

await test('o preço que chega depois é do único da tela', async () => {
  let arrive;
  const card = openCard({ ninja: new Promise((resolve) => (arrive = resolve)) });
  await card.press(CLUB);
  assert.deepEqual([card.read().title, card.read().lines, card.read().next.map((n) => n.key)], [EN.t('answer.busy'), [EN.t('answer.pricing')], ['Ctrl+D']], 'quem não quer esperar já tem a tecla');
  await card.press(UNIQUE);
  arrive(NINJA);
  await card.settle();
  assert.equal(card.read().lines[0], listed('1.2 div'));
  await card.press(CLUB);
  assert.deepEqual([card.kind(), card.read().lines], ['busy', [listed('0.3 ex')]]);
});

// What the player reads only gets better: "worth pricing" never turns into "someone might buy it" a moment later.
await test('enquanto o preço não chega o card não promete nada; só um ganho responde antes', async () => {
  const said = async (text, reply) => {
    let arrive;
    const card = openCard({ ninja: new Promise((resolve) => (arrive = resolve)) });
    await card.press(text);
    card.calls[0].reply(reply);
    await card.settle();
    const { kind, title, lines, next } = card.read();
    arrive(NINJA);
    await card.settle();
    return { kind, title, lines, keys: next.map((n) => n.key).join(' '), then: card.kind(), end: card.read().lines };
  };
  for (const [text, then, price] of [[CLUB, 'maybe', '0.3 ex'], [UNIQUE, 'price', '1.2 div']]) {
    const worse = await said(text, WORSE);
    assert.deepEqual(worse, { kind: 'busy', title: EN.t('answer.pricing'), lines: [EN.t('answer.vs.worse')], keys: 'Ctrl+D', then, end: [listed(price), EN.t('answer.vs.worse')] });
    const better = await said(text, BETTER);
    assert.deepEqual([better.kind, better.lines, better.keys, better.then, better.end], ['wear', [GAINS_DAMAGE], 'Ctrl+Shift+C', 'wear', [GAINS_DAMAGE, listed(price)]]);
  }
  // Both sides: the price comes with it, instead of the vague sentence.
  const mixed = await said(CLUB, pobReply({ ...damage(20), FireResist: 60 }));
  assert.deepEqual([mixed.kind, mixed.then, mixed.end.at(-1), mixed.end.includes(EN.t('answer.maybeToo'))], ['busy', 'mixed', listed('0.3 ex'), false]);
});

await test('preço que não veio: a próxima tecla pede de novo, sem mudar a resposta enquanto isso', async () => {
  const lists = {};
  const card = await answered(UNIQUE, WORSE, { ninja: lists });
  assert.deepEqual([card.kind(), card.read().lines[0], card.priceLists.length], ['price', EN.t('answer.unique'), 1]);
  lists.UniqueAccessories = NINJA.UniqueAccessories;
  assert.deepEqual(await card.press(UNIQUE), ['price', 'price']);
  assert.deepEqual([card.read().lines[0], card.priceLists.length], [listed('1.2 div'), 2]);
  await card.press(UNIQUE);
  assert.equal(card.priceLists.length, 2, 'com o preço na tela, nada a pedir');
});

await test('a liga atual é perguntada uma vez só, e só por causa de um único', async () => {
  const card = await answered(POOR, WORSE, { ninja: NINJA });
  assert.equal(card.leagueAsks(), 0, 'um raro não pede nada da internet');
  await card.press(UNIQUE);
  await card.press(CLUB);
  assert.deepEqual([card.leagueAsks(), card.priceLists.length], [1, 2]);
  const chosen = await answered(UNIQUE, WORSE, { ninja: NINJA, config: cardConfig({ price: { enabled: true, league: 'Standard' } }) });
  assert.equal(chosen.leagueAsks(), 0, 'já escolhida no preço');
  // Without the answer about the league there is no list to ask for, and the next key tries again.
  const off = await answered(UNIQUE, WORSE);
  await off.press(UNIQUE);
  assert.deepEqual([off.leagueAsks(), off.priceLists, off.problems], [2, [], []]);
});

await test('mexer em outra configuração com o único na tela não pede o preço de novo', async () => {
  const card = await answered(CLUB, WORSE, { ninja: NINJA });
  card.setConfig((c) => (c.hotkeys.priceCheck = 'Ctrl+Alt+D'));
  await card.settle();
  assert.deepEqual([card.kind(), card.priceLists.length], ['maybe', 1]);
  card.setConfig((c) => (c.price.league = 'Standard'));
  await card.settle();
  assert.deepEqual(card.priceLists.at(-1), ['Standard', 'UniqueWeapons'], 'outra liga, outro preço');
});

// Presses, answers, failures and settings in any order: the player never sees the answer of another item or character.
await test('qualquer ordem de teclas, respostas e falhas termina na resposta do item da tela', async () => {
  const replies = { better: BETTER, worse: WORSE, failed: FAILED };
  const items = [POOR, POOR2, GOOD, UNIQUE, CURRENCY];
  const right = new Map();
  for (const item of items) for (const [name, reply] of Object.entries(replies)) right.set(item + name, (await answered(item, reply)).kind());
  const seen = new Set();
  for (let round = 0; round < 40; round++) {
    const { next, pick } = randomFrom(round + 1);
    const card = openCard();
    const given = [];
    const steps = [];
    let on = '';
    let character = '2';
    // The character may change between the press and the comparison that waited for another one.
    let since = [];
    for (let i = 0; i < 25; i++) {
      const open = card.calls.length - given.length;
      const step = open && next() < 0.4 ? 'reply' : pick(['press', 'press', 'press', 'same', 'character']);
      if (step === 'press' || (step === 'same' && on)) {
        on = step === 'same' ? on : pick(items);
        since = [character];
        await card.press(on);
      } else if (step === 'character') {
        character = pick(['2', '9']);
        since.push(character);
        card.setConfig((c) => (c.pob.profiles[1].itemSetId = character));
      } else if (step === 'reply') {
        const name = pick(Object.keys(replies));
        const call = card.calls[given.length];
        given.push(name);
        if (name === 'failed' && next() < 0.5) call.fail(new Error('gone'));
        else call.reply(replies[name]);
      }
      await card.settle();
      steps.push(`${step}:${items.indexOf(on)}`);
      const about = `rodada ${round}: ${steps.join(' ')}`;
      const waiting = card.calls.length - given.length;
      assert.ok(waiting <= 1, 'uma por vez — ' + about);
      if (!on || on === CURRENCY) {
        assert.equal(card.kind(), null, about);
        continue;
      }
      const at = card.calls.findLastIndex((c) => copied(c) === on);
      if (waiting) {
        // Nothing is said against the item before its comparison ends.
        assert.ok(['busy', 'price'].includes(card.kind()) || (step === 'character' && given[at]), `${card.kind()} — ${about}`);
        continue;
      }
      assert.equal(card.kind(), right.get(on + given[at]), about);
      assert.ok(since.includes(card.calls[at].opts.itemSet), 'personagem de antes — ' + about);
      seen.add(card.kind());
    }
    assert.deepEqual([card.other, card.problems], [[], []]);
    card.close();
  }
  assert.deepEqual([...seen].sort(), ['leave', 'noSell', 'price', 'wear']);
});

// ---------- what turns it off ----------

await test('sem personagem ou com o PoB desligado: só diz se vende, e explica o que falta', async () => {
  const none = openCard({ config: cardConfig({ character: {} }) });
  await none.press(POOR);
  assert.deepEqual([none.kind(), none.read().lines, none.read().next, none.calls.length], ['noSell', [none.i18n.t('answer.noCharacter')], [], 0]);
  await none.press(GOOD);
  assert.deepEqual([none.kind(), none.read().lines.length], ['price', 1], 'o que vende não precisa do aviso');
  const config = cardConfig();
  config.pob.enabled = false;
  const off = openCard({ config });
  await off.press(POOR);
  assert.deepEqual([off.kind(), off.read().lines, off.calls.length], ['noSell', [], 0], 'desligou de propósito: sem convite');
  // A character whose file was removed is not a character.
  const lost = cardConfig();
  lost.pob.profiles = lost.pob.profiles.map((p) => ({ ...p, xmlPath: p.id === 'character' ? '' : p.xmlPath }));
  const gone = openCard({ config: lost });
  await gone.press(POOR);
  assert.deepEqual([gone.kind(), gone.calls.length], ['noSell', 0]);
});

await test('desligado nas configurações: nada na tela e nada comparado; ligado de novo, espera a próxima tecla', async () => {
  const config = cardConfig();
  config.itemInfo.answer = false;
  const card = openCard({ config });
  await card.press(GOOD);
  assert.deepEqual([card.kind(), card.painted(), card.calls.length], [null, [], 0]);
  card.setConfig((c) => (c.itemInfo.answer = true));
  await card.settle();
  assert.deepEqual([card.kind(), card.read().lines.length, card.calls.length], ['price', 1, 0], 'já diz o que dá para dizer sem o PoB');
  await card.press(GOOD);
  assert.equal(card.calls.length, 1);
  // A config saved before this version has no such key.
  const old = cardConfig();
  delete old.itemInfo.answer;
  const before = openCard({ config: old });
  await before.press(GOOD);
  assert.equal(before.kind(), 'price');
});

await test('sem os tiers no card a resposta continua igual', async () => {
  const config = cardConfig();
  config.itemInfo.tiers = false;
  const card = await answered(GOOD, WORSE, { config });
  assert.deepEqual([card.kind(), card.painted()], ['price', []]);
});

await test('trocar de personagem com o card aberto não compara sozinho; a próxima tecla usa o novo', async () => {
  const card = await answered(POOR, BETTER);
  card.setConfig((c) => (c.pob.profiles[1].itemSetId = '9'));
  await card.settle();
  assert.deepEqual([card.kind(), card.calls.length], ['wear', 1]);
  await card.press(POOR);
  assert.equal(card.calls[1]?.opts.itemSet, '9');
  card.calls[1].reply(WORSE);
  await card.settle();
  assert.equal(card.kind(), 'leave');
  card.setConfig((c) => (c.pob.pobPath = 'D:/PoB2'));
  await card.press(POOR);
  assert.equal(card.calls[2]?.opts.pobPath, 'D:/PoB2');
  card.setConfig((c) => (c.pob.enabled = false));
  await card.press(POOR);
  card.calls[2].reply(BETTER);
  await card.settle();
  assert.deepEqual([card.kind(), card.calls.length], ['noSell', 3], 'desligado no meio: a resposta que chega não vale mais');
  card.setConfig((c) => (c.pob.enabled = true));
  await card.press(POOR);
  assert.equal(card.calls.length, 4);
});

await test('falha que não é do item (sem o PoB, personagem que ele não abre): espera um minuto, ou outra pasta', async () => {
  for (const code of ['POB_PATH_INVALID', 'POB_BOOT_FAILED', 'BUILD_NOT_FOUND', 'BUILD_PARSE_FAILED']) {
    const again = { ok: false, code, error: 'x' };
    const card = await answered(POOR, again);
    await card.press(POOR2);
    await card.press(POOR);
    clock.skip += 55_000;
    await card.press(POOR2);
    assert.deepEqual([card.kind(), card.read().lines, card.calls.length], ['noSell', [card.i18n.t('answer.vs.failed')], 1], code);
    clock.skip += 6_000;
    await card.press(POOR2);
    assert.equal(card.calls.length, 2, code);
    card.calls[1].reply(again);
    await card.settle();
    card.setConfig((c) => (c.pob.pobPath = 'E:/PoB2'));
    await card.press(POOR2);
    assert.equal(card.calls.length, 3, 'pasta nova: não espera');
    card.calls[2].reply(BETTER);
    await card.settle();
    assert.equal(card.kind(), 'wear');
  }
  // The player may allow the folder, or open PoB for the first time, a second later.
  for (const code of ['POB_PATH_UNTRUSTED', 'POB_FIRST_RUN', 'ITEM_UNSUPPORTED', 'WORKER_UNHEALTHY']) {
    const card = await answered(POOR, { ok: false, code, error: 'x' });
    await card.press(POOR);
    assert.equal(card.calls.length, 2, code);
  }
});

await test('o item não encaixa em lugar nenhum: diz isso, sem falar em falha e sem comparar de novo', async () => {
  const nowhere = pobReply([]);
  assert.deepEqual([nowhere.code, nowhere.details.reason], ['ITEM_UNSUPPORTED', 'no_slot']);
  const card = await answered(POOR, nowhere);
  assert.deepEqual([card.kind(), card.read().lines, card.read().next], ['noSell', [card.i18n.t('answer.vs.noSlot')], []]);
  await card.press(POOR);
  assert.equal(card.calls.length, 1);
  assert.equal((await answered(GOOD, nowhere)).kind(), 'price');
  // Same code, other reason: a base that this PoB doesn't know yet.
  const unknown = await answered(POOR, { ok: false, code: 'ITEM_UNSUPPORTED', error: 'x', details: { base_name: 'New Ring' } });
  assert.deepEqual(unknown.read().lines, [unknown.i18n.t('answer.vs.failed')]);
});

await test('o PoB não conseguiu avaliar o slot: é falha, e a próxima tecla tenta de novo', async () => {
  const card = await answered(POOR, pobReply([{ error: 'x' }]));
  assert.deepEqual(card.read().lines, [card.i18n.t('answer.vs.failed')]);
  await card.press(POOR);
  assert.equal(card.calls.length, 2);
  const one = await answered(POOR, pobReply([{ error: 'x' }, { slot: 'Ring 2', change: damage(20) }]));
  assert.deepEqual([one.kind(), one.read().title], ['wear', one.i18n.t('answer.wear')], 'o outro slot ainda responde');
});

await test('enquanto compara, a metade que não depende do PoB já aparece', async () => {
  const card = openCard();
  await card.press(POOR);
  assert.deepEqual(card.read().lines, [card.i18n.t('answer.noBuyer')]);
  await card.press(real('items/warmonger-bow-reduced-attr.txt'));
  assert.deepEqual([card.kind(), card.read().lines], ['busy', [card.i18n.t('answer.maybeToo')]]);
});

await test('janela fechada: nada mais é ouvido, pedido ou mostrado', async () => {
  const card = openCard();
  await card.press(POOR);
  await card.press(POOR2);
  card.close();
  assert.equal(card.listeners(), 0);
  card.calls[0].reply(BETTER);
  await card.settle();
  assert.equal(card.calls.length, 1);
  assert.equal(card.kind(), 'busy');
});

await test('tabelas do Craft fora do ar: responde com o tier que o jogo escreve', async () => {
  disk.broken = true;
  // No other test of this file opens an amulet: a table already read stays in memory.
  const amulet = (tier) => craftItem('Amulets', [/Fire Resistance/, /Cold Resistance/, /to maximum Life/].map((p) => findMod('Amulets', p, tier)));
  const card = await answered(amulet(1), WORSE);
  const table = () => card.state().table.value();
  assert.equal(card.kind(), 'price');
  assert.deepEqual([card.problems, table()], [[], null]);
  await card.press(amulet(2));
  assert.equal(table(), null);
  disk.broken = false;
  await card.press(amulet(2));
  const read = table();
  assert.ok(read?.index.size > 0, 'a próxima tecla lê as tabelas de novo, também no mesmo item');
  await card.press(POOR);
  await card.press(amulet(2));
  assert.equal(table(), read, 'e depois fica com elas');
});

// ---------- the modifier list ----------

await test('a resposta fica no card, acima da lista, e a conta fica na janela', () => {
  const at = (file) => fs.readFileSync(path.join(root, 'renderer/src/web/item-check', file), 'utf8');
  assert.match(at('item-tiles.component.html'), /<app-item-answer \/>\s*<app-item-tiers \/>/);
  assert.match(at('item-tiles.component.ts'), /imports: \[[^\]]*\bItemAnswerComponent\b/);
  // Provided any lower, a waystone in between would throw the comparison away and start another.
  assert.match(at('item-info.component.ts'), /providers: \[[^\]]*\bItemAnswerState\b/);
  for (const file of ['item-tiles.component.ts', 'item-answer.component.ts', 'item-tiers.component.ts']) assert.doesNotMatch(at(file), /providers: \[[^\]]*\bItemAnswerState\b/, file);
});

await test('a lista pinta os modificadores que vendem, e nenhum quando não vende', async () => {
  const good = await answered(GOOD, WORSE);
  assert.equal(good.painted().length, 6);
  assert.ok(good.painted().every((l) => /Damage|Critical|Level of all Attack Skills/.test(l)));
  // "No" may still have one decent modifier: painting it would contradict the answer.
  const poor = await answered(real('items/obsidian-dagger-ambush-bleed.txt'), WORSE);
  assert.deepEqual([poor.kind(), poor.painted()], ['leave', []]);
  const close = await answered(real('items/warmonger-bow-reduced-attr.txt'), WORSE);
  assert.deepEqual([close.kind(), close.painted().length], ['maybe', 1]);
});

// ---------- Portuguese game ----------

// The trade lists the app downloads, made from the Craft tables (they have both languages).
const craftFile = (slug) => JSON.parse(fs.readFileSync(path.join(root, 'renderer/public/data/craft', slug + '.json'), 'utf8'));
function tradeLists(...slugs) {
  const seen = new Set();
  const [en, pt] = [[], []];
  const holes = (t) => t.replace(/\([^()]*—[^()]*\)/g, '#').replace(/\d+(\.\d+)?/g, '#');
  for (const slug of slugs) {
    const d = craftFile(slug);
    for (const r of [...d.mods, ...(d.desecrated ?? []), ...(d.sources ?? []).flatMap((s) => s.rows)]) {
      const pair = holes(r.en) + holes(r.pt);
      if (seen.has(pair)) continue;
      seen.add(pair);
      const id = `explicit.stat_${seen.size}`;
      en.push({ id, text: holes(r.en) });
      pt.push({ id, text: holes(r.pt) });
    }
  }
  const list = (entries) => ({ stats: [{ id: 'explicit', label: 'x', entries }], items: [], static: [] });
  return { en: list(en), pt: list(pt) };
}
const ptItem = (name) => fixtures.find((f) => f.lang === 'pt' && f.text.includes(name)).text;
const PT = { ui: { lang: 'pt-BR', gameNames: 'pt' } };
const JEWEL = ptItem('Estrela  Hipnótica');

await test('item em português espera as listas, e o PoB recebe o texto em inglês', async () => {
  let arrive;
  const card = openCard({ config: cardConfig(PT), lists: new Promise((resolve) => (arrive = resolve)) });
  await card.press(JEWEL);
  assert.deepEqual([card.kind(), card.calls.length], [null, 0], 'lido como inglês, seria só dúvida');
  arrive(tradeLists('Emerald'));
  await card.settle();
  assert.equal(card.calls.length, 1, 'compara assim que chegam, sem outra tecla');
  const sent = copied(card.calls[0]);
  assert.match(sent, /^Item Class: Jewels\nRarity: Rare\n/);
  assert.match(sent, /increased Attack Speed/);
  // The names of the modifiers stay as they are.
  const mods = sent.split('--------')[2].trim().split('\n').filter((l) => !l.startsWith('{'));
  assert.ok(mods.length === 4 && mods.every((l) => /^[ -~]+$/.test(l)), mods.join('\n'));
  card.calls[0].reply(WORSE);
  await card.settle();
  assert.equal(card.kind(), 'price');
  assert.ok(card.painted().includes('Velocidade de ataque aumentada em 4%'), 'a lista continua na língua do jogo');
  await card.press(JEWEL);
  assert.equal(card.calls.length, 1);
});

await test('sem as listas o item em português não ganha resposta nenhuma', async () => {
  const card = openCard({ config: cardConfig(PT) });
  await card.press(JEWEL);
  assert.deepEqual([card.kind(), card.calls.length], [null, 0]);
  await card.press(POOR);
  assert.deepEqual([card.kind(), card.calls.length], ['busy', 1], 'um item em inglês não depende delas');
});

await test('o mesmo item em português e em inglês dá a mesma resposta', async () => {
  const pairs = [
    ['Peitorais', 'TrajeFúria', 'Body_Armours_dex', 'price'],
    ['Arcos', 'Brisa Mágoa', 'Bows', 'price'],
    ['Elmos', 'Fronte Vingança', 'Helmets_int', 'price'],
  ];
  for (const [cls, name, slug, kind] of pairs) {
    const card = await answered(ptItem(name), WORSE, { config: cardConfig(PT), lists: tradeLists(slug) });
    assert.equal(card.kind(), kind, `${cls}: ${name}`);
    const again = await answered(copied(card.calls[0]), WORSE);
    assert.deepEqual([again.kind(), again.painted().length], [card.kind(), card.painted().length], name);
  }
});

// The class and the modifier tags decide which rules the item gets: one word left in Portuguese and the card says nothing, or says it wrong.
await test('toda classe do Craft e toda corrupção que vale: em português o card diz o mesmo que em inglês', async () => {
  const card = openCard({ config: cardConfig(PT), lists: tradeLists(...SLUGS) });
  await card.press(JEWEL);
  const english = (text) => card.lang.translate(text);
  const WORDS = { damage: 'Dano', physical: 'Físico', attack: 'Ataque', attribute: 'Atributo', life: 'Vida', critical: 'Crítico', fire: 'Fogo', cold: 'Frio', lightning: 'Eletricidade', chaos: 'Caos', speed: 'Velocidade', armour: 'Armadura', evasion: 'Evasão', energy_shield: 'Escudo de Energia', resistance: 'Resistência', ailment: 'Afecção', minion: 'Lacaio', caster: 'Conjurador', gem: 'Gema' };
  const word = (t) => WORDS[t] ?? t[0].toUpperCase() + t.slice(1);
  const best = (text) => text.replace(/\(([\d.]+)—([\d.]+)\)/g, '$2($1-$2)');
  const [worthy, twins] = [[], []];
  for (const slug of SLUGS) {
    const { title, sources = [] } = craftFile(slug);
    const itemClass = classOf(slug);
    const head = `Classe do Item: ${itemClass === 'Jewels' ? 'Joias' : title.pt}\nRaridade: Raro\nX\nY`;
    assert.equal(english(head).split('\n')[0], `Item Class: ${itemClass}`);
    for (const r of sources.filter((s) => s.id === 'sacrifice').flatMap((s) => s.rows)) {
      const base = craftItem(slug, [`{ Corruption Enhancement${r.tags.length ? ' — ' + r.tags.map((t) => (t === 'energy_shield' ? 'Energy Shield' : t[0].toUpperCase() + t.slice(1))).join(', ') : ''} }\n${best(r.en)}`], { lines: ['Corrupted'] });
      const translated = english(`${head}\n--------\nNível do Item: 82\n--------\n{ Melhoria de Corrupção${r.tags.length ? ' — ' + r.tags.map(word).join(', ') : ''} }\n${best(r.pt)}`).split('--------\n').at(-1);
      assert.match(translated, /^\{ Corruption Enhancement( — |\s*\})/);
      // Two English modifiers with the same words in Portuguese.
      if (lineKey(translated.split('\n').at(-1)) !== lineKey(best(r.en).split('\n').at(-1))) {
        twins.push(r.en);
        continue;
      }
      const [en, pt] = [base, base.replace(/\{ Corruption[^]*?(?=\n--------)/, () => translated)].map((text) => itemWorth(parseItem(text), craftTable(slug).worth));
      assert.deepEqual([pt.worth, pt.mods.length], [en.worth, en.mods.length], `${slug}: ${r.en} — ${translated}`);
      if (en.mods.length) worthy.push(r.en);
    }
  }
  assert.ok(worthy.length > 100 && twins.length < worthy.length / 10, `${worthy.length}, ${[...new Set(twins)].join(' | ')}`);
  assert.match(english('Classe do Item: Arcos\nRaridade: Raro\nX\nY\n--------\nDano de Caos: 10-20'), /^Chaos Damage: 10-20$/m);
  const shield = craftFile('Tower_Shields');
  const life = shield.mods.filter((m) => /to maximum Life$/.test(m.en)).at(-1);
  await card.press(`Classe do Item: ${shield.title.pt}\nRaridade: Raro\nX\n${shield.bases[0].name}\n--------\nNível do Item: 82\n--------\n{ Modificador Prefixo "X" (Categoria: 1) — Vida }\n${best(life.pt)}`);
  assert.notEqual(card.kind(), null, 'o escudo grande também tem resposta');
});

// The plain base of a unique may cost a hundredth of the Runemastered one, and the lists don't have every one of these names yet.
await test('base com runas em português: sem o nome inteiro nas listas, ainda vira o nome certo em inglês', () => {
  const names = JSON.parse(fs.readFileSync(path.join(root, 'renderer/public/data/names-pt.json'), 'utf8'));
  const runic = /^Rune(forged|mastered) /;
  const dicts = buildDicts({ ...names, bases: Object.fromEntries(Object.entries(names.bases).filter(([en]) => !runic.test(en))) }, new Map());
  const wrong = Object.entries(names.bases).filter(([en, pt]) => runic.test(en) && translateItemText(`Classe do Item: Anéis\nRaridade: Raro\nX\n${pt}`, dicts).split('\n').at(-1) !== en);
  assert.ok(Object.keys(names.bases).filter((en) => runic.test(en)).length > 700);
  assert.ok(wrong.length <= 20, `duas bases com o mesmo nome em português: ${wrong.join(' | ')}`);
});

await test('todo traduzido e pior: "não vale guardar"; uma linha sem tradução já tira a certeza', async () => {
  // The same jewel with only the modifier nobody looks for.
  const poor = JEWEL.replace(/\{[^}]*\}\n(Dano de projétil|Companheiros|Velocidade de ataque)[^\n]*\n/g, '');
  const lists = tradeLists('Emerald');
  const say = async (reply, data) => {
    const card = await answered(poor, reply, { config: cardConfig(PT), lists: data });
    return { kind: card.kind(), partial: card.read().lines.includes(card.i18n.t('answer.vs.partial')) };
  };
  const whole = (list) => ({ ...list, stats: list.stats.map((g) => ({ ...g, entries: g.entries.filter((e) => !/Disco de Areia/.test(e.text)) })) });
  assert.deepEqual(await say(WORSE, lists), { kind: 'leave', partial: false });
  assert.deepEqual(await say(WORSE, { ...lists, pt: whole(lists.pt) }), { kind: 'maybe', partial: true });
  assert.deepEqual(await say(FAILED, { ...lists, pt: whole(lists.pt) }), { kind: 'maybe', partial: false }, 'não comparou: o motivo é outro');
});

await test('parte sem tradução: nunca "não vale guardar", e o card diz por quê', async () => {
  // Trade lists of another piece: most lines of this one stay in Portuguese.
  const sword = ptItem('Espada Longa Ornada');
  const card = openCard({ config: cardConfig(PT), lists: tradeLists('Rings') });
  await card.press(sword);
  card.calls[0].reply(WORSE);
  await card.settle();
  const { kind, lines } = card.read();
  assert.equal(kind, 'maybe');
  assert.ok(lines.includes(card.i18n.t('answer.vs.partial')), lines.join(' | '));
  // What the game marks as missing is read from the Portuguese text too.
  await card.press(sword + '\n');
  card.calls[1].reply(BETTER);
  await card.settle();
  assert.equal(card.kind(), 'keep');
  assert.ok(card.read().lines[0].includes('93'), card.read().lines[0]);
});

// ---------- the words, from real PoB scoring ----------

// [what the item does, PoB's side, item, all that the box says, by the names of its texts (inKeys)]
const twoRings = (one, two) => [{ change: one }, { slot: 'Ring 2', change: two }];
const NOTHING = { mine: null, change: {} };
const CLOSE = real('items/warmonger-bow-reduced-attr.txt');
const ARROWS = 'Bow Attacks have +60% Surpassing chance to fire an additional Projectile';
const HEADHUNTER = { name: 'Headhunter', title: 'Headhunter', base_name: 'Heavy Belt', level_req: 50, unread: ['When you kill a Rare monster, you gain its Modifiers for 60 seconds'] };
const CASES = [
  ['mais dano', pobReply(damage(20)), POOR, 'wear: compare.sum.gain(primary_offense) | [details]'],
  ['mais dano, e ainda vende', pobReply(damage(20)), GOOD, 'wear: compare.sum.gain(primary_offense) | alsoPrice | [details] | [help.hk.priceCheck]'],
  ['um pouco mais de dano', pobReply(damage(3)), POOR, 'wearSlight: compare.sum.gain(primary_offense) | [details]'],
  ['melhor no segundo anel', pobReply(twoRings(damage(4), damage(30))), POOR, 'wear · compare.slot.ring2: compare.sum.gain(primary_offense) | [details]'],
  ['pior nos dois anéis', pobReply(twoRings(damage(-9), damage(-30))), POOR, 'leave: leave.d'],
  ['slot vazio que ajuda', pobReply([{ mine: null, change: life(5) }]), POOR, 'fills: compare.sum.gain(ehp + life) | [details]'],
  ['slot vazio que não muda nada', pobReply([NOTHING]), POOR, 'fills: fills.same | noBuyer | [details]'],
  ['igual', pobReply({}), POOR, 'same: noBuyer | [details]'],
  ['pior', pobReply(damage(-10)), POOR, 'leave: leave.d'],
  ['pior, mas vende', pobReply(damage(-10)), GOOD, 'price: trait.dps · trait.fractured · mods(5) | vs.worse | [help.hk.priceCheck]'],
  ['dano por vida', pobReply({ ...damage(50), ...life(-6) }), POOR, 'mixed: compare.sum.both(primary_offense, ehp + life) | [details]'],
  ['dano por vida, e tira a Força que outro item pede', pobReply({ ...damage(50), ...life(-6), Str: 60 }), POOR, 'mixed: compare.sum.both(primary_offense, ehp + life) | compare.warn.ATTRIBUTE_REQUIREMENT_LOST(60, 80, strength). | [details]'],
  ['a habilidade para de funcionar', pobReply({ ...life(40), ...damage(-100) }), POOR, 'leave: leave.d'],
  ['tira a resistência do limite', pobReply({ ...damage(20), FireResist: 60 }), POOR, 'mixed: compare.sum.both(primary_offense, fire_res) | [details]'],
  ['gasta mais mana do que regenera', pobReply({ ...damage(20), ManaRegenRecovery: 5 }), POOR, 'mixed: compare.sum.gain(primary_offense) | compare.warn.RESOURCE_FAILURE(20, 5). | [details]'],
  ['falta Spirit', pobReply({ ...damage(20), SpiritUnreserved: -20 }), POOR, 'mixed: compare.sum.both(primary_offense, spirit) | compare.warn.SPIRIT_SHORTAGE(20). | [details]'],
  ['talvez falte Spirit', pobReply({ ...damage(20), SpiritUnreserved: -60 }, { now: { QuestSpiritMissing: 30 } }), POOR, 'mixed: compare.sum.both(primary_offense, spirit) | compare.warn.SPIRIT_SHORTAGE_UNVERIFIED(30). | [details]'],
  ['ganha vida e perde só regeneração', pobReply({ ...life(3), LifeRegenRecovery: 0 }, { now: { LifeRegenRecovery: 40 } }), POOR, 'mixed: compare.sum.gain(ehp + life) | more.loss | [details]'],
  ['troca Força que outro item pede', pobReply({ ...damage(20), Str: 60 }), POOR, 'keep: compare.sum.gain(primary_offense) | compare.warn.ATTRIBUTE_REQUIREMENT_LOST(60, 80, strength). | [details]'],
  ['sem o item atual falta Força para este', pobReply({ ...damage(20), Str: 60 }, { item: { req_str: 90 } }), POOR, 'keep: compare.sum.gain(primary_offense) | lost(strength, 60, 90) | [details]'],
  ['personagem salvo com nível antigo', pobReply(damage(20), { item: { level_req: 85 } }), POOR, 'wear: compare.sum.gain(primary_offense) | behind | [details]'],
  ['o jogo marca o nível que falta', pobReply(damage(20), { item: { level_req: 85 } }), POOR.replace('Level 59', 'Level 85 (unmet), 90 (unmet) Str'), 'keep: keep.d(need.level(85) + need.attr(90, strength)) | [details]'],
  ['o dobro do dano por um pouco de regeneração', pobReply({ ...damage(60), LifeRegenRecovery: 0 }, { now: { LifeRegenRecovery: 40 } }), POOR, 'wear: compare.sum.gain(primary_offense) | more.loss | [details]'],
  ['mais dano, e a maior pancada cai muito', pobReply({ ...damage(40), ...hits(-30) }), POOR, 'wearSlight: compare.sum.gain(primary_offense) | more.loss | [details]'],
  ['igual, com Spirit sobrando', pobReply({ SpiritUnreserved: 60 }), POOR, 'same: compare.sum.gain(spirit) | noBuyer | [details]'],
  ['igual, com Spirit sobrando, e talvez venda', pobReply({ SpiritUnreserved: 60 }), CLOSE, 'maybe: close | vs.same | compare.sum.gain(spirit) | [help.hk.priceCheck]'],
  ['personagem sem habilidade de dano', pobReply(life(8), { now: { CombinedDPS: 0, TotalDPS: 0 } }), POOR, 'noSell: vs.noSkill | compare.sum.gain(ehp + life) | [details]'],
  ['pior só por não ter qualidade nem runas', pobReply([{ change: damage(-12), fair: damage(25) }]), POOR, 'keep: matched.better(copied.quality + copied.runes) | compare.sum.gain(primary_offense) | [details.plain]'],
  ['pior só por não ter unção', pobReply([{ change: damage(-4), fair: damage(9), copied: ['anoint'] }]), GOOD, 'keep: matched.better(copied.anoint) | compare.sum.gain(primary_offense) | alsoPrice | [details.plain] | [help.hk.priceCheck]'],
  ['com a mesma qualidade é igual', pobReply([{ change: damage(-12), fair: {}, copied: ['quality'] }]), POOR, 'same: matched(copied.quality) | noBuyer | [details.plain]'],
  ['com a mesma qualidade ganha e perde', pobReply([{ change: damage(-12), fair: { ...damage(50), ...life(-6) } }]), POOR, 'mixed: compare.sum.both(primary_offense, ehp + life) | matched(copied.quality + copied.runes) | [details.plain]'],
  ['pior de qualquer jeito', pobReply([{ change: damage(-20), fair: damage(-9) }]), POOR, 'leave: leave.d'],
  ['pior de qualquer jeito, mas vende', pobReply([{ change: damage(-20), fair: damage(-9) }]), GOOD, 'price: trait.dps · trait.fractured · mods(5) | vs.worse | [help.hk.priceCheck]'],
  ['tem flechas a mais que o PoB não conta', pobReply(damage(-9), { item: { unread: [ARROWS] } }), POOR, 'noSell: vs.uncounted | [details]'],
  ['melhor que um único que o PoB não lê inteiro', pobReply([{ change: damage(20), mine: HEADHUNTER }]), POOR, 'mixed: compare.sum.gain(primary_offense) | uncounted.mine | [details]'],
  ['pior que a arma em uso, e a do outro conjunto é do mesmo tipo', pobReply(damage(-20), { item: { other_weapon_set: true } }), POOR, 'noSell: vs.otherSet | [details]'],
  ['mais dano, e talvez venda', pobReply(damage(20)), CLOSE, 'wear: compare.sum.gain(primary_offense) | [details]'],
  ['dano por vida, e talvez venda', pobReply({ ...damage(50), ...life(-6) }), CLOSE, 'mixed: compare.sum.both(primary_offense, ehp + life) | maybeToo | [details]'],
  ['pior, e talvez venda', pobReply(damage(-10)), CLOSE, 'maybe: close | vs.worse | [help.hk.priceCheck]'],
  ['igual, e vende', pobReply({}), GOOD, 'price: trait.dps · trait.fractured · mods(5) | vs.same | [help.hk.priceCheck]'],
  ['slot vazio que não muda nada, e vende', pobReply([NOTHING]), GOOD, 'price: trait.dps · trait.fractured · mods(5) | vs.empty | [help.hk.priceCheck]'],
  ['slot vazio que não muda nada, e falta nível', pobReply([NOTHING]), POOR.replace('Level 59', 'Level 85 (unmet)'), 'fills: fills.same | needs(need.level(85)) | noBuyer | [details]'],
  ['muda quantos totens cabem, o que o PoB não sabe comparar', pobReply({ ...damage(20), GroupTotemLimit: 3 }, { now: { GroupTotemLimit: 2 } }), POOR, 'noSell: vs.unsure | [details]'],
  ['sem habilidade de dano, e a do outro conjunto é do mesmo tipo', pobReply(life(8), { now: { CombinedDPS: 0, TotalDPS: 0 }, item: { other_weapon_set: true } }), POOR, 'noSell: vs.noSkill | compare.sum.gain(ehp + life) | [details]'],
  ['melhor que um único que o PoB não lê inteiro, e falta Spirit', pobReply([{ change: { ...damage(20), SpiritUnreserved: -20 }, mine: HEADHUNTER }]), POOR, 'mixed: compare.sum.both(primary_offense, spirit) | compare.warn.SPIRIT_SHORTAGE(20). | uncounted.mine | [details]'],
  ['ganha e perde contra um único que o PoB não lê inteiro', pobReply([{ change: { ...damage(50), ...life(-6) }, mine: HEADHUNTER }]), POOR, 'mixed: compare.sum.both(primary_offense, ehp + life) | uncounted.mine | [details]'],
  ['já equipado', pobReply([{ change: {}, mine: { name: 'Golem Finger', title: 'Golem Finger', base_name: 'Breach Ring' } }]), POOR, 'worn: noBuyer'],
  ['já equipado, e vende', pobReply([{ change: {}, mine: { name: 'Golem Finger', title: 'Golem Finger', base_name: 'Breach Ring' } }]), GOOD, 'price: trait.dps · trait.fractured · mods(5) | vs.worn | [help.hk.priceCheck]'],
];
const TONES = { wear: 'good', wearSlight: 'good', keep: 'good', fills: 'good', price: 'sell', maybe: 'sell', mixed: 'even', same: 'even', worn: 'even', busy: 'low', leave: 'low', noSell: 'low' };
// Nothing the player should not see: a key without text, a hole not filled, a number that is not one.
const RAW = /\b(answer|compare|help|help\.hk)\.[a-z]|[{}]|undefined|null|NaN/;

await test('o que cada caso diz ao jogador, linha por linha', async () => {
  for (const [what, reply, item, says] of CASES) assert.equal(inKeys(await answered(item, reply)), says, what);
});

for (const lang of ['pt-BR', 'en']) {
  await test(`os mesmos casos em palavras (${lang}): frases inteiras, nada repetido, cor certa`, async () => {
    for (const [what, reply, item, says] of CASES) {
      const card = await answered(item, reply, { config: cardConfig({ ui: { lang, gameNames: 'en' } }) });
      const box = card.read();
      const about = `${what}: ${box?.text}`;
      const kind = /^\w+/.exec(says)[0];
      assert.equal(box.kind, kind, about);
      assert.ok(box.title.startsWith(card.i18n.t('answer.' + kind)), about);
      // The price reasons are a list, the rest are sentences.
      for (const l of box.lines) if (l !== box.lines[0] || kind !== 'price') assert.match(l, /[.…]$/, about);
      assert.doesNotMatch(box.text, RAW, about);
      assert.equal(new Set(box.lines).size, box.lines.length, 'linha repetida: ' + about);
      assert.equal(box.tone, what.startsWith('slot vazio que não muda nada') && kind === 'fills' ? 'even' : TONES[kind], about);
    }
  });
}

await test('os números do PoB de mentira têm os nomes que a ponte manda de verdade', () => {
  const lua = fs.readFileSync(path.join(root, 'main/src/pob/lua/bridge.lua'), 'utf8');
  const used = [...Object.keys(NOW), 'QuestSpiritMissing', 'LifeRegenRecovery'];
  assert.deepEqual(used.filter((k) => !lua.includes(`"${k}"`) && !lua.includes(`raw.${k} =`) && !/^\w+ResistMax$/.test(k)), []);
});

await test('nível e Força em falta ao mesmo tempo: a janela de comparar segue com um aviso só, com os números', () => {
  const { warnings, once_worn: once } = pobReply({ ...damage(20) }, { item: { level_req: 85, req_str: 130 } }).data.slots[0].presentation;
  const equip = warnings.filter((w) => w.code === 'EQUIP_REQUIREMENT_NOT_MET').map(({ metric, severity, values }) => ({ metric, severity, values }));
  assert.deepEqual(equip, [{ metric: 'level', severity: 'critical', values: { cur: 80, cand: 80, cap: 85 } }]);
  assert.deepEqual([once.verdict, once.lost, once.behind], ['MEANINGFUL_UPGRADE', [], true], 'a troca não tira nada: já faltava antes');
});

await test('a próxima tecla: preço quando vende, comparação no resto, nada quando não há o que ver', async () => {
  const next = async (item, reply, change = () => undefined) => {
    const config = cardConfig();
    change(config);
    return (await answered(item, reply, { config })).read().next.map((n) => n.key).join(' ');
  };
  const MIXED = pobReply({ ...damage(20), FireResist: 60 });
  assert.equal(await next(GOOD, WORSE), 'Ctrl+D');
  assert.equal(await next(GOOD, BETTER), 'Ctrl+Shift+C Ctrl+D', 'melhor e ainda vende');
  assert.equal(await next(GOOD, MIXED), 'Ctrl+D Ctrl+Shift+C');
  assert.equal(await next(POOR, BETTER), 'Ctrl+Shift+C');
  assert.equal(await next(POOR, WORSE), '', 'não vale guardar: acabou');
  assert.equal(await next(POOR, FAILED), 'Ctrl+Shift+C', 'não comparou: a outra janela diz por quê');
  assert.equal(await next(GOOD, FAILED), 'Ctrl+D Ctrl+Shift+C');
  assert.equal((await answered(POOR, FAILED)).read().next[0].label, EN.t('answer.why'));
  // Only keys that work now.
  assert.equal(await next(GOOD, BETTER, (c) => (c.price.enabled = false)), 'Ctrl+Shift+C');
  assert.equal(await next(GOOD, WORSE, (c) => (c.price.enabled = false)), '');
  assert.equal(await next(GOOD, WORSE, (c) => Object.assign(c.hotkeys, { priceCheck: null, priceLocked: 'Ctrl+Alt+D' })), 'Ctrl+Alt+D', 'a outra tecla de preço serve');
  assert.equal(await next(GOOD, WORSE, (c) => Object.assign(c.hotkeys, { priceCheck: null, priceLocked: '' })), '');
  assert.equal(await next(POOR, BETTER, (c) => (c.hotkeys.pobCompare = '')), '');
});

const worth = (over = {}) => ({ worth: 'no', mods: [], traits: [], unsure: false, ...over });
const box = (over, config) => readBox({ worth: worth(), price: null, partial: false, hasCharacter: true, slotCount: 1, ...over }, config);

await test('o motivo do preço: quantos modificadores, sem contar duas vezes o fraturado', () => {
  const i18n = textsOf('en');
  const reasons = (w) => box({ answer: itemAnswer({ worth: 'yes', needs: [] }, { state: 'off' }), worth: worth({ worth: 'yes', ...w }) }).lines[0];
  const [one, many] = [i18n.t('answer.mods.one'), i18n.t('answer.mods', { n: 3 })];
  const [fractured, sockets, quality, dps] = ['fractured', 'sockets', 'quality', 'dps'].map((x) => i18n.t('answer.trait.' + x));
  assert.equal(reasons({ mods: [2] }), one);
  assert.equal(reasons({ mods: [0, 1, 2] }), many);
  assert.equal(reasons({ mods: [0, 1, 2, 3], traits: ['fractured'] }), `${fractured} · ${many}`);
  assert.equal(reasons({ mods: [0], traits: ['fractured'] }), fractured);
  assert.equal(reasons({ mods: [], traits: ['sockets', 'quality'] }), `${sockets} · ${quality}`);
  assert.equal(reasons({ mods: [0], traits: ['dps'] }), `${dps} · ${one}`);
});

await test('"talvez": "tem algo bom" só quando tem mesmo; senão, o que não deu para ver', () => {
  const i18n = textsOf('en');
  const first = (w) => box({ answer: itemAnswer({ worth: 'maybe', needs: [] }, { state: 'off' }), worth: w }).lines[0];
  assert.equal(first(worth({ worth: 'maybe', mods: [0] })), i18n.t('answer.close'));
  assert.equal(first(worth({ worth: 'maybe', unsure: true })), i18n.t('answer.unsure'));
  assert.equal(first(worth({ worth: 'maybe', mods: [0, 1], note: 'slow' })), i18n.t('answer.slow'));
  assert.equal(first(worth({ worth: 'maybe', note: 'base' })), i18n.t('answer.base'));
  assert.equal(first(worth({ worth: 'no' })), i18n.t('answer.unsure'), 'talvez por falta de tradução');
});

const slotWith = (over = {}) => ({ label: 'Ring 2', presentation: { verdict: 'SIDEGRADE', rows: [], warnings: [], compared_against: { name: 'x' }, ...over } });
const answer = (kind, over = {}) => ({ kind, versus: kind === 'busy' ? 'busy' : 'better', slot: slotWith(), copied: [], uncounted: '', otherSet: false, needs: [], lost: [], behind: false, sells: 'no', alsoSells: false, ...over });
const said = (kind, over, state = {}) => box({ answer: answer(kind, over), ...state });
const KINDS = Object.keys(TONES);

await test('o lugar aparece só quando há mais de um, e só quando ajuda', () => {
  const place = EN.t('compare.slot.ring2');
  const shown = KINDS.filter((kind) => said(kind, {}, { slotCount: 2 }).title === `${EN.t('answer.' + kind)} · ${place}`);
  assert.deepEqual(shown.sort(), ['fills', 'keep', 'mixed', 'wear', 'wearSlight']);
  for (const kind of KINDS) assert.equal(said(kind, {}, { slotCount: 1 }).title, EN.t('answer.' + kind));
  assert.equal(said('fills', { slot: null }, { slotCount: 2 }).title, EN.t('answer.fills'));
});

await test('a cor de cada resposta; o vazio que não muda nada não é elogio, mas não apaga o que vende', () => {
  for (const kind of KINDS) assert.equal(said(kind).tone, TONES[kind], kind);
  assert.deepEqual([said('fills', { versus: 'empty' }).tone, said('fills', { versus: 'slight' }).tone, said('price', { versus: 'empty' }).tone], ['even', 'good', 'sell']);
});

await test('personagem salvo antigo: avisa só quando a resposta depende dele', () => {
  const behind = EN.t('answer.behind');
  assert.deepEqual(KINDS.filter((kind) => said(kind, { behind: true }).lines.includes(behind)).sort(), ['fills', 'keep', 'mixed', 'wear', 'wearSlight']);
  for (const kind of KINDS) assert.ok(!said(kind).lines.includes(behind), kind);
});

await test('ganha e perde: os dois lados sempre aparecem, mesmo sem nome nas listas', () => {
  const [up, down, hit] = [
    { key: 'primary_offense', cur: 1, cand: 2, percent_delta: 9, absolute_delta: 9, direction: 'positive' },
    { key: 'ehp', cur: 2, cand: 1, percent_delta: -9, absolute_delta: -9, direction: 'negative' },
    { key: 'worst_max_hit', cur: 2, cand: 1, percent_delta: -9, absolute_delta: -9, direction: 'negative' },
  ];
  const MANA = { code: 'RESOURCE_FAILURE', metric: 'mana', values: { cand: 20, cap: 5 } };
  const lines = (rows, warnings = [], state = {}, over = {}) => said('mixed', { versus: 'mixed', slot: slotWith({ rows, warnings }), ...over }, state).lines;
  const [gain, loss] = [EN.t('answer.more.gain'), EN.t('answer.more.loss')];
  assert.equal(lines([up, down]).length, 1);
  assert.deepEqual(lines([up]).slice(1), [loss]);
  assert.deepEqual(lines([up, hit]).slice(1), [loss], 'a maior pancada não entra na frase');
  assert.deepEqual(lines([down]).slice(1), [gain]);
  assert.deepEqual(lines([]), [EN.t('answer.more.both')], 'sem nome para nenhum dos lados');
  assert.equal(lines([up], [MANA]).length, 2, 'a mana já é a perda');
  assert.ok(!lines([up], [MANA]).includes(loss));
  assert.deepEqual(lines([up, down], [{ code: 'RESOURCE_SHORT', metric: 'mana', values: { cand: 20, cap: 19 } }]).length, 1, 'aviso leve fica na comparação');
  assert.equal(lines([up, down], [MANA]).length, 2);
  // What else the player has to know.
  assert.deepEqual(lines([up, down], [], {}, { sells: 'maybe' }).slice(1), [EN.t('answer.maybeToo')]);
  assert.match(lines([up, down], [], {}, { needs: [{ what: 'level', value: 65 }] })[1], /\b65\b/);
});

await test('o que falta para usar: nível e atributos com nome, um por um', () => {
  const needs = [{ what: 'level', value: 65 }, { what: 'strength', value: 120 }, { what: 'dexterity', value: 60 }, { what: 'intelligence', value: 40 }];
  assert.equal(said('keep', { needs }).lines[0], EN.t('answer.keep.d', { needs: 'level 65, 120 Strength, 60 Dexterity and 40 Intelligence' }));
  assert.equal(said('fills', { needs: needs.slice(1, 2), versus: 'empty' }).lines[1], EN.t('answer.needs', { needs: '120 Strength' }));
  const lost = (code) => said('keep', { lost: [{ code, metric: 'strength', values: { cur: 90, cand: 59.6, cap: 80.4 } }], slot: slotWith({ rows: [{ key: 'primary_offense', cur: 1, cand: 2, percent_delta: 9, absolute_delta: 9, direction: 'positive' }] }) }).lines;
  assert.deepEqual(lost('EQUIP_REQUIREMENT_NOT_MET'), [GAINS_DAMAGE, EN.t('answer.lost', { cand: '60', cap: '80', attr: 'Strength' })]);
  // Another item is the one that stops working: not the same words.
  const others = lost('ATTRIBUTE_REQUIREMENT_LOST');
  assert.ok(/\b60\b/.test(others[1]) && /\b80\b/.test(others[1]) && /Strength/.test(others[1]) && others[1] !== lost('EQUIP_REQUIREMENT_NOT_MET')[1], others[1]);
});

await test('cada resposta aponta a tecla certa, com o nome do que ela faz', () => {
  const [price, compare] = [{ key: 'Ctrl+D', label: EN.t('help.hk.priceCheck') }, { key: 'Ctrl+Shift+C', label: EN.t('answer.details') }];
  // The comparison window takes the item as it is, so it does not say the same as the card there.
  assert.deepEqual(said('keep', { copied: ['quality'] }).next, [{ ...compare, label: EN.t('answer.details.plain') }]);
  assert.notEqual(EN.t('answer.details.plain'), EN.t('answer.details'));
  for (const kind of KINDS) {
    const sells = ['price', 'maybe'].includes(kind);
    const want = sells ? [price] : ['leave', 'worn', 'busy'].includes(kind) ? [] : [compare];
    assert.deepEqual(said(kind).next, want, kind);
    assert.deepEqual(said(kind, { alsoSells: true }).next, sells ? want : [...want, price], kind);
    assert.deepEqual(said(kind, { slot: null }).next, sells ? want : [], `${kind} sem comparação`);
  }
});

await test('sem personagem: o convite só aparece quando não há mais nada a dizer', () => {
  const invite = EN.t('answer.noCharacter');
  const has = (kind, versus, hasCharacter) => said(kind, { versus, slot: null }, { hasCharacter }).lines.includes(invite);
  assert.deepEqual([has('noSell', 'off', false), has('noSell', 'off', true), has('noSell', 'failed', false), has('price', 'off', false)], [true, false, false, false]);
});

await test('toda resposta possível tem texto completo nos dois idiomas', () => {
  const row = (key, percent, direction) => ({ key, label: key, cur: 100, cand: 100 + percent, percent_delta: percent, absolute_delta: percent, direction });
  const rows = [[], [row('primary_offense', 9, 'positive')], [row('ehp', -9, 'negative')], [row('primary_offense', 9, 'positive'), row('ehp', -9, 'negative')]];
  const warnings = [[], ...['RESOURCE_FAILURE', 'SPIRIT_SHORTAGE', 'SPIRIT_SHORTAGE_UNVERIFIED', 'MAIN_SKILL_INVALID'].map((code) => [{ code, metric: 'mana', values: { cand: 20, cap: 5 } }])];
  const lost = ['strength', 'dexterity', 'intelligence'].flatMap((metric) => ['EQUIP_REQUIREMENT_NOT_MET', 'ATTRIBUTE_REQUIREMENT_LOST'].map((code) => ({ code, metric, values: { cur: 90, cand: 60, cap: 80 } })));
  const once = [undefined, { verdict: 'MEANINGFUL_UPGRADE', score: 70, lost: [], behind: true }, { verdict: 'MEANINGFUL_UPGRADE', score: 70, lost, behind: false }];
  const verdicts = ['MEANINGFUL_UPGRADE', 'MINOR_UPGRADE', 'SIDEGRADE', 'UNCERTAIN', 'MINOR_DOWNGRADE', 'NOT_EVALUATED'];
  const sides = [...rows.map((r) => [r, []]), ...warnings.slice(1).map((w) => [rows[3], w])];
  const done = verdicts.flatMap((verdict) =>
    sides.flatMap(([r, w]) => once.flatMap((o) => ['Mine', ''].map((name) => ({ state: 'done', slots: [{ label: 'Ring 1', presentation: { verdict, rows: r, warnings: w, once_worn: o, conflict: r.length > 1, compared_against: { name } } }] })))),
  );
  // A gain that something else holds down, with any of the lists.
  const held = rows.map((r) => ({ state: 'done', slots: [{ label: 'Ring 1', presentation: { verdict: 'SIDEGRADE', gain_score: 60, rows: r, warnings: [], compared_against: { name: 'Mine' } } }] }));
  const worn = { state: 'done', slots: [{ label: 'Ring 1', presentation: { verdict: 'SIDEGRADE', item_name: 'A', base_type: 'B', compared_against: { name: 'A', base_type: 'B' }, rows: [row('ehp', 0)] } }] };
  const needs = [[], ['level', 'strength', 'dexterity', 'intelligence'].map((what, i) => ({ what, value: 60 + i }))];
  const views = [null, worth(), worth({ worth: 'maybe', unsure: true }), worth({ worth: 'maybe', mods: [0] }), worth({ worth: 'maybe', note: 'slow' }), worth({ worth: 'maybe', note: 'base' }), worth({ worth: 'yes', mods: [0, 1], traits: ['sockets', 'quality', 'dps', 'fractured'] })];
  const kinds = new Set();
  const versus = new Set();
  for (const lang of ['pt-BR', 'en']) {
    const config = cardConfig({ ui: { lang, gameNames: lang === 'en' ? 'en' : 'pt' } });
    for (const comparison of [{ state: 'off' }, { state: 'busy' }, { state: 'failed' }, { state: 'noSlot' }, worn, ...held, ...done]) {
      for (const view of views) {
        for (const need of needs) {
          for (const partial of [false, true]) {
            const answer = itemAnswer({ worth: view?.worth ?? 'yes', needs: need, partial }, comparison);
            const b = box({ answer, worth: view, partial, hasCharacter: comparison.state !== 'off' }, config);
            const text = [b.title, ...b.lines, ...b.next.map((n) => n.label)].join('\n');
            assert.doesNotMatch(text, RAW, `${lang} ${JSON.stringify(answer)}`);
            assert.ok(b.title && b.lines.every(Boolean));
            if (!['wear', 'wearSlight', 'fills', 'keep', 'mixed'].includes(b.kind)) assert.ok(b.lines.length, `sem explicação: ${text}`);
            // A cost that PoB warns about is never left out of "gains and loses".
            if (answer.versus === 'mixed') assert.ok(b.lines.length >= (answer.slot.presentation.warnings.length ? 2 : 1), text);
            kinds.add(b.kind);
            versus.add(answer.versus);
          }
        }
      }
    }
  }
  assert.deepEqual([...kinds].sort(), Object.keys(TONES).sort(), 'todas as respostas foram vistas');
  assert.equal(versus.size, 12, [...versus].join());
});

// ---------- the app's own service ----------

await test('sem personagem o pedido nem sai do app', async () => {
  const card = openCard({ config: cardConfig({ character: {} }) });
  const res = await card.pob.compareWithMine('x');
  assert.deepEqual([res.ok, res.code, card.calls.length], [false, 'NO_BUILD_LOADED', 0]);
});

// ---------- main process ----------

await test('pob:evaluate: o card pede calado; a janela de comparar e o Upgrader continuam podendo perguntar', () => {
  const handlers = {};
  const calls = [];
  const electron = { app: { getPath: () => '' }, BrowserWindow: class {}, dialog: {}, ipcMain: { handle: (name, fn) => (handlers[name] = fn), on: () => undefined } };
  const pobWorker = { evaluateQuietly: (o) => calls.push(['quiet', o]), evaluateItem: (o) => calls.push(['ask', o]) };
  const { registerPobIpc } = requireMain('pob/pob-ipc.cjs', { electron, stubs: { 'app/shared.cjs': { pobWorker }, 'pob/pob-worker.cjs': { PobWorker: class { constructor() { return pobWorker; } } }, 'pob/pob-trust.cjs': { PobTrust: class {} }, 'host-files/store.cjs': { JsonStore: class {} } } });
  registerPobIpc();
  const [card, window] = [{ itemRaw: 'x', quiet: true }, { itemRaw: 'x' }];
  for (const opts of [card, window, null, 'x']) handlers['pob:evaluate'](null, opts);
  assert.deepEqual(calls, [['quiet', card], ['ask', window], ['ask', {}], ['ask', {}]]);
});

await test('a comparação do card nunca pergunta pela pasta, e usa a que já foi confirmada', async () => {
  const { PobWorker } = createRequire(import.meta.url)('../main/src/pob/pob-worker.cjs');
  const { PobTrust } = createRequire(import.meta.url)('../main/src/pob/pob-trust.cjs');
  const asked = [];
  const sent = [];
  let last = null;
  const open = (found) => {
    const w = new PobWorker();
    w.trust = new PobTrust({ read: () => null, write: () => true }, async (folder) => (asked.push(folder), true));
    w._enqueue = async (method, params) => ((last = params), sent.push([method, params.pob_path, params.item_raw]), method === 'discover_pob' ? found : { ok: true, data: {} });
    return w;
  };
  const w = open({ ok: true, data: { selected: null } });
  const unknown = await w.evaluateQuietly({ itemRaw: 'x', pobPath: ' D:\\New ' });
  assert.deepEqual([unknown.ok, unknown.code, unknown.details], [false, 'POB_PATH_UNTRUSTED', { pob_path: 'D:\\New' }]);
  for (const opts of [undefined, {}, { pobPath: '  ' }]) {
    const none = await w.evaluateQuietly(opts);
    assert.deepEqual([none.ok, none.code], [false, 'POB_PATH_INVALID'], 'nenhum PoB no computador');
  }
  assert.equal((await open({ ok: false }).evaluateQuietly({})).code, 'POB_PATH_INVALID');
  assert.ok(sent.every(([method]) => method === 'discover_pob'), 'nada foi rodado');
  sent.length = 0;
  w.trust.trust('D:\\New');
  assert.equal((await w.evaluateQuietly({ itemRaw: 'x', pobPath: 'D:\\New' })).ok, true);
  w.pobPath = 'D:\\New';
  assert.equal((await w.evaluateQuietly({ itemRaw: 'y' })).ok, true, 'a pasta já aberta serve');
  assert.deepEqual(sent, [['evaluate_item', 'D:\\New', 'x'], ['evaluate_item', 'D:\\New', 'y']]);
  assert.deepEqual(asked, []);
  sent.length = 0;
  await w.evaluateQuietly({ itemRaw: 'z', pobPath: '  D:\\New ' });
  assert.deepEqual(sent, [['evaluate_item', 'D:\\New', 'z']], 'espaço em volta do caminho não é outra pasta');
  // Only the card asks for the item as it would be worn; the window and the Upgrader get what they always got.
  await w.evaluateQuietly({ itemRaw: 'q', quiet: true });
  assert.equal(last.match_worn, true);
  await w.evaluateItem({ itemRaw: 'q', pobPath: 'D:\\New' });
  assert.equal(last.match_worn, undefined);
  // Without the folder check (tests, tools) it is the plain comparison.
  const plain = open({ ok: true, data: {} });
  plain.trust = null;
  sent.length = 0;
  await plain.evaluateQuietly({ itemRaw: 'z' });
  assert.deepEqual(sent, [['evaluate_item', undefined, 'z']]);
});

// ---------- what is on the screen, through the real templates ----------

await test('a tela mostra tudo o que a resposta diz: título, linhas, teclas, cor e os modificadores pintados', async () => {
  assert.deepEqual(openCard().drawn(), null, 'sem item não há caixa');
  const seen = new Set();
  for (const [what, reply, item] of CASES) {
    const card = await answered(item, reply);
    const { tone, title, lines, next } = card.read();
    assert.deepEqual(card.drawn(), { classes: ['a-' + tone, 'answer'], title, lines, next: next.map((n) => n.key + n.label), sells: card.painted() }, what);
    seen.add(tone).add(next.length).add(card.painted().length > 0);
  }
  assert.deepEqual([...seen].map(String).sort(), ['0', '1', '2', 'even', 'false', 'good', 'low', 'sell', 'true']);
});

// ---------- more than one place ----------

const old = (name, base) => ({ name, title: `${name}, ${base}`, base_name: base });

await test('joia: o jogo não numera os encaixes da árvore, então o card diz qual joia sai', async () => {
  const jewels = (first, second) => pobReply([{ slot: 'Jewel 26725', mine: old('Dusk Heart', 'Ruby'), change: first }, { slot: 'Jewel 61834', mine: old('Doom Star', 'Emerald'), change: second }]);
  const place = (card) => card.i18n.t('answer.place', { name: 'Doom Star' });
  const card = await answered(POOR, jewels(damage(5), damage(30)));
  assert.deepEqual([card.read().title, card.read().lines.at(-1)], [card.i18n.t('answer.wear'), place(card)]);
  // Nothing goes out: no name to tell. Only one place: nothing to choose.
  const empty = await answered(POOR, pobReply([{ slot: 'Jewel 26725', mine: old('Dusk Heart', 'Ruby'), change: damage(-5) }, { slot: 'Jewel 61834', mine: null, change: damage(30) }]));
  const one = await answered(POOR, pobReply([{ slot: 'Jewel 61834', mine: old('Doom Star', 'Emerald'), change: damage(30) }]));
  const worse = await answered(POOR, jewels(damage(-5), damage(-30)));
  // A ring has a name for its place.
  const rings = await answered(POOR, pobReply(twoRings(damage(4), damage(30))));
  assert.deepEqual([empty.kind(), one.kind(), worse.kind(), rings.kind()], ['fills', 'wear', 'leave', 'wear']);
  for (const c of [empty, one, worse, rings]) assert.doesNotMatch(c.read().text, /Doom Star|Dusk Heart|Old Ring|Socket/);
});

await test('dois anéis com a mesma nota do PoB: responde o que ganha mais', async () => {
  // Past a certain gain PoB's score no longer moves.
  const replies = [twoRings(damage(200), damage(400)), twoRings(damage(400), damage(200))].map((slots) => pobReply(slots));
  const [a, b] = replies[0].data.slots.map((s) => s.presentation);
  assert.deepEqual([a.score, a.verdict], [b.score, b.verdict], 'a nota tem de empatar para o teste valer');
  const places = [];
  for (const reply of replies) places.push((await answered(POOR, reply)).state().answer().slot.label);
  assert.deepEqual(places, ['Ring 2', 'Ring 1']);
});

await test('dois anéis: o ganho de agora vem antes do que precisa da mesma qualidade, e este antes de "ganha e perde"', () => {
  const slot = (label, verdict, over = {}) => ({ label, presentation: { verdict, score: 50, rows: [], compared_against: { name: 'x' }, ...over } });
  const later = { ...slot('later', 'MINOR_DOWNGRADE'), matched: { ...slot('', 'MEANINGFUL_UPGRADE', { score: 90 }).presentation, copied: ['quality'] } };
  const first = (...slots) => {
    const a = itemAnswer({ worth: 'no', needs: [] }, { state: 'done', slots });
    return [a.slot.label, a.kind, a.copied.length].join(' ');
  };
  const [now, mixed] = [slot('now', 'MINOR_UPGRADE', { score: 54 }), slot('mixed', 'SIDEGRADE', { conflict: true })];
  assert.deepEqual([first(later, now), first(now, later)], ['now wearSlight 0', 'now wearSlight 0']);
  assert.deepEqual([first(later, mixed), first(mixed, later)], ['later keep 1', 'later keep 1']);
});

await test('o que o PoB não conta e vale muito dano tira a certeza; o resto não', async () => {
  const kind = async (line) => (await answered(POOR, pobReply(damage(-9), { item: { unread: [line] } }))).kind();
  for (const line of [ARROWS, 'Bow Attacks fire 2 additional Arrows', '+1 to maximum number of Elemental Infusions', '+1 to maximum number of Summoned Totems']) assert.equal(await kind(line), 'noSell', line);
  for (const line of ['30% increased Light Radius', 'Has 2 Charm Slots']) assert.equal(await kind(line), 'leave', line);
});

// ---------- the price of a unique, from the site's reply to the card ----------

const { TradeClient } = requireMain('trade/trade.cjs', { electron: { net: {}, app: { getPath: () => '' }, session: {}, BrowserWindow: class {} }, real: ['trade/ninja-divine.cjs', 'trade/trade-upgrade.cjs', 'trade/trade-site.cjs'] });

await test('toda classe procura o preço do único numa lista que o app baixa, e o card lê a resposta de verdade', async () => {
  // As poe.ninja sorts them: quivers and foci are with the armour.
  const lists = { UniqueAccessories: /^(Rings|Amulets|Belts)$/, UniqueJewels: /^Jewels$/, UniqueArmours: /^(Body Armours|Helmets|Gloves|Boots|Bucklers|Targes|Foci|Quivers|(Tower|Crest) Shields)$/ };
  const client = Object.assign(Object.create(TradeClient.prototype), {
    prices: new Map(),
    watchPrices: () => {},
    http: async () => ({ core: { primary: 'divine', rates: { exalted: 200 } }, lines: [['Runemastered Test Base', 30], ['Test Base', 0.1]].map(([baseType, primaryValue]) => ({ detailsId: baseType, name: 'Test Thing', baseType, primaryValue })) }),
  });
  for (const itemClass of new Set(SLUGS.map(classOf))) {
    const want = Object.keys(lists).find((id) => lists[id].test(itemClass)) ?? 'UniqueWeapons';
    const card = await answered(uniqueItem(itemClass, 'Test Thing', 'Test Base'), WORSE, { ninja: { [want]: await client.ninja('Test League', want) } });
    assert.deepEqual(card.priceLists, [['Test League', want]], itemClass);
    assert.equal(card.read().lines[0], card.i18n.t('answer.unique.price', { price: '20 ex' }), itemClass);
  }
  const rare = await answered(uniqueItem('Bows', 'Test Thing', 'Runemastered Test Base'), WORSE, { ninja: { UniqueWeapons: await client.ninja('Test League', 'UniqueWeapons') } });
  assert.equal(rare.read().lines[0], rare.i18n.t('answer.unique.price', { price: '30 div' }), 'a versão com runas tem preço próprio');
});

await test('único copiado do jogo em português: o preço sai do nome em inglês', async () => {
  const card = await answered(ptItem('Caça-cabeças'), WORSE, { ninja: NINJA, config: cardConfig(PT), lists: tradeLists('Belts') });
  assert.deepEqual([card.kind(), card.read().lines[0]], ['price', card.i18n.t('answer.unique.price', { price: '1,2 div' })]);
});

// ---------- settings ----------

await test('cada botão do card nas configurações lê e grava a mesma opção', () => {
  const html = fs.readFileSync(path.join(root, 'renderer/src/web/settings/settings-overlays.component.html'), 'utf8');
  const toggles = [...html.matchAll(/\[checked\]="state\.c\(\)\.(\w+)\.(\w+)[^"]*" \(change\)="state\.patchBool\('(\w+)', '(\w+)'/g)];
  for (const [, section, key, savedSection, savedKey] of toggles) assert.deepEqual([savedSection, savedKey], [section, key]);
  const card = toggles.filter(([, section]) => section === 'itemInfo').map((m) => m[2]);
  assert.deepEqual(card.sort(), ['answer', 'enabled', 'tiers']);
  const defaults = /itemInfo: \{([^}]*)\}/.exec(fs.readFileSync(path.join(root, 'renderer/src/web/background/config.service.ts'), 'utf8'))[1];
  for (const key of card) assert.match(defaults, new RegExp(`\\b${key}: true`), `${key} vem ligado`);
});

collect.done();
