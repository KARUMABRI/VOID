// Spotify in the voice chat, with something else pretending to be Spotify.
process.env.VOID_MUSIC_APP = 'VoidMusic';
process.env.VOID_MUSIC_ASKED = require('path').join(require('os').tmpdir(), `void-asked-${process.pid}`); // instead of opening the real Spotify
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { scenario, createRoom, joinRoom, sleep, assert } = require('./harness');
const { flags, person, linked } = require('./pretend-mic');

// The same Electron under another name. Links, so nothing is copied.
const dist = path.join(__dirname, '..', 'node_modules', 'electron', 'dist');
const home = fs.mkdtempSync(path.join(path.dirname(dist), 'pretend-'));
function link(from, to) {
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, entry.name), b = path.join(to, entry.name === 'electron.exe' ? 'VoidMusic.exe' : entry.name);
    if (entry.isDirectory()) { fs.mkdirSync(b); link(a, b); } else fs.linkSync(a, b);
  }
}
link(dist, home);
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'void-music-'));
let player = null;
const play = () => { player = spawn(path.join(home, 'VoidMusic.exe'), [path.join(__dirname, 'pretend-spotify'), `--user-data-dir=${data}`], { stdio: 'ignore' }); };
process.on('exit', () => {
  fs.rmSync(process.env.VOID_MUSIC_ASKED, { force: true });
  player?.kill();
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 700); // Windows needs a moment to let go of the files
  for (const dir of [home, data]) try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* still closing */ }
});

// How far the note of each ear stands out from the sound around it, in dB. Other
// programs on this PC may be playing, so loudness alone says nothing.
const notes = (stream) => `(async () => { const ctx = new AudioContext(), split = new ChannelSplitterNode(ctx, { numberOfOutputs: 2 }); new MediaStreamAudioSourceNode(ctx, { mediaStream: new MediaStream([${stream}]) }).connect(split);
  const ears = [0, 1].map((i) => { const a = new AnalyserNode(ctx, { fftSize: 32768, smoothingTimeConstant: .7 }); split.connect(a, i); return a; });
  const d = new Float32Array(16384);
  for (let i = 0; i < 12; i++) { await new Promise((r) => setTimeout(r, 200)); ears.forEach((a) => a.getFloatFrequencyData(d)); }
  const out = [300, 500].map((hz, i) => { ears[i].getFloatFrequencyData(d); const k = Math.round(hz / ctx.sampleRate * 32768), near = [...d.slice(k - 22, k - 8), ...d.slice(k + 9, k + 23)].sort((x, y) => x - y)[14];
    return Math.round(Math.max(-160, ...d.slice(k - 2, k + 3)) - Math.max(-160, near)); });
  const wrong = Math.round(Math.max(...d.slice(Math.round(300 / ctx.sampleRate * 32768) - 2, Math.round(300 / ctx.sampleRate * 32768) + 3)) - Math.max(...d.slice(Math.round(500 / ctx.sampleRate * 32768) - 2, Math.round(500 / ctx.sampleRate * 32768) + 3)));
  ctx.close(); return JSON.stringify([...out, wrong]); })()`;
const music = `${person('Ana')}.musicSound.stream.getAudioTracks()[0]`;

scenario('música', async ({ step, open }) => {
  const [a, b] = await Promise.all([9621, 9622].map((port, i) => open('AB'[i], port, { voice: true, flags })));
  await joinRoom(b, 'Beto', await createRoom(a, 'Ana'));
  await Promise.all([a, b].map((x) => x.until(linked(1))));
  // Our own words in place of LRCLIB's site, and titles in place of Spotify's.
  const made = ['Linha um do teste', 'Linha dois do teste, bem mais comprida, para ver como ela fica quando não cabe em uma linha só', 'Linha três', 'Linha quatro'];
  const words = JSON.stringify({ syncedLyrics: made.map((w, i) => `[00:0${i * 2}.00] ${w}`).join('\n') });
  for (const x of [a, b]) await x.ev(`window.asked = [], window.fetch = async (u) => { u = String(u); if (!u.includes('lrclib')) return new Response(JSON.stringify({ title: 'Música ' + decodeURIComponent(u).slice(-4) })); asked.push(u); return new Response(${JSON.stringify(words)}); }, undefined`);
  await step('com o Spotify fechado, pede para abrir', async () => {
    await a.click('#music');
    await a.until("$('people').innerText.includes('Abra o Spotify')");
    await b.until("$('people').innerText.includes('Esperando a música')");
    assert(await b.ev("$('music').disabled"), 'two at once');
  });
  await step('a música chega em estéreo, com título e artista', async () => {
    play();
    const start = Date.now();
    await b.until(`$('people').innerText.includes('Primeira "faixa", Banda de teste')`);
    const ms = Date.now() - start;
    await b.until(`${person('Ana')}.musicIn?.connected && ${person('Ana')}.musicSound`);
    const [left, right, mixed] = JSON.parse(await b.ev(notes(music)));
    assert(left > 25 && right > 25 && mixed < -25, `not in stereo: ${left}, ${right}, ${mixed} dB`);
    await a.shot('music-room');
    return `título em ${(ms / 1000).toFixed(1)} s, separação de ${-mixed} dB`;
  });
  await step('pausar e passar pelo VOID', async () => {
    await a.click('#people li:last-child button'); await sleep(300); await a.shot('music-menu');
    await a.click('#m-after'); await b.until("$('people').innerText.includes('Segunda ação')");
    await a.click('#m-toggle'); await b.until("$('people').innerText.includes('Pausado')");
    await a.click('#m-toggle'); await b.until("!$('people').innerText.includes('Pausado')");
    await a.ev("$('music-menu').hidePopover()");
  });
  await step('quem está na voz adiciona, e toca a seguir', async () => {
    const id = (end) => 'A'.repeat(18) + end, add = (x, text) => x.ev(`(() => { const f = document.querySelector('#m-queue form'); f.querySelector('input').value = '${text}'; f.requestSubmit(); })()`);
    const note = (x, words) => x.until(`document.querySelector('#m-queue [role=status]').textContent.includes('${words}')`);
    assert(await b.ev(`[T.readSong('https://open.spotify.com/intl-pt/track/${id('aaaa')}?si=1'), T.readSong('spotify:track:${id('aaaa')}')].every((x) => x === '${id('aaaa')}') && ['https://open.spotify.com.outro.com/track/${id('aaaa')}', 'https://open.spotify.com/playlist/${id('aaaa')}', 'javascript:1', '${id('aaaa')}'].every((x) => T.readSong(x) === null)`), 'misread a link');
    await b.click('#people li:last-child button'); await add(b, 'https://exemplo.com/x'); await note(b, 'não é o link');
    for (const end of ['aaaa', 'bbbb']) { await add(b, `https://open.spotify.com/track/${id(end)}`); await a.until(`T.songs.list().some((s) => s.title === 'Música ${end}')`); }
    await b.until('T.songs.list().length === 2 && T.songs.list().every(T.songs.isMine)'); await sleep(300); await b.shot('music-queue');
    assert(await a.ev("$('toasts').innerText.includes('Adicionou Música bbbb')"), 'nobody was told');
    const start = Date.now(); await b.until("$('people').innerText.includes('aaaa, Banda')"); const waited = Date.now() - start; // when the one before ends
    await a.click('#m-after'); await b.until("$('people').innerText.includes('bbbb, Banda') && !T.songs.list().length");
    await b.ev(`(() => { const c = [...T.members.values()][0]; for (const what of ['../x', 'https://x.com', 5]) c.send({ t: 'song-ask', what, title: 'x' }); })()`);
    await a.ev("document.querySelector('#m-queue .switch').click()"); await b.until("document.querySelector('#m-queue form').hidden");
    await b.ev(`[...T.members.values()][0].send({ t: 'song-ask', what: '${id('cccc')}', title: 'x' })`); await sleep(400);
    assert(await a.ev('!T.songs.list().length'), 'took one it should not');
    await a.ev("document.querySelector('#m-queue .switch').click()"); await b.ev("$('music-menu').hidePopover()");
    return `esperou ${(waited / 1000).toFixed(1)} s a anterior acabar`;
  });
  await step('a letra acompanha a música, para todos, ao lado de Sair da voz', async () => {
    await a.click('#m-after'); await a.until("$('people').innerText.includes('faixa')");
    const seen = (x) => x.ev("$('lyrics').hidden ? '' : $('lyrics').firstChild.textContent");
    for (const x of [a, b]) await x.until("!$('lyrics').hidden", 12000);
    const got = new Set(); let together = 0, apart = 0;
    for (const end = Date.now() + 9000; Date.now() < end; await sleep(150)) { const [p, q] = await Promise.all([a, b].map(seen)); got.add(q); if (p === q) together++; else apart++; }
    assert(made.every((w) => got.has(w)) && together > apart * 4, `saw ${[...got].join(' / ')}; ${together} together, ${apart} apart`);
    assert(await b.ev("asked.length && asked.every((u) => u.startsWith('https://lrclib.net/api/get?track_name=') && !/Beto|Ana/.test(u))"), 'asked for something else');
    await b.until("$('lyrics').firstChild.textContent.startsWith('Linha dois')"); await sleep(400); await b.shot('lyrics-long');
    await b.until("$('lyrics').firstChild.textContent === 'Linha três'"); await sleep(400); await b.shot('lyrics');
    const [l, j] = JSON.parse(await b.ev("JSON.stringify([$('lyrics'), $('v-join')].map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.right, r.top, r.bottom]; }))"));
    assert(l[1] <= j[0] && l[2] < j[3] && l[3] > j[2], 'not beside the button');
    await b.ev("T.setPref('lyrics', false)"); await b.until("$('lyrics').hidden"); assert(await seen(a), 'turned off for the others'); await b.ev("T.setPref('lyrics', true)");
    return `${Math.round(together / (together + apart) * 100)}% do tempo na mesma linha`;
  });
  await step('volume próprio, e silêncio para quem parou de ouvir', async () => {
    await b.ev("(() => { const r = [...$('mix-list').children].at(-1).querySelector('input'); r.value = 0.3; r.dispatchEvent(new Event('input')); })()");
    assert(await b.ev(`${person('Ana')}.musicSound.volume === 0.3 && ${person('Ana')}.sound.volume === 1`), 'moved the wrong one');
    await b.ev('T.toggleDeaf()'); await b.until(`${person('Ana')}.musicSound.muted`);
    await b.ev('T.toggleDeaf()'); await b.until(`!${person('Ana')}.musicSound.muted`);
    await b.click('#v-mix'); await sleep(300); await b.shot('music-mixer'); await b.ev("$('mix-menu').hidePopover()");
  });
  await step('a tela compartilhada não repete a música', async () => {
    await a.click('#share'); await a.until("document.querySelector('#sources button')"); await a.click('#sources button'); await a.click('#start'); await a.until('T.state.share');
    await b.until("document.querySelector('.tile .invite .primary')"); await b.click('.tile .invite .primary');
    const screen = `${person('Ana')}.in.stream.getAudioTracks()[0]`;
    await b.until(`${person('Ana')}.in?.connected && ${screen}`); await sleep(1500);
    const heard = async () => Math.min(...JSON.parse(await b.ev(notes(screen))).slice(0, 2));
    const during = await heard();
    await a.click('#music'); await b.until(`!${person('Ana')}.music`); await sleep(2500);
    const after = await heard();
    assert((during < 14 && after > during + 12) || after > during + 40, // in a quiet PC, any trace of it stands out
      `the note stands ${during} dB out with the music in the call, ${after} dB without`);
    return `a nota se destaca ${during} dB com a música na call e ${after} dB sem ela`;
  });
  await step('dois ao mesmo tempo: só um toca', async () => {
    await a.click('#music'); await b.until(`${person('Ana')}.musicIn?.connected`); await sleep(1500);
    const again = Math.min(...JSON.parse(await b.ev(notes(`${person('Ana')}.in.stream.getAudioTracks()[0]`))).slice(0, 2));
    assert(again < 14, `music turned on after the screen still repeats: ${again} dB`);
    await a.click('#music'); await b.until(`!${person('Ana')}.music`);
    await Promise.all([a, b].map((x) => x.ev("$('music').click()")));
    await sleep(1500);
    const [x, y] = await Promise.all([a, b].map((p) => p.ev('!!T.state.music')));
    assert(x !== y, `playing: ${x} and ${y}`);
    await (x ? a : b).click('#music'); await sleep(300);
    assert(!await a.ev('!!T.state.music') && !await b.ev('!!T.state.music'), 'still on');
  });
  await step('sair da voz para a música', async () => {
    await a.click('#music'); await b.until(`${person('Ana')}.musicIn?.connected`);
    await b.click('#v-join'); await b.until(`!${person('Ana')}.musicIn`); await b.click('#v-join'); await b.until(`${person('Ana')}.musicIn?.connected`);
    await a.click('#v-join'); await b.until(`!${person('Ana')}.music && !${person('Ana')}.musicIn`);
    assert(await a.ev('!T.state.music'), 'still on');
  });
});
