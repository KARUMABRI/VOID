// Short notices in the corner, plus a Windows notification when we're hidden.
import { $, el } from '../util.js';
import { syncList } from '../motion.js';
import { summary } from './person.js';

const toasts = new Map();
let next = 0;

function draw() {
  syncList($('toasts'), [...toasts.values()], (t) => t.id, (t) => el('li', {},
    el('div', { className: 'chip' }, ...summary(t.person, t.text)),
    ...(t.actions.length ? [el('div', { className: 'actions' }, ...t.actions.map(([label, run, className = '']) =>
      el('button', { textContent: label, className, onclick: () => { close(t.id); run?.(); } })))] : [])), () => {});
}

export function close(id) {
  const t = toasts.get(id);
  if (!t) return;
  clearTimeout(t.timer);
  toasts.delete(id);
  draw();
}

// `key`: a newer notice with the same key replaces the older one.
export function toast(person, text, { actions = [], seconds = 6, key = `t${next++}` } = {}) {
  close(key);
  toasts.set(key, { id: key, person, text, actions, timer: setTimeout(() => close(key), seconds * 1000) });
  draw();
}

export function getAttention(person, text) {
  if (document.hasFocus()) return;
  window.desktop.attention();
  const n = new Notification(person.name || 'VOID', { body: text, silent: false });
  n.onclick = () => window.desktop.showWindow();
}
