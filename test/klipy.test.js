// The real KLIPY, with the key the program was built with. Not in run.js: it needs
// the key, and counts as real searches. release.yml runs it before publishing.
delete process.env.VOID_GIFS_KEY;
const { scenario, sleep, assert } = require('./harness');

const tiles = "document.querySelectorAll('#gifs-list button').length";
const drawn = "[...document.querySelectorAll('#gifs-list img')].filter((i) => i.complete && i.naturalWidth > 0).length";
// What they answered, for when it is not what VOID expects. Never the key, nor addresses with it.
const answered = `(async () => {
  const r = await fetch('https://api.klipy.com/api/v1/' + await window.desktop.gifsKey() + '/gifs/trending?per_page=24&page=1&format_filter=webp,jpg,webm,mp4', { credentials: 'omit' }).catch((e) => ({ status: e.message }));
  const body = await r.json?.().catch(() => null), first = body?.data?.data?.[0];
  return JSON.stringify({ status: r.status, keys: Object.keys(body ?? {}), data: Object.keys(body?.data ?? {}), item: Object.keys(first ?? {}), sizes: Object.fromEntries(Object.entries(first?.file ?? {}).map(([k, v]) => [k, Object.keys(v ?? {})])), host: (() => { try { return new URL(Object.values(Object.values(first.file)[0])[0].url).host; } catch { return null; } })() });
})()`;

scenario('KLIPY de verdade', async ({ step, open }) => {
  const a = await open('A', 9691);
  const until = async (code) => {
    try { await a.until(code, 30000); } catch (e) { throw new Error(`${e.message}\n${await a.ev("$('gifs-note').textContent")}\n${await a.ev(answered)}`); }
  };
  await a.type('name', 'Ana'); await a.ev("document.hasFocus = () => true, T.setPref('autoplay', 'always')");
  await step('a chave veio no programa', async () => assert(await a.ev('window.desktop.gifsKey().then((k) => k.length > 0)'), 'the program has no key, or it is not in the right shape'));
  await step('GIFs em alta, com as imagens', async () => {
    await a.ev("document.querySelector('#rail-me').click()"); await a.until("T.state.view === 'profile'"); await sleep(500);
    await a.click('#avatar-pick'); await until(`$('gifs').open && ${tiles} >= 8 && ${drawn} >= 6`); await a.shot('klipy-trending');
    return `${await a.ev(tiles)} GIFs`;
  });
  await step('buscar "gato"', async () => {
    await a.type('gifs-words', 'gato'); await sleep(900); await until(`${tiles} >= 8 && ${drawn} >= 6`); await a.shot('klipy-gato');
    return `${await a.ev(tiles)} GIFs`;
  });
  await step('escolher um, e ele toca no perfil', async () => {
    await a.click('#gifs-list button'); await a.fit();
    await until("(() => { const v = document.querySelector('#my-card .avatar'); return v?.tagName === 'VIDEO' && v.videoWidth > 0 && !v.paused; })()"); await a.shot('klipy-profile');
    assert(await a.ev("T.isWeb(T.partOf(T.profile.clips.avatar)[0])"), 'not one of theirs');
  });
});
