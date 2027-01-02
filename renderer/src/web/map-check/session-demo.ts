// Browser test data for #/mapas-e-sessoes?demo=1. Invented numbers.
import type { SessionStashState, StashSnapshot } from '../../../../ipc/types';

const EMPTY: SessionStashState = { account: '', reading: false, last: null, problem: '', noTabs: false, readyAt: 0 };
const ACCOUNT = 'Exilado#1234';

function snapshot(at: number, more: number): StashSnapshot {
  const row = (name: string, qty: number, price: number) => ({ name, icon: '', qty, price, tab: 'Moedas' });
  return {
    at,
    trigger: 'click',
    league: 'Fate of the Vaal',
    account: ACCOUNT,
    exPerDiv: 300,
    approx: false,
    items: [row('Divine Orb', 40 + 6 * more, 1), row('Exalted Orb', 900 + 842 * more, 1 / 300), row('Chaos Orb', 300 + 64 * more, 1 / 38), row('Orb of Annulment', 12 + 5 * more, 0.42), row('Omen of Light', 1 + more, 3.1), row('Regal Orb', 80 - 22 * more, 1 / 260)],
  };
}

export function demoStash(updated = false): SessionStashState {
  if (typeof location === 'undefined' || !/[?&]demo=1/.test(location.hash)) return EMPTY;
  if (/[?&]account=0/.test(location.hash)) return EMPTY;
  const now = Date.now();
  return { ...EMPTY, account: ACCOUNT, last: snapshot(updated ? now : now - 60 * 60 * 1000, updated ? 1 : 0), readyAt: updated ? now + 5 * 60 * 1000 : 0 };
}
