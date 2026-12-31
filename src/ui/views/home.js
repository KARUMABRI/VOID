// Before a room: my name, create or join, and a screen with my picture.
import { $, el, memo } from '../util.js';
import { state, onRender } from '../state.js';
import { morph, syncList } from '../motion.js';
import { join, newRoomCode, SEATS } from '../net/room.js';
import { profile, setName } from '../net/profile.js';
import { normalCode } from '../net/friends.js';
import { online } from '../net/contact.js';
import { wantsOpen, setOpen, roomText, canEnter } from '../net/open-room.js';
import { allLooks, banner, looks, portrait, summary } from './person.js';
import { go } from './shell.js';

const say = (text) => { $('home-status').textContent = text; };

// Goes into a room from anywhere in the app. True when we got in.
export async function enter(code, options) {
  const name = $('name').value.trim() || profile.name;
  if (!name) { go('room'); $('name').reportValidity(); return false; }
  setName(name);
  go('room');
  if (normalCode(code)) { say('Esse é um código de amigo. Use ele na aba Amigos.'); return false; }
  if (code.trim().length < 8) { say('Cole o código completo da sala ou crie uma nova.'); return false; }
  $('enter').disabled = $('create').disabled = true;
  say('Entrando…');
  try {
    const full = await join(code, options) === 'full';
    say(full ? `A sala está cheia (${SEATS} pessoas).` : '');
    return !full;
  } catch (e) {
    console.warn('join', e);
    say('Não consegui falar com o servidor que apresenta vocês. Confira a internet e tente de novo.');
    return false;
  } finally {
    $('enter').disabled = $('create').disabled = false;
  }
}
export const createRoom = () => enter(newRoomCode(), { mine: true, open: wantsOpen() });

$('join').onsubmit = (e) => { e.preventDefault(); enter($('code').value); };
$('create').onclick = () => { if ($('name').reportValidity()) createRoom(); };
for (const id of ['open-next', 'open-now']) $(id).onchange = () => setOpen($(id).checked);
$('name').value = profile.name;
$('name').onchange = () => setName($('name').value.trim());
$('code').value = localStorage.code || '';

function swap() {
  $('home').hidden = !!state.room;
  $('room').hidden = !state.room;
  if (state.room) $('code').value = state.room.code;
}
onRender(() => {
  $('open-next').checked = wantsOpen();
  $('open-now').checked = !!state.room?.open;
  $('open-row').hidden = !state.room?.mine;
  const rooms = [...online.values()].filter(canEnter);
  $('open-rooms').hidden = !rooms.length;
  syncList($('open-rooms'), rooms, (c) => c.key,
    (c) => el('li', {}, el('div', { className: 'open' }), el('button', { type: 'button', textContent: 'Entrar', ariaLabel: `Entrar na sala de ${c.name}`, onclick: () => enter(online.get(c.key)?.room?.code ?? '') })),
    (row, c) => memo(row.firstChild, [...looks(c), c.room], () => summary(c, roomText(c))));
  if ($('room').hidden === !!state.room) morph(swap, 'turning');
  if (document.activeElement !== $('name')) $('name').value = profile.name;
  memo($('display-glow'), [profile.color, profile.style, profile.banner], () => [banner(profile, { still: true })]);
  memo($('display-screen'), allLooks(profile), () => [banner(profile), el('div', { className: 'veil' }), portrait(profile), el('h3', { textContent: profile.name || 'Quem é você?' })]);
});
