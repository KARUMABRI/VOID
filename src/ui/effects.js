/* The sound board. Like the entrance sounds, made of notes on each PC, so only
   the name travels. `air` adds breaths of noise: [starts at, how long, level, pitch in Hz, sharpness]. */
const run = (pitches, step, options, start = 0) => pitches.map((hz, i) => [hz, start + i * step, options]);
const horn = (pitches, at, ring, level = 0.5) => pitches.map((hz) => [hz, at, { wave: 'sawtooth', ring, level, plain: true }]);
const claps = Array.from({ length: 70 }, (_, i) => [i * 0.027 + (i * 7919 % 13) / 500, 0.05, 0.5 * Math.min(1, i / 9, (70 - i) / 26), 1100 + (i * 104729 % 900), 1.2]);

export const EFFECTS = {
  aplausos: { name: 'Aplausos', face: '👏', air: claps },
  tarol: { name: 'Ba dum tss', face: '🥁', notes: [[200, 0, { to: 90, ring: 0.16, level: 1.6, plain: true }], [140, 0.17, { to: 60, ring: 0.2, level: 1.8, plain: true }]], air: [[0.42, 0.75, 0.75, 7500, 0.6]] },
  buzina: { name: 'Buzina', face: '📣', notes: [0, 0.18, 0.36].flatMap((at) => horn([466.16, 554.37, 698.46], at, at > 0.3 ? 0.8 : 0.15, 0.6)) },
  triste: { name: 'Trombone triste', face: '😢', notes: [...[293.66, 277.18, 261.63].map((hz, i) => [hz, i * 0.3, { wave: 'sawtooth', ring: 0.32, level: 0.8, plain: true }]), [246.94, 0.9, { wave: 'sawtooth', to: 205, ring: 1.1, level: 0.9, plain: true }]] },
  vitoria: { name: 'Vitória', face: '🏆', notes: [...run([523.25, 523.25, 523.25], 0.12, { wave: 'square', ring: 0.12, level: 0.45, plain: true }), ...horn([523.25, 659.26, 783.99], 0.36, 0.9, 0.4)] },
  errou: { name: 'Errou', face: '❌', notes: [[155, 0, { wave: 'sawtooth', ring: 0.22, level: 1, plain: true }], [116, 0.24, { wave: 'sawtooth', ring: 0.6, level: 1.1, plain: true }]] },
  acertou: { name: 'Acertou', face: '✅', notes: run([1318.51, 1760], 0.1, { ring: 0.6, level: 0.9 }) },
  suspense: { name: 'Suspense', face: '😱', notes: [...horn([73.42, 77.78], 0, 0.5, 1.1), ...horn([103.83, 110], 0.55, 1.5, 1.1)] },
  grilo: { name: 'Grilos', face: '🦗', notes: [0, 0.65, 1.3].flatMap((at) => run([4400, 4550, 4400, 4550], 0.045, { ring: 0.04, level: 0.6, plain: true }, at)) },
  explosao: { name: 'Explosão', face: '💥', notes: [[110, 0, { to: 28, ring: 1, level: 2.4, plain: true }]], air: [[0, 1.4, 1.5, 420, 0.4], [0, 0.18, 0.8, 2600, 0.5]] },
  moeda: { name: 'Moeda', face: '🪙', notes: [[987.77, 0, { wave: 'square', ring: 0.1, level: 0.5, plain: true }], [1318.51, 0.08, { wave: 'square', ring: 0.55, level: 0.5, plain: true }]] },
  disco: { name: 'Disco arranhado', face: '💿', air: [[0, 0.12, 1, 900, 5], [0.13, 0.1, 1, 1700, 5], [0.25, 0.16, 1.1, 600, 5]], notes: [[900, 0, { to: 180, ring: 0.14, wave: 'sawtooth', level: 0.6, plain: true }], [250, 0.15, { to: 1100, ring: 0.18, wave: 'sawtooth', level: 0.6, plain: true }]] },
};
