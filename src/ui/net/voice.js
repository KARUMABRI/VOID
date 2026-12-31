/* Voice chat. Everyone in the room who turned it on has a direct line to each
   of the others who did. For each pair, the lower seat makes the call. */
import { state, changed } from '../state.js';
import { prefs, whenPrefsChange } from '../prefs.js';
import { Speaker } from './speaker.js';
import { readVolume, keepVolume } from './volumes.js';
import { soundLine, handleLines } from './sound-line.js';
import { members, handle, whenJoined, whenGone } from './contact.js';
import { whenEntered, beforeLeaving } from './room.js';
import { openMic } from './mic.js';

const AGAIN = 2000;
const FEW = 4; // up to this many people, everyone's voice goes twice (see sound-line.js)
const LOOK = 100;
const LOUD = 0.012, HOLD = 350; // what counts as talking, and for how long after

const heard = [];
// (what, along) => ... "along" when it only went along with the room.
export const whenVoiceChanges = (fn) => heard.push(fn);
const tell = (what, along = false) => heard.forEach((fn) => fn(what, along));

const theirs = [];
export const whenTheirVoiceChanges = (fn) => theirs.push(fn); // (contact) => ... they entered or left

/* ---------- me ---------- */

const silent = () => state.voice.muted || state.voice.deaf || !!state.voice.mic.problem;
export const amSilent = () => !!state.voice && silent();
const myState = (extra) => ({ t: 'voice', on: !!state.voice, muted: amSilent(), ...extra });

let entering = null; // the room whose voice I'm entering, while the microphone opens
export const isEntering = () => !!entering;
export async function enterVoice({ along = false, muted = false, deaf = false } = {}) {
  const { room } = state;
  if (state.voice || !room) return;
  if (entering) { if (entering !== room) entering = room; return; } // already in another room: the microphone goes there
  entering = room;
  changed();
  const mic = await openMic(reopen);
  const wanted = entering;
  entering = null;
  if (!state.room || state.room !== wanted) { mic.close(); changed(); return; }
  state.voice = { mic, muted, deaf, talking: false, loudest: 0 };
  mic.track.enabled = !silent();
  members.broadcast(myState({ along }));
  for (const c of members.values()) call(c);
  tell('in', along);
  changed();
}

export function leaveVoice({ along = false } = {}) {
  if (!state.voice) return;
  const { mic } = state.voice;
  state.voice = null;
  for (const c of members.values()) hangUp(c);
  members.broadcast(myState({ along }));
  mic.close();
  tell('out', along);
  changed();
}
beforeLeaving(() => leaveVoice({ along: true }));
whenEntered(() => {
  const { voice = prefs.autoVoice } = state.room;
  if (voice) enterVoice({ along: true, muted: voice.muted, deaf: voice.deaf });
});

function set(change) {
  const { voice } = state;
  if (!voice) return;
  const before = silent();
  Object.assign(voice, change);
  voice.mic.track.enabled = !silent();
  for (const c of members.values()) if (c.sound) c.sound.muted = voice.deaf;
  if (before !== silent()) { members.broadcast(myState()); tell(silent() ? 'mute' : 'unmute'); }
  changed();
}
// Speaking up again while not hearing anyone brings the sound back too.
export function toggleMute() {
  if (!state.voice) return;
  if (state.voice.mic.problem) reopen(); // perhaps it has been fixed by now
  set(silent() ? { muted: false, deaf: false } : { muted: true });
}
export function toggleDeaf() { if (state.voice) set({ deaf: !state.voice.deaf }); }

// Another microphone or other cleaning, without dropping the call. The old one
// closes first: while it is open, Chromium keeps its settings for the new one too.
let turn = Promise.resolve();
function reopen() {
  turn = turn.then(async () => {
    const { voice } = state;
    if (!voice) return;
    const before = silent();
    voice.mic.close();
    const mic = await openMic(reopen);
    if (state.voice !== voice) { mic.close(); return; }
    voice.mic = mic;
    mic.track.enabled = !silent();
    await Promise.all([...members.values()].flatMap((c) => c.talk?.pc.getSenders() ?? []).map((sender) => sender.replaceTrack(mic.track)));
    if (before !== silent()) members.broadcast(myState());
    changed();
  }).catch((e) => console.warn('voice', e));
}
whenPrefsChange((key) => {
  if (['mic', 'noise', 'echo', 'gain'].includes(key)) reopen();
});
let plugging = null;
navigator.mediaDevices.addEventListener('devicechange', () => { clearTimeout(plugging); plugging = setTimeout(reopen, 800); });

/* ---------- the others ---------- */

export const volumeOf = (c) => readVolume(c.code, c.name);
export function setVolume(c, volume) {
  keepVolume(c.code ?? c.name, volume);
  if (c.sound) c.sound.volume = volume;
}

const iCall = (c) => state.room.seat < c.key;
const talkers = () => 1 + [...members.values()].filter((c) => c.voice).length;

function openLine(c, id) {
  hangUp(c);
  return c.talk = soundLine(c, 'voice', id, {
    track: state.voice.mic.track,
    safe: talkers() <= FEW,
    onTrack(track, link) {
      if (c.talk !== link) return;
      c.sound?.close();
      c.sound = new Speaker(track, { volume: volumeOf(c), muted: state.voice.deaf });
    },
    onLost(link) {
      if (c.talk !== link) return;
      hangUp(c);
      setTimeout(() => {
        if (!state.voice || !c.voice || c.talk || members.get(c.key) !== c) return;
        if (iCall(c)) call(c); else c.send(myState({ again: true }));
      }, AGAIN);
    },
  });
}
function hangUp(c) {
  c.talk?.close();
  c.sound?.close();
  c.talk = c.sound = null;
  c.talking = false;
}
function call(c) {
  if (!state.voice || !c.voice || !iCall(c)) return;
  openLine(c, crypto.randomUUID()).offer().catch((e) => console.warn('voice', e));
}

handleLines('voice', {
  lines: (c) => [c.talk],
  answer: (c, id) => (state.voice && !iCall(c) ? openLine(c, id) : null),
});
handle('voice', (c, m) => {
  const was = c.voice;
  c.voice = m.on ? { muted: !!m.muted } : null;
  if (!c.voice) hangUp(c);
  else if (!was || m.again) call(c);
  if (!was !== !c.voice) theirs.forEach((fn) => fn(c));
  if (!was !== !c.voice && state.voice) tell(c.voice ? 'in' : 'out', !!m.along);
  changed();
}, ['room']);

whenJoined((c) => {
  if (c.scope !== 'room') return;
  c.voice = null;
  if (state.voice) c.send(myState({ along: true }));
});
whenGone((c) => { if (c.scope === 'room') hangUp(c); });

/* ---------- who is talking ---------- */

function isLoud(who, level, now) {
  if (level > LOUD) who.loudAt = now;
  return now - (who.loudAt ?? -HOLD) < HOLD;
}
setInterval(() => {
  const { voice } = state;
  if (!voice) return;
  const now = performance.now();
  let news = false;
  const mark = (who, talking) => { if (who.talking !== talking) { who.talking = talking; news = true; } };
  const level = silent() ? 0 : voice.mic.level();
  voice.loudest = Math.max(voice.loudest, level); // for the report
  mark(voice, !silent() && isLoud(voice, level, now));
  for (const c of members.values()) {
    if (!c.talk) continue;
    const [source] = c.talk.pc.getReceivers()[0]?.getSynchronizationSources() ?? [];
    mark(c, !c.voice?.muted && isLoud(c, source?.audioLevel ?? 0, now));
  }
  if (news) changed();
}, LOOK);
