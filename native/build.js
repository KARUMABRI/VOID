// Compiles the helpers into bin with the C# compiler that comes with Windows.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const CSC = path.join(process.env.windir, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
const bin = path.join(__dirname, '..', 'bin');
fs.mkdirSync(bin, { recursive: true });
for (const name of ['audiocap', 'gamewatch', 'gpuload', 'steady']) {
  execFileSync(CSC, ['/nologo', '/optimize', '/platform:x64', `/out:${path.join(bin, `${name}.exe`)}`, path.join(__dirname, `${name}.cs`)], { stdio: 'inherit' });
}
