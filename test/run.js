// Runs the scenarios side by side, each on its own ports, but only a few at a
// time: every one opens two or three copies of the app. The longest go first.
const { spawn } = require('child_process');
const path = require('path');

const AT_ONCE = 6;
const waiting = ['voice', 'chat', 'status', 'together', 'groups', 'security', 'mic', 'gifs', 'fit', 'shared', 'music', 'youtube', 'paths', 'patience', 'stream', 'friends', 'look', 'files', 'door', 'invite', 'report', 'open-room', 'update', 'sounds', 'falling', 'tray'];
const times = [], results = [];
const run = (name) => new Promise((resolve) => {
  const start = Date.now();
  spawn(process.execPath, [path.join(__dirname, `${name}.test.js`)], { stdio: 'inherit' }).on('exit', (code) => {
    times.push(`${name} ${Math.round((Date.now() - start) / 1000)} s`);
    resolve(code === 0);
  });
});
const worker = async () => { while (waiting.length) results.push(await run(waiting.shift())); };
Promise.all(Array.from({ length: AT_ONCE }, worker)).then(async () => {
  results.push(await run('steady'), await run('replay')); // measures speed, so nothing else may be running
  const ok = results.every(Boolean);
  console.log(`${times.join(', ')}\n${ok ? 'Tudo passou.' : 'Houve falhas.'}`);
  process.exit(ok ? 0 : 1);
});
