/* Keeps the app current with the releases on GitHub: looks now and then or when
   asked, says so as soon as there is one, downloads while nobody is streaming or
   talking, and installs when the app quits, or by itself while only the icon by
   the clock is showing and nobody is in a room. */
const { app, ipcMain, nativeImage } = require('electron');

const FIRST = 8000;
const EVERY = 10 * 60000;
const AFTER_CALL = 5000;
const HIDDEN = Number(process.env.VOID_HIDDEN_WAIT) || 20000; // out of sight for this long, it may restart

// A green dot over VOID's icon in the taskbar.
function makeDot(size = 32) {
  const pixels = Buffer.alloc(size * size * 4), middle = (size - 1) / 2;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const cover = Math.max(0, Math.min(1, size / 2 - 1 - Math.hypot(x - middle, y - middle)));
    [0x59, 0xc7, 0x34, 0xff].forEach((v, i) => { pixels[(y * size + x) * 4 + i] = Math.round(v * cover); }); // blue, green, red, alpha
  }
  return nativeImage.createFromBitmap(pixels, { width: size, height: size });
}

module.exports = function updates({ window, toWindow, isBusy, whenFree, hideNext }) {
  const testCopy = app.commandLine.hasSwitch('user-data-dir'); // must never install over the real one
  const testFeed = testCopy ? process.env.VOID_TRY_UPDATE : null; // a file like app-update.yml
  const status = { step: 'idle', version: null, percent: 0 }; // idle | looking | found | downloading | ready
  const dot = makeDot();
  let marked = false;
  function tell(change) {
    Object.assign(status, change);
    toWindow('update', status);
    const mark = ['found', 'downloading', 'ready'].includes(status.step);
    if (mark === marked || window.isDestroyed()) return;
    marked = mark;
    window.setOverlayIcon(mark ? dot : null, mark ? 'Saiu uma versão nova' : '');
  }
  let updater = null, working = false, settled = false, quiet = null;

  function install(hidden) {
    if (status.step !== 'ready') return;
    if (testCopy) { app.wouldInstall = hidden ? 'hidden' : 'shown'; return; }
    if (hidden) hideNext();
    updater.quitAndInstall(true, true);
  }
  const canHide = () => status.step === 'ready' && settled && !isBusy() && !window.isDestroyed() && !window.isVisible();
  function plan() {
    clearTimeout(quiet);
    if (canHide()) quiet = setTimeout(() => { if (canHide()) install(true); }, HIDDEN);
  }
  window.on('hide', plan);
  window.on('show', plan);
  ipcMain.handle('settled', (_e, on) => { settled = !!on; plan(); }); // in no room, and no file on its way

  // Resolves to what a person who asked should hear: latest, ready, failed or off.
  // During a call it only looks, which is a few bytes, and leaves the download for later.
  async function look(asked) {
    if (!updater) return 'off';
    if (working || !['idle', 'found'].includes(status.step)) return status.step;
    working = true;
    if (status.step === 'idle') tell({ step: 'looking' });
    try {
      const found = await updater.checkForUpdates();
      if (!found?.isUpdateAvailable) { tell({ step: 'idle' }); return 'latest'; }
      tell({ step: 'found', version: found.updateInfo.version });
      if (isBusy() && !asked) return 'found';
      tell({ step: 'downloading', percent: 0 });
      await updater.downloadUpdate();
      tell({ step: 'ready' });
      plan();
      return 'ready';
    } catch (e) { // offline, for example: the next look tries again
      console.warn('update', e.message);
      tell({ step: status.step === 'looking' ? 'idle' : 'found' });
      return 'failed';
    } finally { working = false; }
  }

  ipcMain.handle('version', () => app.getVersion());
  ipcMain.handle('update', () => status);
  ipcMain.handle('update-look', () => look(true));
  ipcMain.handle('update-install', () => install(false));
  if (testCopy ? !testFeed : !app.isPackaged) return;

  updater = require('electron-updater').autoUpdater;
  if (testFeed) { updater.updateConfigPath = testFeed; updater.forceDevUpdateConfig = true; }
  updater.autoDownload = false;
  updater.allowPrerelease = false; // a test version moves on to the next public one
  updater.autoInstallOnAppQuit = !testCopy;
  updater.on('error', () => {}); // look() handles it
  updater.on('download-progress', (p) => {
    const percent = Math.floor(p.percent);
    if (status.step === 'downloading' && percent !== status.percent) tell({ percent });
  });
  setTimeout(look, FIRST);
  setInterval(look, EVERY);
  whenFree(() => setTimeout(() => { if (status.step === 'found' && !isBusy()) look(); }, AFTER_CALL));
};
