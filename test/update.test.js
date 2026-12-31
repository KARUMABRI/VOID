const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { scenario, createRoom, sleep, assert } = require('./harness');

// A stand-in for GitHub on this PC. Test copies download but never install.
const PORT = 9451, CACHE = 'void-teste-atualizacao';
const good = crypto.randomBytes(3e6);
const sha = crypto.createHash('sha512').update(good).digest('base64');
let version = '0.0.1', body = good, broken = false;
const asked = [];
http.createServer((req, res) => {
  asked.push(req.url);
  if (broken) { res.statusCode = 500; res.end(); return; }
  if (req.url.startsWith('/latest.yml')) { res.end(`version: ${version}\nfiles:\n  - url: novo.exe\n    sha512: ${sha}\n    size: ${good.length}\npath: novo.exe\nsha512: ${sha}\nreleaseDate: '2026-12-31T10:00:00.000Z'\n`); return; }
  if (!req.url.startsWith('/novo.exe') || req.url.includes('blockmap')) { res.statusCode = 404; res.end(); return; }
  res.setHeader('content-length', body.length);
  let at = 0;
  const timer = setInterval(() => { res.write(body.subarray(at, at += 1e5)); if (at >= body.length) { clearInterval(timer); res.end(); } }, 80);
}).listen(PORT, '127.0.0.1');
const feed = path.join(os.tmpdir(), `${CACHE}.yml`);
fs.writeFileSync(feed, `provider: generic\nurl: http://127.0.0.1:${PORT}/\nupdaterCacheDirName: ${CACHE}\n`);
process.env.VOID_TRY_UPDATE = feed;
process.on('exit', () => { fs.rmSync(feed, { force: true }); fs.rmSync(path.join(process.env.LOCALAPPDATA, CACHE), { recursive: true, force: true }); });

scenario('atualização', async ({ step, open }) => {
  const a = await open('A', 9441);
  const says = (words) => a.until(`$('toasts').innerText.includes(${JSON.stringify(words)})`);
  const idle = "$('update').className === 'idle'";
  await sleep(6000); await a.until(idle); // past the first look on its own
  await step('já na mais nova', async () => { await a.click('#update'); await says('mais nova'); });
  await step('sem internet', async () => { broken = true; await a.click('#update'); await says('Não consegui falar'); broken = false; await a.until(idle); });
  version = '99.0.0';
  // Counts the chime of a new version, by its first note, without playing it.
  await a.ev("localStorage.sounds = '1', window.heard = 0, AudioContext.prototype.resume = async () => {}, AudioContext.prototype.createOscillator = () => ({ frequency: { set value(hz) { if (hz === T.SOUNDS.update[0][0]) heard++; } }, connect: () => ({ connect() {} }), start() {}, stop() {} }), 0");
  await step('arquivo adulterado recusado', async () => {
    body = Buffer.from(good); body[1e6] ^= 255;
    await a.click('#update'); await a.until("$('update').className === 'downloading'"); await a.until("$('update').className === 'found'"); // still signalling: it is out, and can be tried again
    assert(!await a.ev("$('toasts').innerText.includes('está pronta')"), 'accepted a changed file');
    body = good;
  });
  await step('baixa mostrando a porcentagem', async () => {
    await a.click('#update');
    await a.until("parseInt($('update-label').textContent) > 20"); await a.shot('update-downloading');
    const seen = await a.ev("$('update-label').textContent");
    await says('A versão 99.0.0 está pronta'); await sleep(500); await a.shot('update-ready');
    assert(await a.ev("$('update-label').textContent") === 'Reiniciar para atualizar', 'button did not change');
    return seen;
  });
  await step('um som próprio, uma vez por versão', async () => {
    assert(await a.ev("heard === 1 && localStorage.heardUpdate === '99.0.0'"), `heard ${await a.ev('heard')} times`);
  });
  await step('cópia de teste nunca instala', async () => { await a.click('#update'); await sleep(1000); assert(await a.ev('1') === 1, 'it closed'); });
  const b = await open('B', 9442);
  await b.ev('window.desktop.busy(true)'); // as in a call, before the first look
  await step('durante a transmissão só sinaliza, e baixa quando ela acaba', async () => {
    asked.length = 0;
    await createRoom(b, 'Beto');
    await b.click('#share'); await b.until("document.querySelector('#sources button')"); await b.click('#sources button'); await b.click('#start');
    await b.until('T.state.share'); await b.until("$('update').className === 'found' && $('update').title.includes('99.0.0')");
    await sleep(1500); await b.shot('update-found');
    assert(asked.length && !asked.some((url) => url.includes('novo.exe')), `asked for ${asked}`);
    await b.click('#share'); await b.until("$('update').className === 'ready'");
  });
});
