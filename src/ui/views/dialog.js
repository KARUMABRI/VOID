// The dialog with someone's profile and what I can do with them.
import { $, el, icon, memo } from '../util.js';
import { state, changed, onRender } from '../state.js';
import { members, online, nearby } from '../net/contact.js';
import { isShown } from '../net/status.js';
import { friends, ask, removeFriend, isFriend, namesake, setChecked } from '../net/friends.js';
import { safetyNumber } from '../net/identity.js';
import { card, allLooks } from './person.js';
import { chooseFiles } from './transfers.js';
import { inviteFriend } from './friends.js';
import { openPrivate } from './group.js';
import { enter } from './home.js';
import { canEnter } from '../net/open-room.js';
import { groups, isIn, isOwner, personIn, removePerson } from '../net/groups.js';
import { volumeOf, setVolume } from '../net/voice.js';
import { volumeSlider } from './mixer.js';

let shown = null; // a friend code, or a seat number in the room
let group = null; // the group I'm looking at them from
let confirming = null; // 'friend' or 'group'
let slider = null;
let comparing = false; // are our safety numbers on screen?
const numbers = new Map(); // code -> the number both of us see

export function openPerson(key, from = null) {
  shown = key;
  group = from;
  confirming = null;
  comparing = false;
  render();
  $('person').showModal();
}

function actions(key, contact, code) {
  const button = (textContent, onclick, className = '') => el('button', { textContent, onclick, className });
  const closing = (fn) => () => { $('person').close(); fn(); };
  const friend = friends.get(code);
  const g = groups.get(group);
  const list = [];
  const twice = (what, label, sure, fn) => button(confirming === what ? sure : label, () => {
    if (confirming !== what) { confirming = what; render(); return; }
    $('person').close();
    fn();
  }, confirming === what ? 'danger' : '');
  if (g && isOwner(g) && isIn(g, code)) list.push(twice('group', 'Remover do grupo', 'Remover do grupo mesmo?', () => removePerson(g, code)));
  if (friend) list.push(twice('friend', friend.status === 'asked' ? 'Cancelar pedido' : 'Remover amigo', 'Remover mesmo?', () => removeFriend(code)));
  else if (code) list.push(button('Adicionar amigo', () => { ask(code, contact ?? personIn(g, code)); render(); }));
  if (isFriend(code)) list.push(button('Conversar', closing(() => openPrivate(code))));
  if (isFriend(code) && !comparing) list.push(button(friend.checked ? 'Ver identidade' : 'Conferir identidade', () => { comparing = true; render(); }));
  if (contact && contact.scope !== 'mate' && (contact.scope === 'room' || isShown(contact))) list.push(button('Enviar arquivo', closing(() => chooseFiles(contact))));
  const friendHere = online.get(code);
  if (canEnter(friendHere)) list.push(button('Entrar na sala', closing(() => enter(friendHere.room.code)), 'primary'));
  else if (contact?.scope === 'friend' && isShown(contact) && !isInRoom(code) && !state.room?.group) list.push(button('Chamar para a sala', closing(() => inviteFriend(code)), 'primary'));
  return list;
}
// Is it really them? Two people compare a number, by voice or in person.
function identityOf(person, code) {
  const friend = isFriend(code) && friends.get(code);
  if (!friend) return namesake(person.name, code) ? [el('p', { className: 'warning', textContent: 'Usa o mesmo nome de um amigo seu, mas é outra pessoa.' })] : [];
  const seal = friend.checked ? [el('p', { className: 'checked' }, icon('check'), 'Identidade conferida')] : [];
  if (!comparing) return seal;
  if (!numbers.has(code)) { safetyNumber(code).then((n) => { numbers.set(code, n); changed(); }); return seal; }
  return [...seal,
    el('p', { className: 'hint', textContent: `Peça para ${person.name} abrir o seu perfil e tocar em Conferir identidade. Se este número for igual nos dois PCs, é mesmo essa pessoa, sem ninguém no meio.` }),
    el('div', { className: 'number' }, ...numbers.get(code).map((n) => el('span', { textContent: n }))),
    el('div', { className: 'actions' }, el('button', { textContent: friend.checked ? 'Desfazer' : 'É igual, conferido', className: friend.checked ? '' : 'primary', onclick: () => { setChecked(code, !friend.checked); if (friend.checked) comparing = false; render(); } }))];
}
export const isInRoom = (code) => [...members.values()].some((c) => c.code === code);

function render() {
  if (shown === null) return;
  const contact = members.get(shown) ?? nearby(shown);
  const g = groups.get(group);
  const person = contact ?? friends.get(shown) ?? (g && isIn(g, shown) ? personIn(g, shown) : null);
  if (!person) { if ($('person').open) $('person').close(); return; }
  const code = contact ? contact.code : shown;
  memo($('person-card'), allLooks(person).concat(contact?.scope, contact?.status), () => card(person, contact?.scope !== 'room' && !isShown(contact) ? 'Offline' : contact.status === 'busy' ? 'Ocupado' : { mate: 'Online' }[contact.scope]));
  $('person-voice').hidden = !(contact?.scope === 'room' && contact.voice);
  memo($('person-volume'), [contact], () => {
    if (!contact) return [];
    slider = volumeSlider(`Volume de ${contact.name}`, () => volumeOf(contact), (v) => setVolume(contact, v));
    return [slider.range, slider.number];
  });
  slider?.show();
  memo($('person-identity'), [person.name, code, comparing, numbers.get(code), isFriend(code), friends.get(code)?.checked, !!namesake(person.name, code)], () => identityOf(person, code));
  memo($('person-actions'), [shown, contact, isShown(contact), code, confirming, comparing, friends.get(code)?.checked, g && isIn(g, code), friends.get(code)?.status, isInRoom(code), state.room, online.get(code)?.room], () => actions(shown, contact, code));
}
onRender(() => { if ($('person').open) render(); });
$('person').addEventListener('close', () => { shown = null; });
