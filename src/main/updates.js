/* Keeps the app current with the releases on GitHub: looks now and then or when
   asked, downloads while nobody is streaming, and installs when the app closes. */
const { app, ipcMain } = require('electron');

const FIRST = 8000;
const EVERY = 30 * 60000;

module.exports = function updates({ toWindow, isBusy }) {
  const testCopy = app.commandLine.hasSwitch('user-data-dir'); // must never install over the real one
  const testFeed = testCopy ? process.env.VOID_TRY_UPDATE : null; // a file like app-update.yml
  const status = { step: 'idle', version: null, percent: 0 }; // idle | looking | downloading | ready
  const tell = (change) => { Object.assign(status, change); toWindow('update', status); };
  let updater = null;

  // Resolves to what a person who asked should hear: latest, ready, failed or off.
  async function look(asked) {
    if (!updater) return 'off';
    if (status.step !== 'idle' || (isBusy() && !asked)) return status.step;
    tell({ step: 'looking' });
    try {
      const found = await updater.checkForUpdates();
      if (!found?.isUpdateAvailable) { tell({ step: 'idle' }); return 'latest'; }
      if (isBusy() && !asked) { tell({ step: 'idle' }); return 'idle'; }
      tell({ step: 'downloading', version: found.updateInfo.version, percent: 0 });
      await updater.downloadUpdate();
      tell({ step: 'ready' });
      return 'ready';
    } catch (e) { // offline, for example: the next look tries again
      console.warn('update', e.message);
      tell({ step: 'idle' });
      return 'failed';
    }
  }

  ipcMain.handle('version', () => app.getVersion());
  ipcMain.handle('update', () => status);
  ipcMain.handle('update-look', () => look(true));
  ipcMain.handle('update-install', () => { if (status.step === 'ready' && !testCopy) updater.quitAndInstall(true, true); });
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
};
