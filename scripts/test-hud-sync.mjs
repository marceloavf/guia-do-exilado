// Usage: npm run test:hud-sync
// What the campaign HUD shows, with the real guide, bonuses and league rewards: every step in both languages, the optional
// area the player walks into, and the buttons of the HUD.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createApp, defaultConfig } from './leveling-harness.mjs';
import { collector } from './fixtures/test-harness.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const { ok, same, done } = collector('hud da campanha');
globalThis.fetch = async (url) => ({ json: async () => JSON.parse(fs.readFileSync(path.join(ROOT, 'renderer/public', url), 'utf8')) });
const ng = await import('@angular/core');
const imp = (rel) => import(pathToFileURL(path.join(ROOT, 'renderer/src/web', rel)).href);
const { HudSyncService } = await imp('leveling/hud-sync.service.ts');
const { LevelService } = await imp('leveling/level.service.ts');
const { ToolsService } = await imp('tools/tools.service.ts');
const { RewardsService } = await imp('leveling/rewards.service.ts');
const { resolveGameMarkers } = await imp('background/game-terms.ts');
const { I18n } = await imp('i18n/i18n.ts');
const TEXTS = { 'pt-BR': (await imp('i18n/pt-BR.ts')).PT_BR, en: (await imp('i18n/en.ts')).EN };

const sent = [];
const hudEvents = {};
globalThis.__gdeBridge.hud = { sendState: (s) => void sent.push(s), onRequestState: (fn) => (hudEvents.ask = fn), onCommand: (fn) => (hudEvents.command = fn) };

async function open({ lang = 'pt-BR', names = 'en', style = 'complete', step = null, over = {} } = {}) {
  const config = { ...defaultConfig({ guide: { style } }), ui: { lang, gameNames: names }, hud: { enabled: true, showTimers: true, opacity: 0.9, layout: 'panel' }, regex: { saved: [] }, hotkeys: { regexMenu: 'Alt+R' }, ...over };
  const app = createApp({ config, saved: { guide: { stepId: step, finished: false }, timer: { run: null, currentAct: 1, manualPause: false }, history: [] } });
  // The real texts, so a missing translation shows here.
  const t = (key, params = {}) => Object.entries(params).reduce((text, [k, v]) => text.replaceAll(`{${k}}`, String(v)), resolveGameMarkers(TEXTS[lang][key] ?? `!!${key}`, names, lang, (en) => app.data.gameName(en)));
  Object.assign(app.injector.get(I18n), { lang: () => lang, t, actLabel: (n) => t('act.short', { n }) });
  const patches = [];
  app.cfg.patch = (key, value) => void patches.push([key, value]);
  await app.data.load();
  const engine = app.engine();
  engine.init();
  const injector = ng.Injector.create({
    parent: app.injector,
    providers: [
      { provide: LevelService, useFactory: () => new LevelService(), deps: [] },
      { provide: ng.ɵChangeDetectionScheduler, useValue: { notify: () => undefined, runningTick: false } },
      { provide: ng.ɵEffectScheduler, useFactory: () => ng.ɵEffectScheduler.ɵprov.factory() },
      { provide: ToolsService, useValue: { hudAlarms: () => [] } },
      { provide: HudSyncService, useFactory: () => new HudSyncService(), deps: [] },
    ],
  });
  const hud = injector.get(HudSyncService);
  return { app, engine, hud, patches, snap: () => hud.snapshot(), publish: () => injector.get(ng.ɵEffectScheduler).flush() };
}
const lines = (h) => [h.actLabel, h.areaName, h.stepTitle, ...h.stepNotes, ...(h.destination ? [h.destination] : []), ...[...h.rewards.flatMap((r) => r.items), ...h.optionals.flatMap((o) => o.reward)].map((i) => i.label), ...h.optionals.map((o) => o.text), ...h.bonuses.flatMap((b) => [b.title, ...b.items.map((i) => i.name)])];
const pictures = (h) => [...h.rewards.flatMap((r) => r.items).map((i) => i.img), ...h.optionals.flatMap((o) => o.reward).map((i) => i.img), ...h.bonuses.flatMap((b) => b.items.map((i) => i.icon))].filter(Boolean);
const rewardNames = (h) => h.rewards.flatMap((r) => r.items).map((i) => i.title);
const isBroken = (text) => typeof text !== 'string' || !text.trim() || /undefined|null|NaN|\[object|!!|\{[a-z0-9:]*\}|\bg\d_|DNT|UNUSED/i.test(text);
const onDisk = new Map();
const exists = (img) => {
  if (!onDisk.has(img)) onDisk.set(img, /^https?:/.test(img) || fs.existsSync(path.join(ROOT, 'renderer/public', img)));
  return onDisk.get(img);
};

// ---------- Every step of the campaign, in both languages and with both game languages ----------
const shapes = {};
for (const lang of ['pt-BR', 'en'])
  for (const names of ['en', 'pt']) {
    const { app, engine, snap } = await open({ lang, names });
    const steps = app.data.allSteps();
    const broken = [];
    const noPicture = [];
    const twice = [];
    shapes[`${lang}/${names}`] = steps.map((step, i) => {
      engine.goTo(step.id);
      const h = snap();
      broken.push(...lines(h).filter(isBroken).map((text) => `${step.id}: ${text}`));
      noPicture.push(...pictures(h).filter((img) => !exists(img)).map((img) => `${step.id}: ${img}`));
      // The same quest item both as the reward and as the permanent bonus of the step.
      const given = new Set(h.bonuses.flatMap((b) => b.items.map((x) => x.name)));
      twice.push(...h.rewards.flatMap((r) => r.items).filter((x) => given.has(x.label)).map((x) => `${step.id}: ${x.label}`));
      if (h.areaName !== app.data.areaName(step.area) || h.hasPrev !== i > 0 || !h.hasNext || Math.abs(h.done - i / steps.length) > 1e-9) broken.push(`${step.id}: área, setas ou progresso`);
      return [step.id, h.stepKind, h.rewards.length, h.bonuses.length, h.optionals.length, !!h.destination].join();
    });
    ok(steps.length > 90, `${lang}, jogo em ${names}: o guia inteiro foi conferido (${steps.length} passos)`);
    same(broken, [], `${lang}, jogo em ${names}: nenhum passo com texto vazio, código ou tradução faltando`);
    same(noPicture, [], `${lang}, jogo em ${names}: toda figura existe`);
    same(twice, [], `${lang}, jogo em ${names}: recompensa que é o bônus do passo não aparece duas vezes`);
  }
for (const [name, shape] of Object.entries(shapes)) same(shape, shapes['pt-BR/en'], `${name}: as mesmas linhas em todo passo, só muda o idioma`);

// Everything in English: a text that only exists in Portuguese keeps its accents or its verbs.
{
  const { app, engine, snap } = await open({ lang: 'en', names: 'en' });
  const left = app.data.allSteps().flatMap((s) => (engine.goTo(s.id), lines(snap()).filter((text) => /[ãçõáéíóúêâ]|\b(Missão|Acampamento|Derrote|Entregue|Cabana|opcional|entregue|para|até)\b/.test(text))));
  same(left, [], 'app e jogo em inglês: nada em português no HUD');
}

// Every bonus of the campaign shows up on some step.
{
  const { app, engine, snap } = await open();
  const shown = app.data.allSteps().reduce((n, s) => (engine.goTo(s.id), n + snap().bonuses.length), 0);
  same(shown, app.data.bonuses().length, 'todo bônus permanente aparece em um passo, uma vez só');
  // An item that gives a permanent bonus is only told on the step of that bonus.
  const items = app.data.bonuses().flatMap((b) => (b.items ?? []).map((i) => i.item)).filter((name) => !/^Book of/.test(name));
  const again = app.data.allSteps().flatMap((s) => (engine.goTo(s.id), rewardNames(snap()).filter((n) => items.some((i) => n.includes(i))).map((n) => `${s.id}: ${n}`)));
  same(again, [], 'item de bônus permanente não aparece como recompensa de outro passo');
}

// ---------- Game language ----------
{
  const pt = await open({ names: 'pt', step: 'a1-05' });
  const en = await open({ lang: 'en', names: 'pt', step: 'a1-05' });
  same([pt.snap().destination, en.snap().destination], ['Grelwood', 'Grelwood'], 'nome da área segue o idioma do jogo, não o do app');
  ok(/^Derrote Beira/.test(pt.snap().stepTitle) && /^Defeat Beira/.test(en.snap().stepTitle), 'e a frase segue o idioma do app');
}

// ---------- Styles ----------
{
  const count = async (style) => {
    const { app, engine, snap } = await open({ style });
    return app.data.allSteps().reduce((sum, s) => {
      engine.goTo(s.id);
      const o = snap().optionals;
      return { league: sum.league + o.filter((x) => x.league).length, other: sum.other + o.filter((x) => !x.league).length };
    }, { league: 0, other: 0 });
  };
  const [complete, basic, rush] = [await count('complete'), await count('basic'), await count('rush')];
  ok(complete.league > 40 && complete.league === basic.league && rush.league === 0, `linha da liga: aparece no Completo e no Básico, e some no Rush (${complete.league}, ${basic.league}, ${rush.league})`);
  ok(complete.other > basic.other && basic.other >= rush.other, `opcionais: o Completo mostra mais que o Básico (${complete.other}, ${basic.other}, ${rush.other})`);
  same(await count('nao-existe'), complete, 'estilo desconhecido vale como Completo');
}

// ---------- Walking into an optional area ----------
{
  const { app, engine, snap } = await open({ step: 'a1-05' });
  engine.goTo('a1-05');
  const before = snap();
  same([before.optionalFocus, before.stepKind === 'optional'], [false, false], 'fora da área opcional o objetivo é o do passo');
  app.area('g1_3');
  const inside = snap();
  same([inside.optionalFocus, inside.stepKind, inside.areaName, inside.destination], [true, 'optional', 'Mud Burrow', ''], 'entrou na área opcional: ela vira o objetivo');
  ok(/Devourer/.test(inside.stepTitle) && inside.rewards.length === 1, 'entrou na área opcional: mostra o chefe dela e a recompensa');
  same(inside.optionals.map((o) => !!o.league), [true], 'entrou na área opcional: das extras fica só a da liga nessa área');
  same(inside.bonuses, [], 'entrou na área opcional: o bônus da outra área sai');
  app.area('g1_2');
  same([snap().optionalFocus, snap().stepTitle], [false, before.stepTitle], 'saiu da área opcional: o objetivo do passo volta');

  const rush = await open({ step: 'a1-05', style: 'rush' });
  rush.engine.goTo('a1-05');
  rush.app.area('g1_3');
  same([rush.snap().optionalFocus, rush.snap().optionals], [false, []], 'no Rush a área opcional não vira o objetivo');

  // The bonus of the side area is the objective's own there.
  for (const [step, area] of [['a3-12', 'g3_7'], ['a3-13', 'g3_9']]) {
    const side = await open({ step });
    side.engine.goTo(step);
    side.app.area(area);
    const h = side.snap();
    same([h.optionalFocus, h.bonuses.length, h.bonuses[0]?.where], [true, 1, ''], `${step}, dentro da área opcional: mostra o bônus dela, sem repetir o nome da área`);
  }
}

// ---------- Arrows, close and the end of the campaign ----------
{
  const { app, engine, hud, patches, snap, publish } = await open({ step: 'a1-01' });
  hud.init();
  publish();
  const steps = app.data.allSteps();
  const id = () => engine.current().id;
  hudEvents.command({ type: 'prev' });
  same([id(), snap().hasPrev], [steps[0].id, false], 'seta de voltar no primeiro passo: fica nele');
  hudEvents.command({ type: 'next' });
  same([id(), snap().hasPrev], [steps[1].id, true], 'seta de avançar');
  publish();
  same(sent.at(-1)?.stepTitle, snap().stepTitle, 'mudou de passo: o HUD recebe sem pedir');
  hudEvents.command({ type: 'prev' });
  same(id(), steps[0].id, 'seta de voltar');
  engine.goTo(steps.at(-1).id);
  same([snap().hasNext, snap().done < 1], [true, true], 'último passo: a seta ainda funciona, para concluir');
  hudEvents.command({ type: 'next' });
  same([id(), snap().hasNext, snap().done], [steps.at(-1).id, false, 1], 'último passo: avançar conclui a campanha e a seta apaga');
  hudEvents.command({ type: 'prev' });
  same([snap().hasNext, snap().done < 1], [true, true], 'voltar depois de concluir reabre a campanha');
  same(snap().timer.state, 'idle', 'cronômetro parado');
  hudEvents.command({ type: 'pause' });
  const running = snap().timer.state;
  hudEvents.command({ type: 'pause' });
  same([running, snap().timer.state], ['running', 'paused'], 'o botão do HUD começa e pausa o cronômetro');
  hudEvents.command({ type: 'close' });
  same(patches, [['hud', { enabled: false }]], 'fechar o HUD desliga ele nas configurações');
  sent.length = 0;
  hudEvents.ask();
  same([sent.length, sent[0]?.stepTitle], [1, snap().stepTitle], 'o HUD abriu e pediu: recebe o passo de agora');
}

// ---------- The tip about saved searches ----------
{
  const saved = [{ fav: true, variants: [{}] }, { fav: true, variants: [] }, { fav: false, variants: [{}] }];
  const town = await open({ step: 'a1-02', over: { regex: { saved } } });
  town.engine.goTo('a1-02');
  same(town.snap().vendorTip, { count: 1, key: 'Alt+R' }, 'na cidade: avisa das buscas favoritas que têm texto');
  town.engine.goTo('a1-05');
  same(town.snap().vendorTip, undefined, 'fora da cidade: sem o aviso');
}

// ---------- How a reward from the quest data is read ----------
{
  const { app } = await open();
  const rewards = app.injector.get(RewardsService);
  const labels = (text, important) => rewards.parse(text, important).map((i) => i.label);
  same(labels('Uncut Skill Gem (Level 1)'), ['Uncut Skill Gem · ' + TEXTS['pt-BR']['guides.rewardLv'].replace('{n}', '1')], 'recompensa: nível da gema');
  same(labels('Waystone (Tier 1), 400 Gold, Orb of Alchemy x2'), ['Waystone · T1', '400 Gold', '2 Orb of Alchemy'], 'recompensa: tier e quantidade');
  same(labels('None, [DNT-UNUSED] Foo, 2 Passive Respec Points, , Ruby Charm'), ['Ruby Charm'], 'recompensa: o que não existe no jogo fica de fora');
  same(labels('400 Gold, Uncut Support Gem', true), ['Uncut Support Gem'], 'recompensa no HUD: só o que importa');
}
done();
