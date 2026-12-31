// Before a room: my name, create or join, and a screen with my picture.
import { $, el, memo } from '../util.js';
import { state, onRender } from '../state.js';
import { morph } from '../motion.js';
import { join, newRoomCode, SEATS } from '../net/room.js';
import { profile, setName } from '../net/profile.js';
import { normalCode } from '../net/friends.js';
import { avatar, banner } from './person.js';
import { go } from './shell.js';

const say = (text) => { $('home-status').textContent = text; };

// Goes into a room from anywhere in the app. True when we got in.
export async function enter(code) {
  const name = $('name').value.trim() || profile.name;
  if (!name) { go('room'); $('name').reportValidity(); return false; }
  setName(name);
  go('room');
  if (normalCode(code)) { say('Esse é um código de amigo. Use ele na aba Amigos.'); return false; }
  if (code.trim().length < 8) { say('Cole o código completo da sala ou crie uma nova.'); return false; }
  $('enter').disabled = $('create').disabled = true;
  say('Entrando…');
  try {
    const full = await join(code) === 'full';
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
export const createRoom = () => enter(newRoomCode());

$('join').onsubmit = (e) => { e.preventDefault(); enter($('code').value); };
$('create').onclick = () => { if ($('name').reportValidity()) createRoom(); };
$('name').value = profile.name;
$('name').onchange = () => setName($('name').value.trim());
$('code').value = localStorage.code || '';

function swap() {
  $('home').hidden = !!state.room;
  $('room').hidden = !state.room;
  if (state.room) $('code').value = state.room.code;
}
onRender(() => {
  if ($('room').hidden === !!state.room) morph(swap, 'turning');
  if (document.activeElement !== $('name')) $('name').value = profile.name;
  memo($('display-glow'), [profile.color, profile.banner], () => [banner(profile)]);
  memo($('display-screen'), [profile.name, profile.color, profile.avatar, profile.banner], () => [banner(profile), el('div', { className: 'veil' }), avatar(profile), el('h3', { textContent: profile.name || 'Quem é você?' })]);
});
