// Choosing a GIF without leaving VOID: popular ones first, then by search.
import { $, el } from '../util.js';
import { prefs } from '../prefs.js';
import { canSearch, findGifs } from '../net/gifs.js';

const PAUSE = 450; // after the last letter
const list = $('gifs-list'), note = $('gifs-note');
let kind = 'avatar', choose = null, useFile = null;
let search = null; // { words, page, more, busy, stop }

// onGif gets the address of the one chosen; onFile opens a file from this PC.
export function pickMoving(what, { onGif, onFile }) {
  if (!canSearch()) { onFile(); return; }
  [kind, choose, useFile] = [what, onGif, onFile];
  list.dataset.kind = kind;
  $('gifs-words').value = '';
  $('gifs').showModal();
  start('');
}

function start(words) {
  search?.stop.abort();
  search = { words, page: 0, more: true, busy: false, stop: new AbortController() };
  list.replaceChildren();
  list.scrollTop = 0;
  next();
}

async function next() {
  const mine = search;
  if (!mine || mine.busy || !mine.more) return;
  mine.busy = true;
  if (!mine.page) note.textContent = 'Procurando…';
  try {
    const found = await findGifs(kind, mine.words, mine.page + 1, mine.stop.signal);
    if (mine !== search) return;
    mine.page += 1;
    mine.more = found.more;
    list.append(...found.list.map(tile));
    note.textContent = list.childElementCount ? '' : 'Nada com essas palavras. Tente outras.';
  } catch (e) {
    if (mine !== search || e.name === 'AbortError') return;
    console.warn('gifs', e.message);
    mine.more = false;
    note.textContent = e.busy ? 'Muitas buscas em pouco tempo. Tente de novo daqui a pouco.' : 'Não consegui falar com o KLIPY. Confira a internet ou use um arquivo do PC.';
  } finally { mine.busy = false; }
  if (mine.more && nearEnd()) next(); // a tall window fits more than one page
}
const nearEnd = () => $('gifs').open && list.scrollHeight - list.scrollTop - list.clientHeight < 300;

function tile({ title, url, preview, still }) {
  const calm = prefs.autoplay !== 'always' && still;
  const picture = el('img', { src: calm ? still : preview, alt: '', loading: 'lazy', draggable: false, referrerPolicy: 'no-referrer' });
  const button = el('button', { type: 'button', title, ariaLabel: title || 'GIF', onclick() { $('gifs').close(); choose(url); } }, picture);
  if (calm) {
    button.onpointerenter = button.onfocus = () => { picture.src = preview; };
    button.onpointerleave = button.onblur = () => { picture.src = still; };
  }
  return button;
}

list.onscroll = () => { if (nearEnd()) next(); };
let typing = null;
const now = () => { clearTimeout(typing); const words = $('gifs-words').value.trim(); if (words !== search?.words) start(words); };
$('gifs-words').oninput = () => { clearTimeout(typing); typing = setTimeout(now, PAUSE); };
$('gifs-form').onsubmit = (e) => { e.preventDefault(); now(); };
$('gifs-file').onclick = () => { $('gifs').close(); useFile(); };
$('gifs').addEventListener('close', () => { clearTimeout(typing); search?.stop.abort(); search = null; list.replaceChildren(); });
