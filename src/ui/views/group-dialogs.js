// Making or joining a group, inviting people, and changing it.
import { $, el, memo } from '../util.js';
import { onRender } from '../state.js';
import { syncList } from '../motion.js';
import { online } from '../net/contact.js';
import { shownFriend } from '../net/status.js';
import { friends } from '../net/friends.js';
import { profile, prepare } from '../net/profile.js';
import { drawFitted, fitted, keepPicture } from '../net/clips.js';
import { PHOTO, ROOMS, cleanTitle } from '../net/group-data.js';
import { groups, createGroup, editGroup, leaveGroup, deleteGroup, setQuiet, inviteCode, readInvite, inviteTo, isIn, isOwner, joinGroup } from '../net/groups.js';
import { pickMoving } from './gifs.js';
import { fit } from './fit.js';
import { avatar, looks, summary } from './person.js';
import { openGroup, groupFace } from './group.js';
import { copyButton, go } from './shell.js';
import { toast, close } from './toasts.js';

// Small enough to travel in one message, together with the rest of the group.
async function smallPicture(file, box) {
  const bitmap = await createImageBitmap(file);
  for (const size of [160, 128, 96, 64]) {
    const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    drawFitted(ctx, bitmap, bitmap.width, bitmap.height, box);
    for (const quality of [0.86, 0.7, 0.5]) {
      const data = canvas.toDataURL('image/webp', quality);
      if (data.length <= PHOTO) return data;
    }
  }
  return null;
}
let takePicture = null;
function pickPicture(then) { takePicture = then; $('group-file').value = ''; $('group-file').click(); }
$('group-file').onchange = async () => {
  const [file] = $('group-file').files;
  const box = file && await fit('avatar', file, 'soft').catch(() => null);
  if (box) takePicture(await smallPicture(file, box).catch(() => null));
};

/* ---------- a new one, or an invitation ---------- */

let photo = null;
function drawFace() { $('make-photo').replaceChildren(avatar({ name: $('make-name').value, color: profile.color, avatar: photo, style: { shape: 'soft' } })); }
export function openMake(invite = '') {
  photo = null;
  $('make-name').value = '';
  $('make-code').value = invite;
  $('make-status').textContent = '';
  drawFace();
  $('group-make').showModal();
  $(invite ? 'make-code' : 'make-name').focus();
}
$('make-name').oninput = drawFace;
$('make-photo').onclick = () => pickPicture((picture) => { photo = picture; drawFace(); });

// Everyone in a group sees my name, so I need one first.
function named() {
  if (profile.name) return true;
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  go('room', () => $('name').reportValidity());
  return false;
}

$('make-form').onsubmit = async (e) => {
  e.preventDefault();
  if (!cleanTitle($('make-name').value) || !named()) return;
  const g = await createGroup($('make-name').value, { photo });
  $('group-make').close();
  openGroup(g.id);
  openInvite(g.id);
};

const WHY = {
  self: 'Esse convite é seu. Mande para outra pessoa.',
  nobody: 'Quem te convidou precisa estar com o VOID aberto. Tente de novo quando a pessoa estiver online.',
  blocked: 'A pessoa está online, mas a ligação direta falhou. Vejam Conexão em Ajustes, nos dois PCs.',
  outdated: 'Quem te convidou precisa atualizar o VOID.',
  gone: 'Esse convite não vale mais. Peça outro.',
  removed: 'Você foi removido desse grupo. Só quem criou pode te chamar de volta.',
  full: 'O grupo está cheio.',
};
let busy = false;
async function goIn(invite, tellMe) {
  if (busy || !named()) return;
  busy = true;
  $('make-join').disabled = true;
  tellMe('Falando com quem te convidou…');
  const [result, g] = await joinGroup(invite);
  busy = false;
  $('make-join').disabled = false;
  tellMe(WHY[result] ?? '');
  if (!g) return;
  $('group-make').close();
  openGroup(g.id);
}
// From a notice, with no dialog open.
export const joinWith = (invite) => goIn(invite, (text) => { if (!text) close('joining'); else toast({ name: 'Convite de grupo', color: profile.color, style: { shape: 'soft' } }, text, { key: 'joining', seconds: 8 }); });

$('join-form').onsubmit = (e) => {
  e.preventDefault();
  const invite = readInvite($('make-code').value);
  const tellMe = (text) => { $('make-status').textContent = text; };
  if (invite) goIn(invite, tellMe); else tellMe('Esse convite não está completo. Ele tem oito grupos de quatro letras e números.');
};

/* ---------- inviting ---------- */

let inviting = null;
const invited = new Map(); // friend -> what came of it
export function openInvite(id) {
  inviting = id;
  invited.clear();
  drawInvite();
  $('group-invite').showModal();
}
const RESULT = { ok: 'Convite enviado', offline: 'Offline', outdated: 'Precisa atualizar o VOID', full: 'O grupo está cheio', removed: 'Só quem criou pode chamar de volta' };
function drawInvite() {
  const g = groups.get(inviting);
  if (!g) { $('group-invite').close(); return; }
  $('invite-title').textContent = `Chamar para ${g.info.name}`;
  $('invite-code').textContent = inviteCode(g);
  const list = [...friends.values()].filter((f) => f.status === 'friend' && !isIn(g, f.code))
    .sort((a, b) => !!shownFriend(b.code) - !!shownFriend(a.code) || a.name.localeCompare(b.name));
  $('invite-none').hidden = list.length > 0;
  syncList($('invite-list'), list, (f) => f.code,
    (f) => el('li', {}, el('div', { className: 'open' }), el('button', { textContent: 'Chamar', ariaLabel: `Chamar ${f.name}`, async onclick() { invited.set(f.code, RESULT[await inviteTo(groups.get(inviting), f.code)]); drawInvite(); } })),
    (row, f) => {
      const here = !!shownFriend(f.code), p = online.get(f.code) ?? f, note = here ? invited.get(f.code) : 'Offline';
      row.classList.toggle('offline', !here);
      row.lastChild.hidden = !!note;
      memo(row.firstChild, [...looks(p), note], () => summary(p, note ?? ''));
    });
}
copyButton($('invite-copy'), $('invite-copy-icon'), () => inviteCode(groups.get(inviting)));

/* ---------- changing it ---------- */

let editing = null, sure = false;
export function openEdit(id) {
  editing = id;
  sure = false;
  $('edit-room').value = '';
  drawEdit();
  $('group-edit').showModal();
}
const current = () => groups.get(editing);
function drawEdit() {
  const g = current();
  if (!g) { $('group-edit').close(); return; }
  const mine = isOwner(g);
  for (const node of $('group-edit').querySelectorAll('.owner')) node.hidden = !mine;
  memo($('edit-photo'), [g.info], () => avatar(groupFace(g)));
  if (document.activeElement !== $('edit-name')) $('edit-name').value = g.info.name;
  if (document.activeElement !== $('edit-color')) $('edit-color').value = g.info.color;
  $('edit-clear').hidden = !mine || !g.info.photo;
  $('banner-off').hidden = !g.info.banner && !g.info.web;
  $('edit-quiet').checked = g.quiet;
  $('edit-out').textContent = sure ? (mine ? 'Apagar para todos mesmo?' : 'Sair mesmo?') : (mine ? 'Apagar o grupo' : 'Sair do grupo');
  $('edit-out').classList.toggle('danger', sure);
  $('edit-room-form').hidden = !mine || g.info.rooms.length >= ROOMS;
  if (!mine) return;
  syncList($('edit-rooms'), g.info.rooms, (r) => r.id, (r) => {
    const name = el('input', { maxLength: 24, ariaLabel: 'Nome da sala', onchange() { const words = cleanTitle(name.value, 24); if (words) editGroup(current(), { rooms: current().info.rooms.map((x) => (x.id === r.id ? { ...x, name: words } : x)) }); else drawEdit(); } });
    return el('li', { className: 'setting' }, name, el('button', { textContent: 'Apagar', ariaLabel: `Apagar a sala ${r.name}`, onclick: () => editGroup(current(), { rooms: current().info.rooms.filter((x) => x.id !== r.id) }) }));
  }, (row, r) => { if (document.activeElement !== row.firstChild) row.firstChild.value = r.name; row.lastChild.disabled = g.info.rooms.length < 2; });
}
$('edit-photo').onclick = () => { if (isOwner(current())) pickPicture((picture) => { if (picture) editGroup(current(), { photo: picture }); }); };
$('edit-clear').onclick = () => editGroup(current(), { photo: null });
$('banner-choose').onclick = () => pickMoving('banner', { onGif: useGif, onFile: () => $('group-banner-file').click() });
async function useGif(url) {
  const g = current(), box = await fit('banner', url).catch((e) => { console.warn('banner', e); $('edit-banner-note').textContent = 'Não consegui abrir esse GIF'; });
  if (box) await editGroup(g, { banner: null, web: fitted(url, box) });
}
$('banner-off').onclick = () => editGroup(current(), { banner: null, web: null });
$('group-banner-file').onchange = async () => {
  const [file] = $('group-banner-file').files, g = current(), note = $('edit-banner-note');
  $('group-banner-file').value = '';
  if (!file) return;
  try {
    const box = await fit('banner', file);
    if (!box) return;
    $('banner-choose').disabled = true;
    note.textContent = 'Preparando…';
    const { still, clip } = await prepare('banner', file, (done) => { note.textContent = `Preparando… ${Math.round(done * 100)}%`; }, box);
    await editGroup(g, { banner: { still: await keepPicture(still), clip }, web: null });
    note.textContent = 'Banner, foto ou GIF';
  } catch (e) {
    console.warn('banner', e);
    note.textContent = 'Não consegui abrir esse arquivo';
  }
  $('banner-choose').disabled = false;
};
$('edit-name').onchange = () => { const name = cleanTitle($('edit-name').value); if (name) editGroup(current(), { name }); else drawEdit(); };
$('edit-color').onchange = () => editGroup(current(), { color: $('edit-color').value });
$('edit-quiet').onchange = () => setQuiet(current(), $('edit-quiet').checked);
$('edit-room-form').onsubmit = (e) => {
  e.preventDefault();
  const name = cleanTitle($('edit-room').value, 24);
  if (!name) return;
  $('edit-room').value = '';
  editGroup(current(), { rooms: [...current().info.rooms, { id: `sala-${crypto.randomUUID().slice(0, 8)}`, name }] });
};
$('edit-out').onclick = () => {
  if (!sure) { sure = true; drawEdit(); return; }
  const g = current();
  $('group-edit').close();
  if (isOwner(g)) deleteGroup(g); else leaveGroup(g);
};

onRender(() => {
  if ($('group-invite').open) drawInvite();
  if ($('group-edit').open) drawEdit();
});
