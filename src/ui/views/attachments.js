// Photos and files in the chat of a group: choosing them, and how they look there.
import { $, el, icon, sizeText } from '../util.js';
import { state, changed, onRender } from '../state.js';
import { chatOf } from '../net/groups.js';
import { isPhoto, TEXT } from '../net/group-data.js';
import { share, get, show, whereIs, pictureUrl } from '../net/attachments.js';
import { toast, VOID } from './toasts.js';

const SIDE = 320; // the longest side of a photo in the chat
const PICTURES = /^image\/(png|jpeg|gif|webp|avif)$/;

/* ---------- in the chat ---------- */

const button = (textContent, onclick) => el('button', { type: 'button', textContent, onclick });

function photo(file, where) {
  const { w, h, name } = file, k = Math.min(1, SIDE / w, SIDE / h);
  const here = where === 'here' || where === 'saved';
  const words = here ? '' : where.endsWith('%') ? `Baixando… ${where}` : {
    waiting: 'Esperando alguém que tenha a foto ficar online', limit: 'Sem espaço no limite que você escolheu', removed: 'Apagada deste PC. Clique para baixar de novo',
  }[where];
  const node = el('button', { type: 'button', className: 'photo', title: name, onclick: () => (here ? openPhoto(file) : get(file)) },
    here ? el('img', { src: pictureUrl(file), alt: name, loading: 'lazy', draggable: false }) : el('span', { textContent: words }));
  node.style.width = `${Math.max(here ? 60 : 170, w * k)}px`;
  node.style.aspectRatio = here ? `${w} / ${h}` : `${Math.max(1, Math.min(3, w / h))}`;
  return node;
}

function card(file, where) {
  const words = { waiting: 'esperando alguém que tenha o arquivo ficar online', limit: 'sem espaço no limite que você escolheu', removed: 'apagado deste PC', saved: 'salvo em Downloads\\VOID' }[where];
  const loading = where.endsWith('%') ? el('i', { className: 'track' }, el('i')) : null;
  if (loading) loading.firstChild.style.transform = `scaleX(${parseInt(where, 10) / 100})`;
  const action = loading || where === 'waiting' ? null
    : where === 'saved' ? button('Mostrar na pasta', () => show(file)) : button(where === 'here' ? 'Salvar' : 'Baixar', () => get(file));
  return el('div', { className: 'file' }, icon('doc'), el('span', { className: 'who' }, el('b', { textContent: file.name, title: file.name }),
    el('small', { textContent: [sizeText(file.size), loading ? `baixando ${where}` : words].filter(Boolean).join(', ') }), ...(loading ? [loading] : [])), ...(action ? [action] : []));
}
export const attachment = (file) => (isPhoto(file) ? photo : card)(file, whereIs(file));

function openPhoto(file) {
  $('photo-big').src = pictureUrl(file);
  $('photo-big').alt = $('photo-name').textContent = file.name;
  $('photo-save').textContent = 'Salvar em Downloads';
  $('photo-save').onclick = async () => {
    if (whereIs(file) === 'saved') { show(file); return; }
    await get(file);
    $('photo-save').textContent = 'Mostrar na pasta';
  };
  $('photo').showModal();
}
$('photo').addEventListener('close', () => $('photo-big').removeAttribute('src'));
$('photo-big').onclick = () => $('photo').close();

/* ---------- choosing: they wait above the text until it is sent ---------- */

let staged = [], stagedIn = null, sending = false; // [{ file, w, h, url }]

async function look(file) { // a picture says its size, so the chat keeps the right room for it
  if (!PICTURES.test(file.type)) return { file };
  try {
    const bitmap = await createImageBitmap(file), { width: w, height: h } = bitmap;
    bitmap.close();
    return { file, w, h, url: URL.createObjectURL(file) };
  } catch { return { file }; }
}
export async function stage(files) {
  const g = state.group;
  const looks = await Promise.all([...files].slice(0, 20).map(look));
  if (g !== state.group) return;
  stagedIn = g;
  staged.push(...looks);
  drawStaged();
  $('g-text').focus();
}
function unstage(list = [...staged]) {
  for (const s of list) URL.revokeObjectURL(s.url);
  staged = staged.filter((s) => !list.includes(s));
  drawStaged();
}
function drawStaged() {
  $('g-staged').hidden = !staged.length;
  $('g-staged').replaceChildren(...staged.map((s) => el('li', { title: s.file.name },
    s.url ? el('img', { src: s.url, alt: '' }) : icon('doc'), el('span', {}, el('b', { textContent: s.file.name }), el('small', { textContent: sizeText(s.file.size) })),
    el('button', { type: 'button', className: 'icon-button', title: 'Tirar', ariaLabel: `Tirar ${s.file.name}`, disabled: sending, onclick: () => unstage([s]) }, icon('x')))));
}

const WHY = {
  large: (name) => `${name} passa de 500 MB. Para arquivos maiores, use "Enviar arquivo" em uma sala.`,
  limit: (name) => `${name} não cabe no limite de armazenamento que você escolheu. Libere espaço ou aumente o limite em Ajustes.`,
  full: () => 'Não há espaço suficiente no disco.',
  unreadable: (name) => `Não consegui ler ${name}. Se for uma pasta, compacte em ZIP antes.`,
};
// re: the first one answers this message.
export async function sendStaged(g, re = null) {
  if (sending) return;
  sending = true;
  drawStaged();
  try {
    for (const s of [...staged]) {
      const how = await share(g, s.file, s, re);
      re = null;
      if (how !== 'ok') toast(VOID, WHY[how](s.file.name), { seconds: 12 });
      unstage([s]);
    }
  } finally { sending = false; changed(); }
}
onRender(() => { if (staged.length && !sending && stagedIn !== state.group) unstage(); });

$('g-clip').onclick = () => $('g-file').click();
$('g-file').onchange = () => { const files = [...$('g-file').files]; $('g-file').value = ''; if (files.length) stage(files); };
// A text too long for a message, like the report in the settings, goes as a file, whole.
$('g-text').onpaste = (e) => {
  const { files } = e.clipboardData, text = e.clipboardData.getData('text/plain'), box = e.target;
  const long = !files.length && box.value.length - (box.selectionEnd - box.selectionStart) + text.length > TEXT;
  if (!files.length && !long) return;
  e.preventDefault();
  stage(long ? [new File([text.replace(/\r?\n/g, '\r\n')], /^VOID \d/.test(text) ? 'relatorio-void.txt' : 'texto.txt', { type: 'text/plain' })] : files);
};
const page = $('view-group');
page.ondragover = (e) => { if (!e.dataTransfer.types.includes('Files')) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; };
page.ondrop = (e) => { if (!e.dataTransfer.files.length || !chatOf(state.group)) return; e.preventDefault(); e.stopPropagation(); stage(e.dataTransfer.files); };
