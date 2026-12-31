// The door of my room: who is asking to come in, and temporary invitations.
import { $, el, icon } from '../util.js';
import { changed, onRender } from '../state.js';
import { prefs, setPref } from '../prefs.js';
import { syncList } from '../motion.js';
import { friends, isFriend, namesake } from '../net/friends.js';
import { inCharge, whenEntered, whenOldVersionKnocks } from '../net/room.js';
import { asking, invitations, makeInvitation, endInvitation } from '../net/door.js';
import { DEFAULT_COLOR } from '../net/contact.js';
import { toast, close, getAttention } from './toasts.js';
import { copyButton } from './shell.js';

/* ---------- someone is asking ---------- */

function words({ name, code }) {
  if (isFriend(code)) return `Quer entrar na sala. Vocês são amigos${friends.get(code).checked ? ', com identidade conferida' : ''}.`;
  if (namesake(name, code)) return 'Quer entrar na sala. Cuidado: usa o nome de um amigo seu, mas é outra pessoa.';
  return 'Quer entrar na sala. Não está na sua lista de amigos.';
}
const shown = new Set();
onRender(() => {
  const now = asking();
  for (const who of now) {
    if (shown.has(who.key)) continue;
    shown.add(who.key);
    const person = isFriend(who.code) ? friends.get(who.code) : who; // a friend's own name and photo, not what they claim
    toast(person, words(who), { key: `door-${who.key}`, seconds: 86400, actions: [['Recusar', () => who.no()], ['Deixar entrar', () => who.yes(), 'primary']] });
    getAttention(person, 'Quer entrar na sala');
  }
  for (const key of [...shown]) if (!now.some((who) => who.key === key)) { shown.delete(key); close(`door-${key}`); }
});

let old = new Set();
whenEntered(() => { old = new Set(); });
whenOldVersionKnocks((name) => {
  if (old.has(name) || !inCharge()) return;
  old.add(name);
  toast({ name, color: DEFAULT_COLOR }, 'Tentou entrar com uma versão antiga do VOID. Peça para atualizar o app.', { seconds: 20 });
});

/* ---------- invitations ---------- */

function left({ until, limit, used }) {
  const min = Math.max(1, Math.round((until - Date.now()) / 60000));
  const time = min < 60 ? `${min} min` : `${Math.round(min / 60)} h`;
  return `${limit === Infinity ? `${used} já usaram` : limit === 1 ? 'Para 1 pessoa' : `Restam ${limit - used} de ${limit}`}, vale por ${time}`;
}
onRender(() => {
  $('door-open').hidden = !inCharge();
  if (!inCharge() && $('door-menu').matches(':popover-open')) $('door-menu').hidePopover();
  $('d-approve').value = prefs.approve;
  syncList($('d-list'), [...invitations.values()], (it) => it.code, (it) => {
    const box = el('span'), copy = el('button', { title: 'Copiar o convite' }, el('code', { textContent: it.code }), box);
    copyButton(copy, box, () => it.code);
    return el('li', {}, copy, el('small'), el('button', { className: 'icon-button', title: 'Cancelar o convite', ariaLabel: 'Cancelar o convite', onclick: () => endInvitation(it.code) }, icon('x')));
  }, (row, it) => { row.children[1].textContent = left(it); });
});
setInterval(() => { if (invitations.size) changed(); }, 20000); // keeps the time left current

$('d-make').onclick = async () => {
  $('d-make').disabled = true;
  $('d-status').textContent = '';
  try {
    const it = await makeInvitation({ minutes: Number($('d-time').value), limit: Number($('d-limit').value) || Infinity });
    if (!it) return;
    await window.desktop.copy(it.code);
    $('d-status').textContent = 'Convite criado e copiado.';
  } catch (e) {
    console.warn('invitation', e);
    $('d-status').textContent = 'Não consegui criar agora. Confira a internet e tente de novo.';
  } finally { $('d-make').disabled = false; }
};
$('d-approve').onchange = () => setPref('approve', $('d-approve').value);
$('door-menu').addEventListener('beforetoggle', () => { $('d-status').textContent = ''; });
