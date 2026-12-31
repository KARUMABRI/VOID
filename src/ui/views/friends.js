// The friends page, and every notice about friends.
import { $, el, icon, memo, elapsed } from '../util.js';
import { state, changed, onRender } from '../state.js';
import { syncList } from '../motion.js';
import { DEFAULT_COLOR, online } from '../net/contact.js';
import { shownFriend } from '../net/status.js';
import { identity } from '../net/identity.js';
import { roomText, canEnter } from '../net/open-room.js';
import { friends, blocked, requests, ask, acceptRequest, refuseRequest, removeFriend, normalCode, onFriendNews, reachable } from '../net/friends.js';
import { callFriend } from '../net/door.js';
import { prefs } from '../prefs.js';
import { readInvite } from '../net/groups.js';
import { looks, summary } from './person.js';
import { openMake } from './group-dialogs.js';
import { openPrivate } from './group.js';
import { openPerson, isInRoom } from './dialog.js';
import { enter, createRoom } from './home.js';
import { toast, close, getAttention } from './toasts.js';
import { chime } from './sounds.js';
import { copyButton, go } from './shell.js';

export async function inviteFriend(code) {
  const { name } = friends.get(code);
  if (!state.room && !await createRoom()) return;
  await callFriend(code);
  toast(online.get(code) ?? friends.get(code), `Convite enviado. ${name} recebe um aviso para entrar na sala.`);
}

/* ---------- list ---------- */

const button = (textContent, onclick, className = '') => el('button', { textContent, onclick, className });
const talk = ({ code, name }) => el('button', { className: 'icon-button', title: `Conversar com ${name}`, ariaLabel: `Conversar com ${name}`, onclick: () => openPrivate(code) }, icon('chat'));

function answer(p, how) { close(`request-${p.code}`); how(p.code); }

function group(id, people, detail, buttons, deps = () => []) {
  const box = $(`group-${id}`);
  box.hidden = !people.length;
  syncList(box.querySelector('ul'), people, (p) => p.code,
    (p) => el('li', {}, el('button', { className: 'open', onclick: () => { if (id !== 'requests') openPerson(p.code); } })),
    (row, p) => {
      memo(row.firstChild, [...looks(p), detail(p)], () => summary(p, detail(p)));
      const more = deps(p);
      if (row.made?.every((d, i) => d === more[i])) return;
      row.made = more;
      row.replaceChildren(row.firstChild, ...buttons(p));
    });
}

function render() {
  const list = [...friends.values()].sort((a, b) => a.name.localeCompare(b.name));
  const accepted = list.filter((f) => f.status === 'friend');
  group('requests', [...requests.values()], () => 'Quer ser seu amigo', (p) => [button('Recusar', () => answer(p, refuseRequest)), button('Aceitar', () => answer(p, acceptRequest), 'primary')]);
  group('online', accepted.map((f) => shownFriend(f.code)).filter(Boolean),
    (c) => roomText(c) ?? (c.status === 'busy' ? 'Ocupado' : null) ?? (c.game ? `Jogando ${c.game.name}${elapsed(c.game.since) ? `, há ${elapsed(c.game.since)}` : ''}` : c.bio || 'Online'),
    (c) => [talk(c), ...(canEnter(c) ? [button('Entrar na sala', () => enter(c.room.code), 'primary')] : isInRoom(c.code) || state.room?.group ? [] : [button('Chamar para a sala', () => inviteFriend(c.code))])],
    (c) => [isInRoom(c.code), !!state.room?.group, canEnter(c) && c.room]);
  group('offline', accepted.filter((f) => !shownFriend(f.code)),
    (f) => { if (blocked.has(f.code)) return 'A ligação direta falhou. Vejam Conexão em Ajustes, nos dois PCs'; const t = f.lastSeen && elapsed(f.lastSeen); return t ? `Visto há ${t}` : 'Visto agora há pouco'; }, (f) => [talk(f)]);
  group('asked', list.filter((f) => f.status === 'asked'), (f) => (blocked.has(f.code) ? 'O VOID dessa pessoa está aberto, mas a ligação direta falhou. Vejam Conexão em Ajustes, nos dois PCs' : 'O pedido chega quando a pessoa abrir o VOID'),
    (f) => [button('Cancelar pedido', () => removeFriend(f.code))]);
  $('no-friends').hidden = friends.size + requests.size > 0;
  $('presence').textContent = reachable() ? 'Seus amigos veem você online.' : 'Conectando para achar seus amigos…';
}
onRender(() => { if (state.view === 'friends') render(); });
setInterval(changed, 30000); // keeps "há 12 min" current

$('my-code').textContent = identity.code;
copyButton($('copy-me'), $('copy-me-icon'), () => identity.code);
$('add').onsubmit = (e) => {
  e.preventDefault();
  if (readInvite($('add-code').value)) { openMake($('add-code').value); $('add-code').value = ''; return; }
  const code = normalCode($('add-code').value);
  const result = code ? ask(code) : 'bad';
  $('add-status').textContent = {
    ok: 'Pedido enviado. Vocês viram amigos quando a pessoa aceitar.',
    self: 'Esse é o seu próprio código.',
    already: 'Essa pessoa já está na sua lista.',
    bad: 'Esse código não está completo. Ele tem quatro grupos de quatro, como abcd-efgh-jkmn-pqrs.',
  }[result];
  if (result === 'ok') $('add-code').value = '';
};

/* ---------- notices ---------- */

onFriendNews((kind, p) => {
  const person = { color: DEFAULT_COLOR, ...p, name: p.name || p.code };
  if (kind === 'request') {
    const text = 'Quer ser seu amigo';
    toast(person, text, { key: `request-${p.code}`, seconds: 30, actions: [['Ver pedido', () => go('friends'), 'primary']] });
    getAttention(person, text);
  } else if (kind === 'invite') {
    const text = 'Te chamou para uma sala';
    if (state.room?.code === p.room) return;
    toast(person, text, { key: `invite-${p.code}`, seconds: 120, actions: [['Agora não'], ['Entrar', () => enter(p.room, p.ticket), 'primary']] });
    getAttention(person, text);
  } else if (kind === 'accepted') { toast(person, 'Agora vocês são amigos'); if (prefs.status !== 'busy') chime('notice'); }
  else if (kind === 'refused') { toast(person, 'O pedido de amizade foi recusado', { news: true }); if (prefs.status !== 'busy') chime('notice'); }
});
