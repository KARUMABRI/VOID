// Compiles the helpers into bin with the C# compiler that comes with Windows.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const CSC = path.join(process.env.windir, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
const bin = path.join(__dirname, '..', 'bin');
fs.mkdirSync(bin, { recursive: true });
// Windows' own descriptions of its newer features, for the one helper that uses them.
const WINDOWS = [...['Media', 'Foundation', 'Storage'].map((x) => path.join(process.env.windir, 'System32', 'WinMetadata', `Windows.${x}.winmd`)), path.join(path.dirname(CSC), 'System.Runtime.dll')];
const NEEDS = { nowplaying: WINDOWS };
for (const name of ['audiocap', 'gamewatch', 'gpuload', 'steady', 'nowplaying']) {
  execFileSync(CSC, ['/nologo', '/optimize', '/platform:x64', ...(NEEDS[name] ?? []).map((x) => `/r:${x}`), `/out:${path.join(bin, `${name}.exe`)}`, path.join(__dirname, `${name}.cs`)], { stdio: 'inherit' });
}
