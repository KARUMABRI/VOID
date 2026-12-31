// Who gets into a room: asking the host, invitations, and those who try to cheat.
const { scenario, createRoom, sleep, assert } = require('./harness');

const toasts = (text) => `$('toasts').innerText.includes(${JSON.stringify(text)})`;
const knock = async (x, code) => { await x.type('code', code); await x.click('#enter'); };
const status = (text) => `$('home-status').textContent.includes(${JSON.stringify(text)})`;
const quiet = async (x, message) => { await sleep(700); assert(await x.ev(`!T.asking().length && !${toasts('Quer entrar')}`), message); }; // a closed notice takes a moment to fade

scenario('entrada', async ({ step, open }) => {
  let [a, b, c] = await Promise.all([9631, 9632, 9633].map((port, i) => open('ABC'[i], port)));
  for (const [x, name] of [[a, 'Ana'], [b, 'Beto'], [c, 'Caio']]) { await x.type('name', name); await x.ev("T.setPref('approve', 'all')"); }
  await Promise.all([a, b, c].map((x) => x.until('T.reachable()')));
  let code;

  await step('o anfitrião decide, e antes disso nada chega a quem espera', async () => {
    code = await createRoom(a, 'Ana');
    await knock(b, code);
    const ms = await b.until(status('Esperando Ana deixar você entrar'));
    await a.until(toasts('Não está na sua lista de amigos')); await sleep(600); await a.shot('door-asking'); await b.shot('door-waiting');
    await b.ev("[...T.state.waiting.knocks.values()][0].lines[0].send({ t: 'watch' })"); await sleep(500);
    assert(await a.ev('!T.members.size') && await b.ev('!T.members.size && !T.state.room'), 'in before the answer');
    await a.press('#toasts', 'Deixar entrar');
    const took = Math.max(...await Promise.all([a, b].map((x) => x.until('T.state.room && T.members.size === 1'))));
    await quiet(a, 'the question stayed on screen');
    return `pergunta em ${ms} ms, entrada em ${took} ms`;
  });
  await step('desistir de esperar, ser recusado, e insistir logo depois não adianta', async () => {
    await knock(c, code); await a.until(toasts('Quer entrar'));
    await quiet(b, 'a guest was asked too');
    await c.click('#enter'); await c.until('!T.state.waiting'); await quiet(a, 'still asking for someone who gave up');
    await knock(c, code); await a.until(toasts('Quer entrar'));
    await a.press('#toasts', 'Recusar'); await c.until(status('Não deixaram você entrar')); await c.until('!T.state.waiting');
    await knock(c, code); await c.until("!T.state.waiting && $('enter').textContent === 'Entrar'"); await sleep(300);
    await quiet(a, 'asked again'); assert(await a.ev('T.members.size === 1'), 'got in');
  });
  await step('passe falso ou de outra pessoa não abre a porta', async () => {
    await a.ev('T.state.room.refused.clear()');
    const origin = await a.ev('T.state.room.origin'), stolen = await b.ev('JSON.stringify(T.state.room.pass)');
    for (const pass of [stolen, "{ by: T.identity.pub, sig: 'AAAA', up: null }", `await T.signPass({ prefix: 'x', origin: '${origin}', pass: null }, T.identity.code)`, `await T.signPass({ prefix: T.state.waiting?.prefix ?? '', origin: '${origin}', pass: ${stolen} }, T.identity.code)`]) {
      await c.ev(`(async () => { T.leave(); await T.join('${code}', { origin: '${origin}', pass: ${pass} }); })()`);
      await c.until(status('Esperando Ana')); await sleep(400);
      assert(await c.ev('!T.state.room') && await a.ev('T.members.size === 1') && await b.ev('T.members.size === 1'), `let in with ${pass}`);
    }
    await c.ev('T.leave()'); await a.until(`!${toasts('Quer entrar')}`);
  });
  await step('ligação perdida volta sozinha, sem perguntar', async () => {
    await b.ev('T.members.drop([...T.members.keys()][0])'); await a.until('!T.members.size');
    const ms = await a.until('T.members.size === 1', 30000);
    await quiet(a, 'asked again');
    return `${(ms / 1000).toFixed(1)} s`;
  });
  await step('app que fecha de repente volta para a sala, sem perguntar', async () => {
    const { data } = b; b.kill(); await sleep(800);
    b = await open('B', 9634, { data }); await b.ev("T.setPref('approve', 'all')");
    await knock(b, code); await b.until('T.state.room && T.members.size === 1', 45000);
    await quiet(a, 'asked again');
  });
  await step('anfitrião sai: quem ficou responde, e ele volta direto', async () => {
    await a.click('#leave'); await b.until('!T.members.size');
    await knock(c, code); await b.until(toasts('Quer entrar')); await b.press('#toasts', 'Deixar entrar');
    await c.until('T.members.size === 1');
    await knock(a, code); await Promise.all([a, b, c].map((x) => x.until('T.members.size === 2')));
    await quiet(b, 'the host had to ask');
    await c.click('#leave'); await a.until('T.members.size === 1');
  });
  await step('versão antiga não entra, e o anfitrião é avisado', async () => {
    await c.ev(`(async () => { const { prefix, auth } = ${await a.ev('JSON.stringify(T.state.room, ["prefix", "auth"])')}; window.got = []; const peer = await T.openPeer(prefix + 5);
      const old = (conn) => { conn.on('open', () => conn.send({ t: 'hello', auth, name: 'Antigo', live: null, session: 'x' })); conn.on('data', (m) => got.push(m.t)); };
      peer.on('connection', old); T.dial(peer, prefix + (${await a.ev('T.state.room.seat')}), old, { what: 'sala' }); })()`);
    await a.until(toasts('versão antiga do VOID'));
    assert(await a.ev('T.members.size === 1') && !await c.ev("got.some((t) => ['hello', 'profile'].includes(t))"), 'learned something');
    // With them still sitting there, everyone else comes and goes as before.
    await b.click('#leave'); await a.until('!T.members.size'); await knock(b, code); await b.until('T.members.size === 1');
    // In a room of theirs, I'm told why I can't come in.
    await a.click('#leave'); await b.click('#leave'); await b.ev("localStorage.removeItem('pass')"); await knock(b, code); await b.until(status('versão antiga do VOID'));
  });
});
