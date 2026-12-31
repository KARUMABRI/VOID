// Answering, reacting, calling with @, and the private chat between two friends. Caio only shares the group.
const { scenario, sleep, assert } = require('./harness');

const G = '[...T.groups.values()][0]', P = '[...T.privates.values()][0]';
const last = `${G}.messages.at(-1)`;
const write = async (x, text) => { await x.ev(`$('g-text').value = ${JSON.stringify(text)}`); await x.ev("$('g-form').requestSubmit()"); };
const rowWith = (text) => `[...document.querySelectorAll('#g-messages li')].find((n) => n.querySelector('.body')?.innerText.includes(${JSON.stringify(text)}))`;

scenario('conversas', async ({ step, open }) => {
  let [a, b, c] = await Promise.all([9811, 9812, 9813].map((port, i) => open('ABC'[i], port)));
  const [codeA, codeB, codeC] = await Promise.all([a, b, c].map((x) => x.ev('T.identity.code')));
  await a.type('name', 'Ana'); await b.type('name', 'Beto Silva'); await c.type('name', 'Caio');
  await Promise.all([a, b, c].map((x) => x.until('T.reachable()')));
  await b.ev(`T.ask('${codeA}'), 0`); await a.until('T.requests.size'); await a.ev(`T.acceptRequest('${codeB}'), 0`); await a.until('T.online.size');
  await a.ev("T.createGroup('Turma').then(() => 0)"); const invite = await a.ev(`T.inviteCode(${G})`);
  await Promise.all([b, c].map((x) => x.ev(`T.joinGroup(T.readInvite('${invite}')).then(([r]) => r)`)));
  await Promise.all([a, b, c].map((x) => x.until(`T.peopleOf(${G}).length === 3`)));
  await Promise.all([a, b, c].map((x) => x.ev("document.hasFocus = () => true, document.querySelector('#rail-groups button').click()")));
  await Promise.all([[a, codeC], [b, codeC], [c, codeA], [c, codeB]].map(([x, code]) => x.until(`T.nearby('${code}')?.version >= 5`)));

  await step('responder, e a resposta mostra a quem foi', async () => {
    await write(a, 'Que horas hoje?'); await c.until(`${rowWith('Que horas')}`);
    await c.ev(`${rowWith('Que horas')}.querySelector('.tools [title=Responder]').click()`); assert(await c.ev("!$('g-answer').hidden && $('g-answer').innerText.includes('Que horas hoje?')"), 'no box');
    await c.shot('chat-answering'); await write(c, 'Às nove');
    await Promise.all([a, b].map((x) => x.until(`${rowWith('Às nove')}?.querySelector('.quote')?.innerText.includes('Que horas hoje?')`)));
    assert(await a.ev(`${rowWith('Às nove')}.classList.contains('for-me')`) && !await b.ev(`${rowWith('Às nove')}.classList.contains('for-me')`), 'wrong person marked');
    assert(await c.ev("$('g-answer').hidden"), 'still answering');
  });
  await step('reagir, somar e tirar', async () => {
    const id = await a.ev(`${last}.id`), felt = (x) => x.ev(`[...document.querySelectorAll('#g-messages .felt button')].map((n) => n.innerText.replace(/\\s/g, '')).join()`);
    await a.ev(`${rowWith('Às nove')}.querySelector('.tools [title=Reagir]').click()`); await a.until("$('emoji-menu').matches(':popover-open')"); await sleep(250); await a.shot('chat-picker');
    await a.ev("[...$('emoji-menu').children].find((n) => n.textContent === '🔥').click()");
    await b.until("document.querySelector('#g-messages .felt button')"); await b.click('#g-messages .felt button');
    for (const x of [a, b, c]) await x.until("document.querySelector('#g-messages .felt button')?.innerText.includes('2')");
    await a.click('#g-messages .felt button'); await c.until("document.querySelector('#g-messages .felt button')?.innerText.includes('1')");
    assert(await felt(c) === '🔥1', await felt(c));
    await b.ev(`T.nearby('${codeA}').send({ t: 'g-felt', g: ${G}.id, list: [{ m: '${id}', by: '${codeC}', at: Date.now(), e: ['💀'], sig: 'AAAA' }, { m: '${id}', by: '${codeB}', at: Date.now(), e: ['<b>'], sig: 'AAAA' }] })`);
    await sleep(800); assert(await felt(a) === '🔥1', 'took a false one');
  });
  await step('marcar com @, e o aviso chega mesmo com o grupo silenciado', async () => {
    await b.click('[data-view=friends]'); await b.ev(`T.setQuiet(${G}, true)`); await sleep(500);
    await write(a, 'só conversa'); await b.until(`${G}.unread === 1`); await sleep(400); assert(!await b.ev("$('toasts').innerText.includes('só conversa')"), 'a quiet group spoke');
    await a.ev("$('g-text').focus(), $('g-text').value = 'oi @be', $('g-text').dispatchEvent(new Event('input'))"); assert(await a.ev("$('g-names').innerText.includes('Beto Silva')"), 'no list'); await a.shot('chat-names');
    await a.ev("$('g-text').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }))"); assert(await a.ev("$('g-text').value") === 'oi @Beto Silva ', 'not completed');
    await a.ev("$('g-form').requestSubmit()"); await b.until("$('toasts').innerText.includes('chamou você em Turma')");
    await b.shot('chat-called');
    await b.ev("document.querySelector('#rail-groups button').click()"); await b.until("document.querySelector('#g-messages mark.me')"); await sleep(400); await b.shot('chat-group');
    assert(await c.ev("!document.querySelector('#g-messages mark.me') && !!document.querySelector('#g-messages mark')"), 'marked for the wrong one');
  });
  await step('conversa particular, que o terceiro nunca recebe', async () => {
    await a.click('[data-view=friends]'); await a.until("document.querySelector('#group-online .icon-button')"); await a.click('#group-online .icon-button'); await a.until("T.state.view === 'group' && $('g-side').hidden");
    await write(a, 'só entre nós'); await b.until(`T.privates.size && ${P}.unread === 1 && $('toasts').innerText.includes('só entre nós')`);
    await b.click('#rail-chats button'); await b.until(`${rowWith('só entre nós')} && !${P}.unread`);
    await b.ev(`${rowWith('só entre nós')}.querySelector('.tools [title=Responder]').click()`); await write(b, 'combinado'); await a.until(`${rowWith('combinado')}?.querySelector('.quote')`);
    await a.until(`${P}.messages[0].got`); await sleep(500); await a.shot('chat-private');
    const id = await a.ev(`${P}.id`);
    await c.ev(`T.nearby('${codeA}').send({ t: 'g-dm', g: '${id}', pub: T.identity.pub, have: [] }), T.nearby('${codeA}').send({ t: 'g-dm', g: 'dm-' + ['${codeA}', '${codeC}'].sort().join('-'), pub: T.identity.pub, have: [] })`); await sleep(900);
    assert(await c.ev(`!T.privates.size && ${G}.messages.every((m) => m.text !== 'só entre nós')`) && await a.ev('T.privates.size === 1'), 'leaked');
  });
  await step('mensagem para quem está offline espera, e chega quando a pessoa volta', async () => {
    const { data } = b; await b.close(); await a.until('!T.online.size', 40000);
    await write(a, 'lê quando puder'); await a.until("$('g-waiting').innerText.includes('offline')"); await a.shot('chat-waiting');
    b = await open('B', 9814, { data });
    await b.until(`${P}?.messages.length === 3 && ${P}.unread === 1`, 40000); await a.until(`${P}.messages.at(-1).got && !$('g-waiting').innerText`);
  });
  await step('apagar a conversa daqui não apaga lá, nem volta', async () => {
    await a.click('#g-wipe'); assert(await a.ev(`${P}.messages.length === 3`), 'did not ask'); await a.click('#g-wipe'); await a.until(`!${P}.messages.length`);
    const { data } = a; await a.close(); await b.until('!T.online.size', 40000);
    a = await open('A', 9815, { data }); await a.until('T.online.size', 40000); await sleep(1500);
    const n = [await a.ev(`${P}.messages.length`), await b.ev(`${P}.messages.length`), await a.ev(`${P}.cleared`)];
    assert(await a.ev(`!${P}.messages.length`) && await b.ev(`${P}.messages.length === 3`), `came back or vanished there: ${n}`);
  });
  await step('texto longo colado, como o relatório, vai inteiro em um arquivo', async () => {
    const paste = (text) => b.ev(`(() => { const d = new DataTransfer(); d.setData('text/plain', ${JSON.stringify(text)}); return $('g-text').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, cancelable: true })); })()`);
    await b.click('#rail-groups button'); assert(await paste('curto') && await b.ev("$('g-staged').hidden"), 'a short text became a file');
    const text = `VOID 2.6.1\n${'linha com acentuação\n'.repeat(200)}fim`; assert(!await paste(text), 'the long one was cut');
    await b.until("$('g-staged').innerText.includes('relatorio-void.txt')"); await b.ev("$('g-form').requestSubmit()");
    await a.until(`${G}.messages.some((m) => m.file?.name === 'relatorio-void.txt' && m.file.size === ${Buffer.byteLength(text.replace(/\n/g, '\r\n'))})`);
  });
});
