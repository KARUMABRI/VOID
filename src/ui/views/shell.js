// The frame around every page: tabs, friends who are online, and me.
import { $, el, memo, icon } from '../util.js';
import { state, changed, onRender } from '../state.js';
import { morph, syncList } from '../motion.js';
import { profile } from '../net/profile.js';
import { online } from '../net/contact.js';
import { isShown } from '../net/status.js';
import { roomText } from '../net/open-room.js';
import { requests } from '../net/friends.js';
import { looks, summary } from './person.js';
import { openPerson } from './dialog.js';

const TABS = ['room', 'friends', 'settings'];
const VIEWS = [...TABS, 'profile', 'group'];

function showView() {
  for (const v of VIEWS) $(`view-${v}`).hidden = v !== state.view;
  for (const button of document.querySelectorAll('[data-view]')) {
    if (button.dataset.view === state.view) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
  }
  const tab = TABS.indexOf(state.view);
  if (tab >= 0) $('tabs').style.setProperty('--tab', tab);
  $('tabs').style.setProperty('--tab-on', tab >= 0 ? 1 : 0);
}

// "then" runs once the page is there, to scroll to something in it.
export function go(view, then = () => {}) {
  if (view === state.view) { then(); return; }
  state.view = view;
  changed();
  morph(() => { showView(); then(); }, 'turning');
}

export function copyButton(button, iconBox, text) {
  let timer;
  iconBox.replaceChildren(icon('copy'));
  button.onclick = async () => {
    await window.desktop.copy(text());
    const swap = (name) => {
      iconBox.replaceChildren(icon(name));
      iconBox.animate([{ transform: 'scale(.4)', opacity: 0 }, {}], { duration: 260, easing: 'cubic-bezier(.22, 1, .36, 1)' });
    };
    swap('check');
    clearTimeout(timer);
    timer = setTimeout(() => swap('copy'), 1500);
  };
}

for (const button of document.querySelectorAll('[data-view]')) button.onclick = () => go(button.dataset.view);
for (const button of document.querySelectorAll('[data-close]')) button.onclick = () => button.closest('dialog').close();
for (const dialog of document.querySelectorAll('dialog')) dialog.addEventListener('mousedown', (e) => { if (e.target === dialog) dialog.close(); });

onRender(() => {
  memo($('rail-me'), looks(profile), () => summary(profile, undefined, profile.name || 'Seu perfil'));
  $('request-count').hidden = !requests.size;
  $('request-count').textContent = requests.size;
  const here = [...online.values()].filter(isShown);
  syncList($('rail-friends'), here, (c) => c.key,
    (c) => el('button', { className: 'chip', onclick: () => openPerson(c.key) }),
    (node, c) => { node.classList.toggle('busy', c.status === 'busy'); node.title = c.game ? `${c.name}, jogando ${c.game.name}` : c.name; node.ariaLabel = node.title; memo(node, [...looks(c), c.room], () => summary(c, roomText(c) ?? undefined)); });
  $('rail-title').hidden = !here.length;
});
showView();

// The sidebar can shrink to icons, and remembers it.
document.body.classList.toggle('slim', localStorage.slim === '1');
$('toggle-side').onclick = () => { localStorage.slim = document.body.classList.toggle('slim') ? '1' : '0'; };
