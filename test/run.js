// Runs every scenario at the same time, each on its own ports.
const { spawn } = require('child_process');
const path = require('path');

const run = (name) => new Promise((resolve) => {
  spawn(process.execPath, [path.join(__dirname, `${name}.test.js`)], { stdio: 'inherit' }).on('exit', (code) => resolve(code === 0));
});
Promise.all(['stream', 'friends', 'files', 'sounds', 'update'].map(run)).then((results) => {
  const ok = results.every(Boolean);
  console.log(ok ? 'Tudo passou.' : 'Houve falhas.');
  process.exit(ok ? 0 : 1);
});
