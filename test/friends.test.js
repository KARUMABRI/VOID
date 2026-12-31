const { scenario, sleep, assert } = require('./harness');

const picture = (kind, w, h) => `(async () => {
  const c = Object.assign(document.createElement('canvas'), { width: ${w}, height: ${h} }), x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, ${w}, ${h}); g.addColorStop(0, '#3b6ea5'); g.addColorStop(1, '#e07a5f'); x.fillStyle = g; x.fillRect(0, 0, ${w}, ${h});
  for (let i = 0; i < 4000; i++) { x.fillStyle = 'hsl(' + Math.random() * 360 + ' 60% 50% / .25)'; x.fillRect(Math.random() * ${w}, Math.random() * ${h}, 9, 9); }
  const t = new DataTransfer(); t.items.add(new File([await new Promise((r) => c.toBlob(r))], 'x.png', { type: 'image/png' }));
  $('${kind}-file').files = t.files; $('${kind}-file').dispatchEvent(new Event('change')); })()`;

scenario('amigos', async ({ step, open }) => {
  let [a, b] = await Promise.all([open('A', 9411), open('B', 9412)]);
  const codeA = await a.ev('T.identity.code'), codeB = await b.ev('T.identity.code');
  await a.type('name', 'Ana'); await b.type('name', 'Beto');

  await step('perfil com foto e banner', async () => {
    await a.click('[data-view=profile]');
    await a.type('p-bio', 'Só <b>RPG</b> hoje'); await a.type('p-color', '#4f8cff');
    await a.ev(picture('avatar', 900, 600)); await a.fit(); await a.until('T.profile.avatar'); await a.ev(picture('banner', 1920, 1080)); await a.fit();
    await a.until("T.profile.avatar && T.profile.banner && $('p-status').textContent === 'Salvo'");
    await sleep(500); await a.shot('profile');
  });
  await step('códigos inválidos explicados', async () => {
    await b.click('[data-view=friends]');
    for (const [code, words] of [['abc', 'não está completo'], [codeB, 'próprio código']]) {
      await b.type('add-code', code); await b.press('#add', 'Adicionar');
      assert((await b.ev("$('add-status').textContent")).includes(words), `wrong message for ${code}`);
    }
  });
  await step('pedir e aceitar amizade', async () => {
    await Promise.all([a, b].map((x) => x.until('T.reachable()')));
    await b.type('add-code', codeA.toUpperCase()); await b.press('#add', 'Adicionar');
    const ms = await a.until('T.requests.size === 1');
    await a.click('[data-view=friends]'); await sleep(500); await a.shot('request');
    await a.press('#group-requests', 'Aceitar');
    await Promise.all([a, b].map((x) => x.until('T.online.size === 1')));
    await b.until("$('toasts').innerText.includes('Ana')");
    await a.until("!$('toasts').innerText.includes('Quer ser')");
    return `pedido chegou em ${ms} ms`;
  });
  await step('perfil do amigo chega inteiro', async () => {
    await b.until('[...T.online.values()][0].banner');
    const [av, bn] = JSON.parse(await a.ev('JSON.stringify([T.profile.avatar, T.profile.banner])'));
    assert(await b.ev(`(() => { const c = [...T.online.values()][0]; return c.avatar === ${JSON.stringify(av)} && c.banner === ${JSON.stringify(bn)}; })()`), 'images differ');
    await b.click('#group-online .open'); await sleep(500); await b.shot('friend');
    assert(!await b.ev("$('person-card').querySelector('.bio b')"), 'HTML was injected');
    await b.ev("$('person').close()");
  });
  await step('esconder e mostrar o jogo', async () => {
    await a.ev("T.profile.game = { name: 'Jogo Teste', since: Date.now() - 720000 }, T.broadcast(T.gamePart())");
    await b.until("$('group-online').innerText.includes('Jogando Jogo Teste, há 12 min')");
    await b.shot('friends');
    await a.click('#p-game'); await b.until('![...T.online.values()][0].game');
    await a.click('#p-game'); await b.until('[...T.online.values()][0].game');
  });
  await step('convidar para a sala', async () => {
    await b.press('#group-online', 'Chamar para a sala');
    await a.until("$('toasts').innerText.includes('Te chamou')"); await sleep(500); await a.shot('invite');
    await a.press('#toasts', 'Entrar');
    await Promise.all([a, b].map((x) => x.until('T.members.size === 1')));
    await a.until('!$("room").hidden'); await sleep(600); await a.shot('room');
  });
  await step('dados maliciosos ignorados', async () => {
    await a.ev("T.broadcast({ t: 'img', kind: 'avatar', i: 0, n: 1, d: 'https://x.test/a.png' }, { t: 'img', kind: '__proto__', i: 0, n: 1, d: 'x' }, { t: 'profile', name: 'Z'.repeat(99), color: 'red;x', code: '<b>' }, { t: 'game', name: { a: 1 }, ms: 'x' })");
    const ms = await b.until('[...T.members.values()][0].name.length === 24');
    const r = await b.ev("(() => { const f = [...T.members.values()][0]; return [f.avatar.slice(0, 15), f.name.length, f.color, f.code, f.game?.name].join(); })()");
    assert(r === `data:image/webp,24,#75884a,${await a.ev('T.identity.code')},[object Object]`, r); // the code is proven, not claimed
    // An online friend is not in the room, so must not be able to ask for the screen.
    await a.ev("[...T.online.values()][0].send({ t: 'watch' })"); await sleep(300);
    assert(await b.ev('![...T.online.values()][0].out'), 'friend outside the room got a stream');
    await a.ev('T.publish(...T.wholeProfile())');
    return `${ms} ms`;
  });
  await step('identidade falsa recusada', async () => {
    const r = await a.ev("(async () => { const other = await T.codeOf('x.y'); return [await T.verify(T.identity.pub, 'a', await T.identity.sign('a')), await T.verify(T.identity.pub, 'b', await T.identity.sign('a')), other === T.identity.code].join(); })()");
    assert(r === 'true,false,false', r);
  });
  await step('amigo fecha e volta: offline, depois online sozinho', async () => {
    const { data } = a; a.close();
    const left = await b.until('T.online.size === 0', 40000);
    await b.click('[data-view=friends]'); await sleep(400);
    assert(await b.ev("$('group-offline').innerText.includes('Visto')"), 'not listed offline'); await b.shot('offline');
    await sleep(1500);
    a = await open('A', 9413, { data });
    assert(await a.ev('T.identity.code') === codeA, 'identity changed');
    assert(await a.ev('T.friends.size') === 1, 'friends list was not kept');
    return `offline em ${(left / 1000).toFixed(1)} s, online em ${((await b.until('T.online.size === 1', 100000)) / 1000).toFixed(1)} s`;
  });
  await step('remover amigo some dos dois lados', async () => {
    await b.click('#group-online .open');
    await b.press('#person-actions', 'Remover amigo'); await b.press('#person-actions', 'Remover mesmo?');
    await Promise.all([a, b].map((x) => x.until('T.friends.size === 0 && T.online.size === 0')));
  });
});
