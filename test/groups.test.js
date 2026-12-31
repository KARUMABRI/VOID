// Three people in one group: only Ana and Beto are friends.
const { scenario, sleep, assert } = require('./harness');
const { flags, quiet } = require('./pretend-mic');
const { gifFile } = require('./pretend-files');

const G = '[...T.groups.values()][0]';
const lines = "[...document.querySelectorAll('#g-messages p')].map((p) => p.textContent).join('|')";
const write = async (x, text) => { await x.ev(`$('g-text').value = ${JSON.stringify(text)}`); await x.ev("$('g-text').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }))"); };

scenario('grupos', async ({ step, open }) => {
  let [a, b, c] = await Promise.all([9601, 9602, 9603].map((port, i) => open('ABC'[i], port, { voice: true, flags })));
  const [codeA, codeB, codeC] = await Promise.all([a, b, c].map((x) => x.ev('T.identity.code')));
  await a.type('name', 'Ana'); await b.type('name', 'Beto'); await c.type('name', 'Caio');
  await Promise.all([a, b, c].map((x) => quiet(x)));
  await Promise.all([a, b, c].map((x) => x.until('T.reachable()')));
  await b.ev(`T.ask('${codeA}'), 0`);
  await a.until('T.requests.size'); await a.ev(`T.acceptRequest('${codeB}'), 0`);
  await Promise.all([a, b].map((x) => x.until('[...T.online.values()][0]?.version >= 3')));

  await step('criar um grupo e chamar um amigo', async () => {
    await a.click('#group-new'); await a.type('make-name', 'Turma do <b>VOID</b>'); await sleep(400); await a.shot('group-new');
    await a.press('#make-form', 'Criar');
    await a.until("$('group-invite').open"); await sleep(400); await a.shot('group-invite');
    await a.press('#invite-list', 'Chamar');
    await b.until("$('toasts').innerText.includes('Te chamou para o grupo Turma')");
    await b.press('#toasts', 'Entrar');
    await b.until("T.state.view === 'group'");
    await Promise.all([a, b].map((x) => x.until(`T.peopleOf(${G}).length === 2`)));
    assert(!await b.ev("document.querySelector('#g-face b b, #rail-groups b b')"), 'HTML was injected');
    await a.press('#group-invite', 'Pronto');
  });
  await step('entrar com o convite, sem ser amigo de ninguém', async () => {
    await c.click('#group-new'); await c.type('make-code', await b.ev(`T.inviteCode(${G})`)); await c.press('#join-form', 'Entrar');
    const start = Date.now();
    await c.until("T.state.view === 'group'");
    const ms = Date.now() - start;
    await Promise.all([a, b, c].map((x) => x.until(`T.peopleOf(${G}).length === 3`)));
    await a.until(`T.mates.has('${codeC}') && $('toasts').innerText.includes('Entrou no grupo')`);
    assert(await a.ev('T.friends.size === 1') && await c.ev('T.friends.size === 0'), 'became friends');
    return `${ms} ms`;
  });
  await step('conversar', async () => {
    await b.click('[data-view=friends]'); await sleep(400);
    await a.ev("document.hasFocus = () => true"); await c.ev("document.hasFocus = () => true");
    await write(a, 'Bora jogar hoje?'); await write(a, '<img src=x onerror=alert(1)>'); await c.until(`${lines}.includes('onerror')`);
    await write(c, 'Bora 😀 https://example.com/x'); await a.until(`${lines}.endsWith('example.com/x')`);
    await b.until(`document.querySelector('#rail-groups .count')?.textContent === '3'`);
    assert(await a.ev("!document.querySelector('#g-messages img[src=x]') && document.querySelector('#g-messages a').href === 'https://example.com/x'"), 'text turned into HTML');
    assert(await a.ev(`!${G}.unread`) && await b.ev(`$('toasts').innerText.includes('Caio, em Turma')`), 'wrong notices');
    await b.shot('group-unread');
    await b.ev("document.hasFocus = () => true"); await b.click('#rail-groups button'); await b.until("!document.querySelector('#rail-groups .count')");
    await sleep(600); await b.shot('group-chat');
  });
  await step('nada falsificado entra', async () => {
    await b.ev(`(() => { const g = ${G}, to = T.nearby('${codeA}'), old = g.messages[0], caio = g.people['${codeC}'];
      to.send({ t: 'g-msgs', g: g.id, list: [{ ...old, id: 'abcdef123456', text: 'mentira' }, { ...old, id: 'abcdef123457', by: '${codeC}' }] });
      to.send({ t: 'g-people', g: g.id, list: [{ ...caio, out: true, at: Date.now() + 5 }] });
      to.send({ t: 'g-info', g: g.id, info: { ...g.info, rev: 9, name: 'Roubado' }, key: g.key });
      to.send({ t: 'g-info', g: g.id, info: { ...g.info, rev: 9, name: 'Roubado', owner: '${codeB}', pub: T.identity.pub }, key: g.key }); })()`);
    await sleep(1200);
    assert(await a.ev(`${G}.messages.length === 3 && T.isIn(${G}, '${codeC}') && ${G}.info.name.startsWith('Turma')`), 'accepted');
  });
  await step('banner com GIF chega para todos', async () => {
    await a.click('#g-edit'); await a.type('edit-room', 'Jogos'); await a.press('#edit-room-form', 'Criar sala');
    await a.ev(`(async () => { const t = new DataTransfer(); t.items.add(await (${gifFile})()); $('group-banner-file').files = t.files; $('group-banner-file').dispatchEvent(new Event('change')); })()`); await a.fit();
    await a.until(`${G}.info.banner?.clip`); await sleep(400); await a.shot('group-edit'); await a.press('#group-edit', 'Pronto');
    await Promise.all([a, b, c].map((x) => x.until("document.querySelector('#g-banner video')?.videoWidth > 0 && $('g-rooms').innerText.includes('Jogos')")));
    assert(await c.ev(`T.clipUrl(${G}.info.banner.still)`), 'no still picture');
    await sleep(500); await c.shot('group-banner');
  });
  await step('sala do grupo com um clique, e todos veem quem está nela', async () => {
    await a.click('#g-rooms .open'); await a.until('T.state.voice'); await b.click('#g-rooms .open'); await b.until('T.state.voice');
    await Promise.all([a, b].map((x) => x.until('T.members.size === 1')));
    await c.until("$('g-rooms').innerText.includes('Ana, Beto')"); await sleep(400); await c.shot('group-rooms');
    assert(await a.ev("$('copy').hidden && !$('room-group').hidden && localStorage.code === undefined && !$('code').value"), 'the code of the room shows');
    await a.shot('group-room');
    await b.click('#leave'); await b.until("T.state.view === 'group' && !T.state.room");
    await c.until("!$('g-rooms').innerText.includes('Beto')");
  });
  await step('quem estava fora recebe o que perdeu', async () => {
    const { data } = b;
    b.close(); await c.until(`!T.nearby('${codeB}')`);
    await write(c, 'cadê o Beto?'); await a.until(`${G}.messages.length === 4`);
    const start = Date.now();
    b = await open('B', 9604, { data, voice: true, flags });
    await b.until(`${G}.messages.length === 4 && ${G}.unread === 1`);
    return `${((Date.now() - start) / 1000).toFixed(1)} s, já com o app abrindo`;
  });
  await step('remover alguém troca a chave, sem mexer no microfone de quem ficou', async () => {
    await c.click('#g-rooms .open'); await a.until('T.members.size === 1'); await c.until('T.state.voice'); await c.ev('T.leaveVoice()'); await a.ev('T.toggleMute()');
    const old = await a.ev('T.state.room.code');
    await a.click('#rail-groups button'); await a.ev("[...document.querySelectorAll('#g-people .open')].find((x) => x.innerText.includes('Beto')).click()"); await sleep(400); await a.shot('group-person');
    await a.press('#person', 'Remover do grupo'); await a.press('#person', 'Remover do grupo mesmo?');
    await b.until("T.groups.size === 0 && $('toasts').innerText.includes('não faz mais parte')");
    await Promise.all([a, c].map((x) => x.until(`T.state.room && T.state.room.code !== '${old}' && T.members.size === 1`)));
    await a.until('T.state.voice'); await sleep(1500);
    assert(await a.ev('T.state.voice.muted && !T.state.voice.mic.track.enabled'), 'microphone came back on');
    assert(!await c.ev('T.state.voice'), 'entered the voice chat by itself');
    const back = () => c.ev(`T.inviteCode(${G})`).then((i) => b.ev(`T.joinGroup(T.readInvite('${i}')).then(([r]) => r)`));
    assert(await back() === 'removed', 'came back alone');
    assert(await a.ev(`T.inviteTo(${G}, '${codeB}')`) === 'ok' && !await a.ev(`T.isIn(${G}, '${codeB}')`), 'in before accepting');
    assert(await back() === 'ok', 'could not return');
    await Promise.all([a, b, c].map((x) => x.until(`T.peopleOf(${G}).length === 3`)));
  });
  await step('banner grande, que encolhe ao rolar para baixo e volta ao rolar para cima', async () => {
    await c.ev("document.querySelector('#rail-groups button').click()"); await c.until("$('g-head').classList.contains('with-banner')");
    for (let i = 1; i <= 24; i++) await a.ev(`T.say(${G}, 'mensagem ${i}')`);
    await c.until(`${lines}.includes('mensagem 24')`); await sleep(700);
    const look = async () => JSON.parse(await c.ev("(() => { const box = (n) => n.getBoundingClientRect(), chat = $('g-messages'), view = box(chat); return JSON.stringify({ banner: Math.round(box($('g-head')).height), seen: [...chat.querySelectorAll('p')].filter((p) => box(p).top >= view.top - 1 && box(p).bottom <= view.bottom + 1).length, gap: Math.round(chat.scrollHeight - chat.scrollTop - chat.clientHeight), form: box($('g-form')).bottom <= innerHeight, x: view.left + view.width / 2, y: view.top + view.height / 2, most: innerHeight * .4 }); })()"));
    const whole = await look(), wheel = async (deltaY, times) => { for (let i = 0; i < times; i++) { await c.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: whole.x, y: whole.y, deltaX: 0, deltaY }); await sleep(120); } await sleep(700); return look(); };
    await c.shot('group-banner-whole');
    assert(whole.banner >= Math.min(340, whole.most) - 2 && whole.gap < 2 && whole.form, `not whole: ${JSON.stringify(whole)}`);
    const strip = await wheel(100, 3); await c.shot('group-banner-strip');
    assert(strip.banner === 64 && strip.gap < 2 && strip.seen > whole.seen && strip.form, `not a strip: ${JSON.stringify(strip)}`);
    await a.ev(`T.say(${G}, 'nova')`); await c.until(`${lines}.endsWith('nova')`); await sleep(500);
    const after = await look();
    assert(after.banner === 64 && after.gap < 2, `moved with a new message: ${JSON.stringify(after)}`);
    const again = await wheel(-100, 3);
    assert(again.banner === whole.banner && again.gap > 200, `did not go back up: ${JSON.stringify(again)}`);
    return `${whole.banner} px, e ${strip.banner} px encolhido; de ${whole.seen} para ${strip.seen} mensagens à vista`;
  });
  await step('sair e apagar', async () => {
    await c.ev("T.state.group = [...T.groups.keys()][0]"); await c.click('#g-edit'); await c.press('#group-edit', 'Sair do grupo'); await c.press('#group-edit', 'Sair mesmo?');
    await Promise.all([a, b].map((x) => x.until(`T.peopleOf(${G}).length === 2`)));
    assert(await c.ev('!T.groups.size && !T.state.room'), 'still there');
    await a.ev(`T.deleteGroup(${G})`); await b.until('T.groups.size === 0'); await a.until('T.mates.size === 0');
    assert(await a.ev('T.online.size === 1'), 'the friend went along');
  });
});
