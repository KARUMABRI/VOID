/* Spotify in the voice chat. Whoever turns it on sends only the sound of their
   Spotify, over a line of its own, to the others who are in the voice chat. */
import { state, changed, onRender } from '../state.js';
import { prefs, whenPrefsChange } from '../prefs.js';
import { members, handle, whenJoined, whenGone } from './contact.js';
import { openPcm } from './pcm.js';
import { readVolume, keepVolume } from './volumes.js';
import { soundLine, handleLines } from './sound-line.js';
import { Speaker } from './speaker.js';
import { whenVoiceChanges, whenTheirVoiceChanges } from './voice.js';

const UNDER_VOICES = 0.5; // at 100%, people can still be heard over the music
const CUSHION = 200;      // ms of buffer: nobody is waiting for an answer
const AGAIN = 2000;

const seconds = (n) => (Number.isFinite(n) && n > 0 && n < 86400 ? n : 0);
// Where a song is, in seconds: "began" is on my clock.
const placeOf = (now) => (!now ? 0 : now.playing && now.began ? Math.max(0, (Date.now() - now.began) / 1000) : now.at ?? 0);
export const NOTHING = { open: false, playing: false, title: '', artist: '' };
const clean = (m) => ({ open: m.open !== false, playing: m.playing === true, title: String(m.title ?? '').slice(0, 120), artist: String(m.artist ?? '').slice(0, 120), asks: m.asks === true, length: seconds(m.length), at: seconds(m.at) });

const listeners = [];
export const whenMusicChanges = (fn) => listeners.push(fn); // mine: on, off, or another song
const tell = () => listeners.forEach((fn) => fn());

// Whose music is on: a contact, or null.
export const dj = () => [...members.values()].find((c) => c.music) ?? null;

const theirVideo = () => [...members.values()].find((c) => c.video); // see youtube.js

/* ---------- my music ---------- */

const mine = () => { const { open, playing, title, artist, length } = state.music?.now ?? NOTHING; return { t: 'music', on: !!state.music, open, playing, title, artist, asks: prefs.asks, length, at: placeOf(state.music?.now) }; };
whenPrefsChange((key) => { if (key === 'asks' && state.music) members.broadcast(mine()); });
let starting = false;
export async function startMusic() {
  if (!state.voice || state.music || state.video || starting || dj() || theirVideo()) return;
  starting = true;
  try {
    const { voice } = state;
    const sound = await openPcm('music', () => window.desktop.startMusic(), { volume: UNDER_VOICES });
    if (state.voice !== voice || dj()) { sound.close(); window.desktop.stopMusic(); return; }
    state.music = { sound, now: NOTHING };
    members.broadcast(mine());
    members.forEach(send);
  } finally { starting = false; changed(); }
}

export function stopMusic() {
  if (!state.music) return;
  state.music.sound.close();
  state.music = null;
  window.desktop.stopMusic();
  for (const c of members.values()) stopSending(c);
  members.broadcast(mine());
  tell();
  changed();
}
window.desktop.onMusic((now) => {
  if (!state.music) return;
  const began = Number(now.began) || 0, length = seconds(now.length / 1000);
  state.music.now = { ...clean(now), began, length, at: seconds(now.at / 1000), ends: began && length ? began + length * 1000 : 0 };
  members.broadcast(mine());
  tell();
  changed();
});
window.desktop.onAudioFailed((name) => { if (name === 'music') stopMusic(); });

function stopSending(c) { c.musicOut?.close(); c.musicOut = null; }
function send(c) {
  stopSending(c);
  if (!state.music || !c.voice) return;
  c.musicOut = soundLine(c, 'music', crypto.randomUUID(), {
    track: state.music.sound.track,
    onLost(link) {
      if (c.musicOut !== link) return;
      stopSending(c);
      setTimeout(() => { if (members.get(c.key) === c && !c.musicOut) send(c); }, AGAIN);
    },
  });
  c.musicOut.offer().catch((e) => console.warn('music', e));
}

/* ---------- someone else's ---------- */

const volumeKey = (c) => `music:${c.code ?? c.name}`;
export const musicVolume = (c) => readVolume(volumeKey(c));
export function setMusicVolume(c, volume) {
  keepVolume(volumeKey(c), volume);
  if (c.musicSound) c.musicSound.volume = volume;
}

function stopHearing(c) {
  c.musicIn?.close();
  c.musicSound?.close();
  c.musicIn = c.musicSound = null;
}
function hear(c, id) {
  stopHearing(c);
  return c.musicIn = soundLine(c, 'music', id, {
    onTrack(track, link, receiver) {
      if (c.musicIn !== link) return;
      receiver.jitterBufferTarget = CUSHION;
      c.musicSound?.close();
      c.musicSound = new Speaker(track, { volume: musicVolume(c), muted: state.voice.deaf });
    },
    onLost(link) { if (c.musicIn === link) stopHearing(c); }, // they call again
  });
}
handleLines('music', { lines: (c) => [c.musicIn, c.musicOut], answer: (c, id) => (state.voice && c.music ? hear(c, id) : null) });
handle('music', (c, m) => {
  c.music = m.on ? clean(m) : null;
  if (c.music?.playing && c.music.length) c.music.began = Date.now() - c.music.at * 1000;
  if (!c.music) stopHearing(c);
  else if (state.music && state.room.seat > c.key) stopMusic(); // both at the same moment: the lower seat plays
  changed();
}, ['room']);

// For the lyrics: what is on, wherever it comes from.
export function musicNow() {
  const now = state.music?.now ?? dj()?.music;
  return now ? { title: now.title, artist: now.artist, length: now.length, place: () => (now.length ? placeOf(now) : null) } : null;
}

/* ---------- people coming and going ---------- */

whenJoined((c) => { if (c.scope === 'room' && state.music) c.send(mine()); });
whenGone((c) => { if (c.scope === 'room') { stopSending(c); stopHearing(c); } });
whenTheirVoiceChanges((c) => { if (c.voice) send(c); else stopSending(c); });
whenVoiceChanges((what) => {
  if (what !== 'out' || state.voice) return;
  stopMusic();
  members.forEach(stopHearing);
});
onRender(() => { if (state.music && state.room && state.room.seat > theirVideo()?.key) stopMusic(); });
onRender(() => { for (const c of members.values()) if (c.musicSound && state.voice && c.musicSound.muted !== state.voice.deaf) c.musicSound.muted = state.voice.deaf; });
