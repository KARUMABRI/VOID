/* Songs people in the voice chat add, to play after the current one. The PC
   whose Spotify is playing opens each in Spotify when the one before ends. */
import { state } from '../state.js';
import { dj, whenMusicChanges } from './music.js';
import { makeQueue, titleAt } from './queue.js';

const EARLY = 500; // ms before the end, so nothing else starts in between
const STARTS_WITHIN = 9000;
const ID = /^[A-Za-z0-9]{22}$/;
const UNTITLED = 'Música do Spotify';
const { desktop } = window;

const listeners = [];
export const onSongNews = (fn) => listeners.push(fn); // fn('asked' | 'stuck', song, person)
const tell = (...news) => listeners.forEach((fn) => fn(...news));

export const songs = makeQueue('song', {
  id: (x) => ID.test(x), untitled: UNTITLED, playing: () => !!state.music, host: dj, asks: (c) => !!c.music.asks,
  onAdd(song, person) { if (person) tell('asked', song, person); plan(); },
});

export function readSong(text) {
  const words = String(text).trim();
  const id = words.match(/^spotify:track:(\w+)$/)?.[1] ?? words.match(/^https:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/(\w+)(?:[/?#].*)?$/)?.[1];
  return ID.test(id) ? id : null;
}
// Resolves to 'ok', 'link' (not one of a song), 'gone', 'off' or 'full'.
export async function askSong(text) {
  const id = readSong(text);
  if (!id) return 'link';
  const title = await titleAt(`https://open.spotify.com/oembed?url=${encodeURIComponent(`https://open.spotify.com/track/${id}`)}`, UNTITLED);
  return title ? songs.ask(id, title) : 'gone';
}

/* ---------- playing them ---------- */

let opening = null; // between asking Spotify and hearing it
let atEnd = null, last = '', skipUntil = 0;

export async function playSong(song) {
  if (!state.music || !songs.length) return;
  clearTimeout(opening?.timer);
  clearTimeout(atEnd);
  const next = songs.take(song);
  const attempt = opening = { song: next, before: last, ends: state.music.now.ends || Infinity, timer: setTimeout(() => stuck(attempt), STARTS_WITHIN) };
  if (!await desktop.playSong(next.what)) stuck(attempt);
}
function stuck(attempt) {
  if (opening !== attempt) return;
  clearTimeout(attempt.timer);
  opening = null;
  if (state.music) tell('stuck', attempt.song);
}
// The next button: people's songs come first.
export function nextSong() { if (songs.length) playSong(); else desktop.orderMusic('next'); }
export function previousSong() { skipUntil = Date.now() + 3000; desktop.orderMusic('previous'); }

function plan() {
  clearTimeout(atEnd);
  if (!state.music || !songs.length || opening) return;
  const { now } = state.music;
  if (now.open && !now.title) playSong(); // nothing on: no need to wait
  else if (now.playing && now.ends) atEnd = setTimeout(playSong, Math.max(0, now.ends - Date.now() - EARLY));
}
whenMusicChanges(() => {
  if (!state.music) { clearTimeout(atEnd); clearTimeout(opening?.timer); opening = null; last = ''; songs.clear(); return; }
  const { now } = state.music, name = now.title && `${now.title}\n${now.artist}`;
  const moved = last && name && name !== last;
  if (opening) {
    if (now.playing && name && (name !== opening.before || now.ends > opening.ends + 3000)) { clearTimeout(opening.timer); opening = null; }
  } else if (moved && songs.length && now.playing && Date.now() > skipUntil) { last = name; playSong(); return; } // it went on by itself
  if (name) last = name;
  plan();
});
