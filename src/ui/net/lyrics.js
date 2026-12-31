/* The words of the song that is playing, from LRCLIB, an open collection made by
   its users. Each PC asks for them by name, and keeps them only while VOID is
   open. Nothing of them goes from one person to another. */
import { changed } from '../state.js';

const API = 'https://lrclib.net/api/';
const CLOSE = 4;           // s that two versions of a song may differ and still match line by line
const KEEP = 40;
const AGAIN = 60000;       // after not getting an answer

const found = new Map();   // song -> { state: 'looking' | 'ok' | 'none' | 'failed', lines, timed, at }
const plain = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// "Artist - Song (Official Video) [4K]", as videos are called, into its parts.
export function readTitle(title, author = '') {
  const tidy = String(title)
    .replace(/[([{][^)\]}]*\b(official|oficial|video|v[ií]deo|clipe?|lyrics?|letra|legendado|tradu[cç][aã]o|audio|[aá]udio|visuali[sz]er|remaster(ed|izado)?|hd|hq|4k|mv|m\/v)\b[^)\]}]*[)\]}]/giu, ' ')
    .replace(/\|.*$/, ' ').replace(/\s+/g, ' ').trim();
  const cut = tidy.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (cut) return { artist: cut[1].trim(), title: cut[2].trim(), either: true }; // or the other way around
  return { artist: String(author).replace(/\s*-\s*Topic$|VEVO$|\s*(Oficial|Official)$/i, '').trim(), title: tidy };
}

export function readLines(text) {
  const lines = [];
  for (const row of String(text).split('\n').slice(0, 1000)) {
    const marks = [...row.matchAll(/\[(\d{1,3}):(\d{1,2}(?:\.\d{1,3})?)\]/g)];
    const words = row.replace(/\[[\d:.]+\]/g, '').trim().slice(0, 300);
    for (const [, min, s] of marks) lines.push({ at: Number(min) * 60 + Number(s), words });
  }
  return lines.sort((a, b) => a.at - b.at);
}

async function ask(path, fields) {
  const r = await fetch(`${API}${path}?${new URLSearchParams(fields)}`, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(12000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`LRCLIB answered ${r.status}`);
  return r.json();
}
async function search({ title, artist, length, either }) {
  const near = (x) => !length || !x.duration || Math.abs(x.duration - length) <= CLOSE;
  const exact = length ? await ask('get', { track_name: title, artist_name: artist, duration: Math.round(length) }) : null;
  if (exact?.syncedLyrics || exact?.instrumental) return exact;
  // The same song by the same person: one with times and of this length, or else just the words.
  const same = (x) => { const [a, b, t, u] = [plain(x.artistName), plain(artist), plain(x.trackName), plain(title)]; return a && b && t && u && (a.includes(b) || b.includes(a)) && (t.includes(u) || u.includes(t)); };
  const list = (await ask('search', { track_name: title, artist_name: artist }) ?? []).filter(same);
  const timed = list.find((x) => x.syncedLyrics && near(x));
  if (!timed && either) {
    const other = await search({ title: artist, artist: title.split(/,|&|\sfeat|\sft\b/i)[0].trim(), length });
    if (other?.syncedLyrics) return other;
  }
  return timed ?? exact ?? (() => { const x = list.find((y) => y.plainLyrics); return x && { ...x, syncedLyrics: null }; })() ?? null;
}

// { state, lines, timed } for a song, asking for it the first time.
export function lyricsOf(song) {
  const key = `${plain(song.title)}|${plain(song.artist)}|${Math.round((song.length || 0) / 3)}`;
  const known = found.get(key);
  if (known && !(known.state === 'failed' && Date.now() - known.at > AGAIN)) return known;
  const entry = { state: 'looking', lines: [], timed: false, at: Date.now() };
  found.delete(key);
  found.set(key, entry);
  if (found.size > KEEP) found.delete(found.keys().next().value);
  search(song).then((x) => {
    entry.timed = !!x?.syncedLyrics;
    entry.lines = entry.timed ? readLines(x.syncedLyrics) : String(x?.plainLyrics ?? '').split('\n').slice(0, 1000).map((words) => ({ words: words.trim().slice(0, 300) }));
    entry.state = entry.lines.some((l) => l.words) ? 'ok' : x?.instrumental ? 'instrumental' : 'none';
  }).catch((e) => { console.warn('lyrics', e.message); entry.state = 'failed'; entry.at = Date.now(); }).finally(changed);
  return entry;
}
