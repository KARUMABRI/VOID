/* Drives real copies of the app from outside (Chrome DevTools Protocol), each
   with its own temporary user data. VOID_EXE tests a packaged build. */
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = process.env.VOID_SHOTS || path.join(os.tmpdir(), 'void-test');
const MODULES = ['net/attachments.js', 'state.js', 'prefs.js', 'entrances.js', 'net/clips.js', 'net/broker.js', 'net/contact.js', 'net/paths.js', 'net/report/journal.js', 'net/report/sampler.js', 'net/report/findings.js', 'net/report/write.js', 'net/pass.js', 'net/proof.js', 'net/room.js', 'net/door.js', 'net/open-room.js', 'net/stream.js', 'net/files.js', 'net/speaker.js', 'net/voice.js', 'net/music.js', 'net/songs.js', 'net/youtube.js', 'net/lyrics.js', 'net/friends.js', 'net/group-data.js', 'net/groups.js', 'net/profile.js', 'net/identity.js', 'net/private.js', 'net/status.js', 'net/react.js', 'net/replay.js', 'views/replay.js', 'net/hours.js', 'views/sounds.js', 'views/ambient.js', 'views/falling.js'];
const PRETEND_MIC = '--use-fake-device-for-media-stream'; // never the real one
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const opened = [];
process.env.VOID_ROUTER ??= 'off'; // never touch the real router

async function open(name, port, { data = fs.mkdtempSync(path.join(os.tmpdir(), 'void-')), command, modules = true, voice = false, flags = [] } = {}) {
  const [exe, ...args] = command ?? (process.env.VOID_EXE ? [process.env.VOID_EXE] : [path.join(ROOT, 'node_modules/electron/dist/electron.exe'), ROOT]);
  const child = spawn(exe, [...args, `--remote-debugging-port=${port}`, `--user-data-dir=${data}`, PRETEND_MIC, ...flags], { stdio: 'ignore' });
  opened.push({ child, data });
  let page;
  for (let i = 0; i < 80 && !page; i++) {
    await sleep(250);
    page = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l.find((x) => x.type === 'page' && x.url.includes('index.html')), () => null);
  }
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => { socket.onopen = r; });
  const waiting = new Map(), listeners = new Map(), problems = [];
  let id = 0;
  socket.onmessage = ({ data: text }) => {
    const m = JSON.parse(text);
    if (waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
    listeners.get(m.method)?.(m.params);
    if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
  };
  const cdp = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); socket.send(JSON.stringify({ id, method, params })); });
  const ev = async (code) => {
    const { result } = await cdp('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true, userGesture: true });
    if (result.exceptionDetails) throw new Error(`${name}: ${result.exceptionDetails.exception?.description ?? result.exceptionDetails.text} in ${code.slice(0, 120)}`);
    return result.result.value;
  };
  const until = async (code, ms = 25000) => {
    const start = Date.now();
    while (Date.now() - start < ms) { if (await ev(`!!(${code})`)) return Date.now() - start; await sleep(100); }
    throw new Error(`${name}: waited too long for ${code}`);
  };
  await cdp('Runtime.enable');
  await until("document.readyState === 'complete' && location.pathname.endsWith('index.html')");
  // A real notification makes Electron point the Start menu shortcut at this copy.
  const quiet = "window.Notification = class {}; localStorage.sounds = '0';"; // and no chimes on this PC
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: quiet });
  await ev(quiet);
  if (modules) {
    await ev(`Promise.all(${JSON.stringify(MODULES.filter((m) => !command || fs.existsSync(path.join(command.at(-1), 'src/ui', m))))}.map((m) => import(new URL(m, location.href).href))).then((all) => { window.T = Object.assign({}, ...all); window.$ = (i) => document.getElementById(i); })`);
    await until("$('my-code').textContent");
    await ev("T.setPref('approve', 'none')"); // door.test.js is about it
    if (!voice) await ev("T.setPref('autoVoice', false)"); // only where the test is about it: the pretend microphone beeps
  }
  return {
    name, ev, until, cdp, on: (method, fn) => listeners.set(method, fn), data, problems, pid: child.pid,
    kill: () => child.kill(),
    close: () => cdp('Page.close'),
    show: (how) => execFileSync('powershell.exe', ['-NoProfile', '-c', `Add-Type -Name W -Namespace N -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);'; [N.W]::ShowWindow((Get-Process -Id ${child.pid}).MainWindowHandle, ${{ minimized: 6, normal: 9 }[how]})`]),
    click: (selector) => ev(`document.querySelector(${JSON.stringify(selector)}).click()`),
    press: (box, label) => ev(`[...document.querySelectorAll(${JSON.stringify(`${box} button`)})].find((b) => b.textContent === ${JSON.stringify(label)}).click()`),
    type: (field, value) => ev(`(() => { const f = $(${JSON.stringify(field)}); f.value = ${JSON.stringify(value)}; f.dispatchEvent(new Event('input')); f.dispatchEvent(new Event('change')); })()`),
    fit: async () => { await until("$('fit').open && $('fit-stage').querySelector('img, video')?.style.width"); await ev("$('fit-ok').click()"); }, // the size and place it suggests
    async shot(file) {
      fs.mkdirSync(OUT, { recursive: true });
      const { result } = await cdp('Page.captureScreenshot');
      fs.writeFileSync(path.join(OUT, `${file}.png`), Buffer.from(result.data, 'base64'));
    },
  };
}

async function createRoom(host, hostName) {
  await host.type('name', hostName);
  await host.click('#create');
  await host.until('T.state.room');
  return host.ev('T.state.room.code');
}
async function joinRoom(guest, guestName, code) {
  await guest.type('name', guestName);
  await guest.type('code', code);
  await guest.click('#enter');
  await guest.until('T.state.room && T.members.size');
}

// The main process, through Node's own inspector.
async function inside(port) {
  const [{ webSocketDebuggerUrl }] = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json());
  const socket = new WebSocket(webSocketDebuggerUrl), waiting = new Map();
  let id = 0;
  await new Promise((r) => { socket.onopen = r; });
  socket.onmessage = ({ data }) => { const m = JSON.parse(data); waiting.get(m.id)?.(m); };
  const run = (code) => new Promise((r) => { waiting.set(++id, ({ result, error }) => r(error ? error.message : result.exceptionDetails?.exception?.description ?? result.result.value)); socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: `(({ app, BrowserWindow, shell, ipcMain }) => { const window = BrowserWindow.getAllWindows()[0]; return ${code}; })(process.mainModule.require('electron'))`, returnByValue: true, includeCommandLineAPI: true } })); });
  return Object.assign(run, { leave: () => socket.close() }); // while connected, Node would wait for it to quit
}

// Runs the steps, reports each, and always closes what was opened.
async function scenario(title, run) {
  let ok = true;
  const step = async (label, fn) => { const note = await fn(); console.log(`  ok  ${title}: ${label}${note === undefined ? '' : ` (${note})`}`); };
  const apps = [];
  try {
    await run({ step, open: async (...a) => { const app = await open(...a); apps.push(app); return app; } });
    const problems = apps.flatMap((a) => a.problems.map((p) => `${a.name}: ${p}`));
    if (problems.length) throw new Error(`errors in the console:\n${problems.join('\n')}`);
  } catch (e) { ok = false; console.log(`FAIL  ${title}: ${e.message}`); }
  opened.forEach(({ child }) => child.kill());
  await sleep(1200);
  for (const { data } of opened) try { fs.rmSync(data, { recursive: true, force: true }); } catch { /* still closing */ }
  process.exit(ok ? 0 : 1);
}
const assert = (value, message) => { if (!value) throw new Error(message); };

module.exports = { open, scenario, inside, createRoom, joinRoom, sleep, assert };
