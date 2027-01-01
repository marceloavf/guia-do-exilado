'use strict';
// Tells the player who is making them wait: the site itself, or the app, which stops before the site blocks for an hour.
const { tr } = require('../app/lang.cjs');
const { LONG_S, waitText } = require('./rate-gate.cjs');

const siteWaitText = (seconds, host = '') =>
  host === 'poe.ninja'
    ? tr(`O poe.ninja pediu para esperar ${waitText(seconds)}.`, `poe.ninja asked to wait ${waitText(seconds)}.`)
    : tr(`O site de trade pediu para esperar ${waitText(seconds)}.`, `The trade site asked to wait ${waitText(seconds)}.`);

// The site says how many it allows and how many were made, never when they come back: that part is the app's own count.
function usedUpText(rule, seconds, { gate, signed }) {
  const hours = Math.round(rule.period / LONG_S);
  const [pt, en] = gate === 'search' ? ['pesquisas', 'searches'] : ['consultas', 'requests'];
  const text = tr(
    `O site de trade aceita ${rule.max} ${pt} a cada ${hours} h por internet, e elas acabaram. Volta em cerca de ${waitText(seconds)}.`,
    `The trade site allows ${rule.max} ${en} every ${hours} h per internet connection, and they ran out. Back in about ${waitText(seconds)}.`,
  );
  if (signed || gate !== 'search') return text;
  return `${text} ${tr('Com a conta do trade conectada, o limite é maior.', 'Signed in to the trade site, the limit is higher.')}`;
}

// rule = the limit that holds the request (RateGate.holding); null when the site said how long.
function limitText(rule, seconds, { gate, signed }) {
  if (!rule) return siteWaitText(seconds);
  // A background request stops a little before the end, to leave some for the player.
  if (rule.key && rule.period >= LONG_S && rule.hits.length >= rule.max) return usedUpText(rule, seconds, { gate, signed });
  return gate === 'travel'
    ? tr(`Aguarde ${waitText(seconds)} e tente de novo.`, `Wait ${waitText(seconds)} and try again.`)
    : tr(`Aguarde ${waitText(seconds)} para pesquisar de novo.`, `Wait ${waitText(seconds)} before searching again.`);
}

module.exports = { limitText, siteWaitText };
