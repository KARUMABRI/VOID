// My status, under my name in the sidebar, and who may see the hours I played.
import { $, el, memo } from '../util.js';
import { onRender } from '../state.js';
import { prefs, setPref } from '../prefs.js';
import { friends } from '../net/friends.js';
import { forget } from '../net/hours.js';

const CHOICES = [['free', 'Disponível', 'Amigos veem você online'], ['busy', 'Ocupado', 'Nada de avisos nem sons deles'], ['hidden', 'Invisível', 'Você aparece offline, mas recebe tudo']];
$('status-list').append(...CHOICES.map(([value, name, hint]) => {
  const input = el('input', { type: 'radio', name: 'status', value, onchange: () => { setPref('status', value); $('status-menu').hidePopover(); } });
  return el('label', {}, input, el('i', { className: `dot ${value}` }), el('span', {}, el('b', { textContent: name }), el('small', { textContent: hint })));
}));

const who = $('p-hours'), list = $('p-hours-who');
who.onchange = () => setPref('hours', who.value);
let sure = null;
$('p-hours-clear').onclick = () => {
  const button = $('p-hours-clear');
  clearTimeout(sure);
  if (sure) { sure = null; forget(); button.textContent = 'Apagar'; return; }
  button.textContent = 'Apagar mesmo?';
  sure = setTimeout(() => { sure = null; button.textContent = 'Apagar'; }, 5000);
};

onRender(() => {
  const now = CHOICES.find(([value]) => value === prefs.status);
  for (const input of $('status-list').querySelectorAll('input')) input.checked = input.value === prefs.status;
  $('rail-status').firstElementChild.className = `dot ${now[0]}`;
  $('rail-status').title = $('rail-status').ariaLabel = `Seu status: ${now[1]}`;
  who.value = prefs.hours;
  const mine = [...friends.values()].filter((f) => f.status === 'friend').sort((a, b) => a.name.localeCompare(b.name));
  list.hidden = prefs.hours !== 'some';
  memo(list, [prefs.hoursFor, ...mine.flatMap((f) => [f.code, f.name])], () => (mine.length ? mine.map((f) => el('label', { className: 'setting' }, el('span', { textContent: f.name }),
    el('input', { type: 'checkbox', className: 'switch', checked: prefs.hoursFor.includes(f.code), onchange: () => setPref('hoursFor', prefs.hoursFor.includes(f.code) ? prefs.hoursFor.filter((c) => c !== f.code) : [...prefs.hoursFor, f.code]) }))) : [el('p', { className: 'hint', textContent: 'Sua lista de amigos está vazia.' })]));
});
