// Short, soft chimes: someone enters or leaves the room, and notices.
import { $, el } from '../util.js';
import { state, onRender } from '../state.js';
import { prefs, setPref } from '../prefs.js';
import { ENTRANCES, notesOf } from '../entrances.js';
import { profile, publish, textPart } from '../net/profile.js';
import { onGroupNews } from '../net/groups.js';
import { whenJoined, whenGone } from '../net/contact.js';
import { whenVoiceChanges } from '../net/voice.js';

export const SOUNDS = { // [note in Hz, starts at], in seconds
  leave: [[783.99, 0], [523.25, 0.085]],
  notice: [[1046.5, 0], [1318.51, 0.07], [1567.98, 0.14]],
  update: [[554.37, 0, { ring: 0.5 }], [830.61, 0.11, { ring: 0.5 }], [1108.73, 0.22, { ring: 0.7 }], [1661.22, 0.33, { ring: 0.9, level: 0.6 }]], // a new version is out
  in: [[587.33, 0], [880, 0.07]], // the voice chat
  out: [[880, 0], [587.33, 0.07]],
  clip: [[1567.98, 0], [2093, 0.06]],
  mute: [[440, 0]],
  unmute: [[698.46, 0]],
};
const LOUDNESS = 0.07;
const RING = 0.32;

// Unless it says otherwise, a note is a sine with a faint octave on top, struck
// softly like glass. Harsher waves lose their edge in a filter.
export function schedule(ctx, notes, start = ctx.currentTime + 0.02, out = ctx.destination) {
  for (const [note, at, { wave = 'sine', to = null, ring: length = RING, level: strength = 1, plain = false } = {}] of notes) {
    const loud = LOUDNESS * strength;
    for (const [pitch, level, ring] of [[note, loud, length], ...(plain ? [] : [[note * 2, loud / 5, length / 2]])]) {
      const tone = ctx.createOscillator(), volume = ctx.createGain(), t = start + at;
      tone.type = wave;
      tone.frequency.value = pitch;
      if (to) {
        tone.frequency.setValueAtTime(pitch, t);
        tone.frequency.exponentialRampToValueAtTime(to, t + ring);
      }
      volume.gain.setValueAtTime(0, t);
      volume.gain.linearRampToValueAtTime(level, t + 0.012);
      volume.gain.exponentialRampToValueAtTime(0.0001, t + ring);
      if (wave === 'sine') tone.connect(volume);
      else {
        const soft = ctx.createBiquadFilter();
        soft.frequency.value = 2600;
        tone.connect(soft);
        soft.connect(volume);
      }
      volume.connect(out);
      tone.start(t);
      tone.stop(t + ring);
    }
  }
}

let ctx = null, sleep = null;
export const chime = (name) => ring(SOUNDS[name]);
// Someone's own sound; the usual one if I'd rather not hear what they chose.
export const entrance = (id, mine = false) => ring(notesOf(mine || prefs.entrances ? id : 'suave'));
async function ring(notes) {
  if (localStorage.sounds === '0' || !notes.length) return;
  ctx ??= new AudioContext();
  clearTimeout(sleep);
  await ctx.resume();
  schedule(ctx, notes);
  sleep = setTimeout(() => ctx.suspend(), 2500); // an idle one would keep the sound card awake
}

/* ---------- the room ---------- */

const SETTLE = 6000; // after I enter, the people already there show up one by one
const HICCUP = 1000; // a line that drops and returns is not someone leaving
let room = null, since = 0;
onRender(() => {
  if (state.room === room) return;
  room = state.room;
  since = Date.now();
  if (room) entrance(profile.sounds.call, true); else chime('leave');
});

whenVoiceChanges((what, along) => { if (!along) chime(what); }); // the room has its own

const leaving = new Map(); // name -> timer
whenJoined((c) => {
  if (c.scope !== 'room') return;
  if (leaving.has(c.name)) { clearTimeout(leaving.get(c.name)); leaving.delete(c.name); return; }
  if (!state.room?.seat || Date.now() - since > SETTLE) entrance(c.entrance); // seat 0 opened the room: anyone else is new
});
whenGone((c) => {
  if (c.scope !== 'room' || !state.room) return;
  clearTimeout(leaving.get(c.name));
  leaving.set(c.name, setTimeout(() => { leaving.delete(c.name); if (state.room) chime('leave'); }, HICCUP));
});

onGroupNews((kind, g, who) => {
  if (kind === 'joined' && !g.quiet) entrance(who.sound);
  if (kind === 'entered') entrance(profile.sounds.group, true);
});

/* ---------- choosing ---------- */

for (const [id, what] of [['p-call-sound', 'call'], ['p-group-sound', 'group']]) {
  const list = $(id);
  list.append(...Object.entries(ENTRANCES).map(([value, { name }]) => el('option', { value, textContent: name })));
  list.value = profile.sounds[what];
  list.onchange = () => {
    profile.sounds = { ...profile.sounds, [what]: list.value };
    publish(textPart());
    entrance(list.value, true);
  };
  $(`${id}-play`).onclick = () => entrance(list.value, true);
}
$('p-entrances').checked = prefs.entrances;
$('p-entrances').onchange = () => setPref('entrances', $('p-entrances').checked);

$('p-sounds').checked = localStorage.sounds !== '0';
$('p-sounds').onchange = () => { localStorage.sounds = $('p-sounds').checked ? '1' : '0'; chime('notice'); };
