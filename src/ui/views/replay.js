// Saving the last 30 seconds with a key, even inside a game, and sending them to a chat.
import { $, el, sizeText } from '../util.js';
import { state, onRender } from '../state.js';
import { prefs, setPref, CLIP_KEYS } from '../prefs.js';
import { canReplay, isReplaying, takeReplay } from '../net/replay.js';
import { chatOf } from '../net/groups.js';
import { groupFace, openGroup } from './group.js';
import { stage } from './attachments.js';
import { toast, VOID } from './toasts.js';
import { chime } from './sounds.js';

const PIECE = 4e6;
const two = (n) => String(n).padStart(2, '0');
function nameNow() {
  const d = new Date();
  return `Clipe ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}h${two(d.getMinutes())}m${two(d.getSeconds())}.mp4`;
}
async function keep(blob, name) {
  const id = crypto.randomUUID();
  if (await window.desktop.fileOpen(id, name, blob.size) === 'full') return null;
  try {
    for (let at = 0; at < blob.size; at += PIECE) await window.desktop.fileWrite(id, new Uint8Array(await blob.slice(at, at + PIECE).arrayBuffer()));
    await window.desktop.fileFinish(id);
    return id;
  } catch (e) { window.desktop.fileDiscard(id); throw e; }
}

let saving = false;
export async function saveReplay() {
  if (saving) return;
  if (!isReplaying()) { toast(VOID, 'Para fazer um clipe, compartilhe sua tela ou assista à de um amigo.', { key: 'replay' }); return; }
  saving = true;
  try {
    const blob = await takeReplay(), name = nameNow(), id = blob && await keep(blob, name);
    if (!id) { toast(VOID, blob ? 'Não há espaço no disco para o clipe.' : 'Ainda não deu tempo de gravar nada. Tente de novo em alguns segundos.', { key: 'replay' }); return; }
    chime('clip');
    const chat = chatOf(state.room?.group?.id) ?? chatOf(state.group);
    const send = async () => { openGroup(chat.id); await stage([new File([blob], name, { type: 'video/mp4' })]); };
    toast(VOID, `Clipe salvo em Downloads\\VOID, ${sizeText(blob.size)}.`, { key: 'replay', seconds: 30, actions: [['Mostrar na pasta', () => window.desktop.fileShow(id)], ...(chat ? [[`Mandar para ${groupFace(chat).name}`, send, 'primary']] : [])] });
  } catch (e) { console.warn('replay', e); toast(VOID, 'Não consegui salvar o clipe.', { key: 'replay' }); } finally { saving = false; }
}
window.desktop.onClipKey(saveReplay);
$('replay').onclick = saveReplay;

$('s-clip').append(...Object.entries(CLIP_KEYS).map(([value, label]) => el('option', { value, textContent: label })));
$('s-clip').onchange = () => setPref('clipKey', $('s-clip').value);
$('s-clip-row').hidden = !canReplay;
let key = '';
onRender(() => {
  $('s-clip').value = prefs.clipKey;
  $('replay').hidden = !isReplaying();
  $('replay').title = $('replay').ariaLabel = `Salvar os últimos 30 segundos (${CLIP_KEYS[prefs.clipKey]})`;
  const wanted = isReplaying() ? prefs.clipKey : ''; // other programs keep the key the rest of the time
  if (wanted === key) return;
  key = wanted;
  window.desktop.clipKey(key).then((ok) => { if (wanted && !ok) toast(VOID, `Outro programa já usa ${CLIP_KEYS[wanted]}. Escolha outra tecla para o clipe em Ajustes.`, { key: 'replay', seconds: 12 }); });
});
