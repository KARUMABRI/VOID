// "Conexão" in the settings: how this network treats direct lines.
import { $ } from '../util.js';
import { state, onRender } from '../state.js';
import { prefs, setPref } from '../prefs.js';
import { RTC } from '../net/broker.js';
import { lookAtNetwork } from '../net/paths.js';
import { reportLines } from '../net/report.js';
import { reachable } from '../net/friends.js';

const WORDS = {
  easy: ['Boa', 'Sua internet aceita ligação direta. Se um amigo não conseguir entrar, veja o resultado no PC dele.'],
  hard: ['Difícil', 'Sua internet dificulta a ligação direta. Só funciona com amigos que tenham a internet boa, e nem sempre.'],
  blocked: ['Bloqueada', 'Sua internet não deixou a ligação direta sair. Desligue a VPN ou tente outra rede.'],
};
const HELPED = ' O roteador abriu um caminho para o VOID, o que ajuda bastante.';

let looking = false, looked = false;
async function look() {
  if (looking) return;
  looking = looked = true;
  $('n-look').disabled = true;
  $('n-result').textContent = 'Testando…';
  $('n-hint').textContent = '';
  try {
    const { kind, router } = await lookAtNetwork(RTC.iceServers);
    const [word, hint] = WORDS[kind];
    $('n-result').textContent = word;
    $('n-hint').textContent = hint + (router ? HELPED : '');
  } catch (e) {
    console.warn('network', e);
    $('n-result').textContent = 'Não consegui testar';
  }
  looking = false;
  $('n-look').disabled = false;
}

async function copyReport() {
  const lines = reportLines();
  await window.desktop.copy([`VOID ${await window.desktop.version()}`, `Internet: ${$('n-result').textContent}. ${$('n-hint').textContent}`,
    `Servidor que apresenta: ${reachable() ? 'ligado' : 'sem resposta'}`, 'Tentativas:', ...(lines.length ? lines : ['nenhuma ainda'])].join('\n'));
  $('n-copy').textContent = 'Copiado';
  setTimeout(() => { $('n-copy').textContent = 'Copiar relatório'; }, 1500);
}

$('n-copy').onclick = copyReport;
$('n-look').onclick = look;
$('n-router').onchange = () => { setPref('router', $('n-router').checked); look(); };
onRender(() => {
  $('n-router').checked = prefs.router;
  if (state.view === 'settings' && !looked) look();
});
