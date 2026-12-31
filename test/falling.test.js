// Light, water and snow behind the app: each lands in its own way, and none runs when it shouldn't.
const { scenario, sleep, assert } = require('./harness');

const G = '[...T.groups.values()][0]';
const now = async (x) => JSON.parse(await x.ev('JSON.stringify(T.falling())'));
const pick = (x, i) => x.ev(`document.querySelectorAll('#s-falling input')[${i}].click()`);
// How long each picture takes to draw, in ms: the slowest of ten and the usual one.
const cost = `(async () => { const real = requestAnimationFrame, times = []; window.requestAnimationFrame = (fn) => real((t) => { const a = performance.now(); fn(t); times.push(performance.now() - a); }); await new Promise((r) => setTimeout(r, 4000)); window.requestAnimationFrame = real; const s = times.filter((t) => t > 0.05).sort((x, y) => x - y); return JSON.stringify([s[s.length >> 1], s[Math.floor(s.length * .95)], s.length / 4]); })()`;

scenario('animação de fundo', async ({ step, open }) => {
  const a = await open('A', 9721);
  await a.ev('window.focused = true, document.hasFocus = () => focused, 0');
  await a.type('name', 'Ana'); await a.until('T.reachable()');
  await a.ev("T.createGroup('Turma').then(() => 0)");
  for (const text of ['Alguém joga hoje?', 'Bora, chego em dez minutos', 'Levo o mapa novo que o Beto fez, ele tem três fases e um chefe no final', 'Fechou']) await a.ev(`T.say(${G}, '${text}').then(() => 0)`);

  await step('começa desligada', async () => { await sleep(500); const f = await now(a); assert(!f.running && !f.bits && await a.ev("$('falling').hidden"), 'running'); });
  const costs = {};
  const see = async (name, index, ready) => {
    await a.click('[data-view=settings]'); await pick(a, index); await a.ev("document.querySelector('#rail-groups button').click()");
    await a.until("T.state.view === 'group' && document.querySelectorAll('#g-messages p').length >= 4"); await a.until(ready, 50000); await a.shot(`falling-${name}`);
    costs[name] = JSON.parse(await a.ev(cost));
  };
  await step('luz: quica e se apaga', async () => { await see('light', 1, 'T.falling().bounced >= 3 && T.falling().rings'); await a.ev('window.most = 0, 0'); await a.until('(() => { const n = T.falling().bounced; most = Math.max(most, n); return n < most; })()'); });
  await step('água: respinga e escorre pelas mensagens', async () => see('water', 2, 'T.falling().running_down >= 1 && T.falling().splashes >= 3'));
  await step('neve: acumula nas mensagens e no chão, e derrete', async () => {
    await see('snow', 3, 'T.falling().piles.some((h) => h > 3) && T.falling().floor > 2');
    const f = await now(a); assert(f.piles.every((h) => h <= 9.01) && f.floor <= 20.01, `too high: ${f.piles}, ${f.floor}`);
    await a.ev("T.prefs.falling = 'light', 0"); await sleep(400); const before = await now(a); await sleep(3000); const after = await now(a); // no more snow
    assert(after.floor < before.floor && after.piles.length <= before.piles.length, `did not melt: ${before.floor} to ${after.floor}`); await a.ev("T.prefs.falling = 'snow', 0");
    await a.click('[data-view=settings]'); await a.ev("$('s-falling').scrollIntoView({ block: 'center' })"); await sleep(3500); await a.shot('falling-settings');
  });
  await step('leve, e para quando outro programa está na frente', async () => {
    for (const [name, [usual, slow]] of Object.entries(costs)) assert(usual < 4 && slow < 9, `${name}: ${usual} ms, ${slow} ms`);
    await a.ev("focused = false, dispatchEvent(new Event('blur'))"); await sleep(200); assert(!(await now(a)).running && await a.ev("$('falling').hidden"), 'still running');
    await a.ev("focused = true, dispatchEvent(new Event('focus'))"); assert((await now(a)).running, 'did not come back');
    await pick(a, 0); await sleep(200); const f = await now(a); assert(!f.running && !f.bits && !f.floor, 'did not turn off');
    return Object.entries(costs).map(([n, [usual, slow, fps]]) => `${n}: ${usual.toFixed(1)} ms por quadro, ${slow.toFixed(1)} nos piores, ${Math.round(fps)} por segundo`).join('; ');
  });
});
