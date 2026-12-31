// The "up next" part of a menu: the list, and a field to add to it.
import { el, icon, memo } from '../util.js';
import { prefs, setPref } from '../prefs.js';
import { members } from '../net/contact.js';
import { profile } from '../net/profile.js';

const nameOf = (queue, x) => (queue.isMine(x) ? profile.name || 'Você' : members.get(x.by)?.name ?? 'Alguém');

// ask(text) resolves to a key of `answers`. Returns what draws it again.
export function queueBox(box, queue, { ask, play, placeholder, how, answers }) {
  const list = el('ul'), note = el('p', { className: 'hint', role: 'status', textContent: how });
  const field = el('input', { placeholder, ariaLabel: placeholder, maxLength: 300, autocomplete: 'off', spellcheck: false });
  const form = el('form', {}, field, el('button', { className: 'icon-button primary', title: 'Adicionar', ariaLabel: 'Adicionar' }, icon('plus')));
  const allow = el('input', { type: 'checkbox', className: 'switch', onchange: () => setPref('asks', allow.checked) });
  const row = el('label', { className: 'allow' }, el('span', { textContent: 'Os outros podem adicionar' }), allow);
  box.classList.add('queue');
  box.append(el('h2', { textContent: 'A seguir' }), list, form, note, row);
  const words = { ok: 'Adicionado.', off: 'Quem está tocando não está recebendo pedidos agora.', full: 'A fila está cheia. Espere tocar um pouco.', ...answers };
  let busy = false;
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (busy || !field.value.trim()) return;
    busy = true;
    note.textContent = 'Adicionando…';
    const answer = await ask(field.value);
    busy = false;
    note.textContent = words[answer];
    if (answer === 'ok') field.value = '';
  };
  const small = (name, title, x, onclick) => el('button', { className: 'icon-button', title, ariaLabel: `${title}: ${x.title}`, onclick }, icon(name));
  return () => {
    const items = queue.list(), open = queue.canAsk(), mine = queue.playing();
    box.hidden = !open && !items.length;
    form.hidden = note.hidden = !open;
    row.hidden = !mine;
    allow.checked = prefs.asks;
    memo(list, [items.map((x) => `${x.id} ${nameOf(queue, x)}`).join('|'), mine], () => items.map((x) => el('li', {},
      el('span', { className: 'who' }, el('b', { textContent: x.title, title: x.title }), el('small', { textContent: nameOf(queue, x) })),
      ...(mine ? [small('play', 'Tocar agora', x, () => play(x))] : []),
      ...(mine || queue.isMine(x) ? [small('x', 'Tirar', x, () => queue.drop(x))] : []))));
  };
}
