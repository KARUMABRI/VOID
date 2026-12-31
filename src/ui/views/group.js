// Groups: the list in the sidebar, the page with the chat and rooms, and notices.
import { $, el, icon, memo } from '../util.js';
import { state, changed, onRender } from '../state.js';
import { play, syncList } from '../motion.js';
import { nearby } from '../net/contact.js';
import { identity } from '../net/identity.js';
import { SEATS } from '../net/room.js';
import { groups, isIn, isOwner, peopleOf, personIn, roomOf, say, roomTicket, onGroupNews } from '../net/groups.js';
import { clipUrl } from '../net/clips.js';
import { filesVersion, whereIs } from '../net/attachments.js';
import { avatar, banner, looks, summary } from './person.js';
import { clipOf } from './moving.js';
import { attachment, sendStaged } from './attachments.js';
import { openPerson } from './dialog.js';
import { openMake, openInvite, openEdit, joinWith } from './group-dialogs.js';
import { enter } from './home.js';
import { toast, close, getAttention } from './toasts.js';
import { go } from './shell.js';

const me = identity.code;
const TOGETHER = 5 * 60000; // messages this close share one name and photo

export const groupFace = (g) => ({ name: g.info.name, color: g.info.color, avatar: g.info.photo, banner: clipUrl(g.info.banner?.still), clips: { banner: g.info.web ?? g.info.banner?.clip }, style: { shape: 'soft' } });
export function openGroup(id) {
  if (!groups.has(id)) return;
  if (state.group !== id || state.view !== 'group') foldBanner(0);
  if (state.group !== id) { drafts.set(state.group, $('g-text').value); $('g-text').value = drafts.get(id) ?? ''; }
  state.group = id;
  close(`chat-${id}`);
  changed();
  go('group', () => $('g-text').focus());
}
const drafts = new Map(); // group -> what I was writing

/* ---------- sidebar ---------- */

const inRooms = (g) => peopleOf(g).filter((p) => roomOf(g, p.code)).length;
function drawList() {
  const list = [...groups.values()].sort((a, b) => a.people[me].since - b.people[me].since);
  syncList($('rail-groups'), list, (g) => g.id,
    (g) => el('button', { className: 'chip', onclick: () => openGroup(g.id) }),
    (node, g) => {
      const talking = inRooms(g), open = state.view === 'group' && state.group === g.id;
      if (open) node.setAttribute('aria-current', 'page'); else node.removeAttribute('aria-current');
      node.title = g.unread ? `${g.info.name}, ${g.unread} não lidas` : g.info.name;
      memo(node, [g.info, g.unread, talking], () => [
        ...summary(groupFace(g), talking ? `${talking} ${talking === 1 ? 'pessoa' : 'pessoas'} na sala` : ''),
        ...(g.unread ? [el('i', { className: 'count', textContent: g.unread > 99 ? '99+' : g.unread })] : []),
      ]);
    });
}
$('group-new').onclick = () => openMake();

/* ---------- chat ---------- */

const chat = $('g-messages');
const rows = new Map(); // key -> node
let drawn = null, atEnd = true, top = 0;
const toEnd = () => { if (atEnd) chat.scrollTop = chat.scrollHeight; };
const nearEnd = (gap) => chat.scrollHeight - chat.scrollTop - chat.clientHeight < gap;
chat.onscroll = () => { atEnd = nearEnd(chat.scrollTop < top ? 1 : 40); top = chat.scrollTop; }; // going up is never pulled back
chat.onscrollend = () => { atEnd = nearEnd(40); };
new ResizeObserver(toEnd).observe(chat);

// The wheel folds the banner down to a strip, leaving the room to the messages,
// and opens it again on the way up.
const head = $('g-head');
let fold = 0;
function foldBanner(to) {
  fold = Math.max(0, Math.min(1, to));
  head.style.setProperty('--fold', fold);
}
$('view-group').addEventListener('wheel', (e) => {
  if (e.ctrlKey || !e.deltaY || !head.classList.contains('with-banner')) return;
  if (e.deltaY < 0 && chat.contains(e.target) && chat.scrollTop > 0) atEnd = false;
  foldBanner(fold + e.deltaY / 240);
}, { passive: true });

const clock = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
function dayName(at) {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86400000);
  return days === 0 ? 'Hoje' : days === 1 ? 'Ontem' : day.format(at);
}
const withLinks = (text) => text.split(/(https?:\/\/[^\s<>"]+)/).map((part, i) => (i % 2
  ? el('a', { href: part, textContent: part, onclick(e) { e.preventDefault(); window.desktop.openLink(part); } })
  : part));

function rowsOf(g) {
  const events = Object.values(g.people).flatMap((p) => [
    { at: p.since, key: `in-${p.code}-${p.since}`, note: `${personIn(g, p.code).name || p.name} ${isOwner(g, p.code) ? 'criou o grupo' : 'entrou no grupo'}` },
    ...(p.out ? [{ at: p.at, key: `out-${p.code}-${p.at}`, note: `${p.name} saiu do grupo` }] : []),
  ]);
  const items = [...events, ...g.messages.map((m) => ({ at: m.at, key: m.id, m }))].sort((a, b) => a.at - b.at);
  const list = [];
  let last = null, today = null;
  for (const { at, key, m, note } of items) {
    const name = dayName(at);
    if (name !== today) { list.push({ key: `day-${name}`, className: 'day', deps: [name], build: () => name }); today = name; last = null; }
    if (note) { list.push({ key, className: 'note', deps: [note], build: () => note }); last = null; continue; }
    const first = last?.by !== m.by || at - last.at > TOGETHER, mine = m.by === me;
    const p = first ? personIn(g, m.by) : null;
    list.push({
      key, className: `${mine ? 'mine' : 'theirs'}${first ? ' first' : ''}`, deps: [first, m.file && whereIs(m.file), ...(first ? looks(p) : [])],
      build: () => [
        ...(first && !mine ? [el('button', { className: 'face', title: p.name, onclick: () => openPerson(m.by, g.id) }, avatar(p))] : []),
        ...(first ? [el('small', {}, ...(mine ? [] : [el('b', { textContent: p.name })]), clock.format(at))] : []),
        m.file ? attachment(m.file) : el('p', { title: clock.format(at) }, ...withLinks(m.text)),
      ],
    });
    last = m;
  }
  return list;
}

function drawChat(g) {
  const seen = [g.id, filesVersion(), g.messages, g.info, new Date().getDate(), ...Object.values(g.people).flatMap((p) => [p.at, ...looks(personIn(g, p.code)).slice(0, 4)])];
  if (chat.seen?.length === seen.length && chat.seen.every((x, i) => x === seen[i])) return;
  chat.seen = seen;
  const all = drawn !== g.id;
  if (all) { chat.replaceChildren(); rows.clear(); drawn = g.id; atEnd = true; }
  const wanted = rowsOf(g), keep = new Set(wanted.map((r) => r.key));
  for (const [key, node] of rows) if (!keep.has(key)) { node.remove(); rows.delete(key); }
  let place = chat.firstElementChild;
  for (const r of wanted) {
    const node = rows.get(r.key) ?? el('li');
    if (node === place) place = place.nextElementSibling; else chat.insertBefore(node, place);
    node.className = r.className;
    memo(node, r.deps, r.build);
    if (!rows.has(r.key)) { rows.set(r.key, node); if (!all) play(node, 'said'); }
  }
  toEnd();
}

$('g-form').onsubmit = (e) => {
  e.preventDefault();
  const g = groups.get(state.group), text = $('g-text').value;
  if (!g) return;
  atEnd = true;
  if (text.trim()) { $('g-text').value = ''; say(g, text); }
  sendStaged(g);
};
$('g-text').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('g-form').requestSubmit(); } };

/* ---------- rooms and people ---------- */

export async function enterRoom(g, room) {
  if (state.room?.group?.id === g.id && state.room.group.room === room) { go('room'); return; }
  await enter(...await roomTicket(g, room));
}

function drawSide(g) {
  const byName = peopleOf(g).sort((a, b) => a.name.localeCompare(b.name));
  const there = new Map(g.info.rooms.map((r) => [r.id, byName.filter((p) => roomOf(g, p.code) === r.id).map((p) => personIn(g, p.code))]));
  syncList($('g-rooms'), g.info.rooms, (r) => r.id,
    (r) => el('li', {}, el('button', { className: 'open', onclick: () => enterRoom(groups.get(state.group), r.id) })),
    (row, r) => {
      const people = there.get(r.id), mine = roomOf(g, me) === r.id;
      row.firstChild.disabled = !mine && people.length >= SEATS;
      row.classList.toggle('current', mine);
      memo(row.firstChild, [r.name, mine, ...people.flatMap(looks)], () => [icon('room'),
        el('span', { className: 'who' }, el('b', { textContent: r.name }), el('small', { textContent: mine ? 'Você está aqui' : people.length >= SEATS ? 'Cheia' : people.length ? people.map((p) => p.name).join(', ') : 'Vazia' })),
        el('span', { className: 'faces' }, ...people.slice(0, 4).map(avatar))]);
    });
  const isHere = (p) => p.code === me || !!nearby(p.code);
  const people = byName.sort((a, b) => isHere(b) - isHere(a));
  $('g-people-title').textContent = `${people.length === 1 ? '1 pessoa' : `${people.length} pessoas`}, ${people.filter(isHere).length} online`;
  syncList($('g-people'), people, (p) => p.code,
    (p) => el('li', {}, el('button', { className: 'open', onclick: () => (p.code === me ? go('profile') : openPerson(p.code, state.group)) })),
    (row, { code }) => {
      const p = personIn(g, code), room = g.info.rooms.find((r) => r.id === roomOf(g, code));
      row.classList.toggle('offline', !isHere({ code }));
      const detail = room ? `Na sala ${room.name}` : isOwner(g, code) ? 'Criou o grupo' : '';
      memo(row.firstChild, [...looks(p), detail], () => summary(p, detail || undefined, code === me ? `${p.name} (você)` : p.name));
    });
}

onRender(() => {
  drawList();
  if (state.view !== 'group') return;
  const g = groups.get(state.group);
  if (!g) { go('room'); return; }
  const face = groupFace(g), shown = !!(face.banner || clipOf(face, 'banner'));
  memo($('g-face'), [g.info], () => summary(face));
  $('g-head').classList.toggle('with-banner', shown);
  memo($('g-banner'), [shown, face.banner, clipOf(face, 'banner')], () => (shown ? [banner(face)] : []));
  drawSide(g);
  drawChat(g);
});
$('g-invite').onclick = () => openInvite(state.group);
$('g-edit').onclick = () => openEdit(state.group);

/* ---------- notices ---------- */

onGroupNews((kind, g, extra) => {
  if (kind === 'invite') {
    const text = `Te chamou para o grupo ${extra.name}`;
    toast(extra.from, text, { key: `group-${extra.key}`, seconds: 120, actions: [['Agora não'], ['Entrar', () => joinWith({ from: extra.from.key, key: extra.key }), 'primary']] });
    getAttention(extra.from, text);
  } else if (kind === 'messages') {
    if (g.quiet) return;
    const last = extra.at(-1), p = personIn(g, last.by);
    const text = extra.length > 1 ? `${extra.length} mensagens novas` : last.text.length > 120 ? `${last.text.slice(0, 120)}…` : last.text;
    const face = extra.length > 1 ? groupFace(g) : { ...p, name: `${p.name}, em ${g.info.name}`, game: null, clips: p.clips };
    toast(face, text, { key: `chat-${g.id}`, actions: [['Abrir', () => openGroup(g.id)]] });
    getAttention(face, text);
  } else if (kind === 'joined') { if (!g.quiet) toast({ ...personIn(g, extra.code), game: null }, `Entrou no grupo ${g.info.name}`); }
  else if (kind === 'removed') toast(groupFace(g), 'Você não faz mais parte deste grupo');
  else if (kind === 'deleted') toast(groupFace(g), 'O grupo foi apagado por quem criou');
});
