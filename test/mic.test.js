// Choosing the microphone, having none, and trying it out in the settings.
const { scenario, createRoom, joinRoom, sleep, assert } = require('./harness');
const { flags, quiet, person, linked, loudness } = require('./pretend-mic');

scenario('microfone', async ({ step, open }) => {
  const [a, b] = await Promise.all([['A', 9584], ['B', 9585]].map(([n, p]) => open(n, p, { voice: true, flags })));
  await Promise.all([a, b].map(quiet));
  await joinRoom(b, 'Beto', await createRoom(a, 'Ana'));
  await Promise.all([a, b].map((x) => x.until(linked(1))));

  await step('os botões ficam embaixo do nome, também com a aba recolhida', async () => {
    const under = () => a.ev("(() => { const box = (id) => $(id).getBoundingClientRect(), rail = box('rail'); return ['v-mic', 'v-deaf', 'v-more'].every((id) => box(id).top >= box('rail-me').bottom && box(id).left >= rail.left && box(id).right <= rail.right && box(id).bottom <= rail.bottom); })()");
    assert(await under(), 'out of place');
    await a.shot('rail-voice');
    await a.click('#toggle-side'); await sleep(700);
    assert(await under(), 'out of place in the narrow bar');
    await a.shot('rail-voice-slim');
    await a.click('#toggle-side');
  });
  await step('trocar de microfone embaixo do nome, sem cair', async () => {
    await b.click('[data-view=friends]'); // from any page
    await sleep(500);
    await b.click('#v-more');
    await b.until("$('v-menu').matches(':popover-open') && $('v-menu').querySelector('select').options.length > 2");
    await sleep(400); await b.shot('voice-menu');
    const box = JSON.parse(await b.ev("(() => { const r = $('v-menu').getBoundingClientRect(); return JSON.stringify([r.left >= 0, r.top >= 0, r.right <= innerWidth, r.bottom <= $('v-more').getBoundingClientRect().top]); })()"));
    assert(box.every(Boolean), `menu out of place: ${box}`);
    const wanted = await b.ev("(() => { const s = $('v-menu').querySelector('select'); s.selectedIndex = s.options.length - 1; s.dispatchEvent(new Event('change')); return s.selectedOptions[0].textContent; })()");
    await b.until(`T.state.voice.mic.name === ${JSON.stringify(wanted)}`);
    await sleep(1000);
    assert(await a.ev(loudness('Beto')) > 0.01, 'not heard after changing');
    assert(await b.ev(`${linked(1)} && $('v-in').value === T.prefs.mic`), 'the call dropped, or the settings disagree');
    await b.ev("T.setPref('mic', 'desligado-do-pc')");
    await b.until("T.state.voice.mic.name.includes('Default') && !T.state.voice.mic.problem"); // unplugged: back to the default
    const speaker = await b.ev("(() => { const s = $('v-menu').querySelector('[data-device=speaker]'); if (s.options.length < 2) return ''; s.selectedIndex = 1; s.dispatchEvent(new Event('change')); return s.value; })()");
    if (speaker) await b.until(`${person('Ana')}.sound.sinkId === ${JSON.stringify(speaker)}`);
    await b.ev("T.setPref('mic', ''), T.setPref('speaker', ''), $('v-menu').hidePopover()");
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
    await b.click('#v-more'); await b.click('#v-all');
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
