// The site answers a refused search with its own English text; the app's messages already come in the interface language.
export function siteErrorKey(r: { error: string; status?: number }): string | null {
  if (/^unknown item/i.test(r.error)) return 'price.siteUnknownItem';
  if (/too complex/i.test(r.error)) return 'price.siteComplex';
  if (r.status === 401) return 'price.siteLogin';
  return r.status === 400 ? 'price.siteRefused' : null;
}
