// A number in the player's language. n.toLocaleString(locale, options) builds a new formatter on every call,
// which a long list feels on each redraw: here each one is built once.
const made = new Map<string, Intl.NumberFormat>();

export function numberText(n: number, locale: string, options: Intl.NumberFormatOptions): string {
  const key = locale + JSON.stringify(options);
  let format = made.get(key);
  if (!format) made.set(key, (format = new Intl.NumberFormat(locale, options)));
  return format.format(n);
}
