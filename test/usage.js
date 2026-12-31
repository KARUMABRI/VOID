/* How much the app weighs: node test/usage.js [use|cycles|long]. Not a pass/fail
   test. "use" measures each situation, "cycles" repeats everything 25 times and
   "long" streams for 5 minutes; both look for memory that never comes back. */
const { execFile } = require('child_process');
const path = require('path');
const { scenario, createRoom, joinRoom, sleep } = require('./harness');

const mode = process.argv[2] || 'use';
const port = { use: 9471, cycles: 9473, long: 9475 }[mode];
const measure = (apps, seconds) => new Promise((resolve, reject) => execFile('powershell.exe',
  ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'usage.ps1'), '-Roots', apps.map((a) => a.pid).join('+'), '-Seconds', String(seconds)],
  (e, out) => { if (e) reject(e); else { const r = JSON.parse(out); resolve(apps.map((a) => r[a.pid])); } }));
const animate = "(() => { const d = document.body.appendChild(document.createElement('div')); d.style.cssText = 'position:fixed;z-index:99;left:0;bottom:0;width:60px;height:8px;background:red'; d.animate([{ transform: 'none' }, { transform: 'translateX(600px)' }], { duration: 1500, iterations: Infinity }); })()";
const share = async (a) => {
  await a.click('#share'); await a.until("document.querySelector('#sources button')"); await a.click('#sources button');
  await a.click('#start'); await a.until('T.state.share');
};
const watch = async (b) => {
  await b.until("document.querySelector('.tile .invite .primary')"); await b.click('.tile .invite .primary');
  await b.until("document.querySelector('.tile:not(.preview) video')?.videoWidth > 0");
};
const inside = async (a) => {
  await a.cdp('HeapProfiler.collectGarbage'); await a.cdp('HeapProfiler.collectGarbage');
  const { result } = await a.cdp('Runtime.getHeapUsage');
  const { result: dom } = await a.cdp('Memory.getDOMCounters');
  return `JS ${(result.usedSize / 1048576).toFixed(1)} MB, ${dom.nodes} nós, ${dom.jsEventListeners} eventos`;
};
const text = (r) => `RAM ${r.ramMB} MB (pico ${r.peakMB}), CPU ${r.cpu}%, GPU ${JSON.stringify(r.gpu)}, VRAM ${r.vramMB} MB, ${r.processes} processos`;

scenario(`consumo/${mode}`, async ({ step, open }) => {
  const [a, b] = await Promise.all([open('A', port), open('B', port + 1)]);
  const both = async (label, seconds) => { const [x, y] = await measure([a, b], seconds); await step(label, () => `\n        Ana:  ${text(x)}\n        Beto: ${text(y)}`); };

  if (mode === 'use') { await sleep(9000); await both('parado na tela inicial', 15); }
  await joinRoom(b, 'Beto', await createRoom(a, 'Ana'));
  await a.until('T.members.size === 1');

  if (mode === 'use') {
    await sleep(4000); await both('na sala, sem transmitir', 12);
    await share(a); await b.ev(animate); await sleep(3000); await both('Ana transmite, Beto vê o convite', 12);
    await watch(b); await sleep(6000); await both('Ana transmite 1080p60, Beto assiste', 25);
    await step('imagem', () => b.ev("document.querySelector('.tile .who').textContent"));
    await a.show('minimized'); await sleep(4000); await both('Ana transmite minimizada, Beto assiste', 20);
    await a.show('normal'); await a.click('#share'); await a.until('!T.state.share'); await sleep(8000);
    await a.show('minimized'); await b.show('minimized'); await sleep(5000); await both('minimizados, sem transmitir', 15);
  }

  if (mode === 'cycles') {
    const round = async () => {
      await share(a); await watch(b); await sleep(700);
      for (const v of ['friends', 'profile', 'room']) { await b.click(`#rail [data-view=${v}]`); await sleep(120); }
      await a.click('#share'); await a.until('!T.state.share'); await b.until("!document.querySelector('.tile')");
    };
    for (let i = 0; i < 3; i++) await round(); // warm up
    await sleep(6000);
    const before = [await inside(a), await inside(b)]; await both('antes', 6);
    await step('por dentro, antes', () => before.join(' | '));
    for (let i = 0; i < 25; i++) await round();
    await sleep(8000);
    const after = [await inside(a), await inside(b)]; await both('depois de 25 vezes', 6);
    await step('por dentro, depois', () => after.join(' | '));
    await step('conexões abertas', async () => `${await a.ev('[...T.members.values()].filter((c) => c.out).length')} de vídeo`);
  }

  if (mode === 'long') {
    await share(a); await b.ev(animate); await watch(b); await sleep(15000);
    for (let i = 0; i <= 5; i++) { const s = Date.now(); await both(`minuto ${i}`, 9); if (i < 5) await sleep(60000 - (Date.now() - s)); }
    await step('por dentro', async () => `${await inside(a)} | ${await inside(b)}`);
  }
});
