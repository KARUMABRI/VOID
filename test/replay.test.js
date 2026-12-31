// The last 30 seconds as a video, and what recording costs.
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { scenario, createRoom, joinRoom, inside, sleep, assert } = require('./harness');

const mover = spawn(path.join(__dirname, '..', 'node_modules/electron/dist/electron.exe'), [path.join(__dirname, 'mover'), `--user-data-dir=${path.join(os.tmpdir(), 'void-mover-2')}`], { stdio: 'ignore' });
process.on('exit', () => mover.kill());
const probe = (file) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_packets', '-show_entries', 'stream=codec_name,width,height,nb_read_packets,start_time,duration:format=duration,start_time', '-of', 'json', file]));
const complaints = (file) => execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'null', '-'], { stdio: ['ignore', 'pipe', 'pipe'] }).toString();
const count = "(async () => { const s = [...(await [...T.members.values()][0].out.pc.getStats()).values()]; const v = s.find((x) => x.type === 'outbound-rtp' && x.kind === 'video'); return JSON.stringify([v.framesEncoded, performance.now()]); })()";
async function fps(x, seconds) { const [n, t] = JSON.parse(await x.ev(count)); await sleep(seconds * 1000); const [m, u] = JSON.parse(await x.ev(count)); return (m - n) / ((u - t) / 1000); }

scenario('clipe', async ({ step, open }) => {
  const [a, b] = await Promise.all([open('A', 9851, { flags: ['--inspect=9853'] }), open('B', 9852, { flags: ['--inspect=9854'] })]);
  for (const [x, port] of [[a, 9853], [b, 9854]]) { const main = await inside(port); await main(`(app.setPath('downloads', ${JSON.stringify(x.data)}), 1)`); main.leave(); }
  const kept = (x) => { const dir = path.join(x.data, 'VOID'); return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.mp4')).map((f) => path.join(dir, f)) : []; };
  await joinRoom(b, 'Beto', await createRoom(a, 'Ana')); await a.until('T.members.size === 1');
  for (const x of [a, b]) await x.ev("T.setPref('clipKey', '')");
  await a.click('#share'); await a.until("document.querySelector('#sources button')"); await a.click('#sources button'); await a.click('#start'); await a.until('T.state.share');
  await b.until("document.querySelector('.tile .invite .primary')"); await b.click('.tile .invite .primary'); await b.until("document.querySelector('.tile:not(.preview) video')?.videoWidth > 0"); await sleep(4000);

  await step('gravar não derruba o FPS', async () => {
    const off = await fps(a, 6); assert(await a.ev("!T.isReplaying() && $('replay').hidden"), 'recording while off');
    await a.ev("T.setPref('clipKey', 'F10')"); await a.until('T.isReplaying()'); await sleep(2000);
    const on = await fps(a, 6), note = `${off.toFixed(1)} sem gravar, ${on.toFixed(1)} gravando`;
    assert(on > off * 0.93, note); return note;
  });
  await step('salvar dá um vídeo que abre, com imagem e som, só com o final', async () => {
    await a.until('T.replayLength() >= 30', 45000); await sleep(4000);
    await a.click('#replay'); await a.until("$('toasts').innerText.includes('Clipe salvo')"); await sleep(300); await a.shot('replay-saved');
    const [file] = kept(a), info = probe(file), video = info.streams.find((s) => s.width), audio = info.streams.find((s) => !s.width);
    const long = Number(info.format.duration); assert(video?.codec_name === 'h264' && audio && long > 28 && long < 36 && Math.abs(Number(info.format.start_time)) < 0.5, JSON.stringify(info));
    assert(!complaints(file), complaints(file));
    return `${long.toFixed(1)} s, ${video.width}x${video.height}, ${(video.nb_read_packets / long).toFixed(0)} fps, som ${audio.codec_name}, ${(fs.statSync(file).size / 1e6).toFixed(0)} MB`;
  });
  await step('de quem assiste também, e vai para o chat do grupo', async () => {
    await b.ev("T.createGroup('Turma').then(() => 0)"); await b.ev("T.state.group = [...T.groups.keys()][0]");
    await b.ev("T.setPref('clipKey', 'F7')"); await b.until('T.replayLength() >= 4', 15000); await b.ev('T.saveReplay()'); await b.until("$('toasts').innerText.includes('Mandar para Turma')");
    const info = probe(kept(b)[0]); assert(info.streams.length === 2, JSON.stringify(info));
    await b.press('#toasts', 'Mandar para Turma'); await b.until("!$('g-staged').hidden && $('g-staged').innerText.includes('Clipe')"); await b.ev("$('g-form').requestSubmit()"); await b.until("[...T.groups.values()][0].messages.at(-1)?.file?.name.startsWith('Clipe')");
    return `${Number(info.format.duration).toFixed(1)} s`;
  });
  await step('parar de compartilhar para de gravar', async () => { await a.click('#share'); await a.until("!T.isReplaying() && $('replay').hidden", 5000); });
});
