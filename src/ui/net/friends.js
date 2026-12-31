/* The friends list. Each app answers at an address derived from its friend code;
   friends call each other there, prove who they are, and stay connected while
   both are open. That connection is what "online" means: no server knows. */
import { hex, sha256 } from '../util.js';
import { changed } from '../state.js';
import { openPeer, keepPeer, dial, onIncoming } from './broker.js';
import { online, mates, nearby, handle, DEFAULT_COLOR } from './contact.js';
import { identity } from './identity.js';
import { isOrigin } from './pass.js';
import { prove } from './proof.js';
import { profile, wholeProfile, cleanName, cleanColor, whenProfileArrives } from './profile.js';

const CALL_EVERY = 20000;
const MATES_EVERY = 3; // people from groups are called every third time
const MAX_REQUESTS = 20;
const CODE = /^[a-z2-9]{4}(-[a-z2-9]{4}){3}$/;

export const friends = new Map();  // code -> { code, status: 'friend' | 'asked', name, color, bio, avatar, lastSeen }
export const requests = new Map(); // code -> { code, name, color }
export const blocked = new Set();  // codes: they are there, but no direct line could be made
const refused = new Set(); // until VOID closes, unless I ask them myself
const strangers = new Map();       // code -> conn: verified, but not friends (yet)

/* Groups bring in people who are not friends; groups.js fills this in.
   codes(): whom to call. has(code): may they stay on the line?
   message(code, m, how): a group message, from anyone who proved who they are. */
export const circle = { codes: () => [], has: () => false, message() {} };
const lineTo = (code) => nearby(code)?.conn ?? strangers.get(code);

try { for (const f of JSON.parse(localStorage.friends || '[]')) friends.set(f.code, f); } catch { /* empty list */ }
function save() {
  try { localStorage.friends = JSON.stringify([...friends.values()]); } catch (e) { console.warn('friends not saved', e); }
  changed();
}

const news = [];
export const onFriendNews = (fn) => news.push(fn); // fn(kind, person)
const tell = (kind, person) => news.forEach((fn) => fn(kind, person));

/* ---------- what the interface does ---------- */

export const normalCode = (text) => {
  const c = String(text).toLowerCase().replace(/[^a-z0-9]/g, '').replace(/.{4}(?=.)/g, '$&-');
  return CODE.test(c) ? c : null;
};

// Returns 'self', 'already' or 'ok'.
export function ask(code, person = {}) {
  if (code === identity.code) return 'self';
  if (requests.has(code)) { acceptRequest(code); return 'ok'; }
  if (friends.has(code)) return 'already';
  refused.delete(code);
  friends.set(code, { code, status: 'asked', name: person.name || '', color: person.color || DEFAULT_COLOR, bio: '', avatar: person.avatar || null, lastSeen: null });
  save();
  const conn = lineTo(code);
  if (conn?.open) sendAsk(conn); else call(code);
  return 'ok';
}

export function acceptRequest(code) {
  const r = requests.get(code);
  if (!r) return;
  requests.delete(code);
  friends.set(code, { ...r, status: 'friend', bio: '', avatar: null, lastSeen: Date.now() });
  save();
  const conn = lineTo(code);
  if (conn?.open) { conn.send({ t: 'accept', name: profile.name, color: profile.color }); connected(code, conn); } else call(code);
}

export function refuseRequest(code) {
  requests.delete(code);
  refused.add(code);
  sayNotFriends(code, lineTo(code));
  changed();
}

export const isFriend = (code) => friends.get(code)?.status === 'friend';

// I compared our safety numbers with them, so this code is really theirs.
export function setChecked(code, checked) {
  const f = friends.get(code);
  if (!f) return;
  f.checked = checked;
  save();
}

const plain = (name) => String(name).normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
// A friend who goes by the same name as this other person, or undefined.
export const namesake = (name, code) => (isFriend(code) || !plain(name) ? undefined : [...friends.values()].find((f) => f.status === 'friend' && f.code !== code && plain(f.name) === plain(name)));

export function removeFriend(code) {
  sayNotFriends(code, lineTo(code));
  friends.delete(code);
  setTimeout(() => { if (!friends.has(code)) online.drop(code); }, 300); // let the message out first
  setTimeout(() => { if (circle.has(code)) call(code); }, 3000);
  save();
}

/* ---------- calling and proving who we are ---------- */

const address = async (code) => `telinha-u-${hex(await sha256(`user:${code}`)).slice(0, 32)}`;
let peer = null;
export const reachable = () => !!peer?.open;

export async function call(code) {
  if (!peer || nearby(code)) return;
  const id = await address(code);
  dial(peer, id, (conn) => setup(conn, code), { what: 'amigo', onBlocked() { if (!nearby(code)) { blocked.add(code); changed(); } } });
}
let round = 0;
function callEveryone() {
  const others = round++ % MATES_EVERY ? [] : circle.codes();
  for (const code of new Set([...friends.keys(), ...others])) call(code);
}

export async function start() {
  const id = await address(identity.code);
  while (!peer) {
    peer = await openPeer(id).catch(() => null); // null also while a crashed session still holds it
    if (!peer) await new Promise((r) => setTimeout(r, 4000));
  }
  keepPeer(peer);
  onIncoming(peer, (conn) => setup(conn, null), { what: 'amigo' });
  peer.on('open', () => { round = 0; callEveryone(); changed(); });
  peer.on('disconnected', changed);
  callEveryone();
  setInterval(callEveryone, CALL_EVERY);
  changed();
}

function setup(conn, expected) {
  let session = null;
  prove(conn, {
    expected,
    proven(code, theirs) { session = theirs; blocked.delete(code); greet(code, conn, session); },
    message: (code, m) => friendMessage(code, conn, session, m),
    gone(code) {
      if (!code) return;
      if (strangers.get(code) === conn) strangers.delete(code);
      const was = nearby(code);
      online.lost(code, conn);
      mates.lost(code, conn);
      if (was && !nearby(code) && (friends.has(code) || circle.has(code))) setTimeout(() => call(code), 3000);
    },
  });
}

const sendAsk = (conn) => conn.send({ t: 'ask', name: profile.name, color: profile.color });
function sayNotFriends(code, conn) {
  if (!conn?.open) return;
  conn.send({ t: 'unfriend' });
  setTimeout(() => { if (!mates.has(code)) conn.close(); }, 500);
}
// Someone from a group, who stays on the line without being a friend.
function admit(code, conn, session) {
  if (nearby(code)) return;
  strangers.delete(code);
  mates.connect(code, conn, session, { code });
}

function greet(code, conn, session) {
  conn.session = session;
  if (friends.get(code)?.status === 'friend') { connected(code, conn); return; }
  if (mates.has(code) || circle.has(code)) mates.connect(code, conn, session, { code });
  else strangers.set(code, conn);
  if (friends.has(code)) sendAsk(conn);
  // A stranger who says nothing doesn't get to stay on the line.
  setTimeout(() => { if (strangers.get(code) === conn && !friends.has(code) && !requests.has(code)) conn.close(); }, 20000);
}

function connected(code, conn) {
  strangers.delete(code);
  const f = friends.get(code);
  f.status = 'friend';
  const { name, color, bio, avatar, style, clips } = f;
  const mate = mates.release(code); // the same lines, now as a friend
  const c = online.connect(code, conn, conn.session, { name, color, bio, avatar, code, ...(style && { style }), ...(clips && { clips }) });
  for (const line of [mate?.spare, mate?.conn]) if (line?.open && line !== c.spare) c.addLine(line);
  wholeProfile().forEach((part) => c.send(part));
  save();
}

function friendMessage(code, conn, session, m) {
  if (m.t.startsWith('g-')) return circle.message(code, m, { reply: (answer) => conn.send(answer), admit: () => admit(code, conn, session) });
  const f = friends.get(code);
  if (m.t === 'unfriend') {
    requests.delete(code);
    if (f) { friends.delete(code); tell(f.status === 'asked' ? 'refused' : 'removed', f); }
    online.drop(code);
    if (!mates.has(code)) conn.close();
    save();
    return undefined;
  }
  if (m.t === 'mate') { // we share a group, and I'm not on their list of friends
    conn.mate = true;
    if (f?.status === 'friend' && !m.asking) { friends.delete(code); tell('removed', f); online.drop(code); save(); }
    return undefined;
  }
  if (m.t === 'ask') {
    if (f) {
      const isNew = f.status === 'asked';
      if (isNew) Object.assign(f, { name: cleanName(m.name), color: cleanColor(m.color) });
      conn.send({ t: 'accept', name: profile.name, color: profile.color });
      connected(code, conn);
      if (isNew) tell('accepted', online.get(code));
    } else if (refused.has(code)) sayNotFriends(code, conn);
    else if (requests.size < MAX_REQUESTS || requests.has(code)) {
      const r = { code, name: cleanName(m.name), color: cleanColor(m.color) };
      const isNew = !requests.has(code);
      requests.set(code, r);
      if (isNew) tell('request', r);
      changed();
    }
    return undefined;
  }
  if (mates.has(code) && m.t !== 'accept') return mates.get(code).receive(m);
  if (!f) { if (m.t !== 'ping' && !conn.mate) sayNotFriends(code, conn); return undefined; }
  if (f.status === 'asked') { // anything else from them means they have us as a friend
    if (m.t === 'ping' || (conn.mate && m.t !== 'accept')) return undefined;
    if (m.name) Object.assign(f, { name: cleanName(m.name), color: cleanColor(m.color) });
    connected(code, conn);
    tell('accepted', online.get(code));
  }
  return m.t === 'accept' ? undefined : online.get(code)?.receive(m);
}

// Remember how friends look, for when they are offline.
whenProfileArrives((c) => {
  const f = c.scope === 'friend' && friends.get(c.key);
  if (!f) return;
  const first = c.status !== 'hidden' && !c.wasSeen;
  if (first) { c.wasSeen = true; f.lastSeen = Date.now(); }
  const { name, color, bio, avatar, style, clips } = c;
  const now = { name, color, bio, avatar, style, clips };
  if (!first && Object.entries(now).every(([k, v]) => JSON.stringify(f[k]) === JSON.stringify(v))) return;
  Object.assign(f, now);
  save();
});

/* ---------- inviting to a room ---------- */

// ticket: { origin, pass } to come straight in, when I'm the one who decides.
export const invite = (code, room, ticket) => online.get(code)?.send({ t: 'invite', room, ...ticket });
handle('invite', (c, m) => {
  if (/^[a-z0-9-]{8,40}$/.test(m.room)) tell('invite', { code: c.key, name: c.name, color: c.color, avatar: c.avatar, room: m.room, ticket: isOrigin(m.origin) ? { origin: m.origin, pass: m.pass ?? null } : {} });
}, ['friend']);
