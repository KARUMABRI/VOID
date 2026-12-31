// Inside a room: who is here, the screens, and sharing mine.
import { $, el, memo } from '../util.js';
import { state, changed, onRender } from '../state.js';
import { prefs } from '../prefs.js';
import { morph, play, syncList } from '../motion.js';
import { members } from '../net/contact.js';
import { leave } from '../net/room.js';
import { profile } from '../net/profile.js';
import { watch, unwatch, stopShare } from '../net/stream.js';
import { icon } from '../util.js';
import { avatar, banner, looks, summary } from './person.js';
import { openPerson } from './dialog.js';
import { openPicker } from './picker.js';
import { voiceBadge } from './voice.js';
import { amSilent } from '../net/voice.js';
import { musicGuest, guestChip } from './music.js';
import { placeVideo, videoGuest, enlarge } from './youtube.js';
import { video } from '../net/youtube.js';
import { react } from '../net/react.js';
import { pickEmoji } from './reply.js';
import { groups } from '../net/groups.js';
import { groupFace, openGroup } from './group.js';
import { copyButton, go } from './shell.js';

const PREVIEW_FPS = 15; // light on games

/* ---------- one screen ---------- */

const tiles = new Map(); // contact -> tile
const volumes = new Map(); // name -> volume, kept if they drop and return

function makeTile(c) {
  const button = (textContent, onclick, className) => el('button', { textContent, onclick, className });
  const video = el('video', { autoplay: true, playsInline: true, volume: volumes.get(c.name) ?? 1 });
  const haze = el('div', { className: 'haze' }); // their banner, out of focus, until we watch
  const invite = el('div', { className: 'invite' });
  const repairing = el('div', { className: 'repairing', textContent: 'Reconectando…', hidden: true });
  const who = el('span', { className: 'who' });
  const volume = el('input', { type: 'range', min: 0, max: 1, step: 0.02, value: video.volume, title: 'Volume', ariaLabel: `Volume de ${c.name}` });
  volume.oninput = () => { video.volume = volume.value; volumes.set(c.name, video.volume); };
  const full = () => (document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen());
  const big = button('Ampliar', () => { state.focus = state.focus === c ? null : c; changed(); }, 'enlarge');
  const smile = el('button', { className: 'icon-button', title: 'Reagir', ariaLabel: `Reagir à tela de ${c.name}`, onclick: () => pickEmoji(smile, (e) => react(e, c.key), true) }, icon('smile'));
  const bar = el('div', { className: 'bar' }, who, volume, smile, big, button('Tela cheia', full, 'full'), button('Parar de assistir', () => unwatch(c), 'stop'));
  const root = el('div', { className: 'tile' }, video, haze, invite, repairing, bar);
  root.style.viewTransitionName = `tile-${c.key}`;
  root.onclick = (e) => { if (state.focus && state.focus !== c && !e.target.closest('button, input')) { state.focus = c; changed(); } }; // a small one trades places
  video.ondblclick = full;
  video.onloadeddata = () => play(video, 'appear');
  return Object.assign(root, { video, haze, invite, repairing, who, big, bar });
}

function updateTile(t, c, count) {
  const stream = c.in?.stream ?? null;
  const showing = !!stream && (c.in.wasConnected || c.in.connected);
  if (t.video.srcObject !== stream) t.video.srcObject = stream;
  t.video.hidden = t.bar.hidden = !showing;
  t.invite.hidden = t.haze.hidden = showing;
  memo(t.haze, [c.color, c.style, c.banner], () => [banner(c, { still: true })]);
  t.repairing.hidden = !showing || c.in.connected;
  t.big.hidden = count < 2;
  t.big.textContent = state.focus === c ? 'Ver todas' : 'Ampliar';
  memo(t.invite, [...looks(c), c.live, c.wanted, c.error, c.tries > 0], () => (c.wanted
    ? [el('div', { className: 'spinner' }), c.tries > 0 ? `Tentando de novo com ${c.name}…` : `Conectando com ${c.name}…`]
    : [avatar(c), el('div', { textContent: c.error || `${c.name} está mostrando: ${c.live}` }), el('button', { className: 'primary', textContent: c.error ? 'Tentar de novo' : 'Assistir', onclick: () => watch(c) })]));
  const s = c.stats;
  const words = { good: 'ótima', fair: 'razoável', bad: 'fraca' };
  memo(t.who, [c.name, s?.grade, s?.height, s?.fps, s?.ping], () => [
    el('b', { textContent: c.name }),
    ...(s ? [el('span', { className: `signal ${s.grade}`, title: `Conexão ${words[s.grade]}` }, el('i'), el('i'), el('i')), el('small', { textContent: `${s.height}p, ${s.fps} fps, ${s.ping} ms` })] : []),
  ]);
}

/* ---------- my own preview ---------- */

let preview = null; // { share, root }
function makePreview(share) {
  const track = share.stream.getVideoTracks()[0].clone();
  track.applyConstraints({ frameRate: { max: PREVIEW_FPS } }).catch((e) => console.warn('preview', e));
  const video = el('video', { autoplay: true, muted: true, playsInline: true, srcObject: new MediaStream([track]), ariaLabel: 'Prévia da sua tela' });
  video.onloadeddata = () => play(video, 'appear');
  const root = el('div', { className: 'tile preview' }, video, el('span', { className: 'tag', textContent: 'Sua tela' }));
  root.style.viewTransitionName = 'preview';
  return { share, root, video, stop: () => track.stop() };
}

// Large while I'm the only one live; a thumbnail in the footer otherwise.
function placePreview(alone) {
  if (preview && preview.share !== state.share) { preview.stop(); preview.root.remove(); preview = null; }
  if (!state.share) return;
  preview ??= makePreview(state.share);
  const home = alone ? $('stage') : $('mini');
  if (preview.root.parentElement === home) return;
  home.append(preview.root);
  preview.video.play().catch(() => {}); // moving a video pauses it
}

/* ---------- the stage ---------- */

const TV = { key: 'video' }; // stands for YouTube's screen in state.focus
// The screen of a seat, or YouTube's.
export const screenOf = (on) => (on === 'video' ? $('stage').querySelector('.youtube') : on !== null && on === state.room?.seat ? preview?.root : tiles.get(members.get(on)));
enlarge.onclick = () => { state.focus = state.focus === TV ? null : TV; changed(); };
const live = () => [...members.values()].filter((c) => c.live !== null);

function layOut() {
  const list = live();
  for (const [c, tile] of tiles) if (!list.includes(c)) { tile.video.srcObject = null; tile.remove(); tiles.delete(c); }
  for (const c of list) if (!tiles.has(c)) { tiles.set(c, makeTile(c)); $('stage').append(tiles.get(c)); }
  const tv = placeVideo($('stage'));
  placePreview(!list.length && !tv);
  const stage = $('stage');
  stage.classList.toggle('focus', !!state.focus);
  stage.style.setProperty('--columns', Math.ceil(Math.sqrt(Math.max(1, list.length + tv))));
  stage.style.setProperty('--rows', Math.max(4, list.length - 1 + (tv ? (state.focus === TV ? 1 : 2) : 0)));
  $('stage').querySelector('.youtube')?.classList.toggle('big', state.focus === TV);
  enlarge.hidden = list.length + tv < 2;
  enlarge.textContent = state.focus === TV ? 'Ver todas' : 'Ampliar';
  for (const [c, tile] of tiles) { tile.classList.toggle('big', state.focus === c); updateTile(tile, c, list.length + tv); }
  stage.querySelector('.empty')?.remove();
  if (state.room && !list.length && !state.share && !tv) {
    stage.append(el('div', { className: 'empty' }, ...(state.room.blocked
      ? [el('h2', { textContent: 'Tem alguém aqui, mas não consegui ligar vocês' }), 'A internet de um dos dois não deixou os PCs se ligarem direto. Abram Ajustes e vejam Conexão, nos dois PCs. O VOID continua tentando.']
      : members.size
      ? [el('h2', { textContent: 'Ninguém está mostrando a tela' }), 'Quando alguém começar, a tela aparece aqui.']
      : [el('h2', { textContent: 'Só você por enquanto' }), state.room?.group ? 'Quem é do grupo já vê que você está aqui e pode entrar.' : state.room?.open ? `Seus amigos já veem a sala e podem ${prefs.approve === 'all' ? 'pedir para entrar' : 'entrar'}. Para os outros, mande o código no Discord.` : 'Copie o código e mande no Discord, ou chame alguém pela aba Amigos.'])));
  }
}

let shape = null;
function renderStage() {
  const list = live();
  if (!(state.focus === TV ? video() : list.includes(state.focus)) || list.length + !!video() < 2) state.focus = null;
  const now = [prefs.approve, state.room?.code, state.room?.open, state.room?.blocked, state.focus?.key, !!state.share, !!video(), members.size > 0, ...list.map((c) => `${c.key}/${c.session}`)].join();
  if (now === shape) { for (const [c, tile] of tiles) updateTile(tile, c, list.length + !!video()); return; }
  shape = now;
  if (state.view === 'room' && state.room) morph(layOut); else layOut();
}

/* ---------- around it ---------- */

function statusText() {
  const { share } = state;
  if (!share) return '';
  const watching = [...members.values()].filter((c) => c.out).map((c) => c.name);
  if (watching.length) return `Mostrando ${share.label}. Assistindo: ${watching.join(', ')}`;
  return `Mostrando ${share.label}. ${members.size ? 'Ninguém assistindo ainda.' : state.room.group ? 'Quem é do grupo pode entrar e assistir.' : 'Copie o código e mande para seus amigos entrarem.'}`;
}

let notice = '';
export function say(text) { notice = text; changed(); setTimeout(() => { if (notice === text) { notice = ''; changed(); } }, 8000); }

onRender(() => {
  renderStage();
  if (!state.room) return;
  const g = groups.get(state.room.group?.id);
  $('room-code').textContent = state.room.code;
  $('copy').hidden = !!g;
  $('room-group').hidden = !g;
  if (g) { const room = g.info.rooms.find((r) => r.id === state.room.group.room); memo($('room-group'), [g.info, room], () => summary(groupFace(g), g.info.name, room?.name ?? '')); }
  const people = [{ key: 'me', p: profile, isLive: !!state.share, voice: state.voice && { muted: amSilent() }, talking: state.voice?.talking }, ...[...members.values()].map((c) => ({ key: `${c.key}/${c.session}`, seat: c.key, p: c, isLive: c.live !== null, voice: c.voice, talking: c.talking }))];
  for (const guest of [musicGuest(), videoGuest()]) if (guest) people.push({ key: guest.key, guest, talking: guest.playing });
  syncList($('people'), people, (x) => x.key,
    (x) => (x.guest ? el('li', {}, el('button', { className: 'chip', popoverTargetElement: x.guest.menu }), el('span', { hidden: true })) : el('li', {}, el('button', { className: 'chip', title: 'Ver perfil', onclick: () => (x.seat === undefined ? go('profile') : openPerson(x.seat)) }), el('span', { className: 'badge' }))),
    (node, x) => {
      if (x.guest) { node.firstChild.title = x.guest.title; node.firstChild.classList.toggle('speaking', x.talking); memo(node.firstChild, x.guest.deps, () => guestChip(x.guest)); return; }
      node.firstChild.classList.toggle('live', x.isLive); node.firstChild.classList.toggle('speaking', !!x.talking); voiceBadge(node.lastChild, x.voice); memo(node.firstChild, looks(x.p), () => summary(x.p));
    });
  $('status').textContent = notice || statusText();
  $('send-file').disabled = !members.size;
  $('share').textContent = state.share ? 'Parar de compartilhar' : 'Compartilhar tela';
  $('share').classList.toggle('live', !!state.share);
});

copyButton($('copy'), $('copy-icon'), () => state.room.code);
$('room-group').onclick = () => openGroup(state.room.group.id);
$('leave').onclick = () => { const id = state.room?.group?.id; leave(); openGroup(id); };
$('share').onclick = () => (state.share ? stopShare() : openPicker());
window.desktop.onAudioFailed((name) => { if (name === 'pc' && state.share) say('O som parou. Pare e compartilhe de novo para religar.'); });
