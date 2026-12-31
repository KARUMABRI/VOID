const { scenario, createRoom, joinRoom, sleep, assert } = require('./harness');

// Records which chimes start, by a pitch only each one has, without playing them.
const listen = `(() => {
  localStorage.sounds = '1'; $('p-sounds').checked = true; window.heard = [];
  const names = { 659: 'enter', 987: 'coin', 783: 'leave', 2637: 'notice', 587: 'voice' };
  AudioContext.prototype.resume = async () => {};
  AudioContext.prototype.createOscillator = function () {
    const tone = new OscillatorNode(new OfflineAudioContext(1, 1, 48000));
    return { frequency: { set value(hz) { const n = names[Math.floor(hz)]; if (n) heard.push(n); } }, connect: () => ({ connect() {} }), start() {}, stop() {}, tone };
  };
})()`;
const heard = async (app, expected) => {
  await sleep(1600);
  const got = (await app.ev('heard.splice(0).join()')).replaceAll('enter,coin', 'enter');
  assert(got === expected, `${app.name} heard "${got}", expected "${expected}"`);
};

scenario('sons', async ({ step, open }) => {
  const [a, b] = await Promise.all([9431, 9432].map((port, i) => open('AB'[i], port, { voice: true, flags: ['--mute-audio'] })));
  await step('suaves e curtos', async () => {
    assert(await a.ev("['p-call-sound', 'p-group-sound'].map((i) => $(i).value).join()") === 'suave,suave', 'nothing is chosen in the settings');
    const report = JSON.parse(await a.ev(`(async () => { const out = {}; for (const n of ['leave', 'notice', 'update', ...Object.keys(T.ENTRANCES).filter((id) => id !== 'nenhum')]) {
      const c = new OfflineAudioContext(1, 96000, 48000); T.schedule(c, T.SOUNDS[n] ?? T.notesOf(n), 0);
      const d = (await c.startRendering()).getChannelData(0); let peak = 0, end = 0, jump = 0;
      d.forEach((v, i) => { peak = Math.max(peak, Math.abs(v)); if (Math.abs(v) > 0.001) end = i; if (i) jump = Math.max(jump, Math.abs(v - d[i - 1])); });
      out[n] = { peak, seconds: end / 48000, jump }; } return JSON.stringify(out); })()`));
    for (const [n, r] of Object.entries(report)) assert(r.peak > 0.03 && r.peak < 0.2 && r.seconds < (['leave', 'notice', 'suave'].includes(n) ? 0.5 : 1.5) && r.jump < 0.05, `${n}: ${JSON.stringify(r)}`);
    return Object.entries(report).map(([n, r]) => `${n} ${r.seconds.toFixed(2)} s, pico ${Math.round(r.peak * 100)}%`).join('; ');
  });
  await a.ev(listen); await b.ev(listen);
  let code;
  await step('criar a sala', async () => { code = await createRoom(a, 'Ana'); await sleep(2100); await heard(a, 'enter'); });
  await step('alguém entra', async () => { await joinRoom(b, 'Beto', code); await heard(a, 'enter'); await heard(b, 'enter'); });
  await step('sair da voz e voltar tem o próprio som', async () => {
    await b.click('#v-join'); await heard(a, 'voice'); await heard(b, 'voice');
    await b.click('#v-join'); await heard(a, 'voice'); await heard(b, 'voice');
  });
  await step('alguém sai', async () => { await b.click('#leave'); await heard(a, 'leave'); await heard(b, 'leave'); });
  await step('avisos', async () => {
    await a.click('[data-view=friends]'); await Promise.all([a, b].map((x) => x.until('T.reachable()')));
    await b.type('add-code', await a.ev('T.identity.code')); await b.ev("$('add').requestSubmit()");
    await a.until("document.querySelector('#group-requests li')"); await heard(a, 'notice');
    await a.press('#group-requests', 'Aceitar'); await b.until('T.online.size'); await heard(b, 'notice');
  });
  await step('cada um escolhe o som de entrada, e os outros ouvem', async () => {
    await b.ev("$('p-call-sound').value = 'moeda', $('p-call-sound').dispatchEvent(new Event('change'))"); await heard(b, 'coin');
    await a.click('[data-view=room]'); code = await createRoom(a, 'Ana'); await heard(a, 'leave,enter');
    await joinRoom(b, 'Beto', code); await heard(b, 'coin'); await heard(a, 'coin');
    await b.click('#leave'); await heard(a, 'leave'); await heard(b, 'leave');
    await a.ev("T.setPref('entrances', false)"); await joinRoom(b, 'Beto', code); await heard(a, 'enter'); await heard(b, 'coin');
    await b.click('#leave'); await a.click('#leave'); await heard(a, 'leave'); await heard(b, 'leave');
  });
  await step('desligar nas opções', async () => {
    await a.click('#p-sounds'); assert(await a.ev("localStorage.sounds === '0'"), 'not saved');
    await createRoom(a, 'Ana'); await heard(a, '');
  });
});
