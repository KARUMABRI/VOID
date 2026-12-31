// Stands in for Spotify in the tests: two notes, one in each ear, far too quiet
// to be heard, with a title in Windows' media controls. Under 5 seconds, it
// would count as an effect and get no controls.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');

const page = () => {
  const rate = 48000, n = rate * 8, wav = new DataView(new ArrayBuffer(44 + n * 4));
  const word = (at, text) => [...text].forEach((c, i) => wav.setUint8(at + i, c.charCodeAt(0)));
  word(0, 'RIFF'); wav.setUint32(4, 36 + n * 4, true); word(8, 'WAVEfmt '); wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 2, true);
  wav.setUint32(24, rate, true); wav.setUint32(28, rate * 4, true); wav.setUint16(32, 4, true); wav.setUint16(34, 16, true); word(36, 'data'); wav.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) [300, 500].forEach((hz, ear) => wav.setInt16(44 + i * 4 + ear * 2, Math.round(Math.sin(i / rate * hz * 2 * Math.PI) * 100), true));
  const audio = new Audio(URL.createObjectURL(new Blob([wav], { type: 'audio/wav' })));
  audio.loop = true;
  const titles = ['Primeira "faixa"', 'Segunda ação'];
  let at = 0;
  const show = () => { navigator.mediaSession.metadata = new MediaMetadata({ title: titles[at], artist: 'Banda de teste' }); };
  navigator.mediaSession.setActionHandler('nexttrack', () => { at = (at + 1) % 2; show(); });
  navigator.mediaSession.setActionHandler('previoustrack', () => { at = (at + 1) % 2; show(); });
  audio.onplay = show;
  window.open = (song) => { titles.push(song.slice(-4)); at = titles.length - 1; audio.currentTime = 0; show(); }; // as Spotify does with the address of a song
  audio.play();
};
app.setAppUserModelId('VoidMusic');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false });
  await window.loadURL('data:text/html,<title>x</title>');
  window.webContents.executeJavaScript(`(${page})()`, true);
  let last = '';
  setInterval(() => {
    let song = '';
    try { song = fs.readFileSync(process.env.VOID_MUSIC_ASKED, 'utf8'); } catch { return; }
    if (song === last || process.env.VOID_MUSIC_DEAF) return;
    last = song;
    window.webContents.executeJavaScript(`window.open(${JSON.stringify(song)})`);
  }, 150);
});
