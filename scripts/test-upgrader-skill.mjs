// Usage: npm run test:upgrader-skill
// The list of skills of the Upgrader: PoB2 takes a second or more for it, so it is asked for once per choice and never in the way.
import { setTimeout as wait } from 'node:timers/promises';
import { useAngularResource, useAngularSignals } from './fixtures/angular-signals.mjs';
import { collector, installTsHarness, provide } from './fixtures/test-harness.mjs';

const { same, done } = collector('habilidade da conta');
class PobService {}
class PobUpgradeStore {}
class FollowGemData {}
class I18n {}
installTsHarness({
  virtual: {
    '../background/pob.service': { PobService },
    './pob-upgrade.store': { PobUpgradeStore },
    '../builds/follow/card/follow-gem-data': { FollowGemData },
    '../i18n/i18n': { I18n },
  },
});
const { signal } = useAngularSignals();
const turn = useAngularResource();
const { UpgraderSkillService } = await import('../renderer/src/web/upgrader/upgrader-skill.service.ts');

const asked = [];
let reply = () => ({ ok: true, data: [{ id: 'arc', name: 'Arc', dps: 1000 }] });
const pob = {
  weaponSet: signal(0),
  busy: signal(false),
  loadedBuild: signal({ build: { own_skill_fits: true } }),
  activeProfile: signal({ context: 'MAP' }),
  pobConfig: signal({ pobPath: 'PoB2' }),
  damageSkills: async () => (asked.push(pob.weaponSet()), reply()),
};
provide(PobService, pob);
provide(PobUpgradeStore, { pastedAt: signal(1) });
provide(FollowGemData, { load: () => undefined, name: (n) => n });
provide(I18n, { t: (k) => k, locale: () => 'en-US' });
const s = new UpgraderSkillService();
const later = async () => {
  await turn();
  await wait(550);
  await turn();
};
const names = () => s.options().map((o) => o.value);

await later();
same([asked.length, s.shown(), s.loading()], [0, false, false], 'armas da build: nenhuma lista é pedida');

pob.weaponSet.set(2);
pob.busy.set(true);
await later();
same([asked.length, s.shown(), s.loading()], [0, true, true], 'enquanto os números são calculados, a lista espera a vez e o lugar dela já aparece');
pob.busy.set(false);
await turn();
same(asked.length, 0, 'com os números prontos, as peças são pedidas antes da lista');
await later();
same([asked, s.loading(), names()], [[2], false, ['', 'arc']], 'depois a lista chega');

pob.weaponSet.set(0);
await later();
pob.weaponSet.set(2);
same([s.loading(), names()], [false, ['', 'arc']], 'voltar às mesmas armas mostra a lista na hora');
await later();
same(asked.length, 1, 'e não pede de novo ao PoB2');

pob.activeProfile.set({ context: 'BOSS' });
await turn();
pob.weaponSet.set(0);
await later();
same(asked.length, 1, 'clicar rápido não deixa uma lista na fila');

reply = () => ({ ok: false, error: 'engine died' });
pob.weaponSet.set(2);
await later();
same([asked.length, s.failed(), s.loading()], [2, true, false], 'lista que falhou diz que falhou');
reply = () => ({ ok: true, data: [] });
s.retry();
await later();
same([asked.length, s.failed(), s.none()], [3, false, true], 'e tentar de novo pede outra vez');

const slow = Promise.withResolvers();
reply = () => slow.promise;
pob.weaponSet.set(3);
await later();
pob.weaponSet.set(0);
await later();
pob.weaponSet.set(3);
await later();
slow.resolve({ ok: true, data: [{ id: 'arc', name: 'Arc', dps: 1000 }] });
await turn();
await turn();
same([asked.length, names()], [4, ['', 'arc']], 'voltar enquanto a lista ainda vem espera a mesma, sem pedir outra');

done();
