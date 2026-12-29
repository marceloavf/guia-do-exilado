// "My League (PL12345)": poe.ninja has no page for one, so its prices come from the current public league.
export const isPrivateLeague = (league: string): boolean => /\(PL\d+\)\s*$/.test(league);
