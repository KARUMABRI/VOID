// "Conexão" in the settings: how this network treats direct lines.
import { $ } from '../util.js';
import { state, onRender } from '../state.js';
import { prefs, setPref } from '../prefs.js';
import { RTC } from '../net/broker.js';
import { lookAtNetwork } from '../net/paths.js';
import '../net/report/moments.js';
import { gather, write } from '../net/report/write.js';

const WORDS = {
  easy: ['Boa', 'Sua internet aceita ligação direta. Se um amigo não conseguir entrar, veja o resultado no PC dele.'],
  hard: ['Difícil', 'Sua internet dificulta a ligação direta. Só funciona com amigos que tenham a internet boa, e nem sempre.'],
  blocked: ['Bloqueada', 'Sua internet não deixou a ligação direta sair. Desligue a VPN ou tente outra rede.'],
};
const HELPED = ' O roteador abriu um caminho para o VOID, o que ajuda bastante.';

let looking = null, looked = false; // the check going on, if any
let found = {};                      // what the latest one found
const look = () => (looking ??= check().finally(() => { looking = null; }));
async function check() {
  looked = true;
  $('n-look').disabled = true;
  $('n-result').textContent = 'Testando…';
  $('n-hint').textContent = '';
  try {
    found = {};
    found = await lookAtNetwork(RTC.iceServers);
    const { kind, router } = found;
    const [word, hint] = WORDS[kind];
    $('n-result').textContent = word;
    $('n-hint').textContent = hint + (router ? HELPED : '');
  } catch (e) {
    console.warn('network', e);
    $('n-result').textContent = 'Não consegui testar';
  }
  $('n-look').disabled = false;
}

async function copyReport() {
  const button = $('n-copy');
  button.disabled = true;
  button.textContent = 'Medindo…';
  try {
    await (looked ? looking : look());
    const facts = await gather(found);
    await window.desktop.copy(write(facts, { version: await window.desktop.version(), words: `${$('n-result').textContent}. ${$('n-hint').textContent}` }));
    button.textContent = 'Copiado';
  } catch (e) { console.warn('report', e); button.textContent = 'Não consegui copiar'; }
  button.disabled = false;
  setTimeout(() => { button.textContent = 'Copiar relatório'; }, 1500);
}

$('n-copy').onclick = copyReport;
$('n-look').onclick = look;
$('n-router').onchange = () => { setPref('router', $('n-router').checked); look(); };
onRender(() => {
  $('n-router').checked = prefs.router;
  if (state.view === 'settings' && !looked) look();
});
