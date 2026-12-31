// The update button in the toolbar, and the notice when a new version is waiting.
import { $ } from '../util.js';
import { state, changed, onRender } from '../state.js';
import { members } from '../net/contact.js';
import { toast } from './toasts.js';
import { chime } from './sounds.js';

const VOID = { name: 'VOID', avatar: 'logo.svg' };
const streaming = () => !!state.share || [...members.values()].some((c) => c.wanted || (state.voice && c.voice));
let version = '', update = { step: 'idle' }, told = false, busy = false;

function drawButton() {
  const { step, percent } = update;
  const button = $('update');
  button.className = step;
  button.disabled = step === 'looking' || step === 'downloading';
  button.title = {
    idle: 'Procurar atualização', looking: 'Procurando atualização…',
    downloading: `Baixando a versão ${update.version}`, ready: `A versão ${update.version} está pronta`,
  }[step];
  button.ariaLabel = button.title;
  $('update-label').textContent = { downloading: `${percent}%`, ready: 'Reiniciar para atualizar' }[step] ?? '';
}

onRender(() => {
  if (busy !== streaming()) { busy = !busy; window.desktop.busy(busy); }
  drawButton();
  if (update.step !== 'ready' || told || busy) return; // not on top of someone's screen
  told = true;
  toast(VOID, `A versão ${update.version} está pronta e entra quando você fechar o app.`, {
    key: 'update', seconds: 86400, actions: [['Depois'], ['Reiniciar agora', window.desktop.installUpdate, 'primary']],
  });
  chime('notice');
});

$('update').onclick = async () => {
  if (update.step === 'ready') { window.desktop.installUpdate(); return; }
  const answer = {
    latest: `Você já está na versão mais nova, a ${version}.`,
    failed: 'Não consegui falar com o GitHub. Confira a internet e tente de novo.',
    off: 'Só o app instalado se atualiza.',
  }[await window.desktop.lookForUpdate()];
  if (answer) toast(VOID, answer, { key: 'update' });
};

window.desktop.onUpdate((status) => { update = status; changed(); });
window.desktop.version().then((v) => { version = v; $('version').textContent = `VOID ${v}. As atualizações chegam sozinhas.`; });
