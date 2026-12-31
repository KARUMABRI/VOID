// A room that friends can see and enter without a code.
const { scenario, sleep, assert } = require('./harness');

scenario('sala visível', async ({ step, open }) => {
  const [a, b, c] = await Promise.all([open('A', 9521), open('B', 9522), open('C', 9523)]);
  for (const [x, name] of [[a, 'Ana'], [b, 'Beto'], [c, 'Caio']]) await x.type('name', name);
  await Promise.all([a, b, c].map((x) => x.until('T.reachable()')));
  const befriend = async (x, y) => {
    await x.ev(`T.ask('${await y.ev('T.identity.code')}')`); await y.until('T.requests.size');
    await y.ev('T.acceptRequest([...T.requests.keys()][0])');
  };
  await befriend(a, b); await a.until('T.online.size === 1');
  await befriend(b, c); await b.until('T.online.size === 2'); // Caio knows Beto, not Ana
  const room = (x, name) => `[...T.online.values()].find((p) => p.name === '${name}')?.room`;

  await step('visível: o amigo vê e entra sem código', async () => {
    await a.click('#create'); await a.until('T.state.room');
    await a.until("$('open-now').checked && !$('open-row').hidden && $('stage').innerText.includes('já veem a sala')");
    await a.ev("$('toasts').style.display = 'none'"); await sleep(700); await a.shot('open-mine');
    const ms = await b.until("!$('open-rooms').hidden && $('open-rooms').innerText.includes('Com uma sala aberta')");
    await sleep(500); await b.shot('open-home');
    await b.click('[data-view=friends]'); await sleep(500); await b.shot('open-friends');
    await b.press('#group-online', 'Entrar na sala');
    await Promise.all([a, b].map((x) => x.until('T.members.size === 1')));
    assert(await a.ev('T.state.room.code') === await b.ev('T.state.room.code'), 'another room');
    return `${ms} ms`;
  });
  await step('quem entrou não espalha a sala', async () => {
    assert(await b.ev("$('open-row').hidden"), 'guest can change it');
    await sleep(800); assert(!await c.ev(room(c, 'Beto')), 'a friend of a friend sees it');
  });
  await step('desligar dentro da sala esconde na hora; ninguém cai', async () => {
    await b.until(`${room(b, 'Ana')}?.people === 2`);
    await a.click('#open-now'); await b.until(`!${room(b, 'Ana')}`);
    assert(await a.ev('T.members.size') === 1, 'someone was dropped');
    await b.click('#leave'); await a.until('T.members.size === 0'); await sleep(300);
    assert(await b.ev("$('open-rooms').hidden"), 'still listed');
  });
  await step('a escolha fica guardada: a próxima nasce escondida', async () => {
    await a.click('#leave'); assert(await a.ev("!$('open-next').checked"), 'not remembered');
    await a.click('#create'); await a.until('T.state.room'); await sleep(800);
    assert(!await b.ev(room(b, 'Ana')), 'hidden room was announced');
    await a.click('#open-now'); await b.until(room(b, 'Ana'));
  });
  await step('sair da sala apaga o aviso', async () => {
    await a.click('#leave'); await b.until(`!${room(b, 'Ana')} && $('open-rooms').hidden`);
  });
  await step('dados maliciosos ignorados', async () => {
    await a.ev("for (const m of [{ code: '<img src=x>', people: 1 }, { code: 'abcd-efgh-jkmn', people: 'x' }, { code: { a: 1 }, people: 2 }]) T.online.broadcast({ t: 'room', ...m })");
    await sleep(400); assert(!await b.ev(room(b, 'Ana')), 'accepted');
  });
});
