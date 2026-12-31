const { scenario, createRoom, joinRoom, sleep, assert } = require('./harness');

const friend = '[...T.members.values()][0]';
const share = async (app) => {
  await app.click('#share');
  await app.until("document.querySelector('#sources button')");
  await app.click('#sources button');
  await app.click('#start');
  await app.until('T.state.share');
};
const playing = "document.querySelector('.tile:not(.preview) video')?.videoWidth > 0";
const frames = `(async () => { for (const s of (await ${friend}.in.pc.getStats()).values()) if (s.type === 'inbound-rtp' && s.kind === 'video') return s.framesDecoded; })()`;
const audioSamples = `(async () => { for (const s of (await ${friend}.in.pc.getStats()).values()) if (s.type === 'inbound-rtp' && s.kind === 'audio') return s.totalSamplesReceived; })()`;
// Something always moving, so there are always new frames to count.
const animate = "(() => { const d = document.body.appendChild(document.createElement('div')); d.style.cssText = 'position:fixed;z-index:99;left:0;bottom:0;width:60px;height:8px;background:red'; d.animate([{ transform: 'none' }, { transform: 'translateX(600px)' }], { duration: 1500, iterations: Infinity }); })()";

scenario('transmissão', async ({ step, open }) => {
  const [a, b] = await Promise.all([open('A', 9401), open('B', 9402)]);
  await a.shot('home');
  await step('entrar na sala', async () => { await joinRoom(b, 'Beto', await createRoom(a, 'Ana')); await a.until('T.members.size === 1'); });
  await a.ev(animate); await b.ev(animate);

  await step('compartilhar com prévia grande e sem som', async () => {
    await share(a);
    await a.until("$('stage').querySelector('.preview video')?.videoWidth > 0");
    assert(await a.ev("document.querySelector('.preview video').muted"), 'preview must be muted');
  });
  await step('assistir', async () => {
    await b.until("document.querySelector('.tile .invite .primary')");
    await b.click('.tile .invite .primary');
    const ms = await b.until(playing);
    await sleep(4500);
    const s = JSON.parse(await b.ev(`JSON.stringify(${friend}.stats)`));
    assert(s.height >= 700 && s.fps > 0, `bad stats ${JSON.stringify(s)}`);
    assert(await b.ev(audioSamples) > 48000, 'no audio');
    await b.shot('watching');
    return `${ms} ms até a imagem, ${s.height}p ${s.fps} fps, ${s.grade}`;
  });
  await step('luz em volta da tela, que desliga e liga', async () => {
    const lit = `(() => { const c = $('ambient'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 60) n++; return n / (d.length / 4); })()`;
    await b.until(`${lit} > .3`); await b.shot('ambient-on');
    await b.ev("T.setPref('ambient', false)"); await sleep(700);
    assert(await b.ev(`!T.isLit() && ${lit} === 0 && getComputedStyle($('ambient')).opacity === '0'`), 'still lit');
    await b.shot('ambient-off');
    await b.ev("T.setPref('ambient', true)"); await b.until(`T.isLit() && ${lit} > .3`);
    return `${Math.round(await b.ev(lit) * 100)}% do fundo aceso`;
  });
  await step('a água bate na imagem, e não nas faixas vazias ao lado dela', async () => {
    await b.ev("window.realFocus = document.hasFocus, document.hasFocus = () => true, T.setPref('falling', 'water')");
    for (const [w, h] of [[1300, 620], [900, 900]]) {
      await b.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }); await sleep(600); await b.ev("dispatchEvent(new Event('focus'))"); await sleep(900);
      const r = JSON.parse(await b.ev("(() => { const t = document.querySelector('.tile').getBoundingClientRect(), v = document.querySelector('.tile video'), k = Math.min(t.width / v.videoWidth, t.height / v.videoHeight), w = v.videoWidth * k, h = v.videoHeight * k; return JSON.stringify({ want: [t.x + (t.width - w) / 2, t.y + (t.height - h) / 2, w, h], got: T.falling().places.map((p) => [p.x, p.y, p.w, p.h]), tile: [t.width, t.height], round: getComputedStyle(v).borderRadius, drawn: (({ x, y, width, height }) => [x, y, width, height])(v.getBoundingClientRect()) }); })()"));
      assert(r.round === '18px' && r.drawn.every((n, i) => Math.abs(n - r.want[i]) < 1.5), `the corners are not round: ${JSON.stringify(r)}`);
      assert(r.got.some((p) => p.every((n, i) => Math.abs(n - r.want[i]) < 1.5)) && (r.want[2] < r.tile[0] - 20 || r.want[3] < r.tile[1] - 20), JSON.stringify(r));
      await sleep(1500); await b.shot(`water-${w}`);
    }
    await b.cdp('Emulation.clearDeviceMetricsOverride');
    const busy = await b.ev("(async () => { let n = 0; for (let i = 0; i < 40; i++) { if (document.activeViewTransition || document.documentElement.getAnimations({ subtree: true }).some((x) => x.effect?.pseudoElement?.includes('view-transition') || x.effect?.target?.matches?.('.tile, .tile video'))) n++; await new Promise((r) => setTimeout(r, 100)); } return n; })()");
    await b.ev("T.setPref('falling', 'off'), document.hasFocus = realFocus, 0");
    assert(busy === 0, `the picture is being blended ${busy} times in 40`);
  });
  await step('som estéreo e vídeo pela placa', async () => {
    const r = JSON.parse(await a.ev(`(async () => { const r = [...(await ${friend}.out.pc.getStats()).values()]; const v = r.find((s) => s.type === 'outbound-rtp' && s.kind === 'video'); return JSON.stringify([v.encoderImplementation, r.some((s) => s.sdpFmtpLine?.includes('stereo=1'))]); })()`));
    assert(r[1], 'audio is not stereo');
    return r[0];
  });
  await step('consertar a conexão sem perder a imagem', async () => {
    const same = await b.ev(`window.pcBefore = ${friend}.in.pc, ${friend}.in.pc.remoteDescription.sdp.match(/ice-ufrag:(\\S+)/)[1]`);
    await a.ev(`${friend}.out.offer(true)`);
    await b.until(`${friend}.in.pc.remoteDescription.sdp.match(/ice-ufrag:(\\S+)/)[1] !== ${JSON.stringify(same)}`);
    await sleep(1500);
    const before = await b.ev(frames);
    await sleep(1500);
    assert(await b.ev(`${friend}.in.pc === window.pcBefore && ${friend}.in.connected`), 'link was replaced');
    assert(await b.ev(frames) > before, 'picture stopped');
  });
  await step('imagem perdida volta sozinha', async () => {
    await a.ev(`${friend}.out.pc.close()`);
    await b.until(`${friend}.in?.pc !== window.pcBefore && ${friend}.in?.connected`, 60000);
    return `${await b.until(playing)} ms`;
  });
  await step('sala perdida volta sozinha e continua assistindo', async () => {
    await b.ev(`window.old = ${friend}, old.conn.peerConnection.close(), old.spare?.peerConnection.close(), old.conn.close()`);
    const ms = await b.until(`${friend} && ${friend} !== window.old && ${friend}.in?.connected`, 60000);
    await b.until(playing);
    return `${(ms / 1000).toFixed(1)} s`;
  });
  await step('os dois ao mesmo tempo, prévia vira miniatura', async () => {
    await share(b);
    await a.until("document.querySelector('.tile .invite .primary')");
    await a.click('.tile .invite .primary');
    await a.until(playing);
    await a.until("$('mini').querySelector('.preview video')?.paused === false");
    await sleep(700);
    await a.shot('two-way');
  });
  await step('parar com a janela do outro minimizada', async () => {
    b.show('minimized');
    await sleep(800);
    await a.click('#share');
    const ms = await b.until("!document.querySelector('.tile:not(.preview)')", 8000);
    b.show('normal');
    return `${ms} ms`;
  });
  await step('sair e voltar', async () => {
    await a.click('#leave');
    await b.until('T.members.size === 0');
    await a.until("!$('home').hidden");
    await a.click('#enter');
    await a.until(`T.members.size && ${friend}.live !== null`);
  });
  await step('queda repentina percebida', async () => { a.kill(); return `${((await b.until('T.members.size === 0', 40000)) / 1000).toFixed(1)} s`; });
});
