// The strip of files being sent and received, and picking what to send.
import { $, el, memo, sizeText } from '../util.js';
import { state, onRender } from '../state.js';
import { syncList } from '../motion.js';
import { members, online } from '../net/contact.js';
import { transfers, sendFiles, accept, cancel, dismiss, onOffer } from '../net/files.js';
import { looks, summary } from './person.js';
import { getAttention } from './toasts.js';

function title(x) {
  const incoming = x.dir === 'in';
  switch (x.state) {
    case 'offer': return incoming ? `${x.who} quer te enviar` : `Esperando ${x.who} aceitar`;
    case 'connecting': return `Conectando com ${x.who}…`;
    case 'active': return incoming ? `Recebendo de ${x.who}` : `Enviando para ${x.who}`;
    default: return x.note;
  }
}

function buttons(x) {
  const button = (textContent, onclick, className = '') => el('button', { textContent, onclick, className });
  const close = button('Fechar', () => dismiss(x));
  if (x.state === 'failed') return [close];
  if (x.state === 'done') return x.dir === 'in' ? [close, button('Mostrar na pasta', () => window.desktop.fileShow(x.id))] : [close];
  if (x.state === 'offer' && x.dir === 'in') return [button('Recusar', () => cancel(x, 'Você recusou')), button('Aceitar', () => accept(x), 'primary')];
  return [button('Cancelar', () => cancel(x, 'Você cancelou'))];
}

function row(x) {
  const name = x.saved || x.name;
  const active = x.state === 'active';
  return [
    el('div', { className: 'what' }, el('span', { textContent: title(x) }), el('b', { textContent: name, title: name }), el('small', { textContent: sizeText(x.size) }),
      ...(active ? [el('div', { className: 'track', role: 'progressbar', ariaLabel: name }, el('i'))] : [])),
    ...buttons(x),
  ];
}

onRender(() => syncList($('transfers'), [...transfers.values()].filter((x) => !x.quiet).reverse(), (x) => x.id, () => el('li'), (node, x) => {
  memo(node, [x.state, x.note, x.saved], () => row(x));
  if (x.state !== 'active') return;
  const speed = x.bytes / Math.max(0.5, (Date.now() - x.started) / 1000);
  node.querySelector('small').textContent = `${sizeText(x.bytes)} de ${sizeText(x.size)}, ${sizeText(speed)}/s`;
  node.querySelector('.track i').style.transform = `scaleX(${x.size ? x.bytes / x.size : 1})`;
}));
onOffer((x) => getAttention(x.c, `Quer te enviar ${x.name}`));

/* ---------- picking ---------- */

let target = null;
export function chooseFiles(contact) { target = contact; $('file-input').click(); }
$('file-input').onchange = () => {
  const files = [...$('file-input').files];
  $('file-input').value = '';
  if (target && [members, online].some((book) => book.get(target.key) === target)) sendFiles(target, files);
};

// In a room, the people there; otherwise, friends online.
const reachable = () => [...(state.room && members.size ? members : online).values()];
function pickPerson(then) {
  const list = reachable();
  if (list.length === 1) { then(list[0]); return; }
  $('to-list').replaceChildren(...list.map((c) => {
    const button = el('button', { className: 'open', onclick: () => { $('to').close(); then(c); } });
    memo(button, looks(c), () => summary(c));
    return el('li', {}, button);
  }));
  $('to').showModal();
}
$('send-file').onclick = () => pickPerson(chooseFiles);

// Files can also be dropped anywhere on the window. The chat of a group takes its own (attachments.js).
addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = reachable().length ? 'copy' : 'none'; });
addEventListener('drop', (e) => {
  e.preventDefault();
  const files = [...e.dataTransfer.files];
  if (files.length && reachable().length) pickPerson((c) => sendFiles(c, files));
});
