// A line that takes long to open must still open: 2.0 to 2.4.6 gave up after 15 s.
const { scenario, sleep, assert } = require('./harness');

const slow = (seconds) => `(() => { const add = RTCPeerConnection.prototype.addIceCandidate; RTCPeerConnection.prototype.addIceCandidate = function (c) { return new Promise((ok) => setTimeout(ok, ${seconds * 1000})).then(() => (this.signalingState === 'closed' ? undefined : add.call(this, c))); }; })()`;

scenario('ligação demorada', async ({ step, open }) => {
  const [a, b] = await Promise.all([open('A', 9561), open('B', 9562)]);
  await a.type('name', 'Ana'); await b.type('name', 'Beto');
  await Promise.all([a, b].map((x) => x.until('T.reachable()')));
  for (const x of [a, b]) await x.ev(slow(18));

  await step('entra na sala mesmo levando 18 s', async () => {
    await a.click('#create'); await a.until('T.state.room');
    await b.type('code', await a.ev('T.state.room.code')); await b.click('#enter');
    const ms = await Promise.all([a, b].map((x) => x.until('T.members.size === 1', 30000)));
    return `${(Math.max(...ms) / 1000).toFixed(1)} s`;
  });
  await step('fica ligado, sem tentativas sobrando', async () => {
    await sleep(5000);
    assert(await a.ev('T.members.size') === 1 && await b.ev('T.members.size') === 1, 'dropped');
    assert(await b.ev("!T.reportLines().some((l) => l.includes(': tentando;'))"), await b.ev("T.reportLines().join('\\n')"));
  });
  await step('relatório diz o que houve, sem endereços nem nomes', async () => {
    await b.click('[data-view=settings]'); await b.until("['Boa', 'Difícil', 'Bloqueada'].includes($('n-result').textContent)");
    await b.ev("$('n-copy').scrollIntoView({ block: 'center' })"); await sleep(300); await b.shot('report');
    const text = await b.ev("T.reportLines().join('\\n')");
    assert(/sala, eu chamei: LIGOU \(\d+,\d s\); caminhos meus \d+ de casa/.test(text), text);
    assert(!text.includes('estado ?'), text);
    assert(!/\d+\.\d+\.\d+\.\d+|Ana|Beto/.test(text) && !text.includes(await a.ev('T.state.room.code')), `too much: ${text}`);
    console.log(text.split('\n').map((l) => `        ${l}`).join('\n'));
  });
});
