// The dialog with someone's profile and what I can do with them.
import { $, el, memo } from '../util.js';
import { state, onRender } from '../state.js';
import { members, online } from '../net/contact.js';
import { friends, ask, removeFriend } from '../net/friends.js';
import { card, allLooks } from './person.js';
import { chooseFiles } from './transfers.js';
import { inviteFriend } from './friends.js';
import { enter } from './home.js';
import { canEnter } from '../net/open-room.js';
import { volumeOf, setVolume } from '../net/voice.js';

let shown = null; // a friend code, or a seat number in the room
let confirming = false;

export function openPerson(key) {
  shown = key;
  confirming = false;
  render();
  $('person').showModal();
}

function actions(key, contact, code) {
  const button = (textContent, onclick, className = '') => el('button', { textContent, onclick, className });
  const closing = (fn) => () => { $('person').close(); fn(); };
  const friend = friends.get(code);
  const list = [];
  if (friend) {
    list.push(button(confirming ? 'Remover mesmo?' : friend.status === 'asked' ? 'Cancelar pedido' : 'Remover amigo', () => {
      if (!confirming) { confirming = true; render(); return; }
      $('person').close();
      removeFriend(code);
    }, confirming ? 'danger' : ''));
  } else if (code) list.push(button('Adicionar amigo', () => { ask(code, contact); render(); }));
  if (contact) list.push(button('Enviar arquivo', closing(() => chooseFiles(contact))));
  const friendHere = online.get(code);
  if (canEnter(friendHere)) list.push(button('Entrar na sala', closing(() => enter(friendHere.room.code)), 'primary'));
  else if (contact?.scope === 'friend' && !isInRoom(code)) list.push(button('Chamar para a sala', closing(() => inviteFriend(code)), 'primary'));
  return list;
}
export const isInRoom = (code) => [...members.values()].some((c) => c.code === code);

function render() {
  if (shown === null) return;
  const contact = members.get(shown) ?? online.get(shown);
  const person = contact ?? friends.get(shown);
  if (!person) { if ($('person').open) $('person').close(); return; }
  const code = contact ? contact.code : shown;
  memo($('person-card'), allLooks(person).concat(!contact), () => card(person, !contact));
  $('person-voice').hidden = !(contact?.scope === 'room' && contact.voice);
  $('person-volume').value = contact ? volumeOf(contact) : 1;
  $('person-volume').oninput = () => setVolume(contact, Number($('person-volume').value));
  memo($('person-actions'), [shown, contact, code, confirming, friends.get(code)?.status, isInRoom(code), state.room, online.get(code)?.room], () => actions(shown, contact, code));
}
onRender(() => { if ($('person').open) render(); });
$('person').addEventListener('close', () => { shown = null; });
