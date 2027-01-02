// Same rule as canRefresh in main/src/follow/import-input.cjs: only a poe.ninja character changes over time.
const NINJA_CHARACTER = /^https:\/\/poe\.ninja\/poe2\/profile\/[^/]+\/[^/]+\/character\/[^/]+$/;

export const isNinjaCharacter = (url: string): boolean => NINJA_CHARACTER.test(url);
