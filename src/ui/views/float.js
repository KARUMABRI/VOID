// Emojis that float up over a screen, with the name of who sent them.
import { $, el } from '../util.js';
import { state, onRender } from '../state.js';
import { members } from '../net/contact.js';
import { video } from '../net/youtube.js';
import { react, whenReacted } from '../net/react.js';
import { pickEmoji } from './reply.js';
import { screenOf } from './room.js';

const AT_ONCE = 40;
// Where mine goes: the enlarged screen, or the only one.
function place() {
  if (state.focus) return state.focus.key ?? 'video';
  const live = [...members.values()].filter((c) => c.live !== null);
  if (live.length + !!video() !== 1) return state.share && !live.length && !video() ? state.room.seat : null;
  return live[0]?.key ?? 'video';
}
$('react').onclick = () => pickEmoji($('react'), (e) => react(e, place()), true);
onRender(() => { $('react').hidden = !state.room; });

whenReacted((c, emoji, on) => {
  if (document.hidden) return;
  const tile = screenOf(on) ?? $('stage');
  if (tile.querySelectorAll(':scope > .floating').length >= AT_ONCE) return;
  const node = el('span', { className: 'floating', ariaHidden: 'true' }, el('b', { textContent: emoji }), el('small', { textContent: c ? c.name : 'Você' }));
  node.style.left = `${12 + Math.random() * 76}%`;
  node.style.setProperty('--sway', `${Math.random() * 60 - 30}px`);
  node.style.setProperty('--long', `${2.6 + Math.random()}s`);
  tile.append(node);
  setTimeout(() => node.remove(), 4000);
});
