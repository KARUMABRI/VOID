// Photos and files in the chat of a group. Only Ana and Beto are friends; Caio just shares the group.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { scenario, sleep, assert } = require('./harness');

const FOLDER = path.join(os.homedir(), 'Downloads', 'VOID');
const existed = fs.existsSync(FOLDER);
const before = new Set(existed ? fs.readdirSync(FOLDER) : []);
const received = () => (fs.existsSync(FOLDER) ? fs.readdirSync(FOLDER).filter((f) => !before.has(f) && f.startsWith('grupo-')) : []);
process.on('exit', () => {
  for (const f of received()) try { fs.unlinkSync(path.join(FOLDER, f)); } catch { /* in use */ }
  if (!existed && fs.existsSync(FOLDER) && !fs.readdirSync(FOLDER).length) fs.rmdirSync(FOLDER);
});
const kept = (x) => fs.readdirSync(path.join(x.data, 'arquivos'));

const G = '[...T.groups.values()][0]';
const give = (files) => `(async () => { const t = new DataTransfer(); for (const f of await Promise.all([${files}])) t.items.add(f); $('g-file').files = t.files; $('g-file').dispatchEvent(new Event('change')); })()`;
const photo = (name, hue, w = 1600, h = 900) => `(async () => { const c = new OffscreenCanvas(${w}, ${h}), x = c.getContext('2d'); x.fillStyle = 'hsl(${hue} 50% 45%)'; x.fillRect(0, 0, ${w}, ${h}); for (let i = 0; i < 3000; i++) { x.fillStyle = 'hsl(' + Math.random() * 360 + ' 60% 50% / .3)'; x.fillRect(Math.random() * ${w}, Math.random() * ${h}, 40, 40); } return new File([await c.convertToBlob()], '${name}', { type: 'image/png' }); })()`;
const data = (name, size) => `(async () => { const u = new Uint8Array(${size}); for (let i = 0; i < u.length; i += 65536) crypto.getRandomValues(u.subarray(i, i + 65536)); window.sum = [...new Uint8Array(await crypto.subtle.digest('SHA-256', u))].map((x) => x.toString(16).padStart(2, '0')).join(''); return new File([u], '${name}'); })()`;
const fileOf = (name) => `${G}.messages.find((m) => m.file?.name === '${name}')?.file`;
const seen = (name) => `(() => { const i = document.querySelector('#g-messages img[alt="${name}"]'); return i?.complete && i.naturalWidth > 0; })()`;
const cardOf = (name) => `[...document.querySelectorAll('#g-messages .file')].find((n) => n.innerText.includes('${name}'))`;
const press = (name) => `${cardOf(name)}.querySelector('button').click()`;
const send = async (x, files, text = '') => { await x.ev(give(files)); await x.until("!$('g-staged').hidden"); await x.type('g-text', text); await x.ev("$('g-form').requestSubmit()"); };

scenario('arquivos do grupo', async ({ step, open }) => {
  let [a, b, c] = await Promise.all([9681, 9682, 9683].map((port, i) => open('ABC'[i], port)));
  const [codeA, codeB, codeC] = await Promise.all([a, b, c].map((x) => x.ev('T.identity.code')));
  await a.type('name', 'Ana'); await b.type('name', 'Beto'); await c.type('name', 'Caio');
  await Promise.all([a, b, c].map((x) => x.until('T.reachable()')));
  await b.ev(`T.ask('${codeA}'), 0`); await a.until('T.requests.size'); await a.ev(`T.acceptRequest('${codeB}'), 0`); await a.until('T.online.size');
  await a.ev("T.createGroup('Turma').then(() => 0)"); const invite = await a.ev(`T.inviteCode(${G})`);
  await Promise.all([b, c].map((x) => x.ev(`T.joinGroup(T.readInvite('${invite}')).then(([r]) => r)`)));
  await Promise.all([a, b, c].map((x) => x.until(`T.peopleOf(${G}).length === 3`)));
  await Promise.all([a, b, c].map((x) => x.ev("document.hasFocus = () => true, document.querySelector('#rail-groups button').click()")));
  await Promise.all([[a, codeB], [a, codeC], [b, codeC], [c, codeA], [c, codeB]].map(([x, code]) => x.until(`T.nearby('${code}')?.version >= 4`)));

  await step('a foto aparece na conversa dos outros, com o texto', async () => {
    await a.ev(give(photo('praia.png', 200))); await a.until("$('g-staged').querySelector('img')"); await sleep(300); await a.shot('shared-staged');
    await a.type('g-text', 'Olha isso'); const start = Date.now(); await a.ev("$('g-form').requestSubmit()");
    await Promise.all([a, b, c].map((x) => x.until(seen('praia.png'))));
    const ms = Date.now() - start;
    assert(await a.ev("$('g-staged').hidden && !$('g-text').value") && await c.ev("[...document.querySelectorAll('#g-messages p')].some((p) => p.textContent === 'Olha isso')"), 'the text did not go, or the photo is still waiting');
    assert(kept(a).join() === kept(c).join() && kept(c).length === 1, 'not the same contents');
    await b.ev("document.querySelector('#g-messages .photo').click()"); await b.until("$('photo').open && $('photo-big').naturalWidth === 1600"); await sleep(500); await b.shot('shared-photo'); await b.press('#photo', 'Fechar');
    return `${(ms / 1000).toFixed(1)} s para os dois`;
  });
  await step('um arquivo só baixa quando a pessoa pede, idêntico', async () => {
    await send(a, data('grupo-jogo.zip', 30e6)); await c.until(cardOf('grupo-jogo.zip')); await sleep(2500);
    assert(kept(c).length === 1, 'downloaded without asking'); await c.shot('shared-chat');
    await c.ev(press('grupo-jogo.zip')); await c.until(`T.whereIs(${fileOf('grupo-jogo.zip')}) === 'saved'`, 40000);
    const file = path.join(FOLDER, 'grupo-jogo.zip');
    assert(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') === await a.ev('window.sum'), 'contents differ');
    assert(fs.readFileSync(`${file}:Zone.Identifier`, 'utf8').includes('ZoneId=3'), 'not marked as from the internet');
    assert(await c.ev('T.transfers.size') === 0 && await c.ev("!$('transfers').childElementCount"), 'it showed in the strip of direct files');
  });
  await step('alterado no caminho é recusado, e depois vem certo', async () => {
    for (const x of [a, b]) await x.ev("window.realSend = RTCDataChannel.prototype.send; RTCDataChannel.prototype.send = function (d) { if (typeof d !== 'string' && this.label === 'file') { d = new Uint8Array(d).slice(); d[7] ^= 1; } return window.realSend.call(this, d); }; undefined");
    await send(a, photo('serra.png', 90)); await c.until(fileOf('serra.png')); await c.until(`T.nearby('${codeA}').lacks?.size`); await sleep(500);
    assert(kept(c).length === 2 && !await c.ev(seen('serra.png')), 'kept the wrong one');
    for (const x of [a, b]) await x.ev('RTCDataChannel.prototype.send = window.realSend, undefined');
    for (const [x, code] of [[b, codeA], [b, codeC], [c, codeA], [c, codeB]]) await x.ev(`T.nearby('${code}').lacks?.clear()`);
    await Promise.all([b, c].map((x) => x.until(seen('serra.png'))));
  });
  await step('nada falsificado entra, e quem está na 2.5.5 lê o nome do arquivo', async () => {
    const answers = JSON.parse(await c.ev(`(async () => { const g = ${G}, m = g.messages.find((x) => x.file), pub = g.people['${codeA}'].pub, { file, ...old } = m;
      const ask = async (x) => { const r = await T.checkMessage(g.id, x, pub); return r && [r.text, r.file?.name ?? null]; };
      return JSON.stringify([await ask(m), await ask(old), await ask({ ...m, file: { ...file, name: 'outro.exe' } }), await ask({ ...m, file: { ...file, hash: 'a'.repeat(64) } }), await ask({ ...m, file: { ...file, size: 9e9 } })]); })()`));
    assert(answers[0][1] === 'praia.png' && answers.slice(1).every((r) => r[0].startsWith('📎 praia.png, ') && r[1] === null), JSON.stringify(answers));
    await c.ev(`T.nearby('${codeA}').send({ t: 'file-want', id: crypto.randomUUID(), hash: '${'b'.repeat(64)}' })`); await sleep(500);
    assert(await a.ev('T.transfers.size') === 0, 'lent something that is not in the group');
    // Came through someone who dropped the file: completed by the next one who has it.
    await b.ev(`(() => { const g = ${G}; window.whole = g.messages.find((m) => m.file?.name === 'praia.png'); g.messages = g.messages.map(({ file, ...m }) => (m.id === whole.id ? m : { ...m, ...(file && { file }) })); T.changed(); })()`);
    await b.until(`!document.querySelector('#g-messages img[alt="praia.png"]')`);
    await a.ev(`T.nearby('${codeB}').send({ t: 'g-msgs', g: ${G}.id, list: [${G}.messages.find((m) => m.file?.name === 'praia.png')] })`);
    await b.until(seen('praia.png'));
  });
  await step('quem estava fora recebe depois, de quem tiver', async () => {
    const { data: folder } = c; await c.close(); await b.until(`!T.nearby('${codeC}')`);
    await send(a, `${photo('noite.png', 260)}, ${data('grupo-mapa.bin', 3e6)}`); await b.until(seen('noite.png')); await b.ev(press('grupo-mapa.bin')); await b.until(`T.whereIs(${fileOf('grupo-mapa.bin')}) === 'saved'`);
    await a.close(); await b.until(`!T.nearby('${codeA}')`, 40000);
    c = await open('C', 9684, { data: folder }); await c.ev("document.hasFocus = () => true, document.querySelector('#rail-groups button').click()");
    await c.until(seen('noite.png'), 40000); await c.ev(press('grupo-mapa.bin')); await c.until(`T.whereIs(${fileOf('grupo-mapa.bin')}) === 'saved'`);
  });
  await step('perto do limite pergunta, e só apaga com permissão', async () => {
    const names = kept(c), sizes = JSON.parse(await c.ev(`JSON.stringify(${G}.messages.filter((m) => m.file).map((m) => [m.file.name, m.file.hash, m.file.size]))`));
    const total = await c.ev('T.used()'); assert(total === sizes.reduce((s, [, , n]) => s + n, 0) && names.length === sizes.length, 'the count is wrong');
    await c.ev(`T.prefs.storage = ${total * 1.05 / 1e6}, T.changed()`); // 95% used
    await c.until("$('toasts').innerText.includes('Posso apagar')"); await sleep(400); await c.shot('shared-limit');
    const words = await c.ev("$('toasts').innerText");
    await c.press('#toasts', 'Agora não'); await sleep(1200);
    assert(kept(c).length === names.length && !await c.ev("$('toasts').innerText.includes('Posso apagar')"), 'deleted without a yes, or asked again');
    await c.ev(`T.prefs.storage = ${(total + 20000) / 1e6}, T.changed()`); await sleep(300); // 20 KB free
    // Something that doesn't fit asks again, now with the size it needs.
    await send(b, photo('nova.png', 20)); await c.until(fileOf('nova.png')); await sleep(2000);
    const size = await c.ev(`${fileOf('nova.png')}.size`); assert(size > 20000, `the photo would fit: ${size}`);
    assert(!kept(c).includes(await c.ev(`${fileOf('nova.png')}.hash`)), `went over the limit: ${await c.ev('T.used()')} of ${total + 20000}`);
    await c.ev("[...document.querySelectorAll('#g-messages .photo')].at(-1).click()"); await c.until("$('toasts').innerText.includes('Posso apagar')");
    await c.press('#toasts', 'Apagar'); await c.until(`T.used() < ${total * 0.75}`);
    assert(!kept(c).includes(sizes[0][1]) && await c.ev(`T.whereIs(${fileOf('praia.png')}) === 'removed'`), 'the oldest is still there');
    await c.until(seen('nova.png')); await sleep(2500);
    assert(await c.ev(`T.whereIs(${fileOf('praia.png')}) === 'removed'`), 'came back by itself'); await c.shot('shared-removed');
    await c.ev('T.prefs.storage = 0, T.changed()'); await c.ev("[...document.querySelectorAll('#g-messages .photo')][0].click()"); await c.until(seen('praia.png')); // asked for again
    return words.split('\n').find((l) => l.includes('Posso')).trim();
  });
  await step('em Ajustes: quanto usa, o limite, e apagar tudo em dois cliques', async () => {
    await c.click('[data-view=settings]'); await c.type('s-storage', '1000'); await c.until("T.prefs.storage === 1000 && JSON.parse(localStorage.prefs).storage === 1000");
    await c.ev("$('s-storage').closest('.group').scrollIntoView({ block: 'center' })"); await sleep(400); await c.shot('shared-settings');
    await c.click('#s-empty'); await sleep(300); assert(kept(c).length > 0 && await c.ev("$('s-empty').textContent.includes('mesmo?')"), 'did not ask first');
    await c.click('#s-empty'); await c.until("$('s-used').textContent === 'Nada guardado ainda'"); assert(kept(c).length === 0, 'something was left');
  });
});
