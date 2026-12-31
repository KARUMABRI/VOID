// Which game is open on this PC, as reported by gamewatch.exe.
const { ipcMain } = require('electron');
const { spawn } = require('child_process');
const readline = require('readline');

module.exports = function games({ tool, toWindow }) {
  let game = null; // { name, since }
  ipcMain.handle('game', () => game);

  const p = spawn(tool('gamewatch.exe'), [], { windowsHide: true }); // exits when our stdin pipe closes
  p.on('error', () => {});
  p.stdin.on('error', () => {});
  p.stderr.resume();
  readline.createInterface({ input: p.stdout }).on('line', (line) => {
    const [name, since] = line.split('\t');
    game = name ? { name, since: Number(since) } : null;
    toWindow('game', game);
  });
};
