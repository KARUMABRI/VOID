// A pretend microphone that hums and hisses, for the voice tests. Each test has
// its own file, since they run at the same time.
const fs = require('fs');
const os = require('os');
const path = require('path');

// Two seconds of noise like a fan, then two of silence, over and over.
const file = path.join(os.tmpdir(), `void-${path.basename(require.main.filename)}.wav`);
{
  const rate = 48000, n = rate * 4, wav = Buffer.alloc(44 + n * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n / 2; i++) wav.writeInt16LE(Math.round((Math.random() * 2 - 1) * 5000), 44 + i * 2);
  fs.writeFileSync(file, wav);
}
const flags = ['--mute-audio', `--use-file-for-fake-audio-capture=${file}`];

const person = (name) => `[...T.members.values()].find((c) => c.name === '${name}')`;
const linked = (n) => `[...T.members.values()].filter((c) => c.talk?.connected && c.sound).length === ${n}`;
// How loud someone arrives, over a few seconds.
const loudness = (name, ms = 4500) => `(async () => { let sum = 0, n = 0; for (const end = Date.now() + ${ms}; Date.now() < end; n++) { const l = ${person(name)}?.talk?.pc.getReceivers()[0].getSynchronizationSources()[0]?.audioLevel ?? 0; sum += l * l; await new Promise((r) => setTimeout(r, 50)); } return Math.sqrt(sum / n); })()`;
const noise = (x, value) => x.ev(`T.setPref('noise', '${value}')`);
// The sound just as it is, so that levels can be compared.
const quiet = (x) => x.ev("T.setPref('noise', 'off'), T.setPref('gain', false), undefined");

module.exports = { flags, quiet, person, linked, loudness, noise };
