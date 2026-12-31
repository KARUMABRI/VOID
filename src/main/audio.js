// PC audio: runs audiocap.exe and forwards its raw stream to the window.
const { ipcMain } = require('electron');
const { spawn } = require('child_process');

const DISCORD = 'Discord,DiscordPTB,DiscordCanary,DiscordDevelopment';

module.exports = function audio({ tool, toWindow }) {
  let running = null;

  function stop() {
    const p = running;
    running = null;
    if (p) p.stdin.end(); // the helper exits when stdin closes
  }

  function start(mode, sourceId) {
    stop();
    const hwnd = /^window:(\d+):/.exec(sourceId || '')?.[1];
    const args = mode === 'window' && hwnd
      ? ['--window', hwnd]
      : ['--exclude-names', DISCORD, '--exclude-pid', String(process.pid)];
    const p = spawn(tool('audiocap.exe'), args, { windowsHide: true });
    running = p;
    let rest = Buffer.alloc(0);
    p.stdin.on('error', () => {});
    p.stderr.resume();
    p.stdout.on('data', (chunk) => {
      if (running !== p) return;
      const data = rest.length ? Buffer.concat([rest, chunk]) : chunk;
      const whole = data.length - (data.length % 8); // stereo float32 frames
      rest = Buffer.from(data.subarray(whole));
      if (whole) toWindow('pcm', new Uint8Array(data.subarray(0, whole)));
    });
    const failed = () => {
      if (running !== p) return;
      running = null;
      toWindow('audio-failed');
    };
    p.on('error', failed);
    p.on('exit', failed);
  }

  ipcMain.handle('audio-start', (_e, mode, id) => start(mode, id));
  ipcMain.handle('audio-stop', stop);
  return { stop };
};
