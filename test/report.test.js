// The report people send when something goes wrong: does it say what happened?
const fs = require('fs');
const path = require('path');
const { scenario, createRoom, joinRoom, sleep, assert } = require('./harness');

const command = [path.join(__dirname, '..', 'node_modules/electron/dist/electron.exe'), '-r', path.join(__dirname, 'keep-clipboard.js'), path.join(__dirname, '..')];
const NUMBER = '[\\d.,]+';

async function report(app) {
  const file = path.join(app.data, 'copied.txt');
  await app.click('[data-view=settings]');
  await app.click('#n-copy');
  await app.until("$('n-copy').textContent === 'Copiado'", 20000);
  return fs.readFileSync(file, 'utf8');
}

scenario('relatório', async ({ step, open }) => {
  const [a, b] = await Promise.all([open('A', 9591, { command, voice: true, flags: ['--mute-audio'] }), open('B', 9592, { command, voice: true, flags: ['--mute-audio'] })]);
  const code = await createRoom(a, 'Ana');
  await joinRoom(b, 'Beto', code);
  await a.click('#share'); await a.until("document.querySelector('#sources button')");
  await a.click('#sources button'); await a.click('#start'); await a.until('T.state.share');
  await b.until("document.querySelector('.tile .invite .primary')"); await b.click('.tile .invite .primary');
  await b.until("document.querySelector('.tile:not(.preview) video')?.videoWidth > 0");
  await sleep(9000);

  await step('conta como estão o PC, a tela, a voz e a conexão', async () => {
    const [mine, theirs] = await Promise.all([a, b].map(report));
    const has = (text, pattern) => assert(new RegExp(pattern).test(text), `missing ${pattern} in:\n${text}`);
    for (const text of [mine, theirs]) {
      has(text, `VOID: ${NUMBER}% do processador, ${NUMBER} MB de memória`);
      has(text, `PC: processador ${NUMBER}% \\(.+ núcleos lógicos\\), memória ${NUMBER} GB de ${NUMBER} GB`);
      has(text, 'Placa de vídeo: .+codificar pela placa: (sim|não)');
      has(text, `Voz com a pessoa \\d, últimos ${NUMBER} s: espera de ${NUMBER} ms`);
      has(text, 'Internet: (Boa|Difícil|Bloqueada)');
      has(text, 'LIGOU');
    }
    has(mine, `Mostrando a tela para a pessoa 2, últimos ${NUMBER} s: capturei ${NUMBER} fps \\(mínimo ${NUMBER}\\)`);
    has(theirs, "Assistindo a tela da pessoa 1");
    for (const text of [mine, theirs]) for (const secret of ['Ana', 'Beto', code, ...(await Promise.all([a, b].map((x) => x.ev('T.identity.code'))))]) assert(!text.includes(secret), `the report gives away ${secret}`);
    for (const text of [mine, theirs]) assert(!/\b\d{1,3}(\.\d{1,3}){3}\b/.test(text.replace(/Windows [\d.]+/, '')), 'the report gives away an address');
    console.log(mine.split('\n').map((l) => `        ${l}`).join('\n'));
    console.log(theirs.split('\n').filter((l) => l.startsWith('Assistindo')).map((l) => `        ${l}`).join('\n'));
  });
  await a.ev("$('n-copy').scrollIntoView({ block: 'end' })"); await sleep(400); await a.shot('ajustes-relatorio');
  await a.ev("$('v-in').scrollIntoView({ block: 'center' })"); await sleep(400); await a.shot('ajustes-voz');
});
