// A bad friend: false messages, dangerous links and files, and ways out of the window.
const { scenario, inside, createRoom, joinRoom, sleep, assert } = require('./harness');

const G = '[...T.groups.values()][0]';
const TYPES = ['ping', 'profile', 'game', 'img', 'clip', 'clip!', 'clip?', 'file', 'file-ok', 'file-no', 'file-sdp', 'file-ice', 'file-want', 'invite', 'room', 'live', 'watch', 'unwatch', 'offer', 'answer', 'ice', 'voice', 'voice-offer', 'voice-answer', 'voice-ice', 'music', 'music-offer', 'music-answer', 'music-ice', 'song-ask', 'song-drop', 'song-next', 'video', 'video-ask', 'video-drop', 'video-next', 'pass', 'accept', 'constructor', '__proto__', 'toString',
  'g-join', 'g-no', 'g-welcome', 'g-hi', 'g-old', 'g-info', 'g-people', 'g-msgs', 'g-in', 'g-invite', 'g-constructor'];
const FIELDS = ['id', 'g', 'hash', 'kind', 'i', 'n', 'd', 'name', 'bio', 'color', 'style', 'clips', 'files', 'v', 'ms', 'size', 'sum', 'type', 'sdp', 'c', 'from', 'room', 'code', 'people', 'origin', 'label', 'muted', 'again', 'playing', 'title', 'at', 'asks', 'what', 'list', 'key', 'info', 'me', 'rev', 'have', 'who', 'had', 'proof', 'sig'];
// Every message, with every field holding something it never should.
const nonsense = (line) => `(async () => {
  const deep = JSON.parse('['.repeat(140) + ']'.repeat(140)), bad = JSON.parse('{"__proto__": {"polluted": 1}, "constructor": {"prototype": {"polluted": 1}}, "code": "__proto__", "id": "__proto__", "by": "constructor"}');
  const values = [null, true, -1, 1e308, 0.5, '', '__proto__', 'constructor', '../../x', '<img src=x onerror=alert(1)>', 'javascript:alert(1)', 'x'.repeat(300), [], [null], [[]], [bad], {}, bad, deep, { length: 1e9 }];
  let n = 0;
  for (const t of ${JSON.stringify(TYPES)}) for (const v of values) { ${line}.send({ ...Object.fromEntries(${JSON.stringify(FIELDS)}.map((f) => [f, v])), t }); if (++n % 40 === 0) await new Promise((r) => setTimeout(r, 30)); }
  return n; })()`;

scenario('segurança', async ({ step, open }) => {
  const [a, b, m] = await Promise.all([open('Ana', 9741, { flags: ['--inspect=9744'] }), open('Beto', 9742), open('Mau', 9743)]), main = await inside(9744);
  await main(`(app.setPath('downloads', ${JSON.stringify(a.data)}), 1)`); // away from the person's own folder
  await main('(shell.openExternal = async (url) => { (app.opened ??= []).push(url); }, 1)'); // nothing opens for real
  const [codeA, codeB, codeM] = await Promise.all([a, b, m].map((x) => x.ev('T.identity.code')));
  for (const [x, name] of [[a, 'Ana'], [b, 'Beto'], [m, 'Mau']]) await x.type('name', name);
  await Promise.all([a, b, m].map((x) => x.until('T.reachable()')));
  const toA = `T.nearby('${codeA}').conn`;
  const well = async (what) => {
    assert(await a.ev('({}).polluted === undefined && [].polluted === undefined'), `${what}: poisoned the app`);
    assert(await a.ev("!document.querySelector('img[src=x], [onerror]')"), `${what}: text turned into HTML`);
    const bio = `ainda aqui ${Math.random()}`;
    await m.ev(`T.profile.bio = '${bio}', T.broadcast(T.textPart())`);
    await a.until(`T.nearby('${codeM}')?.bio === '${bio}'`, 20000);
  };

  // Calls that never say who they are; looked at again near the end.
  await a.ev('window.lines = []; { const Usual = RTCPeerConnection; window.RTCPeerConnection = class extends Usual { constructor(...x) { super(...x); lines.push(this); } }; } 0');
  const stillOpen = "lines.filter((l) => l.connectionState === 'connected').length";
  const silent = m.ev(`(async () => {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('user:${codeA}'));
    window.address = 'telinha-u-' + [...new Uint8Array(hash)].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 32);
    window.odd = await T.openPeer('void-teste-' + crypto.randomUUID()); window.opened = 0;
    for (let i = 0; i < 12; i++) { const c = odd.connect(address, { serialization: 'json', reliable: true }); c.on('open', () => opened++); }
    window.binary = odd.connect(address, { serialization: 'binary', reliable: true }); binary.on('open', () => { window.binaryOpen = true; }); binary.on('close', () => { window.binaryClosed = true; }); })()`);

  await step('quem foi recusado não consegue insistir', async () => {
    await m.ev(`T.ask('${codeA}'), 0`); await a.until('T.requests.size');
    await a.ev(`T.refuseRequest('${codeM}')`); await m.until('!T.friends.size');
    for (let i = 0; i < 2; i++) { await m.ev(`T.ask('${codeA}'), 0`); await m.until('!T.friends.size', 20000).catch(() => {}); assert(await a.ev('!T.requests.size'), 'asked again'); }
    await m.ev(`T.ask('${codeA}'), 0`); await a.ev(`T.ask('${codeM}'), 0`); // I can still change my mind
    await Promise.all([a, m].map((x) => x.until('T.online.size === 1', 40000)));
  });
  await step('nomes que se disfarçam', async () => {
    await m.ev(`${toA}.send({ ...T.textPart(), name: 'Ana\\u202Egpj.exe' })`); await sleep(400);
    await m.ev(`${toA}.send({ t: 'file', id: crypto.randomUUID(), name: 'foto\\u202Egpj.exe', size: 10, sum: true })`); await a.until('T.transfers.size');
    assert(await a.ev("!/[\\u202a-\\u202e\\u2066-\\u2069]/.test(document.body.textContent) && $('transfers').textContent.includes('fotogpj.exe')"), 'a program looked like a photo');
    await a.ev('for (const x of [...T.transfers.values()]) { T.cancel(x, ""); T.dismiss(x); }'); await well('names');
  });
  await step('mensagens sem sentido de um amigo', async () => { const n = await m.ev(nonsense(toA)); await well('friend'); return `${n} mensagens`; });

  await step('mensagens falsas no grupo', async () => {
    await b.ev(`T.ask('${codeA}'), 0`); await a.until('T.requests.size'); await a.ev(`T.acceptRequest('${codeB}'), 0`); await b.until('T.online.size === 1');
    await a.ev("T.createGroup('Turma').then(() => 0)"); const invite = await a.ev(`T.inviteCode(${G})`);
    for (const x of [b, m]) await x.ev(`T.joinGroup(T.readInvite('${invite}')).then(([how]) => how)`);
    await Promise.all([a, b, m].map((x) => x.until(`T.peopleOf(${G}).length === 3`)));
    await b.ev(`T.say(${G}, 'verdade').then(() => 0)`); await Promise.all([a, m].map((x) => x.until(`${G}.messages.length === 1`)));
    const was = await a.ev(`JSON.stringify([${G}.info, ${G}.messages, T.peopleOf(${G}).map((p) => p.sig).sort()])`);
    await m.ev(`(async () => {
      const g = ${G}, send = (x) => ${toA}.send({ g: g.id, had: [], ...x }), [real] = g.messages, mine = await T.signMessage(g.id, 'mentira', 0), me = g.people['${codeM}'], him = g.people['${codeB}'];
      send({ t: 'g-msgs', list: [{ ...mine, by: '${codeB}' }, { ...mine, by: '${codeA}' }, { ...real, id: 'outro-id', text: 'mentira' }, { ...real, id: 'outro-id' }, { ...mine, by: '__proto__' }, { ...mine, by: '${codeM}', text: 'trocado' }, { ...mine, at: Date.now() + 9e8 }] });
      send({ t: 'g-people', list: [{ ...him, out: true, at: him.at + 1 }, { ...him, name: 'Bobo', at: him.at + 1 }, { ...me, code: '${codeB}', at: him.at + 5 }, { ...me, code: '__proto__' }] });
      const forged = await T.signInfo({ ...g.info, name: 'Roubado', rev: g.info.rev + 5 });
      for (const info of [forged, { ...forged, owner: '${codeA}' }, { ...g.info, rev: g.info.rev + 5, name: 'Roubado' }, { ...g.info, rev: g.info.rev + 5, gone: true }, { ...forged, owner: '${codeA}', pub: g.info.pub, gone: true }]) send({ t: 'g-info', info, key: g.key });
      send({ t: 'file-want', id: crypto.randomUUID(), hash: 'a'.repeat(64) }); })()`);
    await sleep(1500);
    assert(await a.ev(`JSON.stringify([${G}.info, ${G}.messages, T.peopleOf(${G}).map((p) => p.sig).sort()])`) === was, 'a forgery was believed');
    await m.ev(nonsense(toA)); await well('group'); assert(await a.ev(`JSON.stringify([${G}.info, ${G}.messages])`) === JSON.stringify(JSON.parse(was).slice(0, 2)), 'nonsense changed the group');
  });
  await step('enxurrada de mensagens não trava o app', async () => {
    await m.ev(`(() => { const g = ${G}, dc = ${toA}.dataChannel, x = { by: '${codeM}', text: 'x', sig: 'A'.repeat(88) };
      const wire = (x) => new TextEncoder().encode(JSON.stringify(x)), text = wire({ t: 'g-msgs', g: g.id, list: Array.from({ length: 60 }, (_, i) => ({ ...x, id: 'falsa-' + i, at: Date.now() + i })) });
      window.sent = 0; try { for (; sent < 2500; sent++) dc.send(text); dc.send(wire({ t: 'ping', x: 'x'.repeat(2e5) })); } catch { /* cut off */ } })()`);
    let slowest = 0;
    for (const end = Date.now() + 8000; Date.now() < end; await sleep(100)) { const t = Date.now(); await a.ev('new Promise((r) => requestAnimationFrame(r))'); slowest = Math.max(slowest, Date.now() - t); }
    assert(slowest < 8000, `stuck for ${slowest} ms`); await a.until(`T.nearby('${codeM}')?.conn.open`, 40000); await m.until(`T.nearby('${codeA}')?.conn.open`, 40000); await well('flood');
    assert(await a.ev(`${G}.messages.length === 1`), 'false messages stayed'); return `${await m.ev('sent')} de uma vez, maior pausa ${slowest} ms`;
  });
  await step('mensagens sem sentido dentro da sala', async () => {
    await joinRoom(m, 'Mau', await createRoom(a, 'Ana')); await m.ev(nonsense('[...T.members.values()][0].conn')); await well('room');
    assert(await a.ev('!T.state.share && !T.state.voice && T.members.size === 1 && !T.members.get([...T.members.keys()][0]).out'), 'the room changed');
  });

  await step('arquivo maior que o combinado, ou mandado sem esperar', async () => {
    const last = '[...T.transfers.values()].at(-1)', offer = async (size) => { const n = await a.ev('T.transfers.size'); await m.ev(`T.sendFiles([...T.members.values()][0], [new File([new Uint8Array(${size})], 'nao.bin')])`); await a.until(`T.transfers.size === ${n + 1}`); };
    await m.ev('window.realSend = RTCDataChannel.prototype.send; RTCDataChannel.prototype.send = function (d) { if (d instanceof ArrayBuffer) realSend.call(this, d); return realSend.call(this, d); }, 0');
    await offer(3e5); await a.ev(`T.accept(${last}), 0`); await a.until(`${last}.state === 'failed'`); await m.ev('RTCDataChannel.prototype.send = realSend, 0');
    await a.ev('window.digest = crypto.subtle.digest; crypto.subtle.digest = async function (...x) { await new Promise((r) => setTimeout(r, 400)); return digest.apply(this, x); }, 0'); // a slow PC
    await offer(16e7); await m.ev(`Object.defineProperty(${last}, 'bytes', { get: () => 1e15, set() {} }), 0`); await a.ev(`T.accept(${last}), 0`);
    await a.until(`${last}.state === 'failed'`, 40000); const kept = await a.ev(`${last}.bytes`);
    await a.ev('crypto.subtle.digest = digest, 0'); await well('files'); return `parou com ${Math.round(kept / 1e6)} MB gravados`;
  });
  await step('alguém no meio da ligação não se passa por outro', async () => {
    const line = (...prints) => `({ peerConnection: { localDescription: { sdp: 'a=fingerprint:sha-256 AA' }, remoteDescription: { sdp: ${JSON.stringify(prints.map((p) => `m=x\r\na=fingerprint:sha-256 ${p}\r\n`).join(''))} } } })`;
    const say = (...prints) => a.ev(`T.knows(${line(...prints)}, 'x', 'y').catch(() => 'refused')`);
    assert(await say('BB', 'CC') === 'refused' && await say() === 'refused', 'a line with two owners was accepted');
    assert(await say('BB', 'BB') === await say('BB') && await say('BB') !== await say('CC'), 'honest lines changed');
  });

  await step('a janela não carrega nem abre nada de fora', async () => {
    const tried = await a.ev(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms)), out = [];
      const s = document.createElement('script'); s.textContent = 'window.bad = 1'; document.body.append(s); s.remove();
      setTimeout('window.bad = 2'); await wait(100);
      if (window.bad) out.push('script ' + window.bad);
      if (await fetch('https://example.com/').then(() => 1, () => 0)) out.push('fetch');
      const own = location.href.replace(/src\\/ui.*/, '');
      for (const url of ['file:///C:/Windows/win.ini', 'file:///c:/windows/WIN.INI', own + '../'.repeat(20) + 'Windows/win.ini', own + '..%5c'.repeat(20) + 'Windows/win.ini', own + '%2e%2e%2f'.repeat(20) + 'Windows/win.ini', 'file://localhost/C:/Windows/win.ini', 'file://127.0.0.1/c$/Windows/win.ini']) if (await fetch(url).then(() => 1, () => 0)) out.push(url);
      if (!await fetch(own + 'src/ui/index.html').then(() => 1, () => 0)) out.push('its own page was refused');
      const base = document.createElement('base'); base.href = 'https://example.com/'; document.head.prepend(base); if (document.baseURI.includes('example')) out.push('base'); base.remove();
      window.open('https://example.com/'); window.open('file:///C:/Windows/System32/calc.exe'); window.open('https://www.youtube.com.example.com/');
      const form = Object.assign(document.createElement('form'), { action: 'https://example.com/' }); document.body.append(form); form.submit(); form.remove();
      location.href = 'https://example.com/'; await wait(500); location.href = 'file:///C:/Windows/win.ini'; await wait(500);
      for (const url of ['file:///C:/Windows/System32/calc.exe', 'javascript:alert(1)', 'ms-settings:', 'C:\\\\Windows\\\\System32\\\\calc.exe', '\\\\\\\\server\\\\x', 'https://ok.example/ --flag', null, {}, 'https://ok.example/']) await desktop.openLink(url).catch(() => {});
      return out.join(); })()`);
    assert(!tried, `went through: ${tried}`);
    assert(await a.ev("location.pathname.endsWith('index.html') && !!window.T") && await main('BrowserWindow.getAllWindows().length') === 1, 'left the page');
    assert(await main('JSON.stringify(app.opened)') === '["https://ok.example/"]', `opened ${await main('JSON.stringify(app.opened)')}`);
  });
  await step('permissões que o VOID não usa ficam fechadas', async () => {
    const got = await a.ev(`(async () => { const ask = (p) => Promise.race([p.then(() => 1, (e) => 0), new Promise((r) => setTimeout(r, 4000, 'no answer'))]);
      return JSON.stringify({ clipboard: await ask(navigator.clipboard.readText()), midi: await ask(navigator.requestMIDIAccess({ sysex: true })), place: await new Promise((r) => navigator.geolocation.getCurrentPosition(() => r(1), (e) => r(e.code === 1 ? 0 : 1))), mic: await ask(navigator.mediaDevices.getUserMedia({ audio: true }).then((s) => s.getTracks().forEach((t) => t.stop()))), notices: (await navigator.permissions.query({ name: 'notifications' })).state === 'granted', names: (await navigator.mediaDevices.enumerateDevices()).some((d) => d.label) }); })()`);
    assert(got === '{"clipboard":0,"midi":0,"place":0,"mic":1,"notices":true,"names":true}', got);
  });
  await step('pedidos errados ao Windows são recusados', async () => {
    const got = await a.ev(`(async () => { const x = [() => desktop.fileOpen('../../x', 'x', 1), () => desktop.fileOpen(crypto.randomUUID(), 'x', -1), () => desktop.fileOpen(crypto.randomUUID(), 'x', 1e300), () => desktop.fileWrite('x', new Uint8Array(9)), () => desktop.fileFinish('x'), () => desktop.storeRead('../../void', 0, 10), () => desktop.storeRead('a'.repeat(64), 0, 1e12), () => desktop.storeSave('../x', 'x')], got = [];
      for (const [i, f] of x.entries()) if (await f().then(() => 1, () => 0)) got.push(i);
      return got.join() + '|' + JSON.stringify(await desktop.storeDelete(['../../x', null])); })()`);
    assert(got === '|[]', got);
    assert(String(await main("(() => { try { ipcMain._invokeHandlers.get('version')({ senderFrame: { parent: {} } }); return 'answered'; } catch { return 'refused'; } })()")) === 'refused', "a page inside the page was answered");
  });
  await step('ligações mudas ou em outro formato são desligadas', async () => {
    await silent; assert(await m.ev('opened') > 5, 'they never got through'); await a.until(`${stillOpen} <= 6`, 45000); // Beto and Mau, twice each at most, and the room
    assert(await m.ev('!window.binaryOpen || window.binaryClosed === true'), 'another format was accepted'); await well('silence');
    return `${await m.ev('opened')} mudas, ${await a.ev(stillOpen)} ligações abertas no fim`;
  });
  await step('no fim, a amizade e o grupo continuam funcionando', async () => {
    await b.ev(`T.say(${G}, 'oi').then(() => 0)`); await a.until(`${G}.messages.at(-1).text === 'oi'`); assert(await a.ev("T.online.size === 2"), 'someone was lost');
  });
  main.leave();
});
