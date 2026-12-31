// Voice chat between three people, with a pretend microphone that hums and hisses.
const { scenario, createRoom, joinRoom, sleep, assert } = require('./harness');
const { flags, quiet, person, linked, loudness, noise } = require('./pretend-mic');

scenario('voz', async ({ step, open }) => {
  const [a, b, c] = await Promise.all([['A', 9581], ['B', 9582], ['C', 9583]].map(([n, p]) => open(n, p, { voice: true, flags })));
  await Promise.all([a, b, c].map(quiet));
  let code;
  await step('o microfone só abre ao entrar na sala', async () => {
    assert(await a.ev("T.state.voice === null && $('v-mic').disabled && $('v-deaf').disabled"), 'voice was already on');
    code = await createRoom(a, 'Ana');
    await a.until("T.state.voice && !$('v-mic').disabled");
  });
  await step('entrar na sala já é entrar na voz', async () => {
    await joinRoom(b, 'Beto', code);
    const start = Date.now();
    await Promise.all([a, b].map((x) => x.until(linked(1))));
    const ms = Date.now() - start;
    const heard = await Promise.all([a.ev(loudness('Beto')), b.ev(loudness('Ana'))]);
    assert(heard.every((l) => l > 0.01), `too quiet: ${heard}`);
    return `${ms} ms depois de entrar`;
  });
  await step('com a opção desligada, só com o botão', async () => {
    await c.ev("T.setPref('autoVoice', false)");
    await joinRoom(c, 'Caio', code);
    await c.until(`T.members.size === 2 && ${person('Ana')}.voice && ${person('Beto')}.voice`);
    await sleep(1500);
    assert(await c.ev("T.state.voice === null && $('v-join').textContent === 'Entrar na voz'"), 'went in anyway');
    await c.click('#v-join');
    await Promise.all([a, b, c].map((x) => x.until(linked(2))));
    await b.until(`${person('Caio')}.talking`);
    await b.shot('voice');
  });
  await step('a voz vai com cópia de reserva', async () => {
    const first = (await Promise.all([a, b, c].map((x) => x.ev("[...T.members.values()].map((p) => p.talk.pc.getSenders()[0].getParameters().codecs[0].mimeType).join()")))).join().split(',');
    assert(first.length === 6 && first.every((codec) => codec === 'audio/red'), `sent as ${first}`);
  });
  await step('silenciar corta o som e avisa os outros', async () => {
    await a.click('#v-mic');
    await b.until(`${person('Ana')}.voice.muted`);
    await sleep(600);
    const level = await b.ev(loudness('Ana'));
    assert(level < 0.0005, `still heard: ${level}`);
    await a.click('#v-mic');
    await b.until(`!${person('Ana')}.voice.muted && ${person('Ana')}.talking`);
  });
  await step('parar de ouvir silencia também o microfone', async () => {
    await a.click('#v-deaf');
    assert(await a.ev('[...T.members.values()].every((c) => c.sound.muted)'), 'still playing');
    await b.until(`${person('Ana')}.voice.muted`);
    await a.click('#v-mic'); // speaking up brings the sound back
    assert(await a.ev('!T.state.voice.deaf && [...T.members.values()].every((c) => !c.sound.muted)'), 'still deaf');
    await b.until(`!${person('Ana')}.voice.muted`);
  });
  await step('redução forte tira o ruído sem desligar a conversa', async () => {
    const before = await b.ev(loudness('Ana'));
    await a.ev('window.linesBefore = [...T.members.values()].map((c) => c.talk)');
    await noise(a, 'strong');
    await a.until("T.state.voice.mic.noise === 'strong'"); await sleep(1500);
    const after = await b.ev(loudness('Ana'));
    const less = 20 * Math.log10(before / Math.max(after, 1e-5));
    assert(await a.ev('[...T.members.values()].every((c, i) => c.talk === window.linesBefore[i] && c.talk.connected)'), 'the call dropped');
    assert(less > 15, `only ${less.toFixed(0)} dB less`);
    await noise(a, 'off');
    return `ruído ${less.toFixed(0)} dB mais baixo`;
  });
  await step('ligação perdida volta sozinha', async () => {
    await b.ev(`window.old = ${person('Ana')}.talk, window.old.pc.close(), window.old.onLost(), undefined`);
    const ms = await b.until(`${person('Ana')}.talk && ${person('Ana')}.talk !== window.old && ${person('Ana')}.talk.connected`, 40000);
    return `${(ms / 1000).toFixed(1)} s`;
  });
  await step('volume de cada um fica guardado', async () => {
    await b.ev(`T.setVolume(${person('Ana')}, 0.3)`);
    assert(await b.ev(`${person('Ana')}.sound.volume === 0.3 && localStorage.voiceVolumes.includes(${person('Ana')}.code)`), 'not kept');
  });
  await step('sair da voz fecha o microfone, e sair da sala também', async () => {
    await a.ev('window.track = T.state.voice.mic.track');
    await a.click('#v-join');
    assert(await a.ev("window.track.readyState === 'ended' && !T.state.voice"), 'microphone still open');
    await b.until(`!${person('Ana')}.voice && !${person('Ana')}.talk`);
    await b.ev('window.track = T.state.voice.mic.track');
    await b.click('#leave');
    assert(await b.ev("window.track.readyState === 'ended' && !T.state.voice"), 'microphone still open after leaving');
    await c.until(linked(0));
  });
  await step('trocar de sala enquanto o microfone abre', async () => {
    const other = await a.ev('T.newRoomCode()'), last = await a.ev('T.newRoomCode()');
    await a.ev(`(async () => { await T.join('${other}', { mine: true }); await T.join('${last}', { mine: true }); })()`);
    await a.until("T.state.voice && $('v-join').textContent === 'Sair da voz'");
    await a.ev('window.track = T.state.voice.mic.track');
    await a.click('#leave'); await sleep(1500);
    assert(await a.ev("window.track.readyState === 'ended' && !T.state.voice && !T.isEntering()"), 'microphone left open');
  });
});
