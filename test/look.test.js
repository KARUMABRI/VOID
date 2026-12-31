// Moving photos and banners, autoplay, and how the app looks.
const { scenario, sleep, assert } = require('./harness');
const { gifFile, videoFile } = require('./pretend-files');

const choose = (kind, file) => `(async () => { const t = new DataTransfer(); t.items.add(await (${file})()); $('${kind}-file').files = t.files; $('${kind}-file').dispatchEvent(new Event('change')); })()`;
const saved = "$('p-status').textContent === 'Salvo' && !$('avatar-pick').disabled";
const autoplay = (n) => `document.querySelectorAll('#s-autoplay input')[${n}].click()`;
const switchOff = (id) => `$('${id}').checked && $('${id}').click()`;
const size = (kind) => `new Promise((ok) => { indexedDB.open('void').onsuccess = ({ target: { result: db } }) => { db.transaction('clips').objectStore('clips').get(T.profile.clips.${kind}).onsuccess = (e) => { db.close(); ok(Math.round(e.target.result.bytes.byteLength / 1000)); }; }; })`;
const playing = "[...document.querySelectorAll('#my-card video')].filter((v) => !v.paused).length";

scenario('aparência', async ({ step, open }) => {
  let [a, b] = await Promise.all([open('A', 9511), open('B', 9512)]);
  await a.type('name', 'Ana'); await b.type('name', 'Beto');
  for (const x of [a, b]) await x.ev(switchOff('s-away')); // only one of these windows can be in front

  await step('GIF na foto', async () => {
    await a.click('[data-view=profile]');
    await a.ev(choose('avatar', gifFile)); await a.fit();
    await a.until(`${saved} && T.profile.clips.avatar`);
    assert(await a.ev("T.profile.avatar.startsWith('data:image/webp')"), 'no still picture for older versions');
    await a.until(`${playing} === 1`);
    const seen = await a.ev(`(async () => { const v = document.querySelector('#my-card video.avatar'), c = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true }), seen = new Set();
      for (let i = 0; i < 40; i++) { c.drawImage(v, 0, 0, 1, 1); const [r, , b] = c.getImageData(0, 0, 1, 1).data; seen.add(r > b ? 'vermelho' : 'azul'); await new Promise((ok) => setTimeout(ok, 50)); } return [...seen].sort().join(); })()`);
    assert(seen === 'azul,vermelho', `only saw ${seen}`);
    return `repete, ${await a.ev(size('avatar'))} KB`;
  });
  await step('vídeo de 8 s no banner vira 6 s, sem som', async () => {
    await a.ev(choose('banner', videoFile('video/webm;codecs=vp8', 8))); await a.fit();
    await a.until(`${saved} && T.profile.clips.banner`, 40000);
    assert(await a.ev("(async () => { const i = Object.assign(new Image(), { src: T.profile.banner }); await i.decode(); const c = new OffscreenCanvas(1, 1).getContext('2d'); c.drawImage(i, 0, 0, 1, 1); return c.getImageData(0, 0, 1, 1).data.slice(0, 3).reduce((x, y) => x + y) > 120; })()"), 'the still is the black start');
    await a.until(`${playing} === 2`);
    const seconds = await a.ev("(async () => { const v = Object.assign(document.createElement('video'), { muted: true, src: T.clipUrl(T.profile.clips.banner) }); await new Promise((ok) => { v.onloadeddata = ok; }); v.currentTime = 1e6; await new Promise((ok) => { v.onseeked = ok; }); return v.currentTime + (v.mozHasAudio || v.webkitAudioDecodedByteCount || 0); })()");
    assert(seconds > 5.4 && seconds < 6.8, `lasts ${seconds}`);
    return `${seconds.toFixed(1)} s, ${await a.ev(size('banner'))} KB`;
  });
  await step('MP4 também serve', async () => {
    if (!await b.ev("MediaRecorder.isTypeSupported('video/mp4;codecs=avc1.42E01E')")) return 'não deu para criar um MP4 aqui';
    await b.click('[data-view=profile]');
    await b.ev(choose('avatar', videoFile('video/mp4;codecs=avc1.42E01E', 1.5))); await b.fit();
    await b.until(`${saved} && T.profile.clips.avatar`);
    return undefined;
  });
  await step('foto comum tira o vídeo; arquivo estragado é explicado', async () => {
    const before = await b.ev('T.profile.avatar');
    await b.ev(choose('avatar', "async () => new File(['nada'], 'x.mp4', { type: 'video/mp4' })"));
    await b.until("$('p-status').textContent.startsWith('Não consegui abrir') && !$('avatar-pick').disabled");
    assert(await b.ev('T.profile.avatar') === before, 'a bad file changed the photo');
    await b.ev(choose('avatar', "async () => { const c = new OffscreenCanvas(50, 50); c.getContext('2d').fillRect(0, 0, 50, 50); return new File([await c.convertToBlob()], 'x.png', { type: 'image/png' }); }")); await b.fit();
    await b.until(`${saved} && !T.profile.clips.avatar && T.profile.avatar`);
  });

  await step('estilo do perfil', async () => {
    await a.type('p-bio', 'Hoje tem RPG às 21h'); await a.type('p-color', '#4f6cff'); await a.click('#p-two'); await a.type('p-color2', '#ff5fa2');
    await a.type('p-frame', 'spin'); await a.type('p-shape', 'hexagon'); await a.click('#p-tint');
    await a.until("T.profile.style.tint && $('my-card').querySelector('.card.tinted .portrait.hexagon.spin')");
    await sleep(700); await a.shot('look-profile');
  });
  await step('chega ao amigo uma vez só, e toca', async () => {
    const codeB = await b.ev('T.identity.code');
    await Promise.all([a, b].map((x) => x.until('T.reachable()')));
    await a.ev(`T.ask('${codeB}')`); await b.until('T.requests.size'); await b.ev('T.acceptRequest([...T.requests.keys()][0])');
    const clips = await a.ev('JSON.stringify(T.profile.clips)');
    const ms = await b.until(`(() => { const c = [...T.online.values()][0]; return c && JSON.stringify(c.clips) === '${clips}' && c.style.frame === 'spin' && Object.values(c.clips).every((h) => T.clipUrl(h)); })()`);
    await b.click('[data-view=friends]'); await b.click('#group-online .open');
    await b.until("[...document.querySelectorAll('#person-card video')].filter((v) => !v.paused && v.currentTime > 0).length === 2");
    await sleep(600); await b.shot('look-friend'); await b.ev("$('person').close()");
    return `${(ms / 1000).toFixed(1)} s`;
  });
  await step('dados maliciosos ignorados', async () => {
    await a.ev("T.broadcast({ t: 'clip', hash: 'a'.repeat(64), i: 0, n: 1, d: 'AAAA' }, { t: 'clip?', hash: '../x' }, { ...T.textPart(), style: { color2: 'url(x)', frame: 'x y', shape: '<b>', tint: 1 }, clips: { avatar: 'http://x', banner: 5 } })");
    await b.until("[...T.online.values()][0].style.frame === 'none'");
    const r = await b.ev("(() => { const c = [...T.online.values()][0]; return JSON.stringify([c.style, c.clips]); })()");
    assert(r === '[{"color2":null,"frame":"none","shape":"circle","tint":false},{"avatar":null,"banner":null}]', r);
    await a.ev('T.publish(...T.wholeProfile())');
    await b.until('[...T.online.values()][0].clips.banner');
  });

  await step('reprodução: com o mouse, nunca, sempre', async () => {
    await a.click('[data-view=settings]'); await a.ev(autoplay(1)); await a.click('[data-view=profile]'); await sleep(500);
    assert(await a.ev(playing) === 0, 'plays without the mouse');
    await a.ev("document.querySelector('#my-card .card h3').dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))");
    await a.until(`${playing} === 2`);
    await a.ev("$('p-name').dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))"); await a.until(`${playing} === 0`);
    await a.ev(autoplay(2)); await a.until("!document.querySelector('#my-card video') && $('my-card').querySelector('img.avatar') && $('my-card').querySelector('img.banner')");
    await a.ev(autoplay(0)); await a.until(`${playing} === 2`);
  });
  await step('só toca o que está na tela', async () => {
    await a.click('[data-view=settings]'); await a.until("[...document.querySelectorAll('#my-card video, #home video')].every((v) => v.paused)");
  });
  await step('em "Nunca" o vídeo do amigo não é baixado', async () => {
    await b.ev(autoplay(2));
    await a.click('[data-view=profile]'); await a.ev(choose('avatar', videoFile('video/webm;codecs=vp8', 1.2))); await a.fit();
    await a.until(`${saved} && $('my-card').querySelector('video.avatar')`); const hash = await a.ev('T.profile.clips.avatar');
    await b.until(`[...T.online.values()][0].clips.avatar === '${hash}'`); await sleep(1200);
    assert(!await b.ev(`T.clipUrl('${hash}')`), 'downloaded anyway');
    await b.ev(autoplay(0)); await b.until(`T.clipUrl('${hash}')`);
  });
  await step('pausa quando outro programa está na frente', async () => {
    await a.ev("Object.defineProperty(document, 'hasFocus', { value: () => false, configurable: true })"); await a.click('#s-away');
    await a.until(`${playing} === 0 && document.body.classList.contains('away')`);
    await a.ev("Object.defineProperty(document, 'hasFocus', { value: () => true, configurable: true }); dispatchEvent(new Event('focus'))");
    await a.until(`${playing} === 2`);
    await a.click('#s-away');
  });

  await step('cores, fundo, tamanho e desfoque', async () => {
    await a.click('[data-view=settings]'); await sleep(400); await a.shot('look-settings');
    const accent = () => a.ev("getComputedStyle($('create')).backgroundColor");
    const green = await accent();
    await a.ev("document.querySelectorAll('#s-theme input')[3].click()"); await sleep(400);
    assert(await accent() !== green, 'the colour did not change');
    await a.ev("document.querySelectorAll('#s-background input')[2].click()"); await sleep(400); await a.shot('look-violet');
    await a.ev("document.querySelectorAll('#s-theme .own input')[0].click()"); assert(await a.ev("!$('s-own').hidden"), 'no sliders');
    await a.type('s-hue', '20'); await a.ev("document.querySelectorAll('#s-size input')[3].click()"); await a.type('s-blur', '0'); await a.click('#s-motion'); await sleep(400);
    assert(await a.ev("innerWidth < 1000 && document.body.classList.contains('clear') && $('s-blur-now').textContent === 'Desligado' && document.body.classList.contains('calm')"), 'size, blur or motion ignored');
    await a.shot('look-own');
  });
  await step('tudo continua depois de fechar', async () => {
    const { data } = a; await a.close(); await sleep(2500);
    a = await open('A', 9513, { data });
    assert(await a.ev("T.prefs.hue === 20 && T.prefs.size === 125 && !T.prefs.blur && T.profile.style.frame === 'spin'"), 'settings were lost');
    await a.click('[data-view=profile]'); await a.until("document.querySelectorAll('#my-card video').length === 2");
    await a.click('[data-view=settings]'); await a.click('#s-reset');
    assert(await a.ev("T.prefs.theme === 'moss' && !document.body.classList.contains('glass') && T.prefs.size === 100 && T.prefs.blur === 1"), 'did not go back');
    await a.click('[data-theme=glass] input'); await a.until("document.body.classList.contains('glass') && getComputedStyle($('rail')).backdropFilter.includes('blur(26px)')"); await sleep(400); await a.shot('glass-look');
    await a.click('#s-reset'); assert(await a.ev("!document.body.classList.contains('glass')"), 'the glass stayed');
    await a.click('[data-view=room]'); await sleep(900); await a.shot('look-home');
  });
});
