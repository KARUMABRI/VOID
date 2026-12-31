// The room that photos and files of the groups may take on this PC. Nothing is
// ever deleted without a yes, and the question says exactly how much goes.
import { $, el, sizeText } from '../util.js';
import { onRender } from '../state.js';
import { prefs, setPref } from '../prefs.js';
import { used, count, limit, oldest, erase, whenFull } from '../net/attachments.js';
import { toast, close, VOID } from './toasts.js';

const NEAR = 0.9, LEAVE = 0.7; // asks at 90% of the limit, and goes back to 70%
const CHOICES = [0, 500, 1000, 2000, 5000, 10000, 20000, 50000]; // MB

let asked = null;  // the limit of the question on screen
let refusedAt = 0; // how much was used at the last "not now"

function ask(size = 0) {
  const { list, bytes } = oldest(Math.max(0, Math.min(limit() * LEAVE, limit() - size)));
  if (!list.length) return;
  asked = limit();
  const many = list.length > 1;
  toast(VOID, `As fotos e os arquivos dos grupos usam ${sizeText(used())} do limite de ${sizeText(limit())}. Posso apagar ${many ? `os ${list.length} mais antigos` : 'o mais antigo'} deste PC e liberar ${sizeText(bytes)}? Depois, só ${many ? 'voltam' : 'volta'} se alguém do grupo ainda tiver.`, {
    key: 'storage', seconds: 86400,
    actions: [['Agora não', () => { asked = null; refusedAt = used(); }], ['Apagar', () => { asked = null; refusedAt = 0; erase(list); }, 'primary']],
  });
}
whenFull((size) => { if (size <= limit()) ask(size); });

let sure = false;
$('s-storage').append(...CHOICES.map((mb) => el('option', { value: mb, textContent: mb ? sizeText(mb * 1e6) : 'Sem limite' })));
$('s-storage').onchange = () => { refusedAt = 0; setPref('storage', Number($('s-storage').value)); };
$('s-empty').onclick = async () => {
  if (!sure) { sure = true; setTimeout(() => { sure = false; draw(); }, 6000); draw(); return; }
  sure = false;
  await erase(oldest(0).list);
};

function draw() {
  const files = count();
  $('s-storage').value = prefs.storage;
  $('s-used').textContent = files ? `Em uso: ${sizeText(used())} em ${files === 1 ? '1 arquivo' : `${files} arquivos`}` : 'Nada guardado ainda';
  $('s-used-track').hidden = !limit();
  $('s-used-bar').style.scale = `${limit() ? Math.min(1, used() / limit()) : 0} 1`;
  $('s-empty').disabled = !files;
  $('s-empty').textContent = sure ? `Apagar ${files === 1 ? 'o arquivo' : `os ${files}`} mesmo?` : 'Apagar tudo';
  $('s-empty').classList.toggle('danger', sure);
}
onRender(() => {
  draw();
  const near = limit() && used() >= limit() * NEAR;
  if (asked !== null && (!near && used() + 1 < asked * LEAVE || asked !== limit())) { asked = null; close('storage'); }
  if (near && asked === null && used() >= refusedAt + (refusedAt ? limit() * 0.05 : 0)) ask();
});
