// Usage: npm run test:last-level
// The last completed level of a character, read from Client.txt backwards, and what the box in My character shows of it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { useAngularResource, useAngularSignals } from './fixtures/angular-signals.mjs';
import { installTsHarness, provide } from './fixtures/test-harness.mjs';

const names = (...list) => Object.fromEntries(list.map((n) => [n, class {}]));
const services = { ...names('LogWatcherService', 'I18n', 'TPipe', 'ConfigService', 'DataService', 'PobService', 'LevelService') };
let answer = null;
installTsHarness({
  virtual: {
    '../background/bridge': { bridge: { log: { lastLevel: async () => answer } } },
    '../background/log-watcher.service': services,
    '../background/config.service': services,
    '../background/data.service': services,
    '../background/pob.service': services,
    '../leveling/level.service': services,
    '../i18n/i18n': services,
    '@angular/core/rxjs-interop': { takeUntilDestroyed: () => (x) => x },
  },
});
const { signal } = useAngularSignals();
const settle = useAngularResource();
const { levelSummary, xpOfLevel } = await import('../renderer/src/web/my-character/level-xp.ts');
const { LevelBoxComponent } = await import('../renderer/src/web/my-character/level-box.component.ts');
const { CharacterService } = await import('../renderer/src/web/my-character/character.service.ts');
const { lastLevel } = createRequire(import.meta.url)('../main/src/host-files/last-level.cjs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gde-last-level-'));
const start = Date.UTC(2026, 11, 28, 20, 0, 0);
let clock = start;
const stamp = () => new Date(clock).toISOString().slice(0, 19).replace(/-/g, '/').replace('T', ' ');
const line = (text) => `${stamp()} 123456 cffb0719 [INFO Client 1234] ${text}`;
const after = (secs) => (clock += secs * 1000);
const area = (id, seed) => line(`Generating level 80 area "${id}" with seed ${seed}`);
const levelUp = (name, level) => line(`: ${name} (Stormweaver) is now level ${level}`);

function played({ maps, noise = '' }) {
  const out = [];
  for (let i = 1; i <= maps; i++) {
    out.push(area('MapSteppe', i));
    after(200);
    if (i % 3 === 0) {
      out.push(area('HideoutCanal', 1));
      after(30);
      out.push(area('MapSteppe', i));
      after(40);
    }
    out.push(noise, area('HideoutCanal', 1));
    after(60);
  }
  return out;
}
let n = 0;
const write = (lines) => {
  const file = path.join(dir, `Client${n++}.txt`);
  fs.writeFileSync(file, lines.filter(Boolean).join('\r\n') + '\r\n');
  return file;
};

try {
  // More than one piece of the log, with letters of two bytes, other people leveling and the chat in the middle.
  const noise = Array.from({ length: 4000 }, (_, i) => line(`: Anotação é só conversa ${i} para encher o log do jogo`)).join('\r\n');
  const day = [area('MapVault', 99), after(100) && '', levelUp('Zé_Mago', 91), after(50) && '', ...played({ maps: 9, noise }), levelUp('Amigo', 40), levelUp('Zé_Mago', 92), area('MapOasis', 500)];
  const file = write(day);
  assert.ok(fs.statSync(file).size > 3 * 1024 * 1024);
  const read = await lastLevel(file, 'zé_mago');
  assert.equal(read.level, 91);
  assert.deepEqual(read.started, { areaId: 'mapvault', seed: '99', secs: 50 });
  const box = levelSummary(read);
  assert.deepEqual([box.level, box.maps, box.secs], [91, 9, 50 + 9 * 200 + 3 * 40]);
  assert.equal(box.xpPerMap, (2268549086 - 2094900291) / 9);
  assert.equal(xpOfLevel(99), 4250334444 - 3932818530);

  // Leveled again with the app open: the reading is done over; without it, the same answer.
  fs.appendFileSync(file, line(': someone said hi') + '\r\n');
  assert.equal(await lastLevel(file, 'zé_mago'), read);
  fs.appendFileSync(file, [...played({ maps: 6 }), levelUp('Zé_Mago', 93)].join('\r\n') + '\r\n');
  assert.equal(levelSummary(await lastLevel(file, 'zé_mago')).level, 92);

  // Closing the game overnight inside a map is not time played.
  const night = [levelUp('Zé_Mago', 91), ...played({ maps: 6 }), area('MapSteppe', 70), after(300) && '', line('[SCENE] Set Source [Steppe]'), after(8 * 3600) && ''];
  night.push(`${stamp()} ***** LOG FILE OPENING *****`, area('HideoutCanal', 1), levelUp('Zé_Mago', 92));
  assert.equal(levelSummary(await lastLevel(write(night), 'Zé_Mago')).secs, 6 * 200 + 2 * 40 + 300);

  // The same night, wherever the piece read ends: the line above the login can be in the piece before.
  const tail = [`${stamp()} ***** LOG FILE OPENING *****`, area('HideoutCanal', 1), levelUp('Zé_Mago', 92)].join('\r\n') + '\r\n';
  const chunk = 1024 * 1024;
  for (const extra of [-200, -90, -30, -1, 0, 1, 30, 90, 200]) {
    const head = line(': ');
    const pad = `${head}${'x'.repeat(chunk - Buffer.byteLength(tail) - head.length - 2 + extra)}\r\n`;
    const at = night.findIndex((l) => l.includes('LOG FILE'));
    const file = path.join(dir, `borda${extra}.txt`);
    const [login, ...rest] = tail.split('\r\n');
    fs.writeFileSync(file, [...night.slice(0, at).filter(Boolean), login, pad.trimEnd(), ...rest].join('\r\n'));
    assert.equal(levelSummary(await lastLevel(file, 'Zé_Mago')).secs, 6 * 200 + 2 * 40 + 300, `borda ${extra}`);
  }

  // Nothing to say: a level missing in the log, too few maps, the campaign, another name, no log.
  const nothing = async (lines, name = 'Zé_Mago') => levelSummary(await lastLevel(write(lines), name));
  assert.equal(await nothing([levelUp('Zé_Mago', 90), ...played({ maps: 9 }), levelUp('Zé_Mago', 92)]), null);
  assert.equal(await nothing([levelUp('Zé_Mago', 91), ...played({ maps: 4 }), levelUp('Zé_Mago', 92)]), null);
  assert.equal(await nothing([levelUp('Zé_Mago', 20), area('G1_4', 1), after(900) && '', levelUp('Zé_Mago', 21)]), null);
  assert.equal(await nothing([levelUp('Zé_Mago', 91), ...played({ maps: 9 })]), null);
  assert.equal(await nothing(day, 'Outro'), null);
  assert.equal(await lastLevel(null, 'Zé_Mago'), null);
  assert.equal(await lastLevel(file, ''), null);
  await assert.rejects(lastLevel(path.join(dir, 'nada.txt'), 'x'));
  assert.equal(levelSummary(await lastLevel(file, 'zé_mago')).level, 92, 'a failed reading does not stop the next one');

  // The character of the log can be another one of the player: the class tells.
  const HEROES = [
    { en: 'Sorceress', pt: 'Feiticeira', ascendancies: [{ en: 'Stormweaver', pt: 'Tecetormentas' }, { en: 'Chronomancer', pt: 'Cronomante' }] },
    { en: 'Witch', pt: 'Bruxa', ascendancies: [{ en: 'Lich', pt: 'Lich' }] },
  ];
  answer = { level: 95, started: null, areas: Array.from({ length: 9 }, (_, i) => ({ areaId: 'mapsteppe', seed: String(i), secs: 200 })) };
  const shown = async (className, pasted) => {
    provide(services.LogWatcherService, { character: signal('Zé_Mago'), className: signal(className), levelUp$: { pipe: () => ({ subscribe() {} }) } });
    provide(services.I18n, { locale: () => 'pt-BR' });
    provide(services.DataService, { heroes: signal(HEROES) });
    provide(services.ConfigService, { config: signal({ character: pasted }) });
    const box = new LevelBoxComponent();
    box.level.set(92);
    await settle();
    return !!box.last();
  };
  const mage = { className: 'Sorceress', ascendancy: 'Stormweaver' };
  assert.deepEqual([await shown('Lich', mage), await shown('Bruxa', mage), await shown('Cronomante', mage)], [false, false, false], 'outro personagem no jogo: o quadro some');
  assert.deepEqual([await shown('Stormweaver', mage), await shown('Tecetormentas', mage), await shown('Sorceress', { className: 'Sorceress', ascendancy: 'None' })], [true, true, true], 'o mesmo personagem');
  assert.deepEqual([await shown('Stormweaver', { className: 'Sorceress', ascendancy: 'None' }), await shown('', mage), await shown('ストーム', mage), await shown('Lich', undefined)], [true, true, true, true], 'sem como saber: fica');

  // "Paste again" only when the one who leveled may be the pasted character.
  const old = (className, pasted) => {
    provide(services.LogWatcherService, { className: signal(className) });
    provide(services.LevelService, { charLevel: signal(100) });
    provide(services.PobService, { characterProfile: signal({}) });
    provide(services.ConfigService, { config: signal({ character: { level: 92, ...pasted } }) });
    return new CharacterService().stale()?.now ?? null;
  };
  assert.deepEqual([old('Lich', mage), old('Bruxa', mage), old('Cronomante', mage)], [null, null, null], 'outro personagem no jogo: não pede para colar de novo');
  assert.deepEqual([old('Tecetormentas', mage), old('Stormweaver', { className: 'Sorceress', ascendancy: 'None' }), old('Sorceress', mage), old('', mage)], [100, 100, 100, 100], 'o mesmo personagem, mesmo que tenha ascendido depois');
  console.log('último nível: OK');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
