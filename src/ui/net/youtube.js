/* YouTube in the voice chat. No sound goes between us: each PC plays the video
   in YouTube's own player, and follows the one of whoever turned it on. */
import { state, changed, onRender } from '../state.js';
import { prefs, whenPrefsChange } from '../prefs.js';
import { members, handle, whenJoined } from './contact.js';
import { dj } from './music.js';
import { makeQueue, titleAt, cleanTitle } from './queue.js';
import { whenVoiceChanges } from './voice.js';

const AGAIN = 4000;     // ms between two reports of where I am
const APART = 2;        // s from the others before jumping
const SETTLE = 8000;    // ms to load after a jump, before judging again
const ID = /^[\w-]{11}$/;
const UNTITLED = 'Vídeo do YouTube';
const HOME = 'https://www.youtube-nocookie.com';
const [ENDED, PLAYING, PAUSED, WAITING] = [0, 1, 2, 5];

const listeners = [];
export const onVideoNews = (fn) => listeners.push(fn); // fn('asked' | 'refused', video, person)
const tell = (...news) => listeners.forEach((fn) => fn(...news));

export const videoHost = () => [...members.values()].find((c) => c.video) ?? null;
// { id, title, playing, at }: what is on, mine or theirs. id is null while nothing was chosen.
export const video = () => (state.voice ? state.video ?? videoHost()?.video ?? null : null);

export const videos = makeQueue('video', {
  id: (x) => ID.test(x), untitled: UNTITLED, playing: () => !!state.video, host: videoHost, asks: (c) => !!c.video.asks,
  onAdd(x, person) { if (person) tell('asked', x, person); if (!state.video.id) playVideo(); },
});

export function readVideo(text) {
  let url;
  try { url = new URL(String(text).trim()); } catch { return null; }
  if (url.protocol !== 'https:') return null;
  const [, first, second] = url.pathname.split('/');
  const id = url.hostname === 'youtu.be' ? first
    : !/^(www\.|m\.|music\.)?youtube\.com$/.test(url.hostname) ? null
      : first === 'watch' ? url.searchParams.get('v') : ['shorts', 'live', 'embed'].includes(first) ? second : null;
  return ID.test(id) ? id : null;
}
// Resolves to 'ok', 'link', 'gone', 'off' or 'full'.
export async function askVideo(text) {
  const id = readVideo(text);
  if (!id) return 'link';
  const title = await titleAt(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`, UNTITLED);
  return title ? videos.ask(id, title) : 'gone';
}

/* ---------- YouTube's player ---------- */

let player = null; // { frame, id, state, begun, at, seen, jumped }
// While loading, it says "paused" for a moment: that is not somebody pausing.
const isOn = (p) => !p.begun || ![ENDED, PAUSED, WAITING].includes(p.state);
const order = (func, ...args) => player?.frame.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), HOME);
const where = () => player.at + (player.state === PLAYING ? (Date.now() - player.seen) / 1000 : 0);

let volume = Number(localStorage.videoVolume ?? 60);
if (!(volume >= 0 && volume <= 100)) volume = 60;
export const videoVolume = () => volume;
export function setVideoVolume(v) { volume = Math.round(v); localStorage.videoVolume = volume; tune(); }
function tune() { order('setVolume', volume); order(state.voice?.deaf ? 'mute' : 'unMute'); }

// `box` keeps the player for as long as it lives: moving it would start it over.
export function mountPlayer(box) {
  const now = video();
  if (!now?.id) { box.replaceChildren(); player = null; return; }
  if (!player || !box.contains(player.frame)) {
    const start = Math.floor(target() ?? 0);
    const frame = Object.assign(document.createElement('iframe'), { title: 'YouTube', allow: 'autoplay; encrypted-media; fullscreen', referrerPolicy: 'strict-origin-when-cross-origin' });
    frame.src = `${HOME}/embed/${now.id}?enablejsapi=1&playsinline=1&rel=0&autoplay=1&start=${start}`;
    player = { frame, id: now.id, state: null, begun: false, at: start, seen: Date.now(), jumped: Date.now() };
    frame.onload = () => { frame.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), HOME); };
    box.replaceChildren(frame);
  } else if (player.id !== now.id) {
    Object.assign(player, { id: now.id, state: null, begun: false, length: 0, author: '', at: 0, seen: Date.now(), jumped: Date.now() });
    order('loadVideoById', now.id, Math.floor(target() ?? 0));
  }
}

addEventListener('message', ({ source, origin, data }) => {
  if (!player || origin !== HOME || source !== player.frame.contentWindow || typeof data !== 'string') return;
  let m;
  try { m = JSON.parse(data); } catch { return; }
  if (m.event === 'onReady') { tune(); order('addEventListener', 'onError'); }
  if (m.event === 'onError' && state.video) { refuse(); return; }
  const info = m.event === 'infoDelivery' || m.event === 'initialDelivery' ? m.info : null;
  if (!info || (info.videoData?.video_id && info.videoData.video_id !== player.id)) return; // the one before
  if (info.duration > 0 && player.length !== info.duration) { player.length = info.duration; changed(); }
  if (info.videoData?.author && player.author !== info.videoData.author) { player.author = info.videoData.author; changed(); }
  const before = player.state, expected = where();
  if (Number.isFinite(info.currentTime)) { player.at = info.currentTime; player.seen = Date.now(); }
  if (Number.isInteger(info.playerState)) player.state = info.playerState;
  player.begun ||= player.state === PLAYING;
  if (!state.video) { if (before !== player.state) follow(); return; }
  if (info.videoData?.title) state.video.title = cleanTitle(info.videoData.title, UNTITLED);
  if (player.state === ENDED && before !== ENDED) { playVideo(); return; }
  state.video.at = player.at;
  const jumped = Math.abs(player.at - expected) > APART;
  if (state.video.playing !== isOn(player) || jumped) { state.video.playing = isOn(player); report(); }
});

// For the lyrics.
export function videoNow() {
  const now = video();
  return now?.id && player?.id === now.id && player.length && player.author ? { title: now.title, author: player.author, length: player.length, place: where } : null;
}

/* ---------- mine ---------- */

const mine = () => ({ t: 'video', on: !!state.video, ...(state.video && { id: state.video.id, title: state.video.title, playing: state.video.playing, at: player && state.video.id === player.id ? where() : 0, asks: prefs.asks }) });
const report = () => { members.broadcast(mine()); changed(); };
whenPrefsChange((key) => { if (key === 'asks' && state.video) report(); });

export function startVideos() {
  if (!state.voice || state.video || state.music || dj() || videoHost()) return;
  state.video = { id: null, title: '', playing: false, at: 0 };
  report();
}
export function stopVideos() {
  if (!state.video) return;
  state.video = null;
  videos.clear();
  report();
}
// The next one, or that one. Nothing left: the screen waits for another.
export function playVideo(x) {
  if (!state.video) return;
  const next = videos.length ? videos.take(x) : null;
  Object.assign(state.video, { id: next?.what ?? null, title: next?.title ?? '', playing: !!next, at: 0 });
  report();
}
function refuse() { // its owner doesn't let it play outside YouTube, or it is gone
  tell('refused', { title: state.video.title });
  playVideo();
}
export const toggleVideo = () => order(player && isOn(player) ? 'pauseVideo' : 'playVideo');

/* ---------- theirs ---------- */

const target = () => { const v = video(); return !v ? null : v.at + (v.playing && v.heard ? (Date.now() - v.heard) / 1000 : 0); };
function follow() {
  const v = !state.video && video();
  if (!v || !player || player.id !== v.id || player.state === null) return;
  if (v.playing && [-1, PAUSED, WAITING].includes(player.state)) order('playVideo');
  if (!v.playing && player.begun && isOn(player)) order('pauseVideo');
  if (Math.abs(target() - where()) < APART || Date.now() - player.jumped < SETTLE || player.state === ENDED) return;
  player.jumped = Date.now();
  order('seekTo', target() + 0.3, true);
}
handle('video', (c, m) => {
  const id = ID.test(m.id) ? m.id : null;
  c.video = m.on !== true ? null : { id, title: cleanTitle(m.title, id ? UNTITLED : ''), playing: !!id && m.playing === true, at: Number.isFinite(m.at) && m.at >= 0 ? m.at : 0, asks: m.asks === true, heard: Date.now() };
  if (c.video && state.video && state.room.seat > c.key) stopVideos(); // both at the same moment: the lower seat plays
  changed();
  follow();
}, ['room']);

setInterval(() => { if (state.video?.id) members.broadcast(mine()); else follow(); }, AGAIN);
whenJoined((c) => { if (c.scope === 'room' && state.video) c.send(mine()); });
whenVoiceChanges((what) => { if (what === 'out' && !state.voice) stopVideos(); });
let deaf = false;
onRender(() => {
  if (state.video && (!state.room || (dj() && state.room.seat > dj().key))) stopVideos();
  if (deaf !== !!state.voice?.deaf) { deaf = !deaf; tune(); }
});
