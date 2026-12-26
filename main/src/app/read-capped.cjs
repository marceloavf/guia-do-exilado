'use strict';
// Reads a reply as text and stops as soon as it passes the cap, so a huge one never sits whole in memory.
async function readCapped(res, max, tooBig) {
  if (Number(res.headers?.get?.('content-length')) > max) throw tooBig();
  const reader = res.body?.getReader?.();
  if (!reader) {
    const text = await res.text();
    if (Buffer.byteLength(text) > max) throw tooBig();
    return text;
  }
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      reader.cancel().catch(() => {});
      throw tooBig();
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString('utf8');
}

module.exports = { readCapped };
