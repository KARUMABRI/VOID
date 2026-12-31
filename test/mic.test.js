// Choosing the microphone, having none, and trying it out in the settings.
const { scenario, createRoom, joinRoom, sleep, assert } = require('./harness');
const { flags, quiet, person, linked, loudness } = require('./pretend-mic');

scenario('microfone', async ({ step, open }) => {
  const [a, b] = await Promise.all([['A', 9584], ['B', 9585]].map(([n, p]) => open(n, p, { voice: true, flags })));
  await Promise.all([a, b].map(quiet));
  await joinRoom(b, 'Beto', await createRoom(a, 'Ana'));
  await Promise.all([a, b].map((x) => x.until(linked(1))));

  await step('os botões ficam embaixo do nome, também com a aba recolhida', async () => {
    const under = () => a.ev("(() => { const box = (id) => $(id).getBoundingClientRect(), rail = box('rail'); return ['v-mic', 'v-mic-pick', 'v-deaf', 'v-deaf-pick', 'v-mix'].every((id) => box(id).top >= box('rail-me').bottom && box(id).left >= rail.left && box(id).right <= rail.right && box(id).bottom <= rail.bottom); })()");
    assert(await under(), 'out of place');
    // What a real click on each spot would reach, and how far the arrow is from the icon.
    const spots = () => a.ev("(() => { const at = (n) => { const r = n.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('button')?.id; }; return ['v-mic', 'v-mic-pick', 'v-deaf', 'v-deaf-pick', 'v-mix'].every((id) => at($(id).querySelector('.icon')) === id) && ['mic', 'deaf'].every((x) => $(`v-${x}-pick`).getBoundingClientRect().left >= $(`v-${x}`).querySelector('.icon').getBoundingClientRect().right); })()");
    await sleep(500); // the page has just slid in
    assert(await spots(), 'the arrow is over the button');
    await a.shot('rail-voice');
    await a.click('#toggle-side'); await sleep(700);
    assert(await under() && await spots(), 'out of place in the narrow bar');
    const off = JSON.parse(await a.ev("(() => { const mid = (n) => { const r = n.getBoundingClientRect(); return r.left + r.width / 2; }, rail = mid($('rail')); return JSON.stringify([...document.querySelectorAll('#brand img, #tabs .icon, #rail-me .avatar, #rail-voice button:not(.pick) .icon')].map((n) => +(mid(n) - rail).toFixed(2))); })()"));
    assert(off.length === 8 && off.every((d) => Math.abs(d) <= 0.5), `off centre by ${off}`);
    assert(!(await a.ev("$('rail').innerText")).includes('você'), 'still says "você"');
    await a.shot('rail-voice-slim');
    await a.click('#toggle-side');
  });
  await step('volume de cada pessoa, de 0 a 200%', async () => {
    const slide = (v) => b.ev(`(() => { const r = $('mix-list').querySelector('input'); r.value = ${v}; r.dispatchEvent(new Event('input')); return $('mix-list').querySelector('.percent').textContent; })()`);
    await b.click('#v-mix');
    await b.until("$('mix-list').querySelector('input')");
    assert(await b.ev("(() => { const r = $('mix-list').querySelector('input'); return r.min === '0' && r.max === '2' && r.value === '1'; })()"), 'wrong range');
    // What reaches the speakers against what arrived, over a second.
    const louder = `(async () => { const { boost } = ${person('Ana')}.sound, ctx = boost.gain.context, tap = [boost.source, boost.gain].map((n) => { const t = new AnalyserNode(ctx, { fftSize: 2048 }); n.connect(t); return t; }), sum = [0, 0], w = new Float32Array(2048);
      for (let i = 0; i < 40; i++) { tap.forEach((t, k) => { t.getFloatTimeDomainData(w); sum[k] += w.reduce((s, v) => s + v * v, 0); }); await new Promise((r) => setTimeout(r, 50)); } return Math.sqrt(sum[1] / sum[0]); })()`;
    assert(await slide(2) === '200%', 'not at 200%');
    assert(await b.ev(`${person('Ana')}.sound.element.muted && !${person('Ana')}.sound.element.paused`), 'heard twice');
    const times = await b.ev(louder);
    assert(times > 1.9 && times < 2.1, `${times} times as loud`);
    await sleep(300); await b.shot('mixer');
    assert(await slide(0.4) === '40%', 'not at 40%');
    assert(await b.ev(`(() => { const s = ${person('Ana')}.sound; return !s.boost && !s.element.muted && s.element.volume === 0.4; })()`), 'still amplified');
    await b.ev("$('mix-list').querySelector('.icon-button').click()");
    assert(await b.ev(`${person('Ana')}.sound.element.volume === 0`), 'still heard');
    await b.ev("$('mix-list').querySelector('.icon-button').click()");
    assert(await b.ev(`${person('Ana')}.sound.volume === 0.4`), 'forgot the volume');
    await b.ev("$('mix-list').querySelector('.percent').click(), $('mix-menu').hidePopover()");
    assert(await b.ev(`${person('Ana')}.sound.volume === 1`), 'not back to 100%');
    return `200% sai ${times.toFixed(2)} vezes mais forte`;
  });
  await step('escolher microfone e fone nos botões de mutar, sem cair', async () => {
    await b.click('[data-view=friends]'); // from any page
    await sleep(500);
    const open = (menu) => b.until(`$('${menu}').matches(':popover-open') && $('${menu}').querySelectorAll('input').length > 1`);
    await b.ev("$('v-mic').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))"); await open('mic-menu'); // the right button too
    await b.ev("$('mic-menu').hidePopover()"); await sleep(200);
    await b.click('#v-mic-pick'); await open('mic-menu');
    assert(await b.ev('!T.amSilent()'), 'choosing also muted');
    await sleep(400); await b.shot('voice-menu');
    const box = JSON.parse(await b.ev("(() => { const r = $('mic-menu').getBoundingClientRect(); return JSON.stringify([r.left >= 0, r.top >= 0, r.right <= innerWidth, r.bottom <= $('v-mic').getBoundingClientRect().top]); })()"));
    assert(box.every(Boolean), `menu out of place: ${box}`);
    const wanted = await b.ev("(() => { const last = [...$('mic-menu').querySelectorAll('label')].at(-1); last.click(); return last.innerText.trim(); })()");
    await b.until(`T.state.voice.mic.name === ${JSON.stringify(wanted)}`);
    await sleep(1000);
    assert(await a.ev(loudness('Beto')) > 0.01, 'not heard after changing');
    assert(await b.ev(`${linked(1)} && $('v-in').value === T.prefs.mic`), 'the call dropped, or the settings disagree');
    await b.ev("T.setPref('mic', 'desligado-do-pc')");
    await b.until("T.state.voice.mic.name.includes('Default') && !T.state.voice.mic.problem"); // unplugged: back to the default
    await b.click('#v-deaf-pick'); await b.until("$('phones-menu').matches(':popover-open') && !$('mic-menu').matches(':popover-open') && $('phones-menu').querySelector('input')");
    assert(await b.ev('!T.state.voice.deaf'), 'choosing also stopped the sound');
    await sleep(400); await b.shot('phones-menu');
    const speaker = await b.ev("(() => { const second = $('phones-menu').querySelectorAll('input')[1]; if (!second) return ''; second.click(); return second.value; })()");
    if (speaker) await b.until(`${person('Ana')}.sound.element.sinkId === ${JSON.stringify(speaker)}`);
    await b.ev("T.setPref('mic', ''), T.setPref('speaker', ''), $('phones-menu').hidePopover()");
    return `${wanted}${speaker ? ', e outra saída de som' : ''}`;
  });
  await step('sem microfone entra só para ouvir, e fala quando ele aparece', async () => {
    await a.click('#v-join');
    await b.until(`!${person('Ana')}.voice`);
    await a.ev("window.realMic = navigator.mediaDevices.getUserMedia; navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('', 'NotAllowedError')); undefined");
    await a.click('#v-join');
    await a.until(linked(1));
    await a.until("$('status').textContent.includes('O Windows não deixou usar o microfone')");
    await b.until(`${person('Ana')}.voice.muted`);
    assert(await a.ev(loudness('Beto')) > 0.01, 'hears nobody');
    await a.ev('navigator.mediaDevices.getUserMedia = window.realMic, undefined');
    await a.click('#v-mic');
    await b.until(`!${person('Ana')}.voice.muted && ${person('Ana')}.talking`);
  });
  await step('testar o microfone nos Ajustes', async () => {
    await b.click('#v-mic-pick'); await b.click('#mic-menu .v-all');
    await b.until("T.state.view === 'settings' && $('v-in').getBoundingClientRect().top > 0 && $('v-in').getBoundingClientRect().bottom < innerHeight");
    await sleep(600);
    await b.ev("$('v-test').scrollIntoView({ block: 'center' })");
    await b.click('#v-test');
    await b.until("parseFloat($('v-level').style.scale) > 0.1");
    await sleep(300); await b.shot('voice-settings');
    await b.until("$('v-test').textContent === 'Ouvindo você…'", 9000);
    await b.until("$('v-test').textContent === 'Testar microfone'", 9000);
    assert(await b.ev(linked(1)), 'the call dropped');
    assert(await b.ev("$('v-test').getBoundingClientRect().right <= $('v-test').closest('.box').getBoundingClientRect().right"), 'the button is cut off');
  });
  await step('atalhos de silenciar: só os da lista', async () => {
    const answers = JSON.parse(await b.ev("(async () => { const all = []; for (const key of [...Object.keys(T.MUTE_KEYS), 'CommandOrControl+C']) all.push([key, await window.desktop.muteKey(key)]); await window.desktop.muteKey(''); return JSON.stringify(all); })()"));
    assert(answers.every(([, ok]) => typeof ok === 'boolean') && answers.at(-1)[1] === false && answers[0][1] === false, JSON.stringify(answers));
    return `${answers.filter(([, ok]) => ok).length} livres neste PC`;
  });
});
