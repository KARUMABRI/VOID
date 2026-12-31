const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { scenario, createRoom, joinRoom, sleep, assert } = require('./harness');

const FOLDER = path.join(os.homedir(), 'Downloads', 'VOID');
const existed = fs.existsSync(FOLDER);
const before = new Set(existed ? fs.readdirSync(FOLDER) : []);
// Real files may arrive here while this runs: only what this test sends is counted, and deleted.
const MINE = /^(Vídeo da Ação|alterado|vazio|ma_l_|nao|meio|conserto|queda)\b.*\.(mp4|bin|txt|exe)$/u;
const received = () => (fs.existsSync(FOLDER) ? fs.readdirSync(FOLDER).filter((f) => !before.has(f) && (MINE.test(f) || f.endsWith('.part'))) : []);
const parts = () => received().filter((f) => f.endsWith('.part')).length;
process.on('exit', () => {
  for (const f of received().filter((n) => MINE.test(n))) try { fs.unlinkSync(path.join(FOLDER, f)); } catch { /* in use */ }
  if (!existed && fs.existsSync(FOLDER) && !fs.readdirSync(FOLDER).length) fs.rmdirSync(FOLDER);
});

const last = '[...T.transfers.values()].at(-1)';
const send = (name, bytes) => `(async () => {
  const u = new Uint8Array(${Math.round(bytes)});
  for (let i = 0; i < u.length; i += 65536) crypto.getRandomValues(u.subarray(i, i + 65536));
  window.sum = T_hex(await crypto.subtle.digest('SHA-256', u));
  T.sendFiles([...T.members.values()][0], [new File([u], ${JSON.stringify(name)})]); })()`;
const MB = 1048576;

scenario('arquivos', async ({ step, open }) => {
  const [a, b] = await Promise.all([open('A', 9421), open('B', 9422)]);
  await a.ev("window.T_hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')");
  await joinRoom(b, 'Beto', await createRoom(a, 'Ana'));
  await a.until('[...T.members.values()][0]?.files');
  const offer = async (name, bytes) => {
    const n = await b.ev('T.transfers.size');
    await a.ev(send(name, bytes));
    await b.until(`T.transfers.size === ${n + 1}`); await sleep(50);
  };
  const finished = () => Promise.all([a, b].map((x) => x.until(`${last}.state === 'done'`, 60000)));

  await step('200 MB chegam idênticos', async () => {
    await offer('Vídeo da Ação.mp4', 200 * MB);
    const t = Date.now();
    await b.press('#transfers', 'Aceitar');
    await b.until(`${last}.bytes > 4e7`); await b.shot('receiving');
    await finished();
    const seconds = (Date.now() - t) / 1000;
    const file = path.join(FOLDER, 'Vídeo da Ação.mp4');
    assert(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') === await a.ev('window.sum'), 'contents differ');
    assert(fs.readFileSync(`${file}:Zone.Identifier`, 'utf8').includes('ZoneId=3'), 'not marked as from the internet');
    return `${seconds.toFixed(1)} s`;
  });
  await step('arquivo alterado no caminho é recusado e apagado', async () => {
    await a.ev("window.realSend = RTCDataChannel.prototype.send; let n = 0; RTCDataChannel.prototype.send = function (d) { if (d instanceof ArrayBuffer && ++n === 20) new Uint8Array(d)[7] ^= 1; return window.realSend.call(this, d); }; undefined");
    await offer('alterado.bin', 3 * MB); await b.press('#transfers', 'Aceitar');
    await Promise.all([a, b].map((x) => x.until(`${last}.state === 'failed'`)));
    await a.ev('RTCDataChannel.prototype.send = window.realSend, undefined'); await sleep(500);
    assert((await b.ev(`${last}.note`)).includes('diferente do original'), await b.ev(`${last}.note`));
    assert(!received().some((f) => f.includes('alterado') || f.endsWith('.part')), 'the bad file was kept');
  });
  await step('nome repetido, vazio e nome perigoso', async () => {
    for (const [name, size] of [['Vídeo da Ação.mp4', 1000], ['vazio.txt', 0], ['..\\..\\Desktop\\ma:l?.exe', 1000]]) { await offer(name, size); await b.press('#transfers', 'Aceitar'); await finished(); }
    const names = received().sort().join('|');
    assert(names === ['Vídeo da Ação (2).mp4', 'Vídeo da Ação.mp4', 'ma_l_.exe', 'vazio.txt'].sort().join('|'), names);
  });
  await step('recusar', async () => { await offer('nao.bin', 1000); await b.press('#transfers', 'Recusar'); await a.until(`${last}.note === 'Beto recusou'`); });
  await step('cancelar dos dois lados', async () => {
    for (const [who, other] of [[b, a], [a, b]]) {
      await offer('meio.bin', 200 * MB); await b.press('#transfers', 'Aceitar');
      await b.until(`${last}.bytes > 1e7`);
      await who.press('#transfers', 'Cancelar');
      await other.until(`${last}.state === 'failed'`); await sleep(500);
      assert(parts() === 0, 'left a partial file');
    }
  });
  await step('conserto da conexão no meio do envio', async () => {
    await offer('conserto.bin', 120 * MB); await b.press('#transfers', 'Aceitar');
    await b.until(`${last}.bytes > 1e7`);
    await a.ev(`${last}.link.offer(true)`);
    await finished();
    assert(crypto.createHash('sha256').update(fs.readFileSync(path.join(FOLDER, 'conserto.bin'))).digest('hex') === await a.ev('window.sum'), 'contents differ');
  });
  await step('queda no meio não deixa restos', async () => {
    await offer('queda.bin', 200 * MB); await b.press('#transfers', 'Aceitar');
    await b.until(`${last}.bytes > 1e7`);
    a.kill();
    await b.until(`${last}.state === 'failed'`, 40000); await sleep(500);
    assert(parts() === 0, 'left a partial file');
  });
});
