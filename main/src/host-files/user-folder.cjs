'use strict';
const fs = require('node:fs');
const path = require('node:path');

const isFolder = (dir) => fs.promises.stat(dir).then((s) => s.isDirectory(), () => false);

// Not mkdir's `recursive`: it repeats forever when Windows answers "not found" for a folder whose parent exists,
// which is what Defender's protected folders (Documents, Pictures) do.
async function ensureFolder(dir) {
  if (await isFolder(dir)) return;
  const parent = path.dirname(dir);
  if (parent !== dir) await ensureFolder(parent);
  try {
    await fs.promises.mkdir(dir);
  } catch (err) {
    if (!(await isFolder(dir))) throw err;
  }
}

module.exports = { ensureFolder };
