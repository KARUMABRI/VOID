/* The photos and files of the groups, kept in the app's own folder. Each one is
   named after its contents (the SHA-256 chain of net/files.js), so nothing here
   can be opened by accident, and the same file is kept once. */
const { app, ipcMain, protocol } = require('electron');
const fs = require('fs');
const path = require('path');

const HASH = /^[0-9a-f]{64}$/;
const SCHEME = 'void-file';
const PHOTO = 25e6;

const folder = () => path.join(app.getPath('userData'), 'arquivos');
const placeOf = (hash) => { if (!HASH.test(hash)) throw new Error('bad file'); return path.join(folder(), hash); };

// Only what the first bytes say is a picture: never a page or an SVG.
function pictureType(bytes) {
  const text = bytes.toString('latin1', 0, 16);
  if (text.startsWith('\x89PNG')) return 'image/png';
  if (text.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (text.startsWith('GIF8')) return 'image/gif';
  if (text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP') return 'image/webp';
  if (text.slice(4, 12) === 'ftypavif') return 'image/avif';
  return null;
}
async function showPicture({ url }) {
  try {
    const file = placeOf(new URL(url).pathname.slice(1));
    if ((await fs.promises.stat(file)).size > PHOTO) throw new Error('too large');
    const bytes = await fs.promises.readFile(file), type = pictureType(bytes);
    if (type) return new Response(bytes, { headers: { 'content-type': type, 'x-content-type-options': 'nosniff' } });
  } catch { /* not here */ }
  return new Response(null, { status: 404 });
}

// Before the app is ready.
function declare() { protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, stream: true } }]); }

function store() {
  protocol.handle(SCHEME, showPicture);
  const ready = (async () => { // what was arriving when the app was last closed
    await fs.promises.mkdir(folder(), { recursive: true });
    for (const name of await fs.promises.readdir(folder())) if (name.endsWith('.part')) await fs.promises.unlink(path.join(folder(), name)).catch(() => {});
  })().catch((e) => console.warn('store', e.message));

  ipcMain.handle('store-list', async () => {
    await ready;
    const names = (await fs.promises.readdir(folder()).catch(() => [])).filter((n) => HASH.test(n));
    return Promise.all(names.map(async (hash) => ({ hash, size: (await fs.promises.stat(path.join(folder(), hash))).size })));
  });
  ipcMain.handle('store-read', async (_e, hash, at, length) => {
    if (!Number.isSafeInteger(at) || at < 0 || !(length > 0 && length <= 4e6)) throw new Error('bad range');
    const file = await fs.promises.open(placeOf(hash));
    try {
      const { buffer, bytesRead } = await file.read(Buffer.alloc(length), 0, length, at);
      return buffer.subarray(0, bytesRead);
    } finally { await file.close(); }
  });
  ipcMain.handle('store-delete', async (_e, hashes) => {
    const gone = [];
    for (const hash of hashes) try { await fs.promises.rm(placeOf(hash), { force: true }); gone.push(hash); } catch (e) { console.warn('delete', e.message); }
    return gone;
  });
}

module.exports = { store, declare, folder, placeOf };
