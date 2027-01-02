// "45 s", "12 min", "5 h 30 min": the same in both languages. Same rule as waitText in main/src/trade/rate-gate.cjs.
export function waitText(seconds: number): string {
  if (seconds <= 90) return `${seconds} s`;
  const min = Math.ceil(seconds / 60);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
}
