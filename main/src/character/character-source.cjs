'use strict';
// The PoB2 file the player picked for "Meu personagem", so that Update can read it again.
// The path comes from the Windows dialog and stays in a file only the main process writes: the page never sends it and only sees its name.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { isNetworkPath } = require('../app/security.cjs');
const { dlog } = require('../app/debug-log.cjs');

const revision = (st) => `${Math.trunc(st.mtimeMs)}:${st.size}`;
const hashOf = (text) => crypto.createHash('sha256').update(text).digest('hex');

class CharacterSource {
  // readCopy = the app's own copy of the character, '' without a good one.
  constructor(store, readCopy) {
    this.store = store;
    this.readCopy = readCopy;
    const saved = store.read();
    const ok = saved && typeof saved.path === 'string' && saved.path && !isNetworkPath(saved.path);
    this.link = ok ? { path: saved.path, seen: String(saved.seen ?? ''), copy: String(saved.copy ?? '') } : null;
    this.network = saved?.network === true;
    this.checked = false;
    this.viewing = null;
  }

  save(data) {
    if (!this.store.write(data)) dlog('meu personagem: endereço do arquivo não gravado');
  }

  // st = the file as it was read; xml = what the app saved from it.
  set(file, st, xml) {
    // Looking at \\server\share by itself later would hand the Windows login to that server.
    this.network = isNetworkPath(file);
    this.link = this.network ? null : { path: file, seen: revision(st), copy: hashOf(xml) };
    this.checked = true;
    this.save(this.link ?? { network: true });
  }

  clear() {
    if (!this.link && !this.network) return;
    this.link = null;
    this.network = false;
    this.save({});
    // The store keeps the version before: the player's folder must not stay in it.
    fs.rm(this.store.backup, { force: true }, () => {});
  }

  // A write that failed or a restored backup can bring back the file of an older character: it only counts with the copy it made.
  async current() {
    const { link } = this;
    if (link && !this.checked) {
      const copy = await this.readCopy();
      // Another file was picked meanwhile.
      if (link !== this.link) return this.link;
      this.checked = true;
      if (copy && hashOf(copy) !== link.copy) this.clear();
    }
    return this.link;
  }

  isRead(st) {
    return this.link?.seen === revision(st);
  }

  // What the page shows next to the button; null when there is no file to read again. The page asks each time its window gets
  // the focus: on a drive that takes long to answer, all of them wait for the same read.
  view() {
    this.viewing ??= this.look().finally(() => (this.viewing = null));
    return this.viewing;
  }

  async look() {
    const link = await this.current();
    if (!link) return null;
    const name = path.basename(link.path);
    try {
      const st = await fs.promises.stat(link.path);
      return { name, savedAt: Math.trunc(st.mtimeMs), newer: !this.isRead(st) };
    } catch {
      return { name, savedAt: 0, newer: false };
    }
  }
}

module.exports = { CharacterSource };
