/* A conversation with one friend. It works like the chat of a group with only
   the two of us in it: what was written while they were away is handed over
   when we meet. Nobody else ever gets it, and it needs no key. */
import { changed } from '../state.js';
import { online, whenJoined } from './contact.js';
import { friends, isFriend } from './friends.js';
import { identity, codeOf } from './identity.js';
import { shownFriend } from './status.js';
import { CHATS_SINCE } from './profile.js';
import { privates, onChatMessage, handOver, isIn } from './groups.js';
import { saveGroup, saveNow } from './group-data.js';

const me = identity.code;
const idWith = (code) => `dm-${[me, code].sort().join('-')}`;
const greeted = new WeakSet(); // contacts

function make(code) {
  const id = idWith(code), known = privates.get(id);
  if (known) return known;
  const person = (c, pub) => ({ code: c, pub, at: 1, since: 1, out: false });
  const g = { id, dm: code, info: { rooms: [], removed: [], owner: null }, people: { [me]: person(me, identity.pub), [code]: person(code, null) }, messages: [], felt: {}, unread: 0, quiet: false, cleared: 0 };
  privates.set(id, g);
  return g;
}

const hello = (g) => ({ t: 'g-dm', g: g.id, pub: identity.pub, have: g.messages.map((m) => m.id), from: Math.max(g.cleared + 1, g.messages[0]?.at ?? 0) });
function greet(g) {
  const c = online.get(g.dm);
  if (!c || greeted.has(c)) return;
  greeted.add(c);
  c.send(hello(g));
}
whenJoined((c) => { if (c.scope === 'friend' && privates.has(idWith(c.key))) greet(privates.get(idWith(c.key))); });

// The conversation with a friend, begun now if there was none.
export function privateWith(code) {
  if (!isFriend(code)) return null;
  const g = make(code);
  greet(g);
  return g;
}

function delivered(g, ids) {
  const list = new Set(ids);
  if (!g.messages.some((m) => m.by === me && !m.got && list.has(m.id))) return;
  g.messages = g.messages.map((m) => (m.by === me && !m.got && list.has(m.id) ? { ...m, got: true } : m));
  saveGroup(g);
  changed();
}

onChatMessage('g-dm', async (code, m, { reply }) => {
  if (!isFriend(code) || m.g !== idWith(code) || typeof m.pub !== 'string' || await codeOf(m.pub) !== code) return;
  const g = make(code);
  g.people[code].pub = m.pub;
  greet(g);
  const have = Array.isArray(m.have) ? m.have.slice(0, 1000) : [];
  delivered(g, have);
  for (const part of handOver(g, have, m.from)) reply(part);
});
onChatMessage('g-got', (code, m) => {
  const g = privates.get(m.g);
  if (g && isIn(g, code) && Array.isArray(m.ids)) delivered(g, m.ids);
});

// Only on this PC; what they have stays with them, and doesn't come back here.
export function wipe(g) {
  Object.assign(g, { cleared: Date.now(), messages: [], felt: {}, unread: 0 });
  saveGroup(g);
  saveNow(); // closing the app right after must not bring it back
  changed();
}

// What is still waiting to reach them: 'offline', 'outdated' or null.
export function waiting(g) {
  if (!g.messages.some((m) => m.by === me && !m.got)) return null;
  const c = shownFriend(g.dm);
  return !c ? 'offline' : c.version && c.version < CHATS_SINCE ? 'outdated' : null;
}
export const inOrder = () => [...privates.values()].filter((g) => friends.has(g.dm) && g.messages.length).sort((a, b) => b.messages.at(-1).at - a.messages.at(-1).at);
export const unreadFrom = (code) => privates.get(idWith(code))?.unread ?? 0;
