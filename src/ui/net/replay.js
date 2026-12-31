/* The last 30 seconds of the screen, ready to be saved: mine while I share, or
   a friend's while I watch. It stays in memory, and only on this PC. */
import { state, onRender } from '../state.js';
import { prefs } from '../prefs.js';
import { members } from './contact.js';
import { Tail } from './mp4.js';

const SECONDS = 30, KEY_EVERY = 2000; // a clip can only begin at a key picture
const TYPE = ['video/mp4;codecs=avc1.64002a,mp4a.40.2', 'video/mp4;codecs=avc1.4d002a,mp4a.40.2', 'video/mp4;codecs=avc1.64002a,opus'].find((t) => MediaRecorder.isTypeSupported(t));
export const canReplay = !!TYPE;
const WAIT = 6000;

let current = null; // { source, recorder, tail, key }
const watched = (c) => c?.in?.connected && c.in.stream.getVideoTracks()[0]?.readyState === 'live';
function pick() {
  if (!prefs.clipKey || !state.room || !canReplay) return null;
  if (state.share) return state.share.stream;
  const c = watched(state.focus) ? state.focus : [...members.values()].find(watched);
  return c?.in.stream ?? null;
}
const keyOf = (stream) => stream.getTracks().filter((t) => t.readyState === 'live').map((t) => t.id).join();

function stop() {
  const old = current;
  current = null;
  if (old && old.recorder.state !== 'inactive') old.recorder.stop();
}
let retry = 0;
function start(source, key) {
  const { height = 1080, frameRate = 60 } = source.getVideoTracks()[0].getSettings();
  const recorder = new MediaRecorder(new MediaStream(source.getTracks()), {
    mimeType: TYPE, videoBitsPerSecond: height > 1080 ? 16e6 : height > 720 ? (frameRate > 30 ? 10e6 : 7e6) : 5e6, audioBitsPerSecond: 160000, videoKeyFrameIntervalDuration: KEY_EVERY,
  });
  const mine = { source, recorder, key, tail: new Tail(SECONDS) };
  let line = Promise.resolve();
  recorder.ondataavailable = ({ data }) => { if (data.size) line = line.then(async () => mine.tail.add(new Uint8Array(await data.arrayBuffer()))).catch((e) => console.warn('replay', e)); };
  const lost = (e) => { if (current !== mine) return; console.warn('replay', e?.error?.message ?? 'stopped'); current = null; retry = Date.now() + 3000; };
  recorder.onerror = recorder.onstop = lost; // the picture changed size, for one
  recorder.start(1000);
  current = mine;
}
function follow() {
  const source = pick(), key = source && keyOf(source);
  if (current && (!source || current.key !== key)) stop();
  if (source && !current && Date.now() > retry && source.getVideoTracks()[0]?.readyState === 'live') {
    try { start(source, key); } catch (e) { console.warn('replay', e); retry = Date.now() + 10000; }
  }
}
onRender(follow);
setInterval(follow, 2000);

export const isReplaying = () => !!current;
export const replayLength = () => current?.tail.length ?? 0;
// Up to this very moment, so it waits for the next key picture. null: there was nothing to save.
export async function takeReplay() {
  const mine = current;
  if (!mine) return null;
  const before = mine.tail.end, limit = Date.now() + WAIT;
  while (mine.tail.end <= before && Date.now() < limit && current === mine) await new Promise((r) => setTimeout(r, 100));
  return mine.tail.file();
}
