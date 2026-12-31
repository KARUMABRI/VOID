// The report people send when something goes wrong: does it say what happened, and why?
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

// Facts as the app gathers them, all fine, to spoil one at a time.
const many = (n, s) => Array.from({ length: n }, (_, i) => ({ at: 1e12 + i * 2000, ...s }));
const show = (more, n = 60) => ({ kind: 'show', seat: 1, live: true, samples: many(n, { captured: 60, sent: 60, mbps: 6, work: 6, loss: 0, ping: 20, limit: 'none', by: 'MediaFoundationVideoEncodeAccelerator', card: true, ...more }) });
const watch = (more) => ({ kind: 'watch', seat: 1, live: true, samples: many(60, { shown: 60, dropped: 0, frozen: 0, still: 0, loss: 0, ping: 20, ...more }) });
const voice = (more) => ({ kind: 'voice', seat: 1, live: true, samples: many(60, { wait: 40, patched: 0, loss: 0, ping: 20, ...more }) });
const fine = () => ({
  every: 2, errors: 0, repairs: 0, crashes: [], history: many(12, { cpu: 30, card: { threeD: 40 } }), tracks: [show()], share: { fps: 60 }, voice: null,
  now: { cpu: { load: 30 }, card: { threeD: 40, encoder: 'enabled' }, memory: { total: 16, free: 8 }, battery: false },
  attempts: [{ state: 'open', theirs: 4 }], network: { kind: 'easy', broker: true },
});
const CASES = [
  ['nada', {}, null],
  ['captura lenta com o PC folgado', { tracks: [show({ captured: 42, sent: 42 })] }, /entregou 42 dos 60.*não é a internet.*não estava no limite/],
  ['captura lenta com a placa cheia', { tracks: [show({ captured: 42, sent: 42 })], history: many(12, { cpu: 30, card: { threeD: 98 } }) }, /placa de vídeo ficou em 98%/],
  ['internet fraca', { tracks: [show({ sent: 30, limit: 'bandwidth' })] }, /só 30 saíram.*internet não deu conta/],
  ['codificar pesado', { tracks: [show({ sent: 40, limit: 'cpu', work: 22 })] }, /Codificar o vídeo pesou demais/],
  ['vídeo pelo processador', { tracks: [show({ by: 'OpenH264', card: false })] }, /codificado pelo processador/],
  ['perda', { tracks: [voice({ loss: 6, patched: 5 })] }, /voz da pessoa 2 chegou com falhas/],
  ['travadas', { tracks: [watch({ still: 0.3, frozen: 1 })] }, /ficou travada por 18 s em 120 s/],
  ['sem ligação', { tracks: [], attempts: [{ state: 'failed', theirs: 0 }, { state: 'failed', theirs: 0 }] }, /As 2 tentativas.*não mandou nenhum caminho/],
  ['caminhos que não passam', { tracks: [], attempts: [{ state: 'failed', theirs: 3 }] }, /A única tentativa.*nenhum passou/],
  ['memória cheia', { now: { ...fine().now, memory: { total: 16, free: 1 } } }, /memória do PC está em 94%/],
  ['microfone mudo no aparelho', { voice: { silent: false, open: 60, peak: 0 } }, /não vem som nenhum/],
  ['quem fechou o microfone não é problema', { voice: { silent: true, open: 60, peak: 0 } }, null],
];

scenario('relatório', async ({ step, open }) => {
  const [a, b] = await Promise.all([open('A', 9591, { command, voice: true, flags: ['--mute-audio'] }), open('B', 9592, { command, voice: true, flags: ['--mute-audio'] })]);

  await step('acha a causa de cada problema, e não inventa nenhum', async () => {
    for (const [name, change, expected] of CASES) {
      const { problems, limits } = JSON.parse(await a.ev(`JSON.stringify(T.findings(${JSON.stringify({ ...fine(), ...change })}))`));
      if (expected) assert(problems.some((p) => expected.test(p)), `${name}: ${JSON.stringify(problems)}`);
      else assert(!problems.length && !limits, `${name}: ${JSON.stringify([problems, limits])}`);
    }
    const early = JSON.parse(await a.ev(`JSON.stringify(T.findings(${JSON.stringify({ ...fine(), tracks: [show({}, 4)] })}))`));
    assert(/só 8 s/.test(early.limits), early.limits);
    return `${CASES.length} situações`;
  });

  const code = await createRoom(a, 'Ana');
  await joinRoom(b, 'Beto', code);
  await a.click('#share'); await a.until("document.querySelector('#sources button')");
  await a.click('#sources button'); await a.click('#start'); await a.until('T.state.share');
  await b.until("document.querySelector('.tile .invite .primary')"); await b.click('.tile .invite .primary');
  await b.until("document.querySelector('.tile:not(.preview) video')?.videoWidth > 0");
  // A failure that quotes something private, and one the app got around.
  await a.ev("setTimeout(() => { const f = () => { throw new TypeError('Ana disse 192.168.0.7'); }; f(); }, 0), console.warn('gifs', new Error('Beto 10.0.0.1')), 0");
  await sleep(12500);

  await step('conta como estão o PC, a tela, a voz e a conexão', async () => {
    const [mine, theirs] = await Promise.all([a, b].map(report));
    const has = (text, pattern) => assert(new RegExp(pattern).test(text), `missing ${pattern} in:\n${text}`);
    for (const text of [mine, theirs]) {
      for (const title of ['RESUMO', 'DESEMPENHO', 'TRANSMISSÃO', 'VOZ', 'MINUTO A MINUTO', 'CONEXÃO', 'ACONTECIMENTOS', 'AJUSTES']) has(text, `\n\n${title}\n`);
      has(text, `VOID: ${NUMBER}% do processador, ${NUMBER} MB de memória`);
      has(text, `VOID por partes: .*principal ${NUMBER}%`);
      has(text, `PC: processador ${NUMBER}% \\(.+ núcleos lógicos\\), memória ${NUMBER} GB de ${NUMBER} GB`);
      has(text, `Placa de vídeo: ${NUMBER}% em jogos e janelas \\(VOID ${NUMBER}%`);
      has(text, 'driver [\\d.]+; codificar pela placa: (sim|não)');
      has(text, `Nos últimos ${NUMBER} min: processador ${NUMBER}%`);
      has(text, `Voz com a pessoa \\d, últimos ${NUMBER} s: espera de ${NUMBER} ms`);
      has(text, 'caminho (dentro da mesma rede|pela internet .+), UDP');
      has(text, 'Internet: (Boa|Difícil|Bloqueada)');
      has(text, 'LIGOU');
      assert(!/undefined|NaN|null|\[object/.test(text), text);
    }
    has(mine, `Mostrando a tela para a pessoa 2, últimos ${NUMBER} s: capturei ${NUMBER} fps \\(mínimo ${NUMBER}\\)`);
    has(mine, 'comecei a mostrar a tela inteira em 1080p a 60 fps');
    has(mine, 'erro no app: TypeError'); has(mine, 'falha contornada: gifs \\(Error'); has(mine, 'O VOID teve um erro interno');
    has(theirs, 'Assistindo a tela da pessoa 1'); has(theirs, 'assistindo: pessoa 1');
    for (const text of [mine, theirs]) for (const secret of ['Ana', 'Beto', code, ...(await Promise.all([a, b].map((x) => x.ev('T.identity.code'))))]) assert(!text.includes(secret), `the report gives away ${secret}`);
    for (const text of [mine, theirs]) assert(!/\b\d{1,3}(\.\d{1,3}){3}\b/.test(text.replace(/driver [\d.]+|\(10\.[\d.]+\)/g, '')), 'the report gives away an address');
    fs.mkdirSync(path.join(require('os').tmpdir(), 'void-test'), { recursive: true });
    [mine, theirs].forEach((text, i) => fs.writeFileSync(path.join(require('os').tmpdir(), 'void-test', `relatorio-${i + 1}.txt`), text));
  });
  a.problems.length = 0; // the one thrown on purpose
  await a.ev("$('n-copy').scrollIntoView({ block: 'end' })"); await sleep(400); await a.shot('ajustes-relatorio');
  await a.ev("$('v-in').scrollIntoView({ block: 'center' })"); await sleep(400); await a.shot('ajustes-voz');
});
