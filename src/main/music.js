// Spotify in the voice chat: its sound (audio.js), what is playing, and the
// play, pause, next and previous buttons, all through Windows. No Spotify
// account or password ever passes through here.
const { ipcMain, shell } = require('electron');
const { spawn } = require('child_process');
const { MUSIC } = require('./audio');

const ORDERS = ['toggle', 'next', 'previous'];

module.exports = function music({ tool, toWindow, audio }) {
  let watcher = null;

  function stop() {
    audio.stopMusic();
    watcher?.stdin.end();
    watcher = null;
  }

  function start() {
    stop();
    audio.startMusic();
    const p = watcher = spawn(tool('nowplaying.exe'), [MUSIC], { windowsHide: true });
    let rest = '';
    p.on('error', () => {}); // the sound works without it
    p.stdin.on('error', () => {});
    p.stderr.resume();
    p.stdout.setEncoding('utf8').on('data', (text) => {
      const lines = (rest + text).split(/\r?\n/);
      rest = lines.pop();
      if (watcher === p) for (const line of lines) try { toWindow('music', JSON.parse(line)); } catch { /* half a line */ }
    });
  }

  ipcMain.handle('music-start', start);
  ipcMain.handle('music-stop', stop);
  ipcMain.handle('music-order', (_e, order) => { if (ORDERS.includes(order)) watcher?.stdin.write(`${order}\n`); });
  ipcMain.handle('music-open', () => { if (!process.env.VOID_MUSIC_APP) return shell.openExternal('spotify:').then(() => true, () => false); return true; });
  return { stop };
};
