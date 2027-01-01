const CDN = 'https://web.poecdn.com';

// poe.ninja's own image address only answers its site: those pictures come with the app (npm run icons).
const CLOSED = /^https?:\/\/assets\.poe\.ninja\//;

// A path is on the GGG CDN.
export const ninjaImage = (image: string): string => (!image || CLOSED.test(image) ? '' : /^https?:\/\//.test(image) ? image : CDN + image);
