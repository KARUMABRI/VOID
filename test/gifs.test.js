// Choosing GIFs inside VOID. KLIPY is a stand-in: every request to them is answered here.
process.env.VOID_GIFS_KEY = 'chave-de-teste';
const { scenario, sleep, assert } = require('./harness');
const { videoFile } = require('./pretend-files');

const HOST = 'https://static.klipy.com/ii/teste/';
const sizes = (name) => Object.fromEntries(['hd', 'md', 'sm', 'xs'].map((size) => [size, Object.fromEntries(['webp', 'jpg', 'webm', 'mp4'].map((type) => [type, { url: `${HOST}${name}-${size}.${type}`, width: 498, height: 280, size: 9 }]))]));
const picture = (hue, words) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="498" height="280"><rect width="498" height="280" fill="hsl(${hue} 50% 45%)"/><text x="30" y="160" font-size="60" fill="#fff" font-family="sans-serif">${words}</text></svg>`);
let video = '', refuse = 0;

// Answers for KLIPY and writes down what was asked.
async function pretendKlipy(x) {
  const asked = [];
  x.on('Fetch.requestPaused', ({ requestId, request }) => {
    const url = new URL(request.url);
    asked.push({ url, headers: request.headers });
    const answer = (responseCode, type, body) => x.cdp('Fetch.fulfillRequest', { requestId, responseCode, responseHeaders: [{ name: 'content-type', value: type }, { name: 'access-control-allow-origin', value: '*' }], body: Buffer.isBuffer(body) ? body.toString('base64') : body });
    if (url.hostname !== 'api.klipy.com') {
      if (url.pathname.endsWith('webm')) return url.pathname.includes('sumiu') ? answer(404, 'text/plain', '') : answer(200, 'video/webm', video);
      return answer(200, 'image/svg+xml', picture(url.pathname.length * 47 + Number(url.pathname.match(/\d+/)?.[0] ?? 0) * 31, url.pathname.match(/teste\/(.*)-/)[1]));
    }
    if (refuse) return answer(refuse, 'application/json', Buffer.from('{"result":false}'));
    const page = Number(url.searchParams.get('page')), words = url.searchParams.get('q') ?? 'alta';
    const list = words === 'nada' ? [] : Array.from({ length: 24 }, (_, i) => ({ id: i, slug: `${words}-${i}`, title: `${words} <b>${(page - 1) * 24 + i}</b>`, file: sizes(`${words}${(page - 1) * 24 + i}`), type: 'gif' }));
    if (words === 'estranho') { list[0].file = JSON.parse(JSON.stringify(list[0].file).replaceAll('static.klipy.com', 'outro-site.com')); list.length = 2; }
    return answer(200, 'application/json', Buffer.from(JSON.stringify({ result: true, data: { data: list, current_page: page, per_page: 24, has_next: words !== 'estranho' && page < 3 } })));
  });
  await x.cdp('Fetch.enable', { patterns: [{ urlPattern: 'https://*klipy.com/*' }] });
  return asked;
}
const tiles = "document.querySelectorAll('#gifs-list button').length";
const plays = (selector, part) => `(() => { const v = document.querySelector(${JSON.stringify(selector)}); return v?.videoWidth > 0 && !v.paused && v.src.includes(${JSON.stringify(part)}); })()`;
const G = '[...T.groups.values()][0]';

scenario('GIFs', async ({ step, open }) => {
  const [a, b] = await Promise.all([9661, 9662].map((port, i) => open('AB'[i], port)));
  video = await a.ev(`(async () => { const f = await (${videoFile('video/webm;codecs=vp8', 1)})(), bytes = new Uint8Array(await f.arrayBuffer()); let text = ''; for (const x of bytes) text += String.fromCharCode(x); return btoa(text); })()`);
  const [askedA, askedB] = await Promise.all([a, b].map(pretendKlipy));
  await a.type('name', 'Ana'); await b.type('name', 'Beto');
  await Promise.all([a, b].map((x) => x.ev("document.hasFocus = () => true")));
  await Promise.all([a, b].map((x) => x.until('T.reachable()')));
  await b.ev(`T.ask('${await a.ev('T.identity.code')}'), 0`); await a.until('T.requests.size'); await a.ev(`T.acceptRequest('${await b.ev('T.identity.code')}'), 0`);
  await Promise.all([a, b].map((x) => x.until('T.online.size')));

  await step('Trocar já abre os GIFs em alta, na ordem que chegam', async () => {
    await a.ev("document.querySelector('#rail-me').click()"); await a.until("T.state.view === 'profile'"); await sleep(500);
    await a.click('#avatar-pick'); await a.until(`$('gifs').open && ${tiles} >= 24`); await sleep(700); await a.shot('gifs');
    assert(await a.ev("[...document.querySelectorAll('#gifs-list button')].every((b, i) => b.title === `alta <b>${i}</b>`) && !document.querySelector('#gifs-list b')"), 'wrong order, or HTML went in');
    const laid = () => a.ev("(() => { const all = [...document.querySelectorAll('#gifs-list button')].map((b) => b.getBoundingClientRect()), [first] = all; return first.width > 100 && Math.abs(first.height - first.width) < 2 && all[1].left > first.right && all.every((r, i) => all.slice(i + 1).every((q) => q.top >= r.bottom || q.left >= r.right || q.right <= r.left)); })()");
    assert(await laid(), 'the GIFs are on top of each other');
    const [{ url, headers }] = askedA.filter((r) => r.url.hostname === 'api.klipy.com');
    assert(url.pathname === '/api/v1/chave-de-teste/gifs/trending' && !url.searchParams.has('customer_id') && !Object.keys(headers).some((h) => /^(cookie|referer)$/i.test(h)), `asked ${url}`);
  });
  await step('buscar, rolar para ver mais, e avisar quando não há nada', async () => {
    const search = (words) => a.ev(`$('gifs-words').value = ${JSON.stringify(words)}, $('gifs-words').dispatchEvent(new Event('input'))`);
    const before = askedA.length;
    for (const part of ['g', 'ga', 'gato']) { await search(part); await sleep(60); }
    await a.until(`${tiles} >= 24 && document.querySelector('#gifs-list button').title.startsWith('gato')`);
    const searches = askedA.slice(before).filter((r) => r.url.pathname.endsWith('/search')).map((r) => r.url.searchParams.get('q'));
    assert(searches.every((q) => q === 'gato'), `searched for ${searches}`);
    await a.ev("$('gifs-list').scrollTop = 1e6"); await a.until(`${tiles} >= 48`); await a.ev("$('gifs-list').scrollTop = 1e6"); await a.until(`${tiles} === 72`);
    await search('nada'); await a.until("$('gifs-note').textContent.startsWith('Nada com')");
    await search('estranho'); await a.until(`${tiles} === 1`); // an address elsewhere is never used
    refuse = 429; await search('demais'); await a.until("$('gifs-note').textContent.startsWith('Muitas buscas')");
    refuse = 500; await search('caiu'); await a.until("$('gifs-note').textContent.startsWith('Não consegui falar')"); refuse = 0;
    await search('gato'); await a.until(`${tiles} >= 24`);
  });
  await step('na foto e no banner, e o amigo vê direto do KLIPY', async () => {
    await a.click('#gifs-list button'); await a.until("$('fit').open && $('fit-stage').querySelector('video')?.style.width"); await sleep(400); await a.click('#fit-all'); await a.shot('fit-gif'); await a.fit();
    await a.until(`!$('gifs').open && ${plays('#my-card .avatar', 'gato0-md')}`);
    assert(await a.ev("(() => { const { x, y, w, h } = T.partOf(T.profile.clips.avatar)[1]; return x === 0 && w === 100 && y < -20 && h > 140 && document.querySelector('#my-card .avatar').style.objectViewBox.startsWith('inset(-'); })()"), 'the size was not kept');
    await a.click('#banner-pick'); await a.until(`${tiles} >= 24`); await sleep(500); await a.shot('gifs-banner'); await a.ev("document.querySelectorAll('#gifs-list button')[3].click()"); await a.fit();
    await a.until(plays('#my-card .banner', 'alta3-hd')); await sleep(300); await a.shot('gifs-profile');
    await b.click('[data-view=friends]'); await b.until("[...T.online.values()][0].clips.banner?.includes('alta3-hd')");
    await b.until(plays('#view-friends .avatar', 'gato0-md'));
    assert(askedB.some((r) => r.url.pathname.endsWith('gato0-md.webm')) && !await b.ev("[...T.online.values()][0].avatar"), 'did not come from KLIPY, or a copy was sent');
    assert(!await a.ev("$('avatar-clear').hidden || $('banner-clear').hidden"), 'cannot be removed');
    assert(await a.ev("JSON.parse(localStorage.profile).clips.avatar.includes('gato0-md')"), 'not kept');
  });
  await step('reprodução automática desligada, e GIF que saiu do ar', async () => {
    await b.ev("T.setPref('autoplay', 'never')"); await b.until("(() => { const v = document.querySelector('#view-friends .avatar'); return v.tagName === 'VIDEO' && v.paused && v.videoWidth > 0; })()");
    await b.ev("document.querySelector('#view-friends .avatar').dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))"); await sleep(300);
    assert(await b.ev("document.querySelector('#view-friends .avatar').paused"), 'played with autoplay off');
    await b.ev("T.setPref('autoplay', 'always')");
    await a.ev(`T.setWeb('avatar', '${HOST}sumiu-md.webm'), 0`);
    await b.until("document.querySelector('#view-friends .avatar')?.textContent === 'A'"); // back to the letter
    assert(await b.ev(`[...T.online.values()].every((c) => T.cleanClips({ avatar: 'https://outro-site.com/x.webm', banner: '${HOST}x.webm\\'onerror' }).avatar === null && T.cleanClips({ banner: 'javascript:1' }).banner === null)`), 'another address was accepted');
  });
  await step('banner do grupo, sem travar quem está na 2.5.5', async () => {
    await a.click('#group-new'); await a.type('make-name', 'Turma'); await a.press('#make-form', 'Criar'); await a.until("$('group-invite').open"); await a.press('#invite-list', 'Chamar');
    await b.until("$('toasts').innerText.includes('Turma')"); await b.press('#toasts', 'Entrar'); await b.until("T.state.view === 'group'");
    await a.press('#group-invite', 'Pronto'); await a.click('#g-edit'); await a.click('#banner-choose'); await a.until(`$('gifs').open && ${tiles} >= 24`);
    await a.ev("document.querySelectorAll('#gifs-list button')[5].click()"); await a.fit();
    await Promise.all([a, b].map((x) => x.until(plays('#g-banner video', 'alta5-hd'))));
    await a.press('#group-edit', 'Pronto'); await sleep(500); await b.shot('gifs-group');
    // 2.5.5 checks the signature without the new part, so the rest of the group must still be good.
    const answers = JSON.parse(await b.ev(`(async () => { const { web, webSig, ...old } = ${G}.info; const ask = async (i) => { const r = await T.checkInfo(i); return r && [r.name, r.web]; };
      return JSON.stringify([await ask(old), await ask({ ...old, web, webSig }), await ask({ ...old, web: web.replace('alta5', 'alta6'), webSig }), await ask({ ...old, rev: old.rev + 1, web, webSig })]); })()`));
    assert(answers[0]?.[0] === 'Turma' && answers[0][1] === null && answers[1][1]?.includes('alta5') && answers[2][1] === null && answers[3] === null, JSON.stringify(answers));
    await a.click('#g-edit'); await a.type('edit-room', 'Jogos'); await a.press('#edit-room-form', 'Criar sala'); await b.until("$('g-rooms').innerText.includes('Jogos')");
    assert(await b.ev(`${G}.info.web?.includes('alta5')`), 'lost with the next change');
    await a.click('#banner-off'); await b.until(`!${G}.info.web && !$('g-head').classList.contains('with-banner')`);
  });
  await step('sem a chave, Trocar abre os arquivos do PC', async () => {
    process.env.VOID_GIFS_KEY = '';
    const c = await open('C', 9663);
    await c.ev("window.files = 0, $('avatar-file').click = () => { files++; }, document.querySelector('#rail-me').click()"); await sleep(300);
    await c.click('#avatar-pick'); await sleep(300);
    assert(await c.ev("files === 1 && !$('gifs').open"), 'did not open them');
  });
});
