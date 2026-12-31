// The words of what is playing in the voice chat, line by line, in the free
// space at the foot of the room: the line being sung, and the next one below it.
import { $, el } from '../util.js';
import { state, onRender } from '../state.js';
import { prefs, setPref } from '../prefs.js';
import { play } from '../motion.js';
import { musicNow } from '../net/music.js';
import { videoNow } from '../net/youtube.js';
import { lyricsOf, readTitle } from '../net/lyrics.js';

const EARLY = 0.15; // s, so that a line is there when it is sung
const box = $('lyrics'), switches = [...document.querySelectorAll('.lyrics-switch')];
const NOTES = { looking: 'Procurando…', none: 'Não achei a letra desta música.', instrumental: 'Esta música é instrumental.', failed: 'Não consegui falar com o LRCLIB.' };

// { title, artist, length, place() } of whichever is on.
function playing() {
  const music = musicNow();
  if (music) return music;
  const clip = videoNow();
  return clip && { ...clip, ...readTitle(clip.title, clip.author) };
}

let now = null, words = null, shown = null; // shown: { lines, i }
onRender(() => {
  now = state.room && state.voice ? playing() : null;
  // Without knowing how far into the song it is, there is no line to show.
  words = now?.title && now.length && prefs.lyrics ? lyricsOf(now) : null;
  const note = !words ? '' : words.state !== 'ok' ? NOTES[words.state] : words.timed ? 'Do LRCLIB, ao lado de Sair da voz.' : 'A letra desta música não tem os tempos.';
  for (const s of switches) { s.querySelector('input').checked = prefs.lyrics; s.querySelector('small').textContent = note; }
  follow();
});

function follow() {
  const lines = words?.state === 'ok' && words.timed ? words.lines : null;
  const place = lines ? now.place() : null;
  box.hidden = place === null;
  if (place === null) { shown = null; return; }
  let i = -1;
  while (i + 1 < lines.length && lines[i + 1].at <= place + EARLY) i++;
  if (shown?.lines === lines && shown.i === i) return;
  shown = { lines, i };
  const row = (n) => (n < 0 ? '♪' : lines[n]?.words ?? '');
  box.title = `${now.title}${now.artist ? `, ${now.artist}` : ''}. Letra do LRCLIB`;
  box.replaceChildren(el('b', { textContent: row(i) || '♪' }), el('span', { textContent: row(i + 1) }));
  play(box, 'appear');
}
setInterval(() => { if (words) follow(); }, 150);

for (const s of switches) s.querySelector('input').onchange = (e) => setPref('lyrics', e.target.checked);
