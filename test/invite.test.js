// Friends and strangers at the door: names that lie, safety numbers, invitations.
const { scenario, createRoom, sleep, assert } = require('./harness');

const toasts = (text) => `$('toasts').innerText.includes(${JSON.stringify(text)})`;
const knock = async (x, code) => { await x.type('code', code); await x.click('#enter'); };
const status = (text) => `$('home-status').textContent.includes(${JSON.stringify(text)})`;
const quiet = async (x, message) => { await sleep(700); assert(await x.ev(`!T.asking().length && !${toasts('Quer entrar')}`), message); }; // a closed notice takes a moment to fade

scenario('convites', async ({ step, open }) => {
  const [a, b, c] = await Promise.all([9641, 9642, 9643].map((port, i) => open('ABC'[i], port)));
  for (const [x, name] of [[a, 'Ana'], [b, 'Beto'], [c, 'Caio']]) { await x.type('name', name); await x.ev("T.setPref('approve', 'all')"); }
  await Promise.all([a, b, c].map((x) => x.until('T.reachable()')));
  const code = await createRoom(a, 'Ana');
  const befriend = async (x, y) => {
    await x.ev(`T.ask('${await y.ev('T.identity.code')}')`); await y.until('T.requests.size');
    await y.ev('T.acceptRequest([...T.requests.keys()][0])'); await x.until('T.online.size');
  };

  await step('amigo falso: mesmo nome, outra pessoa', async () => {
    await befriend(b, a); await a.until("[...T.friends.values()][0]?.name === 'Beto'");
    await c.type('name', 'Béto '); await knock(c, code);
    await a.until(toasts('usa o nome de um amigo seu, mas é outra pessoa')); await sleep(500); await a.shot('door-fake');
    await c.click('#enter'); await a.until(`!${toasts('Quer entrar')}`); await c.type('name', 'Caio');
  });
  await step('conferir a identidade: o mesmo número nos dois', async () => {
    const see = async (x) => { await x.click('#rail-friends .chip'); await x.press('#person', 'Conferir identidade'); await x.until("document.querySelectorAll('.number span').length === 6"); return x.ev("document.querySelector('.number').textContent"); };
    const [x, y] = [await see(a), await see(b)];
    assert(x === y && /^\d{30}$/.test(x), `${x} and ${y}`);
    await sleep(400); await a.shot('door-number');
    await a.press('#person', 'É igual, conferido'); await a.until("$('person-identity').innerText.includes('Identidade conferida')");
    assert(await a.ev("JSON.parse(localStorage.friends)[0].checked === true"), 'not kept');
    for (const p of [a, b]) await p.ev("$('person').close()");
  });
  await step('convite para uma pessoa, com prazo', async () => {
    await a.click('#door-open'); await a.click('#d-make'); await a.until("document.querySelector('#d-list code')"); await sleep(400); await a.shot('door-invite');
    await a.ev("$('door-menu').hidePopover()");
    const invite = await a.ev("document.querySelector('#d-list code').textContent");
    assert(/^[a-z2-9]{4}-[a-z2-9]{4}$/.test(invite) && !code.includes(invite), invite);
    await c.ev("localStorage.removeItem('pass')"); await a.ev('T.state.room.guests.clear()');
    await knock(c, invite); await c.until(status('Esperando Ana')); await a.until(toasts('Quer entrar'));
    assert(!await c.ev(`JSON.stringify([T.state.waiting.code, localStorage]).includes('${code}') && T.state.waiting.code === '${code}'`), 'knows the room already');
    await a.press('#toasts', 'Deixar entrar'); await c.until('T.members.size === 1'); await a.until('!T.invitations.size');
    await c.click('#leave'); await sleep(1500); await knock(c, invite);
    await c.until(status('não vale mais'));
    const short = await a.ev('T.makeInvitation({ minutes: 0.05, limit: 5 }).then((it) => it.code)'); await sleep(5000);
    await knock(c, short); await c.until(status('não vale mais')); await c.until('!T.state.waiting');
  });
  await step('só quem não é amigo pergunta, ou ninguém', async () => {
    await a.ev("T.state.room.guests.clear(), T.setPref('approve', 'strangers')");
    await knock(b, code); await a.until('T.members.size === 1');
    await c.ev("localStorage.removeItem('pass')"); await knock(c, code); await a.until(toasts('Quer entrar'));
    await a.ev("T.setPref('approve', 'none')"); await a.until(`T.members.size === 2 && !${toasts('Quer entrar')}`);
    await c.click('#leave'); await b.click('#leave'); await a.until('!T.members.size');
  });
  await step('amigo que eu chamo entra direto', async () => {
    await a.ev("T.state.room.guests.clear(), T.setPref('approve', 'all')"); await b.ev("localStorage.removeItem('pass')");
    await a.click('[data-view=friends]'); await a.press('#group-online', 'Chamar para a sala');
    await b.until(toasts('Te chamou')); await b.press('#toasts', 'Entrar'); await a.until('T.members.size === 1');
    await quiet(a, 'asked for someone I called');
  });
});
