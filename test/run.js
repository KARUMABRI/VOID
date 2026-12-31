// Runs the scenarios side by side, each on its own ports, but only a few at a
// time: every one opens two or three copies of the app.
const { spawn } = require('child_process');
const path = require('path');

const run = (name) => new Promise((resolve) => {
  spawn(process.execPath, [path.join(__dirname, `${name}.test.js`)], { stdio: 'inherit' }).on('exit', (code) => resolve(code === 0));
});
const waiting = ['paths', 'patience', 'steady', 'stream', 'look', 'friends', 'files', 'open-room', 'update', 'sounds'], results = [];
const worker = async () => { while (waiting.length) results.push(await run(waiting.shift())); };
Promise.all(Array.from({ length: 5 }, worker)).then(() => {
  const ok = results.every(Boolean);
  console.log(ok ? 'Tudo passou.' : 'Houve falhas.');
  process.exit(ok ? 0 : 1);
});
