const { app, BrowserWindow, clipboard, globalShortcut, ipcMain, powerSaveBlocker, shell } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

require('./data-folder')(app);
const guard = require('./guard'); // before the others

const { store, declare } = require('./store');

const UI = path.join(__dirname, '..', 'ui');
const COLORS = { background: '#14170f', overlay: '#00000000', symbols: '#adadad' }; // the page picks its own colours

const MUTE_KEYS = ['CommandOrControl+Shift+M', 'Alt+M', 'F8', 'F9', 'Insert'];
const CLIP_KEYS = ['Alt+C', 'CommandOrControl+Shift+C', 'F7', 'F10'];

// Direct connections need the real LAN addresses (also makes Radmin/Tailscale work).
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns');
declare();
app.setAppUserModelId('app.telinha.desktop'); // names our notifications

const tool = (exe) => (app.isPackaged ? path.join(process.resourcesPath, exe) : path.join(__dirname, '..', '..', 'bin', exe));

// Set just before an update that arrives in the background, so it stays there.
const QUIET = () => path.join(app.getPath('userData'), 'voltar-escondido');
function comesBackQuietly() {
  try {
    const recent = Date.now() - fs.statSync(QUIET()).mtimeMs < 10 * 60000;
    fs.rmSync(QUIET());
    return recent;
  } catch { return false; }
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1220, height: 780, minWidth: 760, minHeight: 540,
    backgroundColor: COLORS.background,
    title: 'VOID',
    show: !comesBackQuietly(),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: COLORS.overlay, symbolColor: COLORS.symbols, height: 44 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      backgroundThrottling: false, // keep streaming while a game covers the window
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  window.removeMenu();
  window.webContents.setWindowOpenHandler(({ url }) => { // the links in YouTube's player
    if (url.startsWith('https://www.youtube.com/')) shell.openExternal(url);
    return { action: 'deny' };
  });
  // YouTube only plays for those who say who they are; an app does it this way.
  window.webContents.session.webRequest.onBeforeSendHeaders({ urls: ['https://www.youtube-nocookie.com/embed/*'] }, ({ requestHeaders }, go) => go({ requestHeaders: { ...requestHeaders, Referer: 'https://app.telinha.desktop/' } }));
  window.webContents.on('will-navigate', (e) => e.preventDefault());
  window.on('focus', () => window.flashFrame(false));
  return window;
}

function show(window) {
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

// Minimized during a game, the app must keep capturing at full speed.
function steadyClock(on) {
  spawn(tool('steady.exe'), [String(process.pid), on ? 'on' : 'off'], { windowsHide: true, stdio: 'ignore' }).on('error', () => {});
}

// Opens the search for GIFs. It comes with the installer and is not in the repository.
function gifsKey() {
  if (app.commandLine.hasSwitch('user-data-dir') && process.env.VOID_GIFS_KEY !== undefined) return process.env.VOID_GIFS_KEY; // tests
  try {
    const key = fs.readFileSync(app.isPackaged ? path.join(process.resourcesPath, 'gifs.key') : path.join(__dirname, '../../gifs.key'), 'utf8').trim();
    return /^[\w-]{8,200}$/.test(key) ? key : '';
  } catch { return ''; }
}

function handleWindowRequests(window) {
  let blocker = null, busy = false;
  const free = [];
  ipcMain.handle('copy', (_e, text) => clipboard.writeText(String(text)));
  ipcMain.handle('gifs-key', gifsKey);
  ipcMain.handle('open-link', (_e, url) => { if (/^https?:\/\/[^\s]+$/i.test(url) && URL.canParse(url)) shell.openExternal(url); });
  ipcMain.handle('attention', () => { if (!window.isFocused()) window.flashFrame(true); });
  ipcMain.handle('show-window', () => show(window));
  ipcMain.handle('sharing', (_e, on) => {
    steadyClock(!!on);
    if (on && blocker === null) blocker = powerSaveBlocker.start('prevent-display-sleep');
    if (!on && blocker !== null) { powerSaveBlocker.stop(blocker); blocker = null; }
  });
  const held = {}; // which key each one has
  function hold(what, allowed, key) {
    if (held[what]) globalShortcut.unregister(held[what]);
    held[what] = null;
    if (!allowed.includes(key) || globalShortcut.isRegistered(key) || !globalShortcut.register(key, () => window.webContents.send(what))) return false;
    held[what] = key;
    return true;
  }
  ipcMain.handle('mute-key', (_e, key) => { // works inside games too; only while in the voice chat
    return hold('mute-key', MUTE_KEYS, key);
  });
  ipcMain.handle('clip-key', (_e, key) => hold('clip-key', CLIP_KEYS, key)); // only while there is something to save
  ipcMain.handle('busy', (_e, on) => {
    const was = busy;
    busy = !!on;
    if (was && !busy) free.forEach((fn) => fn());
  });
  return { isBusy: () => busy, whenFree: (fn) => free.push(fn) };
}

// One copy per user: opening it again brings the first one forward.
if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(() => {
  guard();
  const window = createWindow();
  const toWindow = (channel, ...data) => { if (!window.isDestroyed()) window.webContents.send(channel, ...data); };
  const context = { window, toWindow, tool };

  const { isBusy, whenFree } = handleWindowRequests(window);
  require('./capture')(context);
  store();
  require('./files')(context);
  const audio = require('./audio')(context);
  const music = require('./music')({ ...context, audio });
  require('./games')(context);
  require('./usage')(context);
  require('./router')(app);
  require('./tray')({ window, show, isBusy });
  require('./updates')({ ...context, isBusy, whenFree, hideNext: () => fs.writeFileSync(QUIET(), '') });

  app.on('second-instance', () => show(window));
  app.on('window-all-closed', () => { music.stop(); audio.stop(); app.quit(); });
  window.loadFile(path.join(UI, 'index.html'));
});
