// Sound from other programs: runs audiocap.exe and forwards its raw stream to
// the window. "pc" goes with a shared screen, "music" into the voice chat.
const { ipcMain } = require('electron');
const { spawn } = require('child_process');

const DISCORD = 'Discord,DiscordPTB,DiscordCanary,DiscordDevelopment';
const MUSIC = process.env.VOID_MUSIC_APP || 'Spotify';

module.exports = function audio({ tool, toWindow }) {
  const running = new Map(); // 'pc' | 'music' -> process

  // While the music goes to everyone by itself, the PC's sound must not repeat it.
  const leftOut = () => (running.has('music') ? `${DISCORD},${MUSIC}` : DISCORD);
  const tellPc = () => running.get('pc')?.stdin.write(`exclude ${leftOut()}\n`);

  function stop(name) {
    const p = running.get(name);
    running.delete(name);
    if (p) p.stdin.end(); // the helper exits when stdin closes
    if (name === 'music') tellPc();
  }

  function start(name, args) {
    stop(name);
    const p = spawn(tool('audiocap.exe'), args, { windowsHide: true });
    running.set(name, p);
    let rest = Buffer.alloc(0);
    p.stdin.on('error', () => {});
    p.stderr.resume();
    p.stdout.on('data', (chunk) => {
      if (running.get(name) !== p) return;
      const data = rest.length ? Buffer.concat([rest, chunk]) : chunk;
      const whole = data.length - (data.length % 8); // stereo float32 frames
      rest = Buffer.from(data.subarray(whole));
      if (whole) toWindow('pcm', name, new Uint8Array(data.subarray(0, whole)));
    });
    const failed = () => {
      if (running.get(name) !== p) return;
      running.delete(name);
      toWindow('audio-failed', name);
    };
    p.on('error', failed);
    p.on('exit', failed);
    if (name === 'music') tellPc();
  }

  function startPc(mode, sourceId) {
    const hwnd = /^window:(\d+):/.exec(sourceId || '')?.[1];
    start('pc', mode === 'window' && hwnd ? ['--window', hwnd] : ['--exclude-names', leftOut(), '--exclude-pid', String(process.pid)]);
  }

  ipcMain.handle('audio-start', (_e, mode, id) => startPc(mode, id));
  ipcMain.handle('audio-stop', () => stop('pc'));
  return { startMusic: () => start('music', ['--only-names', MUSIC]), stopMusic: () => stop('music'), stop: () => { stop('pc'); stop('music'); } };
};
module.exports.MUSIC = MUSIC;
