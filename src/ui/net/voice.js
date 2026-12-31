/* Voice chat. Everyone in the room who turned it on has a direct line to each
   of the others who did. For each pair, the lower seat makes the call. */
import { state, changed } from '../state.js';
import { prefs, whenPrefsChange } from '../prefs.js';
import { Link } from './link.js';
import { members, handle, whenJoined, whenGone } from './contact.js';
import { whenEntered, beforeLeaving } from './room.js';
import { openMic } from './mic.js';

const BITRATE = 64000;       // Opus, as clear as speech gets
const AGAIN = 2000;
const LOOK = 100;
const LOUD = 0.012, HOLD = 350; // what counts as talking, and for how long after

const heard = [];
// (what, along) => ... "along" when it only went along with the room.
export const whenVoiceChanges = (fn) => heard.push(fn);
const tell = (what, along = false) => heard.forEach((fn) => fn(what, along));

/* ---------- me ---------- */

const silent = () => state.voice.muted || state.voice.deaf || !!state.voice.mic.problem;
export const amSilent = () => !!state.voice && silent();
const myState = (extra) => ({ t: 'voice', on: !!state.voice, muted: amSilent(), ...extra });

let entering = null; // the room whose voice I'm entering, while the microphone opens
export const isEntering = () => !!entering;
export async function enterVoice({ along = false } = {}) {
  const { room } = state;
  if (state.voice || !room) return;
  if (entering) { if (entering !== room) entering = room; return; } // already in another room: the microphone goes there
  entering = room;
  changed();
  const mic = await openMic(reopen);
  const wanted = entering;
  entering = null;
  if (!state.room || state.room !== wanted) { mic.close(); changed(); return; }
  state.voice = { mic, muted: false, deaf: false, talking: false };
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
whenEntered(() => { if (prefs.autoVoice) enterVoice({ along: true }); });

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
  if (key === 'speaker') for (const c of members.values()) if (c.sound) aim(c.sound);
});
let plugging = null;
navigator.mediaDevices.addEventListener('devicechange', () => { clearTimeout(plugging); plugging = setTimeout(reopen, 800); });

/* ---------- the others ---------- */

const volumes = new Map(); // name -> 0 to 1, kept between days
try { for (const [name, v] of JSON.parse(localStorage.voiceVolumes || '[]')) if (v >= 0 && v <= 1) volumes.set(String(name), v); } catch { /* none */ }
export const volumeOf = (c) => volumes.get(c.name) ?? 1;
export function setVolume(c, volume) {
  volumes.delete(c.name);
  volumes.set(c.name, volume);
  localStorage.voiceVolumes = JSON.stringify([...volumes].slice(-200));
  if (c.sound) c.sound.volume = volume;
}

// The chosen speakers; if they are gone, the usual ones.
export const aim = (sound) => sound.setSinkId(prefs.speaker).catch(() => sound.setSinkId('').catch(() => {}));

const speech = (sdp) => sdp.replace(/(a=fmtp:\d+ [^\r\n]*useinbandfec=1)/g, `$1;maxaveragebitrate=${BITRATE}`);

function openLine(c, id) {
  hangUp(c);
  const link = c.talk = new Link(id, {
    tweakLocal: speech,
    canRepair: () => true,
    sendSdp: (type, sdp) => c.send({ t: `voice-${type}`, id, sdp }),
    sendIce: (candidate) => c.send({ t: 'voice-ice', id, c: candidate }),
    onChange: changed,
    onLost() {
      if (c.talk !== link) return;
      hangUp(c);
      setTimeout(() => { if (state.voice && c.voice && !c.talk && members.get(c.key) === c) { if (iCall(c)) call(c); else c.send(myState({ again: true })); } }, AGAIN);
    },
  });
  link.pc.ontrack = ({ track }) => {
    if (c.talk !== link) return;
    c.sound = Object.assign(new Audio(), { autoplay: true, srcObject: new MediaStream([track]), volume: volumeOf(c), muted: state.voice.deaf });
    aim(c.sound);
  };
  return link;
}
function hangUp(c) {
  c.talk?.close();
  if (c.sound) c.sound.srcObject = null;
  c.talk = c.sound = null;
  c.talking = false;
}

// Voices go ahead of the picture when the internet is full.
async function goFirst(link) {
  for (const sender of link.pc.getSenders()) {
    const p = sender.getParameters();
    if (!p.encodings?.length) continue;
    Object.assign(p.encodings[0], { priority: 'high', networkPriority: 'high' });
    await sender.setParameters(p).catch((e) => console.warn('priority', e.message));
  }
}

const iCall = (c) => state.room.seat < c.key;
async function call(c) {
  if (!state.voice || !c.voice || !iCall(c)) return;
  const link = openLine(c, crypto.randomUUID());
  link.pc.addTrack(state.voice.mic.track);
  await link.offer();
}

/* ---------- messages, only from people in the room ---------- */

const inRoom = (types, fn) => handle(types, fn, ['room']);

inRoom('voice', (c, m) => {
  const was = c.voice;
  c.voice = m.on ? { muted: !!m.muted } : null;
  if (!c.voice) hangUp(c);
  else if (!was || m.again) call(c).catch((e) => console.warn('voice', e));
  if (!was !== !c.voice && state.voice) tell(c.voice ? 'in' : 'out', !!m.along);
  changed();
});
inRoom('voice-offer', async (c, m) => {
  if (!state.voice || iCall(c)) return;
  let link = c.talk;
  if (link?.id !== m.id) { link = openLine(c, m.id); link.pc.addTrack(state.voice.mic.track); } // same id: a repair
  await link.takeOffer(m.sdp);
  await goFirst(link);
});
inRoom('voice-answer', async (c, m) => {
  if (c.talk?.id !== m.id) return;
  const link = c.talk;
  await link.takeAnswer(m.sdp);
  await goFirst(link);
});
inRoom('voice-ice', (c, m) => (c.talk?.id === m.id ? c.talk.takeIce(m.c) : undefined));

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
  mark(voice, !silent() && isLoud(voice, voice.mic.level(), now));
  for (const c of members.values()) {
    if (!c.talk) continue;
    const [source] = c.talk.pc.getReceivers()[0]?.getSynchronizationSources() ?? [];
    mark(c, !c.voice?.muted && isLoud(c, source?.audioLevel ?? 0, now));
  }
  if (news) changed();
}, LOOK);
