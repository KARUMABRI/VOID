// Free, busy or hidden; and the hours played, only for the friends I choose.
const { scenario, sleep, assert } = require('./harness');

scenario('status e horas', async ({ step, open }) => {
  const [a, b, c] = await Promise.all([9831, 9832, 9833].map((port, i) => open('ABC'[i], port)));
  const [codeA, codeB, codeC] = await Promise.all([a, b, c].map((x) => x.ev('T.identity.code')));
  await a.type('name', 'Ana'); await b.type('name', 'Beto'); await c.type('name', 'Caio');
  await Promise.all([a, b, c].map((x) => x.until('T.reachable()')));
  for (const [x, code] of [[b, codeB], [c, codeC]]) { await x.ev(`T.ask('${codeA}'), 0`); await a.until(`T.requests.has('${code}')`); await a.ev(`T.acceptRequest('${code}'), 0`); }
  await a.until('T.online.size === 2'); await Promise.all([b, c].map((x) => x.until("document.querySelectorAll('#rail-friends button').length === 1")));
  const pick = (i) => a.ev(`document.querySelectorAll('#status-list input')[${i}].click()`);
  const say = (text) => b.ev(`T.say(T.privateWith('${codeA}'), '${text}')`);

  await step('ocupado: os amigos veem, e nada me chama', async () => {
    await a.click('#rail-status'); await sleep(350); await a.shot('status-menu'); await pick(1);
    await b.until("document.querySelector('#rail-friends .busy')"); await b.click('[data-view=friends]'); await sleep(300); assert(await b.ev("$('group-online').innerText.includes('Ocupado')"), 'not told');
    await a.ev("window.calls = 0, window.Notification = class { constructor() { calls++; } }, document.hasFocus = () => false");
    await say('ei'); await a.until("document.querySelector('#rail-chats .count')"); await sleep(500);
    assert(await a.ev("!calls && ![...$('toasts').children].some((n) => n.innerText.split('\\n').includes('ei'))"), 'got a notice');
    await pick(0); await say('agora sim'); await a.until("calls === 1 && $('toasts').innerText.includes('agora sim')");
  });
  await step('invisível: apareço offline, e as mensagens chegam', async () => {
    await a.ev("T.profile.game = { name: 'Jogo', since: Date.now() - 9e5 }, T.publish(T.gamePart())"); await b.until("$('group-online').innerText.includes('Jogando Jogo')");
    await pick(2); await b.until("!document.querySelector('#rail-friends button') && $('group-offline').innerText.includes('Ana')");
    assert(await b.ev('T.online.size === 1 && T.online.values().next().value.game === null'), 'the game leaked');
    await say('chega?'); await a.until("[...T.privates.values()][0].messages.length === 3"); await b.shot('status-hidden');
    await a.ev("T.profile.game = null"); await pick(0); await b.until("document.querySelector('#rail-friends button')");
  });
  await step('horas da semana, só para quem eu deixar', async () => {
    await a.ev(`(() => { let t = Date.now(); const play = (name, minutes) => { T.profile.game = { name, since: t }; T.count(t); for (let i = 0; i < minutes; i++) T.count(t += 60000); }; play('Stardew Valley', 200); play('Hades II', 45); T.profile.game = null; T.count(t); T.count(t + 9e6); })()`);
    const list = JSON.parse(await a.ev('JSON.stringify(T.mine().map((g) => [g.name, Math.round(g.ms / 60000)]))')); assert(JSON.stringify(list) === '[["Stardew Valley",200],["Hades II",45]]', JSON.stringify(list));
    await sleep(600); const seen = (x) => x.ev('T.online.values().next().value.hours.length'); assert(await seen(b) === 0 && await seen(c) === 0, 'told without permission');
    await a.click('[data-view=profile]'); await a.type('p-hours', 'some'); await a.until("!$('p-hours-who').hidden && $('p-hours-who').children.length === 2");
    await a.ev("[...$('p-hours-who').children].find((n) => n.innerText.includes('Beto')).querySelector('input').click()"); await b.until('T.online.values().next().value.hours.length === 2'); await sleep(500);
    assert(await seen(c) === 0, 'told the wrong friend'); await a.shot('hours-mine');
    await b.click('#rail-friends button'); await sleep(700); await b.shot('hours-friend'); assert(await b.ev("$('person-card').innerText.includes('3 h 20 min')"), 'not on the card');
    await a.type('p-hours', 'none'); await b.until('T.online.values().next().value.hours.length === 0');
    await b.ev(`T.online.values().next().value.send({ t: 'hours', list: [['x', 1e9], [{}, 3], ['ok', 5]] })`); await sleep(500); assert(await a.ev(`T.online.get('${codeB}').hours.length === 1`), 'took nonsense');
  });
});
