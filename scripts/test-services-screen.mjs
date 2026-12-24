// Usage: npm run test:services-screen
// Services screen: how long a message stays, and signing out when the server does not answer.
import { createRequire } from 'node:module';
import { mock } from 'node:test';
import { collector, installTsHarness, provide } from './fixtures/test-harness.mjs';

const { same, done } = collector('tela de Serviços');
const { errorText } = createRequire(import.meta.url)('../main/src/services/services-model.cjs');

class ConfigService {}
class I18n {}
const ME = { loggedIn: true, services: [], links: [] };
// The server answers only while `up`; "anyway" signs out here without it.
const server = { up: true, loggedIn: true, asked: [] };
const bridge = {
  isElectron: true,
  services: {
    me: async () => ({ ok: true, data: { ...ME, loggedIn: server.loggedIn } }),
    login: async () => ((server.loggedIn = true), { ok: true, data: ME }),
    list: async () => ({ ok: true, data: { services: [{ id: 1 }] } }),
    requests: async () => ({ ok: true, data: [] }),
    renew: async () => ({ ok: true, data: ME }),
    logout: async (anyway) => {
      server.asked.push(anyway);
      if (!server.up && !anyway) return { ok: false, code: 'logout', error: errorText('logout') };
      server.loggedIn = false;
      return { ok: true, data: { ...ME, loggedIn: false } };
    },
  },
  price: {
    leagues: async () => ({ ok: true, data: { list: [{ id: 'Standard', text: 'Standard' }], suggested: 'Standard' } }),
    ninja: async () => ({ ok: false }),
  },
};
installTsHarness({ virtual: { '../background/config.service': { ConfigService }, '../background/bridge': { bridge }, '../i18n/i18n': { I18n } } });
provide(ConfigService, { config: () => ({ price: { league: '' } }) });
provide(I18n, { t: (k) => k });
const { ServicesState } = await import('../renderer/src/web/services/services.state.ts');

// A clock the test moves by hand.
mock.timers.enable({ apis: ['setTimeout'] });
const pass = (seconds) => mock.timers.tick(seconds * 1000);

async function open() {
  Object.assign(server, { up: true, loggedIn: true, asked: [] });
  const state = new ServicesState();
  await state.start();
  state.stop();
  await new Promise(setImmediate);
  return state;
}

// --- Messages
{
  const state = await open();
  const read = (...seconds) => seconds.map((s) => (pass(s), !!state.note()));
  state.flash('mine', 'Anúncio renovado.', false);
  same(read(3, 2), [true, false], 'aviso curto some em poucos segundos');
  const long = errorText('logout');
  state.flash('logout', long, true);
  // Even a player who reads fast (20 letters a second) gets to the end.
  same(read(long.length / 20, 20), [true, false], `aviso de ${long.length} letras fica o tempo de ler, e depois some`);
  state.flash('mine', long, true);
  pass(1);
  state.flash('mine', 'Anúncio renovado.', false);
  same(read(3, 2), [true, false], 'aviso curto depois de um longo não herda o tempo dele');
  state.flash('mine', 'Anúncio renovado.', false);
  pass(1);
  state.flash('logout', long, true);
  same(read(5), [true], 'aviso longo depois de um curto: o tempo do curto não apaga o longo');
}

// --- Signing out
{
  const state = await open();
  same([await state.logout(), state.loggedIn(), state.note()], [true, false, null], 'servidor respondendo: sai no primeiro clique');
  same(server.asked.map(Boolean), [false], 'e só com a confirmação do servidor');
}

{
  // Regression: signing out with the server down said nothing, while the listings stayed up.
  const state = await open();
  await state.loadRequests();
  server.up = false;
  same(
    [await state.logout(), state.loggedIn(), state.note()?.key],
    [false, true, 'logout'],
    'servidor fora do ar: continua conectado, com o aviso no botão Sair',
  );
  same([await state.logout(), state.loggedIn(), state.requests()], [true, false, null], 'Sair outra vez sai só neste computador e limpa o histórico');
  await state.login();
  same([await state.logout(), state.loggedIn()], [false, true], 'conectou de novo: o primeiro clique volta a esperar o servidor');
  server.up = true;
  same([await state.logout(), state.loggedIn()], [true, false], 'servidor de volta: sai normalmente');
}

{
  const state = await open();
  const renewing = state.renew(1);
  same(await state.logout(), false, 'Sair espera a ação que está em andamento');
  await renewing;
  server.up = false;
  same([await state.logout(), state.loggedIn()], [false, true], 'e esse clique não conta como o segundo');
}

done();
