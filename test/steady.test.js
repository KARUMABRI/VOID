// Windows 11 slows down programs nobody can see: a share from a minimized VOID
// used to fall from 60 to 31 frames a second.
const { spawn } = require('child_process');
const os = require('os');
const path = require('path');
const { scenario, createRoom, joinRoom, sleep, assert } = require('./harness');

const data = path.join(os.tmpdir(), 'void-mover');
const mover = spawn(path.join(__dirname, '..', 'node_modules/electron/dist/electron.exe'), [path.join(__dirname, 'mover'), `--user-data-dir=${data}`], { stdio: 'ignore' });
process.on('exit', () => mover.kill());

const count = `(async () => { const s = [...(await [...T.members.values()][0].out.pc.getStats()).values()].find((s) => s.type === 'media-source' && s.kind === 'video'); return JSON.stringify([s.frames, performance.now()]); })()`;
async function fps(app, seconds = 5) {
  const [n, t] = JSON.parse(await app.ev(count));
  await sleep(seconds * 1000);
  const [n2, t2] = JSON.parse(await app.ev(count));
  return (n2 - n) / ((t2 - t) / 1000);
}

scenario('fps', async ({ step, open }) => {
  const [a, b] = await Promise.all([open('A', 9571), open('B', 9572)]);
  await joinRoom(b, 'Beto', await createRoom(a, 'Ana'));
  await a.until('T.members.size === 1');
  await a.click('#share'); await a.until("document.querySelector('#sources button')");
  await a.click('#sources button'); await a.click('#start'); await a.until('T.state.share');
  await b.until("document.querySelector('.tile .invite .primary')"); await b.click('.tile .invite .primary');
  await b.until("document.querySelector('.tile:not(.preview) video')?.videoWidth > 0");
  await sleep(4000);

  await step('mostrar a tela com o VOID minimizado não derruba o fps', async () => {
    const visible = await fps(a);
    a.show('minimized');
    await sleep(1000);
    const hidden = await fps(a);
    const note = `${visible.toFixed(0)} na tela, ${hidden.toFixed(0)} minimizado`;
    assert(hidden > visible * 0.75, note);
    return note;
  });
});
