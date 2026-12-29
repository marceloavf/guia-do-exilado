'use strict';
const isPrivateLeague = (league) => /\(PL\d+\)\s*$/.test(league);

// Same rule as the price check. Offline, or for a private league "(PL12345)" the public list never shows, the chosen one still counts.
function leagueEnded(league, leagues) {
  return !!league && !!leagues?.list.length && !isPrivateLeague(league) && !leagues.list.some((l) => l.id === league);
}

module.exports = { leagueEnded, isPrivateLeague };
