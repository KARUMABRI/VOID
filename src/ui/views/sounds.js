// Short, soft chimes: someone enters or leaves the room, and notices.
import { $ } from '../util.js';
import { state, onRender } from '../state.js';
import { whenJoined, whenGone } from '../net/contact.js';
import { whenVoiceChanges } from '../net/voice.js';

const SOUNDS = { // [note in Hz, starts at], in seconds
  enter: [[659.26, 0], [987.77, 0.085]],
  leave: [[783.99, 0], [523.25, 0.085]],
  notice: [[1046.5, 0], [1318.51, 0.07], [1567.98, 0.14]],
  in: [[587.33, 0], [880, 0.07]], // the voice chat
  out: [[880, 0], [587.33, 0.07]],
  mute: [[440, 0]],
  unmute: [[698.46, 0]],
};
const LOUDNESS = 0.07;
const RING = 0.32;

// Each note is a sine with a faint octave on top, struck softly like glass.
export function schedule(ctx, name, start = ctx.currentTime + 0.02) {
  for (const [note, at] of SOUNDS[name]) {
    for (const [pitch, level, ring] of [[note, LOUDNESS, RING], [note * 2, LOUDNESS / 5, RING / 2]]) {
      const tone = ctx.createOscillator(), volume = ctx.createGain(), t = start + at;
      tone.frequency.value = pitch;
      volume.gain.setValueAtTime(0, t);
      volume.gain.linearRampToValueAtTime(level, t + 0.012);
      volume.gain.exponentialRampToValueAtTime(0.0001, t + ring);
      tone.connect(volume).connect(ctx.destination);
      tone.start(t);
      tone.stop(t + ring);
    }
  }
}

let ctx = null, sleep = null;
export async function chime(name) {
  if (localStorage.sounds === '0') return;
  ctx ??= new AudioContext();
  clearTimeout(sleep);
  await ctx.resume();
  schedule(ctx, name);
  sleep = setTimeout(() => ctx.suspend(), 1500); // an idle one would keep the sound card awake
}

/* ---------- the room ---------- */

const SETTLE = 6000; // after I enter, the people already there show up one by one
const HICCUP = 1000; // a line that drops and returns is not someone leaving
let room = null, since = 0;
onRender(() => {
  if (state.room === room) return;
  room = state.room;
  since = Date.now();
  chime(room ? 'enter' : 'leave');
});

whenVoiceChanges((what, along) => { if (!along) chime(what); }); // the room has its own

const leaving = new Map(); // name -> timer
whenJoined((c) => {
  if (c.scope !== 'room') return;
  if (leaving.has(c.name)) { clearTimeout(leaving.get(c.name)); leaving.delete(c.name); return; }
  if (!state.room?.seat || Date.now() - since > SETTLE) chime('enter'); // seat 0 opened the room: anyone else is new
});
whenGone((c) => {
  if (c.scope !== 'room' || !state.room) return;
  clearTimeout(leaving.get(c.name));
  leaving.set(c.name, setTimeout(() => { leaving.delete(c.name); if (state.room) chime('leave'); }, HICCUP));
});

$('p-sounds').checked = localStorage.sounds !== '0';
$('p-sounds').onchange = () => { localStorage.sounds = $('p-sounds').checked ? '1' : '0'; chime('notice'); };
