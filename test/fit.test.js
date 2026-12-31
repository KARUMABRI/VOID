// Fitting photos, GIFs and videos into their frame, with a real mouse.
const { scenario, sleep, assert } = require('./harness');

// Three upright stripes: red, green and blue, each a third of the width.
const stripes = (w, h) => `(x) => ['#e00000', '#00c000', '#0000e0'].forEach((c, i) => { x.fillStyle = c; x.fillRect(i * ${w} / 3, 0, ${w} / 3 + 1, ${h}); })`;
const photo = (kind, w, h) => `(async () => { const c = new OffscreenCanvas(${w}, ${h}); (${stripes(w, h)})(c.getContext('2d')); const t = new DataTransfer(); t.items.add(new File([await c.convertToBlob()], 'x.png', { type: 'image/png' })); $('${kind}-file').files = t.files; $('${kind}-file').dispatchEvent(new Event('change')); })()`;
const video = (kind, w, h) => `(async () => { const c = Object.assign(document.createElement('canvas'), { width: ${w}, height: ${h} }), x = c.getContext('2d'); (${stripes(w, h)})(x); const r = new MediaRecorder(c.captureStream(30), { mimeType: 'video/webm;codecs=vp8' }), parts = []; r.ondataavailable = (e) => parts.push(e.data);
  const end = new Promise((ok) => { r.onstop = ok; }); r.start(); for (let i = 0; i < 40; i++) { (${stripes(w, h)})(x); await new Promise((ok) => setTimeout(ok, 33)); } r.stop(); await end; const t = new DataTransfer(); t.items.add(new File(parts, 'x.webm', { type: 'video/webm' })); $('${kind}-file').files = t.files; $('${kind}-file').dispatchEvent(new Event('change')); })()`;
// The colours at some points of a picture or clip, given in fractions.
const colours = (source, points) => `(async () => { const s = ${source}, v = s.startsWith('blob:') ? Object.assign(document.createElement('video'), { muted: true }) : new Image(); await new Promise((ok) => { v.onload = ok; v.requestVideoFrameCallback?.(ok); v.src = s; v.play?.(); });
  const w = v.videoWidth || v.naturalWidth, h = v.videoHeight || v.naturalHeight, x = new OffscreenCanvas(w, h).getContext('2d'); x.drawImage(v, 0, 0);
  return ${JSON.stringify(points)}.map(([a, b]) => { const d = x.getImageData(Math.min(w - 1, a * w), Math.min(h - 1, b * h), 1, 1).data, top = Math.max(d[0], d[1], d[2]); return top < 40 ? 'preto' : (top < 170 ? 'escuro ' : '') + ['vermelho', 'verde', 'azul'][[d[0], d[1], d[2]].indexOf(top)]; }).join(); })()`;
const across = [[0.04, 0.5], [0.5, 0.5], [0.96, 0.5]];

scenario('ajuste', async ({ step, open }) => {
  const a = await open('A', 9671);
  await a.type('name', 'Ana'); await a.click('[data-view=profile]'); await sleep(400);
  const opened = () => a.until("$('fit').open && $('fit-stage').querySelector('img, video')?.style.width").then(() => sleep(450));
  const spot = async (x, y) => JSON.parse(await a.ev(`(() => { const r = $('fit-stage').getBoundingClientRect(); return JSON.stringify([r.left + r.width * ${x}, r.top + r.height * ${y}]); })()`));
  const mouse = (type, [x, y], more = {}) => a.cdp('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseWheel' ? 'none' : 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...more });
  const drag = async (from, to) => { const p = await spot(...from), q = await spot(...to); await mouse('mousePressed', p); for (let i = 1; i <= 5; i++) await mouse('mouseMoved', [p[0] + (q[0] - p[0]) * i / 5, p[1] + (q[1] - p[1]) * i / 5]); await mouse('mouseReleased', q); };
  const use = async (kind) => { await a.ev("$('p-status').textContent = ''"); await a.click('#fit-ok'); await a.until("!$('fit').open && $('p-status').textContent === 'Salvo'"); return kind; };

  await step('sem mexer, preenche pelo centro como antes', async () => {
    await a.ev(photo('avatar', 900, 300)); await opened(); await a.shot('fit-photo'); await use();
    const seen = await a.ev(colours('T.profile.avatar', across));
    assert(seen === 'verde,verde,verde', seen);
  });
  await step('arrastar escolhe a parte que aparece, sem deixar vazio', async () => {
    await a.ev(photo('avatar', 900, 300)); await opened(); await drag([0.3, 0.5], [0.95, 0.5]); await drag([0.3, 0.5], [0.95, 0.5]); await a.shot('fit-dragged'); await use();
    const seen = await a.ev(colours('T.profile.avatar', across));
    assert(seen === 'vermelho,vermelho,vermelho', seen);
  });
  await step('mostrar inteiro não corta nada, com o fundo desfocado', async () => {
    await a.ev(photo('avatar', 900, 300)); await opened(); await a.click('#fit-all'); await sleep(100); await a.shot('fit-whole'); await use();
    const seen = await a.ev(colours('T.profile.avatar', [...across, [0.5, 0.04], [0.5, 0.96]]));
    assert(seen === 'vermelho,verde,azul,escuro verde,escuro verde', seen);
  });
  await step('a roda do mouse e o controle mudam o tamanho', async () => {
    await a.ev(photo('banner', 900, 900)); await opened();
    const wide = () => a.ev("parseFloat($('fit-stage').querySelector('img').style.width)");
    const start = await wide(); await mouse('mouseMoved', await spot(0.5, 0.5), { button: 'none', buttons: 0 });
    for (let i = 0; i < 3; i++) await mouse('mouseWheel', await spot(0.5, 0.5), { deltaX: 0, deltaY: -100 });
    await sleep(200); const closer = await wide(); assert(closer > start * 1.5, `${start} to ${closer}`);
    for (let i = 0; i < 30; i++) await mouse('mouseWheel', await spot(0.5, 0.5), { deltaX: 0, deltaY: 200 });
    await sleep(200); assert(await a.ev("Number($('fit-size').value) === 0"), 'the wheel did not reach the smallest');
    await a.ev("$('fit-size').value = 1, $('fit-size').dispatchEvent(new Event('input'))"); assert(Math.abs(await wide() / start - 5) < 0.01, 'the slider did not reach the largest');
    await a.click('#fit-all'); await a.shot('fit-banner'); await use();
    const seen = await a.ev(colours('T.profile.banner', [[0.02, 0.5], [0.4, 0.5], [0.5, 0.5], [0.6, 0.5], [0.98, 0.5]]));
    assert(/^escuro \S+,vermelho,verde,azul,escuro \S+$/.test(seen), seen);
  });
  await step('vale também para vídeo', async () => {
    await a.ev(video('avatar', 480, 160)); await opened(); await drag([0.7, 0.5], [0.05, 0.5]); await drag([0.7, 0.5], [0.05, 0.5]); await use();
    await a.until('T.clipUrl(T.profile.clips.avatar)');
    const seen = [await a.ev(colours('T.clipUrl(T.profile.clips.avatar)', across)), await a.ev(colours('T.profile.avatar', across))];
    assert(seen.every((s) => s === 'azul,azul,azul'), seen.join(' / '));
  });
  await step('cancelar não muda nada, e as formas da foto aparecem', async () => {
    const before = await a.ev('JSON.stringify([T.profile.avatar, T.profile.clips])');
    await a.type('p-shape', 'hexagon'); await a.ev(photo('avatar', 600, 600)); await opened(); await a.shot('fit-hexagon');
    await a.press('#fit', 'Cancelar'); await sleep(400);
    assert(await a.ev('JSON.stringify([T.profile.avatar, T.profile.clips])') === before && await a.ev("!$('fit-stage').querySelector('img, video') && !$('avatar-pick').disabled"), 'something changed');
    await a.ev(photo('avatar', 600, 600)); await opened(); // the arrows, on a picture that has room to move
    await a.ev("$('fit-size').value = .6, $('fit-size').dispatchEvent(new Event('input'))");
    const place = () => a.ev("$('fit-stage').querySelector('img').style.translate"), was = await place();
    await a.ev("$('fit-stage').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true }))"); assert(await place() !== was, 'the arrows did nothing');
    await a.press('#fit', 'Cancelar');
  });
});
