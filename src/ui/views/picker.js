// Choosing what to show, in what quality, with which sound.
import { $, el } from '../util.js';
import { isQuality, startShare } from '../net/stream.js';
import { say } from './room.js';

let picked = null;

function choice(source, label, isScreen) {
  const button = el('button', { title: label }, el('img', { src: source.thumb, alt: '' }), el('span', { textContent: label }));
  button.setAttribute('aria-pressed', 'false');
  button.onclick = () => {
    picked = { id: source.id, label };
    for (const other of $('sources').children) other.setAttribute('aria-pressed', String(other === button));
    $('sound').querySelector('[value=window]').disabled = isScreen;
    if (isScreen && $('sound').value === 'window') $('sound').value = 'pc';
    $('start').disabled = false;
  };
  return button;
}

export async function openPicker() {
  picked = null;
  $('start').disabled = true;
  $('sources').replaceChildren('Procurando telas e janelas…');
  $('picker').showModal();
  const sources = await window.desktop.sources();
  const screens = sources.filter((s) => s.id.startsWith('screen:'));
  $('sources').replaceChildren(...sources.map((s) => {
    const n = screens.indexOf(s) + 1;
    return choice(s, !n ? s.name : screens.length === 1 ? 'Tela inteira' : `Tela ${n} inteira`, n > 0);
  }));
}

$('start').onclick = async () => {
  $('start').disabled = true;
  const quality = $('quality').value;
  localStorage.quality = quality;
  try {
    await startShare({ ...picked, quality, sound: $('sound').value });
  } catch (e) {
    console.warn('share', e);
    say('Não consegui capturar essa janela. Ela pode ter sido fechada; escolha outra.');
  }
  $('picker').close();
};
if (isQuality(localStorage.quality)) $('quality').value = localStorage.quality;
