// Writes files sent by friends into Downloads\VOID. Runs in the main process.
const { app, ipcMain, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const store = require('./store');

const open = new Map(); // id -> { handle, part, name, size, written }
const finished = new Map(); // id -> final path

// The name comes from another PC: keep only a plain, valid Windows file name.
function safeName(raw) {
  let name = String(raw).split(/[\\/]/).pop().replace(/[<>:"|?*\u0000-\u001f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '_').replace(/[. ]+$/, '').trim();
  if (!name) name = 'arquivo';
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)) name = '_' + name;
  const ext = path.extname(name).slice(0, 20);
  return path.basename(name, path.extname(name)).slice(0, 120) + ext;
}

function freePath(dir, name) {
  const ext = path.extname(name), base = path.basename(name, ext);
  let p = path.join(dir, name);
  for (let i = 2; fs.existsSync(p); i++) p = path.join(dir, `${base} (${i})${ext}`);
  return p;
}

const downloads = () => path.join(app.getPath('downloads'), 'VOID');
// Same mark browsers leave, so Windows warns before running a program.
const markAsReceived = (file) => fs.promises.writeFile(file + ':Zone.Identifier', '[ZoneTransfer]\r\nZoneId=3\r\n').catch(() => {});

async function discard(id) {
  const f = open.get(id);
  if (!f) return;
  open.delete(id);
  await f.handle.close().catch(() => {});
  await fs.promises.unlink(f.part).catch(() => {});
}

module.exports = function files() {
  ipcMain.handle('file-open', async (_e, id, rawName, size, kept) => { // kept: one of a group, for the app's own folder
    if (!/^[0-9a-f-]{36}$/.test(id) || open.has(id) || !Number.isSafeInteger(size) || size < 0) throw new Error('bad file');
    const dir = kept ? store.folder() : downloads();
    await fs.promises.mkdir(dir, { recursive: true });
    const disk = await fs.promises.statfs(dir);
    if (disk.bavail * disk.bsize < size + 100e6) return 'full';
    const part = path.join(dir, id + '.part');
    open.set(id, { handle: await fs.promises.open(part, 'wx'), part, dir, name: safeName(rawName), kept: !!kept, size, written: 0 });
    return 'ok';
  });

  ipcMain.handle('file-write', async (_e, id, bytes) => {
    const f = open.get(id);
    if (!f || f.written + bytes.length > f.size) throw new Error('unexpected data');
    f.written += bytes.length;
    await f.handle.writeFile(bytes);
  });

  ipcMain.handle('file-finish', async (_e, id, hash) => {
    const f = open.get(id);
    if (!f || f.written !== f.size) throw new Error('incomplete');
    const kept = f.kept && store.placeOf(hash);
    open.delete(id);
    await f.handle.close();
    if (kept) { fs.renameSync(f.part, kept); return hash; } // the same contents, if it was already there
    const final = freePath(f.dir, f.name);
    fs.renameSync(f.part, final);
    await markAsReceived(final);
    finished.set(id, final);
    return path.basename(final);
  });

  ipcMain.handle('store-save', async (_e, hash, rawName) => {
    await fs.promises.mkdir(downloads(), { recursive: true });
    const final = freePath(downloads(), safeName(rawName));
    await fs.promises.copyFile(store.placeOf(hash), final, fs.constants.COPYFILE_EXCL);
    await markAsReceived(final);
    finished.set(hash, final);
    return path.basename(final);
  });
  ipcMain.handle('file-discard', (_e, id) => discard(id));
  ipcMain.handle('file-show', (_e, id) => { if (finished.has(id)) shell.showItemInFolder(finished.get(id)); });

  let cleaned = false;
  app.on('will-quit', (e) => {
    if (cleaned || !open.size) return;
    e.preventDefault();
    Promise.all([...open.keys()].map(discard)).finally(() => { cleaned = true; app.quit(); });
  });
};
