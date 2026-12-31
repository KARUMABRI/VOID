// Emojis over a screen and the sound board: small things everyone in the room gets at once.
import { state } from '../state.js';
import { members, handle } from './contact.js';
import { isEmoji } from './emoji.js';

const SPAN = 3000, MOST = { react: 12, effect: 4 }; // from one person, every three seconds
const recent = new WeakMap(); // who -> { react: [times], effect: [times] }
function tooMany(who, what) {
  const all = recent.get(who) ?? recent.set(who, { react: [], effect: [] }).get(who), now = Date.now();
  all[what] = all[what].filter((t) => now - t < SPAN);
  if (all[what].length >= MOST[what]) return true;
  all[what].push(now);
  return false;
}
const ME = {};

const onReact = [], onEffect = [];
export const whenReacted = (fn) => onReact.push(fn); // fn(contact or null for me, emoji, seat or 'video' or null)
export const whenEffect = (fn) => onEffect.push(fn); // fn(contact or null for me, id)
const cleanPlace = (on) => (on === 'video' || (Number.isInteger(on) && on >= 0 && on < 100) ? on : null);

export function react(emoji, on = null) {
  if (!state.room || !isEmoji(emoji) || tooMany(ME, 'react')) return;
  members.broadcast({ t: 'react', e: emoji, on });
  onReact.forEach((fn) => fn(null, emoji, on));
}
handle('react', (c, m) => { if (isEmoji(m.e) && !tooMany(c, 'react')) onReact.forEach((fn) => fn(c, m.e, cleanPlace(m.on))); }, ['room']);

export function playEffect(id) {
  if (!state.voice || tooMany(ME, 'effect')) return;
  for (const c of members.values()) if (c.voice) c.send({ t: 'effect', id });
  onEffect.forEach((fn) => fn(null, id));
}
handle('effect', (c, m) => { if (state.voice && c.voice && /^[a-z]{2,16}$/.test(m.id) && !tooMany(c, 'effect')) onEffect.forEach((fn) => fn(c, m.id)); }, ['room']);
