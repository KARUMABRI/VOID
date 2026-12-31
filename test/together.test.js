// Several screens at once, emojis over them, and the sound board.
const { scenario, createRoom, joinRoom, sleep, assert } = require('./harness');
const { flags, quiet } = require('./pretend-mic');

const share = async (x) => { await x.click('#share'); await x.until("document.querySelector('#sources button')"); await x.click('#sources button'); await x.ev("$('p-none') ?? 0"); await x.click('#start'); await x.until('T.state.share'); };

scenario('juntos', async ({ step, open }) => {
  const [a, b, c] = await Promise.all([9841, 9842, 9843].map((port, i) => open('ABC'[i], port, { voice: true, flags })));
  await Promise.all([a, b, c].map((x) => quiet(x)));
  const code = await createRoom(a, 'Ana'); await joinRoom(b, 'Beto', code); await joinRoom(c, 'Caio', code);
  await Promise.all([a, b, c].map((x) => x.until('T.members.size === 2 && T.state.voice')));

  await step('duas telas, uma grande, e um clique troca', async () => {
    await share(a); await share(b);
    await c.until("document.querySelectorAll('.tile .invite .primary').length === 2"); await c.ev("document.querySelectorAll('.tile .invite .primary').forEach((n) => n.click())");
    await c.until("[...document.querySelectorAll('.tile video')].filter((v) => v.videoWidth > 0).length === 2"); await sleep(500); await c.shot('screens-grid');
    await c.click('.tile .enlarge'); await sleep(700); await c.shot('screens-focus');
    const big = () => c.ev("document.querySelector('.tile.big .who b').textContent"), first = await big();
    const w = JSON.parse(await c.ev("JSON.stringify([...document.querySelectorAll('.tile')].map((t) => Math.round(t.getBoundingClientRect().width)))"));
    await c.click('.tile:not(.big) video'); await sleep(700); const second = await big(); assert(first !== second, 'did not trade');
    assert(await c.ev("[...document.querySelectorAll('.tile video')].every((v) => !v.paused && v.videoWidth > 0)"), 'one stopped');
    return `${Math.max(...w)} e ${Math.min(...w)} px; ${first} e depois ${second}`;
  });
  await step('emoji flutua na mesma tela para todos', async () => {
    await c.click('#react'); await c.until("$('emoji-menu').matches(':popover-open')"); await c.ev("for (const e of ['🔥', '😂', '👏']) [...$('emoji-menu').children].find((n) => n.textContent === e).click()");
    for (const x of [a, b, c]) await x.until("document.querySelectorAll('.floating').length === 3", 3000);
    const seat = await c.ev('T.state.focus.key'), owner = await a.ev('T.state.room.seat') === seat ? a : b, other = owner === a ? b : a;
    assert(await owner.ev("!!document.querySelector('.preview .floating')") && await other.ev("!!document.querySelector('.tile:not(.preview) .floating')"), 'over the wrong screen');
    await sleep(500); await c.shot('floating'); await sleep(4000); assert(await c.ev("!document.querySelector('.floating')"), 'left behind');
    await c.ev(`(() => { for (let i = 0; i < 50; i++) for (const m of T.members.values()) m.send({ t: 'react', e: '💯', on: null }); for (const m of T.members.values()) m.send({ t: 'react', e: '<img src=x>', on: 'x' }); })()`); await sleep(500);
    assert(await a.ev("document.querySelectorAll('.floating').length <= 12"), 'no limit');
  });
  await step('mesa de sons: todos ouvem, com limite', async () => {
    await Promise.all([a, b].map((x) => x.ev('window.got = [], T.whenEffect((c, id) => got.push(`${c?.name} ${id}`))')));
    await c.click('#board'); await sleep(350); await c.shot('board'); await c.ev("[...$('board-list').children].find((n) => n.innerText.includes('Buzina')).click()");
    for (const x of [a, b]) { await x.until("got.join() === 'Caio buzina'", 3000); await x.until("$('status').textContent === 'Caio tocou Buzina'"); }
    await c.ev(`(() => { for (let i = 0; i < 30; i++) for (const m of T.members.values()) m.send({ t: 'effect', id: 'moeda' }); })()`); await sleep(500); assert(await a.ev('got.length') === 4, 'no limit');
    await b.ev('T.leaveVoice()'); await sleep(3200); await b.ev('got.length = 0'); await c.ev("T.playEffect('moeda')"); await sleep(600); assert(await b.ev("got.length === 0 && $('board').hidden"), 'heard outside the voice chat');
  });
});
