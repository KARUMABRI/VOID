/* The sounds people can choose for when they come in. Made of notes, so there
   is nothing to download: [pitch in Hz, starts at (s), { ring: how long,
   to: pitch it slides to, wave, level, plain: without the octave on top }]. */
const run = (pitches, step, options, start = 0) => pitches.map((hz, i) => [hz, start + i * step, options]);

export const ENTRANCES = {
  suave: { name: 'Suave', notes: [[659.26, 0], [987.77, 0.085]] },
  sino: { name: 'Sino', notes: [[587.33, 0, { ring: 1.3, plain: true }], [1174.66, 0, { ring: 1, level: 0.5, plain: true }], [1621, 0, { ring: 0.7, level: 0.35, plain: true }], [3172, 0, { ring: 0.35, level: 0.2, plain: true }]] },
  cristal: { name: 'Cristal', notes: run([1046.5, 1318.51, 1567.98, 2093], 0.055, { ring: 0.55, level: 0.6 }) },
  harpa: { name: 'Harpa', notes: run([392, 493.88, 587.33, 783.99, 987.77, 1174.66, 1567.98], 0.06, { ring: 0.6, level: 0.6, wave: 'triangle' }) },
  bolhas: { name: 'Bolhas', notes: [[260, 0, { to: 780, ring: 0.13, plain: true }], [340, 0.15, { to: 1020, ring: 0.12, plain: true }], [460, 0.28, { to: 1500, ring: 0.14, plain: true }]] },
  moeda: { name: 'Moeda', notes: [[987.77, 0, { wave: 'square', ring: 0.12, level: 0.45, plain: true }], [1318.51, 0.08, { wave: 'square', ring: 0.5, level: 0.45, plain: true }]] },
  nivel: { name: 'Subiu de nível', notes: run([523.25, 659.26, 783.99, 1046.5, 1318.51, 1567.98], 0.075, { wave: 'square', ring: 0.2, level: 0.4, plain: true }) },
  fanfarra: { name: 'Fanfarra', notes: [...run([392, 523.25, 659.26], 0.11, { wave: 'sawtooth', ring: 0.22, level: 0.5, plain: true }), ...[523.25, 659.26, 783.99].map((hz) => [hz, 0.33, { wave: 'sawtooth', ring: 0.85, level: 0.36, plain: true }])] },
  tambores: { name: 'Tambores', notes: [...run([170, 170, 170], 0.12, { to: 60, ring: 0.18, level: 1.3, plain: true }), [210, 0.4, { to: 42, ring: 0.6, level: 1.8, plain: true }]] },
  nave: { name: 'Nave', notes: [[140, 0, { to: 880, ring: 0.75, wave: 'triangle', plain: true }], [141.5, 0, { to: 1320, ring: 0.75, level: 0.5, plain: true }], [1318.51, 0.62, { ring: 0.6, level: 0.5 }]] },
  laser: { name: 'Laser', notes: run([1900, 2100], 0.14, { to: 180, wave: 'sawtooth', ring: 0.22, level: 1.1, plain: true }) },
  buzina: { name: 'Buzina', notes: [0, 0.2].flatMap((at) => [369.99, 466.16].map((hz) => [hz, at, { wave: 'sawtooth', ring: at ? 0.45 : 0.15, level: 0.45, plain: true }])) },
  misterio: { name: 'Mistério', notes: [[220, 0, { ring: 1.4, level: 0.8 }], [261.63, 0.16, { ring: 1.2, level: 0.7 }], [329.63, 0.32, { ring: 1.05, level: 0.6 }], [493.88, 0.48, { ring: 0.9, level: 0.5 }]] },
  nenhum: { name: 'Sem som', notes: [] },
};

// Kept even when this version doesn't know the sound: a newer one may.
export const cleanSound = (id) => (/^[a-z]{2,16}$/.test(id) ? id : 'suave');
export const notesOf = (id) => (Object.hasOwn(ENTRANCES, id) ? ENTRANCES[id] : ENTRANCES.suave).notes;
