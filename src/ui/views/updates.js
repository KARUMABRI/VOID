// Says when a new version is waiting. It installs by itself when the app closes.
import { $ } from '../util.js';
import { state, changed, onRender } from '../state.js';
import { members } from '../net/contact.js';
import { toast } from './toasts.js';
import { chime } from './sounds.js';

const streaming = () => !!state.share || [...members.values()].some((c) => c.wanted);
let waiting = null, busy = false;

onRender(() => {
  if (busy !== streaming()) { busy = !busy; window.desktop.busy(busy); }
  if (!waiting || busy) return; // not on top of someone's screen
  toast({ name: 'VOID', avatar: 'logo.svg' }, `A versão ${waiting} está pronta e entra quando você fechar o app.`, {
    key: 'update', seconds: 86400, actions: [['Depois'], ['Reiniciar agora', window.desktop.installUpdate, 'primary']],
  });
  chime('notice');
  waiting = null;
});

window.desktop.onUpdate((version) => { waiting = version; changed(); });
window.desktop.version().then((v) => { $('version').textContent = `VOID ${v}. As atualizações chegam sozinhas.`; });
