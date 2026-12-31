// Short notices in the corner, plus a chime and, when we're hidden, a Windows notification.
import { $, el } from '../util.js';
import { syncList } from '../motion.js';
import { summary } from './person.js';
import { chime } from './sounds.js';
import { prefs } from '../prefs.js';

export const VOID = { name: 'VOID', avatar: 'logo.svg' }; // when the app itself speaks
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

// `news`: only to let me know, so not while I'm busy.
// `key`: a newer notice with the same key replaces the older one.
export function toast(person, text, { actions = [], seconds = 6, news = false, key = `t${next++}` } = {}) {
  if (news && prefs.status === 'busy') return;
  close(key);
  toasts.set(key, { id: key, person, text, actions, timer: setTimeout(() => close(key), seconds * 1000) });
  draw();
}

export function getAttention(person, text) {
  if (prefs.status === 'busy' && person !== VOID) return;
  chime('notice');
  if (document.hasFocus()) return;
  window.desktop.attention();
  const n = new Notification(person.name || 'VOID', { body: text, silent: true });
  n.onclick = () => window.desktop.showWindow();
}
