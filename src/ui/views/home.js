// Before a room: my name, create or join, and a screen with my picture.
import { $, el, memo } from '../util.js';
import { state, onRender } from '../state.js';
import { morph, syncList } from '../motion.js';
import { join, leave, newRoomCode, whenTurnedAway, SEATS } from '../net/room.js';
import { hostOf } from '../net/pass.js';
import { readTicket, useInvitation } from '../net/door.js';
import { profile, setName } from '../net/profile.js';
import { normalCode } from '../net/friends.js';
import { online } from '../net/contact.js';
import { readInvite } from '../net/groups.js';
import { wantsOpen, setOpen, roomText, canEnter } from '../net/open-room.js';
import { allLooks, banner, looks, portrait, summary } from './person.js';
import { openMake } from './group-dialogs.js';
import { go } from './shell.js';

const say = (text) => { $('home-status').textContent = text; };

const WHY = {
  refused: 'Não deixaram você entrar dessa vez.',
  gone: 'Esse convite não vale mais. Peça um novo.',
  outdated: 'Essa sala foi aberta em uma versão antiga do VOID. Peça para a pessoa atualizar o app.',
};
const turnedAway = (why) => say(WHY[why]);
whenTurnedAway(turnedAway);

// Goes into a room from anywhere in the app. True when we're in right away;
// otherwise someone in there still has to say yes.
export async function enter(code, options) {
  const name = $('name').value.trim() || profile.name;
  if (!name) { go('room'); $('name').reportValidity(); return false; }
  setName(name);
  go('room');
  if (readInvite(code)) { say(''); openMake(code); return false; }
  if (normalCode(code)) { say('Esse é um código de amigo. Use ele na aba Amigos.'); return false; }
  const ticket = readTicket(code);
  if (!ticket && code.trim().length < 8) { say('Cole o código completo da sala ou crie uma nova.'); return false; }
  $('enter').disabled = $('create').disabled = true;
  say('Entrando…');
  try {
    const how = await (ticket ? useInvitation(ticket, turnedAway) : join(code, options));
    if (how !== 'waiting') say(how === 'full' ? `A sala está cheia (${SEATS} pessoas).` : '');
    return how === 'in';
  } catch (e) {
    console.warn('join', e);
    say('Não consegui falar com o servidor que apresenta vocês. Confira a internet e tente de novo.');
    return false;
  } finally {
    $('enter').disabled = $('create').disabled = false;
  }
}
export const createRoom = () => enter(newRoomCode(), { mine: true, open: wantsOpen() });

$('join').onsubmit = (e) => {
  e.preventDefault();
  if (state.waiting) { leave(); say(''); } else enter($('code').value);
};
$('create').onclick = () => { if ($('name').reportValidity()) createRoom(); };
for (const id of ['open-next', 'open-now']) $(id).onchange = () => setOpen($(id).checked);
$('name').value = profile.name;
$('name').onchange = () => setName($('name').value.trim());
$('code').value = localStorage.code || '';

// At the door: who has to say yes?
function waitingText({ knocks, blocked, host }) {
  const inside = [...knocks?.values() ?? []].filter((k) => k.inside).sort((a, b) => a.seat - b.seat);
  const who = host ?? (inside.find((k) => k.code === hostOf(k.origin)) ?? inside[0])?.name;
  if (who) return `Esperando ${who} deixar você entrar…`;
  return blocked ? 'Tem alguém aí, mas não consegui ligar vocês. Abram Ajustes e vejam Conexão, nos dois PCs. O VOID continua tentando.' : 'Procurando quem está na sala…';
}

function swap() {
  $('home').hidden = !!state.room;
  $('room').hidden = !state.room;
  if (state.room && !state.room.group) $('code').value = state.room.code;
}
let wasWaiting = false;
onRender(() => {
  $('open-next').checked = wantsOpen();
  $('open-now').checked = !!state.room?.open;
  $('open-row').hidden = !state.room?.mine;
  const rooms = [...online.values()].filter(canEnter);
  $('open-rooms').hidden = !rooms.length;
  syncList($('open-rooms'), rooms, (c) => c.key,
    (c) => el('li', {}, el('div', { className: 'open' }), el('button', { type: 'button', textContent: 'Entrar', ariaLabel: `Entrar na sala de ${c.name}`, onclick: () => enter(online.get(c.key)?.room?.code ?? '') })),
    (row, c) => memo(row.firstChild, [...looks(c), c.room], () => summary(c, roomText(c))));
  const { waiting } = state;
  if (waiting) say(waitingText(waiting)); else if (wasWaiting && state.room) say('');
  wasWaiting = !!waiting;
  $('enter').textContent = waiting ? 'Cancelar' : 'Entrar';
  $('code').readOnly = wasWaiting;
  if ($('room').hidden === !!state.room) morph(swap, 'turning');
  if (document.activeElement !== $('name')) $('name').value = profile.name;
  memo($('display-glow'), [profile.color, profile.style, profile.banner], () => [banner(profile, { still: true })]);
  memo($('display-screen'), allLooks(profile), () => [banner(profile), el('div', { className: 'veil' }), portrait(profile), el('h3', { textContent: profile.name || 'Quem é você?' })]);
});
