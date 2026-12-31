/* Keeps the app current with the releases on GitHub: looks now and then,
   downloads while nobody is streaming, and installs when the app closes. */
const { app, ipcMain } = require('electron');

const FIRST = 8000;
const EVERY = 30 * 60000;

module.exports = function updates({ toWindow, isBusy }) {
  const testCopy = app.commandLine.hasSwitch('user-data-dir'); // must never install over the real one
  let ready = null, updater = null, looking = false;

  ipcMain.handle('version', () => app.getVersion());
  ipcMain.handle('update', () => ready);
  ipcMain.handle('update-install', () => { if (ready && !testCopy) updater.quitAndInstall(true, true); });
  if (!app.isPackaged || (testCopy && !process.env.VOID_TRY_UPDATE)) return;

  updater = require('electron-updater').autoUpdater;
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = !testCopy;
  updater.on('error', (e) => console.warn('update', e.message)); // offline, for example: the next look tries again
  updater.on('update-downloaded', ({ version }) => { ready = version; toWindow('update', version); });

  async function look() {
    if (ready || looking || isBusy()) return;
    looking = true;
    try {
      const found = await updater.checkForUpdates();
      if (found?.isUpdateAvailable && !isBusy()) await updater.downloadUpdate();
    } catch { /* already reported by the error event */ }
    looking = false;
  }
  setTimeout(look, FIRST);
  setInterval(look, EVERY);
};
