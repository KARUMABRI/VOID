// Closing the window keeps VOID by the clock; "Fechar" there quits; and an update
// that arrives meanwhile goes in by itself, but never during a room.
process.env.VOID_TRAY = 'on';
process.env.VOID_HIDDEN_WAIT = '1500';
const crypto = require('crypto');
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { scenario, createRoom, sleep, assert } = require('./harness');

const CACHE = 'void-teste-bandeja', file = crypto.randomBytes(2e5), sha = crypto.createHash('sha512').update(file).digest('base64');
http.createServer((req, res) => res.end(req.url.startsWith('/latest.yml') ? `version: 99.0.0\nfiles:\n  - url: novo.exe\n    sha512: ${sha}\n    size: ${file.length}\npath: novo.exe\nsha512: ${sha}\nreleaseDate: '2026-12-31T10:00:00.000Z'\n` : file)).listen(9452, '127.0.0.1');
const feed = path.join(os.tmpdir(), `${CACHE}.yml`);
fs.writeFileSync(feed, `provider: generic\nurl: http://127.0.0.1:9452/\nupdaterCacheDirName: ${CACHE}\n`);
process.on('exit', () => { fs.rmSync(feed, { force: true }); fs.rmSync(path.join(process.env.LOCALAPPDATA, CACHE), { recursive: true, force: true }); });

// The main process, through Node's own inspector.
async function inside(port) {
  const [{ webSocketDebuggerUrl }] = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json());
  const socket = new WebSocket(webSocketDebuggerUrl), waiting = new Map();
  let id = 0;
  await new Promise((r) => { socket.onopen = r; });
  socket.onmessage = ({ data }) => { const m = JSON.parse(data); waiting.get(m.id)?.(m); };
  const run = (code) => new Promise((r) => { waiting.set(++id, ({ result, error }) => r(error ? error.message : result.exceptionDetails?.exception?.description ?? result.result.value)); socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: `(({ app, BrowserWindow }) => { const window = BrowserWindow.getAllWindows()[0]; return ${code}; })(process.mainModule.require('electron'))`, returnByValue: true, includeCommandLineAPI: true } })); });
  return Object.assign(run, { leave: () => socket.close() }); // while connected, Node would wait for it to quit
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const until = async (fn, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await fn()) return; throw new Error(`waited too long for ${fn}`); };

scenario('segundo plano', async ({ step, open }) => {
  const a = await open('A', 9731, { flags: ['--inspect=9732'] }), main = await inside(9732);
  await a.type('name', 'Ana'); await a.until('T.reachable()');
  await step('fechar a janela só a esconde', async () => {
    assert(await main('window.isVisible()') === true, 'it did not start on screen');
    execFileSync('powershell.exe', ['-NoProfile', '-c', `[void](Get-Process -Id ${a.pid}).CloseMainWindow()`]); await until(async () => await main('window.isVisible()') === false); await sleep(1000);
    assert(alive(a.pid) && await a.ev('T.reachable()'), 'it went offline');
  });
  await step('volta pelo ícone, pelo menu e abrindo o VOID de novo', async () => {
    for (const how of ["app.inTray.icon.emit('click')", "app.inTray.menu.getMenuItemById('open').click()", null]) {
      if (how) await main(`(${how}, 1)`);
      else { const [exe, ...args] = process.env.VOID_EXE ? [process.env.VOID_EXE] : [path.join(__dirname, '../node_modules/electron/dist/electron.exe'), path.join(__dirname, '..')]; spawn(exe, [...args, `--user-data-dir=${a.data}`], { stdio: 'ignore' }); }
      await until(async () => await main('window.isVisible()') === true); await main('(window.close(), 1)'); await until(async () => await main('window.isVisible()') === false);
    }
  });
  await step('"Fechar" no botão direito sai de vez', async () => {
    assert(await main("app.inTray.menu.items.map((i) => i.label).join()") === 'Abrir o VOID,,Fechar', 'another menu');
    await main("(setTimeout(() => app.inTray.menu.getMenuItemById('quit').click(), 500), 1)"); main.leave(); await until(() => !alive(a.pid));
  });
  await step('em segundo plano a versão nova entra sozinha, menos dentro de uma sala', async () => {
    process.env.VOID_TRY_UPDATE = feed;
    const b = await open('B', 9733, { flags: ['--inspect=9734'] }), inB = await inside(9734);
    await createRoom(b, 'Beto'); await b.until("$('update').className === 'ready'", 40000);
    await inB('(window.close(), 1)'); await sleep(3500); assert(await inB("app.wouldInstall ?? 'no'") === 'no', 'it would leave the room');
    await inB('(window.show(), 1)'); await b.click('#leave'); await sleep(3000); assert(await inB("app.wouldInstall ?? 'no'") === 'no', 'it would restart in front of the person');
    await inB('(window.close(), 1)'); await until(async () => await inB("app.wouldInstall ?? 'no'") === 'hidden');
  });
  await step('depois de se atualizar escondido, volta escondido, uma vez', async () => {
    delete process.env.VOID_TRY_UPDATE;
    const data = fs.mkdtempSync(path.join(os.tmpdir(), 'void-')); fs.writeFileSync(path.join(data, 'voltar-escondido'), '');
    const c = await open('C', 9735, { data, flags: ['--inspect=9736'] }), inC = await inside(9736);
    assert(await inC('window.isVisible()') === false && !fs.existsSync(path.join(data, 'voltar-escondido')), 'came back on top of everything');
    await c.type('name', 'Caio'); await c.until('T.reachable()');
  });
});
