// YouTube in the voice chat, with the real player and no sound on this PC.
const { scenario, createRoom, joinRoom, sleep, assert } = require('./harness');
const { flags, person, linked } = require('./pretend-mic');

const LONG = 'aqz-KE-bpKQ', SHORT = 'jNQXAC9IVRw'; // Big Buck Bunny (10 min) and Me at the zoo (19 s)
const listen = `window.yt = {}; addEventListener('message', (e) => { try { const { info } = JSON.parse(e.data); if (Number.isFinite(info.currentTime)) Object.assign(yt, { at: info.currentTime, seen: Date.now() }); if (Number.isInteger(info.playerState)) yt.state = info.playerState; if (info.videoData?.video_id) yt.id = info.videoData.video_id; if (info.volume !== undefined) yt.volume = info.volume; if (info.muted !== undefined) yt.muted = info.muted; } catch {} }); undefined`;
const place = '(yt.at + (yt.state === 1 ? (Date.now() - yt.seen) / 1000 : 0))';
const order = (func, ...args) => `document.querySelector('.youtube iframe').contentWindow.postMessage(${JSON.stringify(JSON.stringify({ event: 'command', func, args }))}, 'https://www.youtube-nocookie.com')`;
const add = (x, text) => x.ev(`(() => { const f = document.querySelector('#yt-queue form'); f.querySelector('input').value = '${text}'; f.requestSubmit(); })()`);

scenario('YouTube', async ({ step, open }) => {
  const [a, b] = await Promise.all([9701, 9702].map((port, i) => open('AB'[i], port, { voice: true, flags: [...flags, '--mute-audio'] })));
  await Promise.all([a, b].map((x) => x.ev(listen)));
  await joinRoom(b, 'Beto', await createRoom(a, 'Ana'));
  await Promise.all([a, b].map((x) => x.until(linked(1))));
  const apart = async () => { const [x, y] = await Promise.all([a, b].map((p) => p.ev(place))); return Math.abs(x - y); };
  const together = async (most = 2) => { for (let i = 0; i < 100; i++) { if (await a.ev('yt.state === 1') && await b.ev('yt.state === 1') && await apart() < most) return apart(); await sleep(200); } throw new Error(`${await apart()} s apart`); };

  await step('ligar pelo ícone', async () => {
    await a.click('#youtube'); await b.until("document.querySelector('.tile.youtube') && $('people').innerText.includes('YouTube')");
    assert(await b.ev("$('youtube').disabled && $('music').disabled && !$('music').innerText.trim()"), 'two at once'); await sleep(500); await a.shot('youtube-empty');
  });
  await step('o amigo adiciona, e toca nos dois ao mesmo tempo', async () => {
    assert(await b.ev(`['https://youtu.be/${LONG}?t=3', 'https://music.youtube.com/watch?v=${LONG}&list=x', 'https://www.youtube.com/shorts/${LONG}'].every((x) => T.readVideo(x) === '${LONG}') && ['https://youtube.com.outro.com/watch?v=${LONG}', 'http://youtu.be/${LONG}', 'javascript:1', 'https://www.youtube.com/watch?v=curto'].every((x) => T.readVideo(x) === null)`), 'misread a link');
    await b.ev("$('yt-menu').showPopover()"); await add(b, 'https://exemplo.com'); await b.until("document.querySelector('#yt-queue [role=status]').textContent.includes('não é o link')");
    await add(b, `https://youtu.be/${LONG}`); await Promise.all([a, b].map((x) => x.until('yt.state === 1', 40000)));
    const s = await together(); await a.until("$('yt-title').textContent.includes('Bunny')"); await sleep(500); await b.shot('youtube-menu'); await b.ev("$('yt-menu').hidePopover()"); await sleep(400); await b.shot('youtube');
    return `${s.toFixed(1)} s de diferença`;
  });
  await step('pausar, avançar, e quem chega depois pega no mesmo ponto', async () => {
    await a.click('#yt-toggle'); await b.until('yt.state === 2'); await a.click('#yt-toggle'); await b.until('yt.state === 1');
    await a.ev(order('seekTo', 200, true)); await b.until(`yt.at > 195`, 30000); const s = await together();
    await b.click('#v-join'); await b.until("!document.querySelector('.tile.youtube')"); await b.click('#v-join'); await b.until("document.querySelector('.tile.youtube iframe') && yt.at > 195 && yt.state === 1", 40000); await together();
    return `${s.toFixed(1)} s de diferença depois de avançar`;
  });
  await step('volume de cada um, e silêncio para quem parou de ouvir', async () => {
    await b.ev("$('yt-volume').value = 20, $('yt-volume').dispatchEvent(new Event('input'))"); await b.until('yt.volume === 20'); assert(await a.ev('yt.volume') !== 20, 'changed for everyone');
    await b.ev('T.toggleDeaf()'); await b.until('yt.muted === true'); await b.ev('T.toggleDeaf()'); await b.until('yt.muted === false');
  });
  await step('a fila: tirar o seu, passar para o próximo, e parar quando acaba', async () => {
    for (const x of [a, b]) await add(x, `https://youtu.be/${SHORT}`);
    await b.until('T.videos.list().length === 2'); assert(await b.ev("document.querySelectorAll('#yt-queue li').length === 2 && document.querySelectorAll('#yt-queue li button').length === 1"), 'can touch what others added');
    await b.ev(`[...T.members.values()][0].send({ t: 'video-drop', id: T.videos.list().find((x) => !T.videos.isMine(x)).id })`); await sleep(400); assert(await a.ev('T.videos.list().length') === 2, 'removed one of someone else');
    await b.ev("document.querySelector('#yt-queue li button').click()"); await a.until('T.videos.list().length === 1');
    await a.click('#yt-after'); await Promise.all([a, b].map((x) => x.until(`yt.id === '${SHORT}' && yt.state === 1`, 40000)));
    await sleep(1500); await a.ev(order('seekTo', 16, true)); await Promise.all([a, b].map((x) => x.until("!document.querySelector('.tile.youtube iframe') && T.video() && !T.video().id", 40000)));
  });
  await step('o Spotify no lugar do YouTube, e sair', async () => {
    await a.click('#youtube'); await b.until("!document.querySelector('.tile.youtube') && !T.video() && !$('youtube').disabled");
    await Promise.all([a, b].map((x) => x.click('#youtube'))); await sleep(1500);
    const [x, y] = await Promise.all([a, b].map((p) => p.ev('!!T.state.video'))); assert(x !== y, `on: ${x} and ${y}`);
    await (x ? a : b).click('#v-join'); await (x ? b : a).until(`!T.videoHost() && !T.video()`);
  });
});
